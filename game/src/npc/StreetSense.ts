import { Vector3 } from "@babylonjs/core";
import { dist2D } from "../core/helpers";
import { LoopSampler, OUTER, RING, WALK_W } from "../world/layout";
import { Npc } from "./Npc";
import type { Walker } from "./Pedestrians";

/** A vehicle people on foot keep clear of: where, which way it points, its half size, how fast. */
export interface StreetVehicle {
  pos: Vector3;
  yaw: number;
  halfL: number;
  halfW: number;
  speed: number;
}

/**
 * What people on the footpath say (Hindi and Gujarati street talk, written as spoken; recorded
 * voices: scripts/voice/make_voices.py reads this table). Visitors from abroad use TOURIST_LINES.
 */
const SENSE_LINES = {
  /** A vehicle parked across the footpath. */
  parked: ["Arre, footpath pe gaadi kisne lagayi?", "Footpath chalne ke liye hai, parking ke liye nahi!", "Yeh gaadi bhi na… chalo, side se nikalte hain.", "Kem bhai, gaadi footpath par?"],
  /** About to step down onto the road to get round it. */
  road: ["Pehle dekh lo, koi gaadi to nahi aa rahi.", "Sambhal ke, rasta par gaadi aave chhe."],
  /** Waiting for a vehicle to pass before stepping out. */
  wait: ["Ruko, gaadi aa rahi hai."],
  /** A vehicle coming at them on the footpath. */
  dodge: ["Arre! Dhyaan se chalao!", "Bachke! Footpath pe gaadi?!", "Arre baap re! Aankhen kahan hain?"],
  /** Arjun standing still in the way. */
  person: ["Bhaiya, zara side dijiye.", "Thoda raasta dena, bhai.", "Jara jagya aapo ne, bhai."],
  /** People stopped to chat in the middle of the footpath. */
  group: ["Arre bhai, raasta to chhodo!", "Baatein side mein karo na."],
  /** Every way is blocked: back the way they came. */
  back: ["Chalo, doosri taraf se chalte hain.", "Ahin thi nahi javay, bije raste jaiye."],
  /** Someone has fallen: a passer-by stops. */
  help: ["Arre! Aap theek ho?", "Uthiye, uthiye. Chot to nahi lagi?"],
  /** …and the fallen one answers. */
  helped: ["Haan, theek hoon. Shukriya."],
};
const KID_LINES = { parked: ["Bhaiya, gaadi raaste mein hai!"], person: ["Bhaiya, jaane do na!"] };
const TOURIST_LINES = {
  parked: ["Oh, a car on the pavement. Let's go round."],
  dodge: ["Whoa! Watch out!"],
  person: ["Excuse me, please."],
  group: ["Excuse me!"],
  back: ["Let's go the other way."],
  help: ["Oh no, are you all right?"],
};
type Kind = keyof typeof SENSE_LINES;

/** A walker taking care of something in the way: waiting, going round it, jumping clear, helping. */
interface Sense {
  mode: "pause" | "look" | "detour" | "dodge" | "help";
  /** Points to walk through (the detour, or the spot to jump to). */
  pts: Vector3[];
  i: number;
  /** Seconds in this mode. */
  t: number;
  /** Where to pick the route up again: metres (loop) or fraction (line) to add to the walker's d. */
  resume: number;
  /** The detour leaves the footpath for the road: wait for a gap in the traffic first. */
  onRoad: boolean;
  /** Who to help (help mode). */
  who?: Npc;
  /** Their own walking pace, to go back to after running clear. */
  pace?: number;
}

/** How far a point is from where a car drives: across the market street, or out from the ring road's middle. */
function roadDist(p: Vector3) {
  if (p.z < -OUTER - 1 && Math.abs(p.x) < 12) return Math.abs(p.x);
  return Math.abs(Math.max(Math.abs(p.x), Math.abs(p.z)) - RING);
}

/** Does the segment a→b pass within pad of the vehicle's footprint? (2D, slab clipping in its frame.) */
function segHitsBox(a: Vector3, b: Vector3, v: StreetVehicle, pad: number) {
  const s = Math.sin(v.yaw);
  const c = Math.cos(v.yaw);
  const loc = (p: Vector3) => {
    const dx = p.x - v.pos.x;
    const dz = p.z - v.pos.z;
    return [dx * c - dz * s, dx * s + dz * c]; // [across, along]
  };
  const [ax, az] = loc(a);
  const [bx, bz] = loc(b);
  let t0 = 0;
  let t1 = 1;
  for (const [p0, d, h] of [[ax, bx - ax, v.halfW + pad], [az, bz - az, v.halfL + pad]] as const) {
    if (Math.abs(d) < 1e-6) {
      if (Math.abs(p0) > h) return false;
      continue;
    }
    let ta = (-h - p0) / d;
    let tb = (h - p0) / d;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}

/**
 * Common sense for people on foot. Each walker on a footpath route:
 * - sees a vehicle parked across the footpath, stops, grumbles, and goes round it: on the
 *   footpath if there is room beside it, otherwise down onto the edge of the road, after looking
 *   back for traffic and waiting for a gap; then picks the route up beyond it;
 * - jumps clear of a vehicle coming at them, with a shout;
 * - asks Arjun to make way when he stands still in their path, and grumbles at a pair chatting
 *   in the middle of the footpath (and squeezes past);
 * - turns back the way they came when they have been stuck for a while;
 * - stops for someone who has been knocked down and asks if they are all right.
 * Only people near Arjun speak, and only one remark every couple of seconds, so the street
 * is lively but never a chorus.
 */
export class StreetSense {
  /** Set by the game: Arjun's car and the traffic. */
  static vehicles: () => StreetVehicle[] = () => [];

  private state = new Map<Walker, Sense>();
  private stuck = new Map<Walker, { at: Vector3; t: number }>();
  /** When each walker may next make each kind of remark. */
  private remarkCd = new Map<Walker, Partial<Record<Kind, number>>>();
  private helped = new WeakSet<Npc>();
  private lastRemark = -99;
  private clock = 0;
  private checkT = 0;
  private playerPrev: Vector3 | null = null;
  private playerStill = 0;
  private cars: StreetVehicle[] = [];

  /** Called once a frame before the walkers move. */
  begin(dt: number, player: Vector3) {
    this.clock += dt;
    this.checkT -= dt;
    this.cars = StreetSense.vehicles();
    if (this.playerPrev && dist2D(this.playerPrev, player) < 0.03) this.playerStill += dt;
    else this.playerStill = 0;
    this.playerPrev = player.clone();
  }

  /** Busy getting round something (not free to stop for a chat). */
  busy(w: Walker) {
    return this.state.has(w);
  }

  /** A walker left their route (sat down, talks to Arjun): forget what they were doing. */
  drop(w: Walker) {
    this.state.delete(w);
    this.stuck.delete(w);
  }

  /**
   * Look after one walker this frame. Returns true when common sense is steering them (the
   * caller then only updates the body), false to walk the route as usual.
   */
  update(w: Walker, dt: number, player: Vector3, near: boolean): boolean {
    const s = this.state.get(w);
    if (s) return this.run(w, s, dt);
    const npc = w.npc;
    // danger first: a vehicle bearing down on them
    const danger = this.danger(npc.position);
    if (danger) {
      const across = new Vector3(Math.cos(danger.yaw), 0, -Math.sin(danger.yaw));
      const rel = npc.position.subtract(danger.pos);
      let side = Math.sign(Vector3.Dot(rel, across)) || 1;
      // prefer jumping away from the road if they are right in the middle of its path
      if (Math.abs(Vector3.Dot(rel, across)) < 0.3) side = roadDist(npc.position.add(across)) > roadDist(npc.position) ? 1 : -1;
      const to = npc.position.add(across.scale(side * (danger.halfW + 1.3 - Math.abs(Vector3.Dot(rel, across)))));
      to.y = npc.position.y;
      this.state.set(w, { mode: "dodge", pts: [to], i: 0, t: 0, resume: 0, onRoad: false, pace: npc.walkSpeed });
      this.remark(w, "dodge", near, 2);
      npc.walkTo(to);
      return true;
    }
    if (!near) return false; // far off: nobody sees them, the route's own sidestepping will do
    // someone knocked down close by: stop and help
    for (const o of Npc.all) {
      if (o === npc || o.fallenTimer <= 0 || this.helped.has(o) || !o.model.root.isEnabled()) continue;
      if (dist2D(o.position, npc.position) > 5) continue;
      this.helped.add(o);
      const to = o.position.add(npc.position.subtract(o.position).normalize().scale(0.8));
      to.y = npc.position.y;
      this.state.set(w, { mode: "help", pts: [to], i: 0, t: 0, resume: 0, onRoad: false, who: o });
      npc.walkTo(to);
      return true;
    }
    if (this.checkT > 0) return false;
    // the path ahead: a parked vehicle across it?
    const ahead = this.frame(w, 3.5);
    const parked = this.cars.find((v) => v.speed < 0.6 && dist2D(v.pos, npc.position) < 8 && segHitsBox(npc.position, ahead.pos, v, 0.35));
    if (parked) {
      this.planAround(w, parked);
      return true;
    }
    // Arjun standing still right in front of them
    const me = this.frame(w, 0);
    const rel = player.subtract(npc.position);
    const fwdD = Vector3.Dot(rel, me.fwd);
    const latD = Math.abs(rel.x * me.fwd.z - rel.z * me.fwd.x);
    if (this.playerStill > 0.8 && fwdD > 0 && fwdD < 1.6 && latD < 0.55) this.remark(w, "person", near, 14);
    // a pair chatting in the middle of the footpath
    for (const o of Npc.all) {
      if (o === npc || o.moving || o.rank !== 0 || !o.model.root.isEnabled() || o.model.pose === "sit") continue;
      const r = o.position.subtract(npc.position);
      const f = Vector3.Dot(r, me.fwd);
      if (f > 0.3 && f < 1.8 && Math.abs(r.x * me.fwd.z - r.z * me.fwd.x) < 0.6 && o.model.talking) {
        if (Math.random() < 0.4) this.remark(w, "group", near, 25);
        else this.cool(w, "group", 25);
        break;
      }
    }
    // stuck for a while (boxed in): turn round and go back the way they came
    const st = this.stuck.get(w);
    if (!st || dist2D(st.at, npc.position) > 0.5) this.stuck.set(w, { at: npc.position.clone(), t: this.clock });
    else if (this.clock - st.t > 4 && npc.pauseT <= 0 && !w.chat) {
      this.stuck.delete(w);
      w.dir = w.dir === 1 ? -1 : 1;
      this.remark(w, "back", near, 10);
    }
    return false;
  }

  /** Done for this frame's walkers: space the expensive checks out. */
  end() {
    if (this.checkT <= 0) this.checkT = 0.25;
  }

  // ------------------------------------------------------------------ the route's frame

  /** Where the route is `along` metres ahead of the walker (with their place in the group), and its heading. */
  private frame(w: Walker, along: number, lat = w.lat): { pos: Vector3; fwd: Vector3; right: Vector3 } {
    if (w.route instanceof LoopSampler) {
      const smp = w.route.sample(w.d + w.dir * along);
      const fwd = new Vector3(Math.sin(smp.yaw) * w.dir, 0, Math.cos(smp.yaw) * w.dir);
      const right = new Vector3(fwd.z, 0, -fwd.x);
      const lr = new Vector3(Math.cos(smp.yaw), 0, -Math.sin(smp.yaw));
      const pos = smp.pos.clone().addInPlace(lr.scale(lat));
      pos.y = 0.1;
      return { pos, fwd, right };
    }
    const [a, b] = w.route;
    const len = Math.max(0.01, Vector3.Distance(a, b));
    const t = Math.max(0, Math.min(1, w.d + (w.dir * along) / len));
    const fwd = b.subtract(a).normalize().scale(w.dir);
    return { pos: Vector3.Lerp(a, b, t), fwd, right: new Vector3(fwd.z, 0, -fwd.x) };
  }

  /** Metres along the route as the walker's d moves (a fraction on a line route). */
  private dOf(w: Walker, metres: number) {
    if (w.route instanceof LoopSampler) return w.dir * metres;
    const [a, b] = w.route;
    return (w.dir * metres) / Math.max(0.01, Vector3.Distance(a, b));
  }

  // ------------------------------------------------------------------ going round a parked vehicle

  private planAround(w: Walker, v: StreetVehicle) {
    const npc = w.npc;
    const here = this.frame(w, 0, 0); // the footpath's middle line where they are
    const { fwd, right } = here;
    const C = here.pos;
    // the vehicle's footprint in the footpath's frame: along it, and across it from the middle
    const vf = new Vector3(Math.sin(v.yaw), 0, Math.cos(v.yaw));
    const vr = new Vector3(vf.z, 0, -vf.x);
    let a0 = Infinity, a1 = -Infinity, l0 = Infinity, l1 = -Infinity;
    for (const [sl, sw] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const c = v.pos.add(vf.scale(sl * v.halfL)).addInPlace(vr.scale(sw * v.halfW)).subtract(C);
      const al = Vector3.Dot(c, fwd);
      const la = Vector3.Dot(c, right);
      a0 = Math.min(a0, al); a1 = Math.max(a1, al); l0 = Math.min(l0, la); l1 = Math.max(l1, la);
    }
    // which way is the road (+1: to their right)?
    const roadSign = roadDist(C.add(right)) < roadDist(C.subtract(right)) ? 1 : -1;
    const half = WALK_W / 2 - 0.1;
    // room on the footpath between the vehicle and the wall / garden side?
    const room = roadSign > 0 ? l0 + half : half - l1;
    let lat: number;
    let onRoad = false;
    if (room >= 0.75) lat = roadSign > 0 ? (l0 - half) / 2 : (l1 + half) / 2;
    else {
      lat = roadSign > 0 ? l1 + 0.7 : l0 - 0.7;
      onRoad = Math.abs(lat) > WALK_W / 2;
    }
    const start = Math.max(0.2, a0 - 0.9);
    const end = a1 + 1.0;
    const p = (al: number) => {
      const q = C.add(fwd.scale(al)).addInPlace(right.scale(lat));
      q.y = onRoad ? 0.05 : 0.1;
      return q;
    };
    const pts = [p(start), p((start + end) / 2), p(end)];
    const back = this.frame(w, end + 1.2);
    pts.push(back.pos);
    const plan: Sense = { mode: "pause", pts, i: 0, t: 0, resume: this.dOf(w, end + 1.2), onRoad };
    this.state.set(w, plan);
    this.remark(w, "parked", true, 8);
    if (!onRoad) return this.go(plan, npc); // room beside it: just walk round
    // down onto the road: stop and size it up first
    npc.target = null;
    void npc.turnTo(v.pos);
  }

  // ------------------------------------------------------------------ running a plan

  private run(w: Walker, s: Sense, dt: number): boolean {
    const npc = w.npc;
    s.t += dt;
    switch (s.mode) {
      case "pause":
        // a moment's look at what's in the way
        npc.target = null;
        if (s.t < 1.1) return true;
        if (s.onRoad) {
          s.mode = "look";
          s.t = 0;
          void npc.turnTo(s.pts[0].subtract(this.frame(w, 0).fwd.scale(6))); // back up the road first
          this.remark(w, "road", true, 6);
        } else this.go(s, npc);
        return true;
      case "look": {
        npc.target = null;
        if (s.t > 0.9 && s.t - dt <= 0.9) void npc.turnTo(s.pts[s.pts.length - 1]);
        if (s.t < 1.8) return true;
        if (this.traffic(s.pts[1])) {
          if (s.t > 2.8) this.remark(w, "wait", true, 12);
          if (s.t > 25) return this.giveUp(w);
          return true;
        }
        this.go(s, npc);
        return true;
      }
      case "detour":
        if (!npc.target) {
          s.i++;
          if (s.i >= s.pts.length) {
            w.d += s.resume;
            this.state.delete(w);
            this.stuck.delete(w);
            return false;
          }
          npc.walkTo(s.pts[s.i]);
        }
        if (s.t > 30) return this.giveUp(w);
        return true;
      case "dodge":
        // a quick few steps clear, then stand and watch it go
        npc.walkSpeed = Math.max(s.pace ?? 1.2, 2.6);
        if (!npc.target || s.t > 1.6) {
          npc.walkSpeed = s.pace ?? 1.2;
          npc.target = null;
          if (s.t > 2.6) {
            this.state.delete(w);
            this.stuck.delete(w);
            return false;
          }
        }
        return true;
      case "help": {
        const o = s.who!;
        if (npc.target && s.t < 6) return true;
        npc.target = null;
        if (s.i === 0) {
          s.i = 1;
          s.t = 0;
          void npc.turnTo(o.position);
          npc.model.setPose("give");
          this.remark(w, "help", true, 0, true);
          setTimeout(() => {
            if (o.fallenTimer <= 0 || o.model.pose === "none") o.say(pick(SENSE_LINES.helped), 2.2);
          }, 2600);
        }
        if (s.t > 2.4) {
          if (npc.model.pose === "give") npc.model.setPose("none");
          this.state.delete(w);
          return false;
        }
        return true;
      }
    }
  }

  private go(s: Sense, npc: Npc) {
    s.mode = "detour";
    s.t = 0;
    s.i = 0;
    npc.walkTo(s.pts[0]);
  }

  private giveUp(w: Walker) {
    this.state.delete(w);
    w.dir = w.dir === 1 ? -1 : 1;
    this.remark(w, "back", true, 10);
    return false;
  }

  // ------------------------------------------------------------------ traffic

  /** A moving vehicle about to run into this spot (within ~1.5 s, or 9 m). */
  private danger(p: Vector3): StreetVehicle | null {
    for (const v of this.cars) {
      if (v.speed < 2) continue;
      const rel = p.subtract(v.pos);
      if (Math.abs(rel.x) > 14 || Math.abs(rel.z) > 14) continue;
      const along = rel.x * Math.sin(v.yaw) + rel.z * Math.cos(v.yaw);
      const across = rel.x * Math.cos(v.yaw) - rel.z * Math.sin(v.yaw);
      const reach = Math.min(9, v.speed * 1.5) + v.halfL;
      if (along > v.halfL * 0.5 && along < reach && Math.abs(across) < v.halfW + 0.55) return v;
    }
    return null;
  }

  /** Is anything coming that would reach this spot on the road in the next few seconds? */
  private traffic(p: Vector3) {
    for (const v of this.cars) {
      if (v.speed < 1) continue;
      const rel = p.subtract(v.pos);
      const along = rel.x * Math.sin(v.yaw) + rel.z * Math.cos(v.yaw);
      const across = rel.x * Math.cos(v.yaw) - rel.z * Math.sin(v.yaw);
      if (along > -v.halfL && along < Math.max(10, v.speed * 4) && Math.abs(across) < v.halfW + 1.6) return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ speech

  private cool(w: Walker, kind: Kind, seconds: number) {
    const m = this.remarkCd.get(w) ?? {};
    m[kind] = this.clock + seconds;
    this.remarkCd.set(w, m);
  }

  /** Say a line of this kind if Arjun is near enough to hear and nobody spoke a moment ago. */
  private remark(w: Walker, kind: Kind, near: boolean, cooldown: number, force = false) {
    if (!near) return;
    const cd = this.remarkCd.get(w)?.[kind] ?? -99;
    if (!force && (this.clock < cd || this.clock - this.lastRemark < 2.5)) return;
    if (dist2D(w.npc.position, Npc.player ?? w.npc.position) > 22) return;
    const lines = w.role === "tourist" ? (TOURIST_LINES as Partial<Record<Kind, string[]>>)[kind] : w.role === "kid" ? (KID_LINES as Partial<Record<Kind, string[]>>)[kind] ?? SENSE_LINES[kind] : SENSE_LINES[kind];
    if (!lines) return;
    this.lastRemark = this.clock;
    this.cool(w, kind, cooldown);
    w.npc.say(pick(lines), 2.6);
  }
}

function pick<T>(a: T[]): T {
  return a[Math.floor(Math.random() * a.length)];
}

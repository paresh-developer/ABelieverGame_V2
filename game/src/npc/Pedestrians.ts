import { Color3, MeshBuilder, Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { type Role, businessman, labourer, poorElder, schoolKid, tourist } from "./Folk";
import type { PersonSpec } from "./PersonModel";
import { dist2D, rng } from "../core/helpers";
import { INNER, LoopSampler, MARKET, OUTER, WALK_W, loopPath } from "../world/layout";
import { Npc } from "./Npc";
import { randomTownsperson } from "./PersonModel";

const GREETINGS = ["Jai Shri Krishna!", "Ram Ram!", "Kem cho, Arjun?", "Jai Mataji!", "Har Har Mahadev!"];

/** Two neighbours meet on the street: a greeting, a reply and a few words of gossip. */
const CHATS: string[][] = [
  ["Kem cho?", "Majama! Tame kem cho?", "Bas, Bhagwan ni krupa."],
  ["Ram Ram, bhai!", "Ram Ram! Sab theek?", "Haan, sab badhiya."],
  ["Jai Shri Krishna!", "Jai Shri Krishna! Aarti mein aa rahe ho?", "Haan, zaroor aayenge."],
  ["Sabzi kitni mehngi ho gayi hai!", "Haan, tamatar toh sone ke bhav hai.", "Kya karein, chalta hai."],
  ["Aaj mandir mein bheed hogi.", "Haan, sandhya aarti hai na.", "Chalo, wahin milte hain."],
  ["Jai Mataji! Ghar par sab kaise hain?", "Sab majama. Bachche ki pariksha chal rahi hai.", "Mataji sab achha karenge."],
];

export interface Walker {
  npc: Npc;
  role: Role;
  female: boolean;
  /** Which story a traveller tells (Agra or Bengaluru). */
  flavour: number;
  /** Sideways offset from the route, so a group walks abreast. */
  lat: number;
  /** Sits in one place (the old man by the mandir gate). */
  seated: boolean;
  /** The pose a stationary person rests in ("sit" by default; shopkeepers stand). */
  rest?: "sit" | "none";
  route: LoopSampler | Vector3[];
  d: number;
  dir: 1 | -1;
  greeted: boolean;
  avoid: Vector3 | null;
  /** Chatting with someone: who, the script, and how far in. */
  chat: { other: Walker; lines: string[]; t: number; next: number; lead: boolean } | null;
  chatCd: number;
}

/** Ambient crowd: walkers on the ring sidewalks and the market street. */
export class Pedestrians {
  walkers: Walker[] = [];
  /** Someone Arjun is talking to: they stop and face him. */
  talking: Walker | null = null;
  private low: boolean;

  constructor(scene: Scene, low = false) {
    this.low = low;
    const R = rng(2026);
    const innerWalk = new LoopSampler(loopPath(INNER - WALK_W / 2, 3, 3));
    const outerWalk = new LoopSampler(loopPath(OUTER + WALK_W / 2, 3, 3), true);
    let i = 0;
    // Blender-built people of Ratnapur, dealt out in turn so neighbours never share a body.
    // On Low only a few distinct bodies are loaded (each is a GLB plus a 512 px atlas).
    const pools = {
      fy: low ? ["lady_saree1", "lady_salwar1"] : ["lady_saree1", "lady_salwar1", "student_girl"],
      fo: low ? ["lady_saree2"] : ["lady_saree2", "lady_salwar2"],
      my: low ? ["young_man", "biz_tie"] : ["young_man", "biz_tie", "shop_kurta"],
      mo: low ? ["biz_bundi"] : ["biz_bundi", "shop_halfshirt"],
    };
    const dealt = { fy: 0, fo: 0, my: 0, mo: 0 };
    const dress = (spec: PersonSpec) => {
      const k = ((spec.female ? "f" : "m") + ((spec.stoop ?? 0) > 0 ? "o" : "y")) as keyof typeof pools;
      const pool = pools[k];
      spec.glb = pool[dealt[k]++ % pool.length];
      return spec;
    };
    for (const [route, count] of [
      [innerWalk, 5],
      [outerWalk, 5],
    ] as const) {
      for (let k = 0; k < count; k++) {
        const d = (route.length / count) * k + R() * 10;
        const start = route.sample(d).pos.clone();
        start.y = 0.1;
        const spec = dress(randomTownsperson(R, i++));
        const npc = new Npc(scene, spec, start);
        npc.walkSpeed = 1.1 + R() * 0.5;
        npc.rank = 0;
        this.walkers.push({ ...this.base(npc, spec), route, d, dir: 1 });
      }
    }
    // market street strollers (back and forth)
    for (let k = 0; k < 5; k++) {
      const side = k % 2 ? 1 : -1;
      const x = side * (MARKET.halfW + WALK_W / 2) + (R() - 0.5);
      const route = [new Vector3(x, 0.1, -58), new Vector3(x, 0.1, MARKET.zEnd + 4)];
      const d = R();
      const spec = dress(randomTownsperson(R, i++));
      const npc = new Npc(scene, spec, Vector3.Lerp(route[0], route[1], d));
      npc.walkSpeed = 0.9 + R() * 0.5;
      npc.rank = 0;
      this.walkers.push({ ...this.base(npc, spec), route, d, dir: R() > 0.5 ? 1 : -1 });
    }

    // ---- the rest of Ratnapur: children home from school, businessmen, labourers, travellers
    const F = rng(1947);
    const group = (route: LoopSampler, d0: number, specs: PersonSpec[], role: Role, speed: number, flavour = 0) => {
      specs.forEach((spec, k) => {
        const d = d0 - [0, 0.9, 0.5, 1.4][k % 4];
        const lat = [0, 0.7, -0.7, 0.35][k % 4];
        const pos = route.sample(d).pos.clone();
        pos.y = 0.1;
        const npc = new Npc(scene, spec, pos);
        npc.walkSpeed = speed;
        npc.rank = 0;
        this.walkers.push({ ...this.base(npc, spec), role, flavour, lat, route, d, dir: 1 });
      });
    };
    let n = 0;
    const kids = (c: number) => Array.from({ length: c }, () => schoolKid(F, n++));
    group(outerWalk, 40, kids(3), "kid", 1.15);
    if (!low) group(innerWalk, 120, kids(2), "kid", 1.1);
    group(outerWalk, 150, [{ ...businessman(F, n++), glb: "biz_tie" }], "business", 1.55);
    if (!low) group(innerWalk, 30, [{ ...businessman(F, n++), glb: "biz_bundi" }], "business", 1.5);
    group(innerWalk, 70, [tourist(F, n++), tourist(F, n++), tourist(F, n++)], "tourist", 0.95, 0.2);
    if (!low) group(outerWalk, 260, [tourist(F, n++), tourist(F, n++)], "tourist", 1.0, 0.8);
    for (let k = 0; k < (low ? 1 : 2); k++) {
      const x = (k ? 1 : -1) * (MARKET.halfW + WALK_W / 2) + (F() - 0.5) * 0.6;
      const route = [new Vector3(x, 0.1, -60), new Vector3(x, 0.1, MARKET.zEnd + 6)];
      const spec = labourer(F, n++);
      const d = F();
      const npc = new Npc(scene, spec, Vector3.Lerp(route[0], route[1], d));
      npc.walkSpeed = 0.95;
      npc.rank = 0;
      this.walkers.push({ ...this.base(npc, spec), role: "labourer", route, d, dir: k ? 1 : -1 });
    }
    // shopkeepers behind their counters: Jay Ambe Kirana and Shree Ganesh Sweets (west side, facing the street)
    for (const [glb, z, name] of [
      ["shop_halfshirt", -95, "Kantilal-bhai"],
      ["shop_kurta", -86, "Haridas-bhai"],
    ] as const) {
      if (low && glb === "shop_kurta") continue;
      const spec: PersonSpec = { ...businessman(F, n++), name, glb, extras: [] };
      const at = new Vector3(-10.4, 0.05, z);
      const npc = new Npc(scene, spec, at, Math.PI / 2);
      npc.rank = 1;
      this.walkers.push({ ...this.base(npc, spec), role: "shopkeeper", seated: true, rest: "none", route: [at, at], d: 0, dir: 1 });
    }
    // the old man by the mandir gate, with his steel bowl
    {
      const spec = poorElder(F, n++);
      const at = new Vector3(6.4, 0.06, -15.3);
      const npc = new Npc(scene, spec, at, Math.PI);
      npc.rank = 1;
      npc.model.setPose("sit");
      npc.model.sitIdle = "poor";
      npc.model.mood = { smile: -0.2, browIn: -0.45, brow: 0.1, lidL: 0.15, lidR: 0.15 }; // tired, worried
      const bowl = MeshBuilder.CreateCylinder("almsBowl", { diameterTop: 0.24, diameterBottom: 0.14, height: 0.08, tessellation: 12 }, scene);
      const bm = new StandardMaterial("steelMat", scene);
      bm.diffuseColor = new Color3(0.72, 0.74, 0.76);
      bm.specularColor = new Color3(0.9, 0.9, 0.9);
      bm.specularPower = 64;
      bowl.material = bm;
      bowl.position.set(at.x, 0.1, at.z - 0.55);
      bowl.isPickable = false;
      this.walkers.push({ ...this.base(npc, spec), role: "poor", seated: true, route: [at, at], d: 0, dir: 1 });
    }
  }

  private base(npc: Npc, spec: PersonSpec) {
    return {
      npc,
      role: ((spec.stoop ?? 0) > 0 ? "elder" : "towns") as Role,
      female: !!spec.female,
      flavour: Math.random(),
      lat: 0,
      seated: false,
      greeted: false,
      avoid: null,
      chat: null,
      chatCd: 4 + Math.random() * 20,
    };
  }

  /** Who is near enough to talk to (not mid-conversation, not knocked down). */
  nearest(p: Vector3, max = 2): Walker | null {
    let best: Walker | null = null;
    let bd = max;
    for (const w of this.walkers) {
      if (w.chat || w.npc.fallenTimer > 0 || !w.npc.model.root.isEnabled()) continue;
      const d = dist2D(w.npc.position, p);
      if (d < bd) {
        bd = d;
        best = w;
      }
    }
    return best;
  }

  npcs() {
    return this.walkers.map((w) => w.npc);
  }

  /**
   * mood: "greet" (high SH: people greet Arjun), "avoid" (low SH: people step away), "normal".
   */
  update(dt: number, player: Vector3, mood: "greet" | "avoid" | "normal") {
    this.startChats(dt);
    const cull = this.low ? 55 : 80;
    for (const w of this.walkers) {
      const npc = w.npc;
      // far away (and lost in the haze anyway): not drawn
      const vis = dist2D(npc.position, player) < cull;
      if (npc.model.root.isEnabled() !== vis) npc.model.root.setEnabled(vis);
      if (w.seated) {
        const rest = w.rest ?? "sit";
        if (this.talking !== w && npc.model.pose !== rest) npc.model.setPose(rest);
        npc.update(dt);
        continue;
      }
      if (this.talking === w) {
        npc.target = null;
        npc.update(dt);
        continue;
      }
      if (npc.fallenTimer > 0) {
        if (w.chat) this.endChat(w);
        npc.update(dt);
        continue;
      }
      if (w.chat) {
        this.runChat(w, dt);
        npc.update(dt);
        continue;
      }
      const dp = dist2D(npc.position, player);
      if (mood === "greet" && dp < 3 && !w.greeted) {
        w.greeted = true;
        const hello = w.role === "tourist" ? ["Namaste!", "Hello!", "Hi there!"] : w.role === "kid" ? ["Hi bhaiya!", "Namaste bhaiya!", "Jai Shri Krishna, bhaiya!"] : GREETINGS;
        npc.say(hello[Math.floor(Math.random() * hello.length)], 2.5);
        npc.model.setPose("wave");
        setTimeout(() => npc.model.pose === "wave" && npc.model.setPose("none"), 1500);
      }
      if (dp > 8) w.greeted = false;

      let target: Vector3;
      // the point being walked to runs ahead only while the walker keeps up with it
      const keepUp = npc.pauseT > 0 ? 0 : 1;
      if (w.route instanceof LoopSampler) {
        if (dist2D(npc.position, w.route.sample(w.d).pos) < 1.6) w.d += npc.walkSpeed * dt * keepUp;
        const smp = w.route.sample(w.d);
        target = smp.pos.clone();
        target.y = 0.1;
        if (w.lat) target.addInPlaceFromFloats(Math.cos(smp.yaw) * w.lat, 0, -Math.sin(smp.yaw) * w.lat);
      } else {
        const [a, b] = w.route;
        const len = Vector3.Distance(a, b);
        if (dist2D(npc.position, Vector3.Lerp(a, b, w.d)) < 1.6) w.d += (w.dir * npc.walkSpeed * dt * keepUp) / len;
        if (w.d > 1) {
          w.d = 1;
          w.dir = -1;
        } else if (w.d < 0) {
          w.d = 0;
          w.dir = 1;
        }
        target = Vector3.Lerp(a, b, w.d);
      }
      if (mood === "avoid" && dp < 4) {
        // step aside, away from Arjun
        const away = npc.position.subtract(player);
        away.y = 0;
        away.normalize().scaleInPlace(2.5);
        target = target.add(away);
      }
      npc.walkTo(target);
      npc.update(dt);
    }
  }

  /** Now and then two passers-by who know each other stop for a word. */
  private startChats(dt: number) {
    for (const w of this.walkers) if (!w.chat && w.chatCd > 0) w.chatCd -= dt;
    for (let i = 0; i < this.walkers.length; i++) {
      const a = this.walkers[i];
      if (a.chat || a.chatCd > 0 || a.npc.fallenTimer > 0 || a.npc.model.pose !== "none" || a.seated || a === this.talking) continue;
      if (a.role !== "towns" && a.role !== "elder") continue;
      for (let k = i + 1; k < this.walkers.length; k++) {
        const b = this.walkers[k];
        if (b.chat || b.chatCd > 0 || b.npc.fallenTimer > 0 || b.npc.model.pose !== "none" || b.seated || b === this.talking) continue;
        if (b.role !== "towns" && b.role !== "elder") continue;
        if (dist2D(a.npc.position, b.npc.position) > 1.9) continue;
        const lines = CHATS[Math.floor(Math.random() * CHATS.length)];
        a.chat = { other: b, lines, t: 0, next: 0, lead: true };
        b.chat = { other: a, lines, t: 0, next: 0, lead: false };
        for (const w of [a, b]) {
          w.npc.target = null;
          void w.npc.turnTo(w.chat!.other.npc.position);
        }
        break;
      }
    }
  }

  private runChat(w: Walker, dt: number) {
    const c = w.chat!;
    c.t += dt;
    w.npc.target = null;
    if (!c.lead) return; // the leader runs the conversation for both
    const o = c.other;
    const lineAt = [0.7, 2.6, 4.8];
    if (c.next < c.lines.length && c.t > lineAt[c.next]) {
      const speaker = c.next % 2 === 0 ? w.npc : o.npc;
      const listener = c.next % 2 === 0 ? o.npc : w.npc;
      if (c.next === 0) speaker.model.setPose(Math.random() < 0.5 ? "pranam" : "wave");
      else speaker.model.setPose("talk");
      if (listener.model.pose === "talk") listener.model.setPose("none");
      speaker.say(c.lines[c.next], 2.2);
      c.next++;
    }
    if (c.t > 1.6 && w.npc.model.pose !== "talk" && w.npc.model.pose !== "none" && c.next >= 1) w.npc.model.setPose("none");
    if (c.t > 1.6 && o.npc.model.pose === "wave") o.npc.model.setPose("none");
    if (c.t > 7.2) {
      this.endChat(w);
    }
  }

  private endChat(w: Walker) {
    const pair = w.chat ? [w, w.chat.other] : [w];
    for (const x of pair) {
      x.chat = null;
      x.chatCd = 25 + Math.random() * 30;
      if (x.npc.model.pose === "talk" || x.npc.model.pose === "pranam" || x.npc.model.pose === "wave") x.npc.model.setPose("none");
    }
  }
}

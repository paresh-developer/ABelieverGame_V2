import { Color3, type Engine, MeshBuilder, Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { type QualityLevel, buildLevel } from "../core/Quality";
import { type Role, businessman, labourer, poorElder, schoolKid, tourist, villageElder } from "./Folk";
import { Bidi } from "./Bidi";
import type { PersonSpec } from "./PersonModel";
import { dist2D, rng } from "../core/helpers";
import { BUS_PLATFORM_Y, BUS_STAND, INNER, LoopSampler, MARKET, OUTER, POI, WALK_W, loopPath } from "../world/layout";
import { BENCHES } from "../world/District";
import { benchSeat, DADI_BENCH } from "../mission/dadiBench";
import { HILL } from "../world/Terrain";
import { Npc } from "./Npc";
import { randomTownsperson } from "./PersonModel";
import { StreetSense } from "./StreetSense";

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
  rest?: "sit" | "none" | "bench" | "squat";
  /** Seconds left of a gesture (talking in a group) before the rest pose comes back. */
  gestureT?: number;
  /** Waiting at the bus stand: where they wait, and whether they are waiting or out of the crowd's hands (Boarding moves them). */
  stand?: { home: Vector3; yaw: number; state: "wait" | "ride" };
  route: LoopSampler | Vector3[];
  d: number;
  dir: 1 | -1;
  greeted: boolean;
  avoid: Vector3 | null;
  /** Chatting with someone: who, the script, and how far in. */
  chat: { other: Walker; lines: string[]; t: number; next: number; lead: boolean } | null;
  chatCd: number;
  /** Taking a bench for a while on the way: where, and going to it, sitting (t: how long more) or getting up. */
  bench?: { at: BenchPlace; state: "going" | "sitting" | "rising"; t: number };
  /** seconds before they think of sitting down on a bench again */
  benchCd: number;
}

/** A place on a town bench (District.BENCHES: two to a bench, either side of its middle): the place on the seat
 *  (6 cm back from its middle, as Arjun sits), the way one faces sitting there, the floor under it, and who has it. */
interface BenchPlace {
  pos: Vector3;
  yaw: number;
  floor: number;
  by: Walker | null;
}

/** Ambient crowd: walkers on the ring sidewalks and the market street. */
export class Pedestrians {
  walkers: Walker[] = [];
  /** Someone Arjun is talking to: they stop and face him. */
  talking: Walker | null = null;
  private low: boolean;
  /** People standing (or sitting) together talking: one speaks a line now and then. */
  private groups: { members: Walker[]; centre: Vector3; t: number; lines: string[]; next: number }[] = [];
  private scene: Scene;
  /** Common sense on the footpath: parked cars, traffic, people in the way, someone fallen. */
  private sense = new StreetSense();
  /** the town's benches' places (BenchPlace), and how many passers-by may be on their way to one or on it at once */
  private places: BenchPlace[] = [];
  private visitCap: number;
  /** Where Arjun sits on a bench or is walking to sit (Game wires it): nobody takes that place, or the one beside it. */
  playerAim: () => Vector3 | null = () => null;

  /**
   * India is crowded: on the ring's footpaths, the bazaar, round the chai stall, at the bus stand.
   * How many depends on the graphics level the town was built for (phones: about the old number;
   * desktops: two and a half times as many).
   */
  constructor(scene: Scene, low = false) {
    this.low = low;
    this.scene = scene;
    const level: QualityLevel = low ? "low" : buildLevel(scene.getEngine() as Engine);
    this.visitCap = { low: 2, medium: 3, high: 4 }[level];
    const N = { low: { ring: 5, market: 5 }, medium: { ring: 8, market: 7 }, high: { ring: 11, market: 9 } }[level];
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
      [innerWalk, N.ring],
      [outerWalk, N.ring],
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
    for (let k = 0; k < N.market; k++) {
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
    // phones load two traveller bodies, not three
    const trav = (spec: PersonSpec) => (low && spec.glb === "tourist_m2" ? { ...spec, glb: "tourist_m" } : spec);
    group(innerWalk, 70, [tourist(F, n++), tourist(F, n++), tourist(F, n++)].map(trav), "tourist", 0.95, 0.2);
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
    // (the shopkeepers are the bazaar's now: world/Bazaar.ts; their two looks are still drawn so the rest keep theirs)
    businessman(F, n++);
    businessman(F, n++);
    // the old man by the mandir gate, with his steel bowl
    {
      const spec = poorElder(F, n++);
      const at = new Vector3(6.4, 0.06, -15.3);
      const npc = new Npc(scene, spec, at, Math.PI);
      npc.rank = 1;
      npc.model.setPose("sit", true);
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
    // an old villager in for the market, resting on his heels (ukdu) beside the chai stall with his bidi
    {
      const spec = villageElder(F, n++);
      const at = new Vector3(-10.1, 0.06, POI.chai.z + 5.2);
      const npc = new Npc(scene, spec, at, Math.PI / 2);
      npc.rank = 1;
      npc.model.setPose("squat");
      npc.model.sitIdle = "smoker";
      npc.model.mood = { smile: 0.1, lidL: 0.25, lidR: 0.25 };
      new Bidi(scene, npc.model);
      this.walkers.push({ ...this.base(npc, spec), role: "villager", seated: true, rest: "squat", route: [at, at], d: 0, dir: 1 });
    }
    // elders out for their walk in the park: up and down the path along the stream, past its benches (where they sit a
    // while: takeBench), short of the ghat and the neighbours talking by it
    {
      const E = rng(1931);
      const legs: [number, number][] = low ? [[-37.5, -9.5]] : [[-37.5, -9.5], [11.5, 37.5]];
      legs.forEach(([z0, z1], k) => {
        const x = -28.9 + (E() - 0.5) * 0.3;
        const route = [new Vector3(x, 0.04, z0), new Vector3(x, 0.04, z1)];
        // (an index one in five of which is an elder: randomTownsperson)
        const spec = dress(randomTownsperson(E, 503 + k * 5));
        const d = E();
        const npc = new Npc(scene, spec, Vector3.Lerp(route[0], route[1], d));
        npc.walkSpeed = 0.75 + E() * 0.15;
        npc.rank = 0;
        this.walkers.push({ ...this.base(npc, spec), route, d, dir: E() > 0.5 ? 1 : -1 });
      });
    }
    this.standers(scene, level, dress, i);
    // the benches' places (not Dadi's: hers in the mission), those the townsfolk sitting about already have taken
    for (const b of BENCHES) {
      if (Math.hypot(b.x - DADI_BENCH.x, b.z - DADI_BENCH.z) < 1) continue;
      const yaw = b.rotY + Math.PI;
      for (const o of [-0.6, 0.6]) {
        const pos = new Vector3(b.x - Math.sin(yaw) * 0.06 + Math.cos(yaw) * o, b.y, b.z - Math.cos(yaw) * 0.06 - Math.sin(yaw) * o);
        const by = this.walkers.find((w) => w.seated && w.rest === "bench" && dist2D(w.npc.position, pos) < 0.35) ?? null;
        this.places.push({ pos, yaw, floor: b.y, by });
      }
    }
  }

  /**
   * The crowd that stays put: customers round the chai stall, people waiting at the S.T. bus
   * stand (some get on when the bus comes, others get off), neighbours stopped to talk on the
   * plaza and in the park and garden, and a family having a picnic up on Ratna Tekri.
   */
  private standers(scene: Scene, level: QualityLevel, dress: (s: PersonSpec) => PersonSpec, n0: number) {
    const G = rng(1857);
    let n = n0;
    const more = level !== "low";
    const most = level === "high";
    const towns = () => dress(randomTownsperson(G, n++));
    const put = (spec: PersonSpec, at: Vector3, yaw: number, rest: "none" | "bench" | "sit") => {
      const npc = new Npc(scene, spec, at, yaw);
      npc.rank = 1;
      // (on a bench: its seat at its own height over the floor they are put on, the legs reaching it)
      if (rest === "bench") npc.model.seat = benchSeat(npc.model, at.y, at.y);
      if (rest !== "none") npc.model.setPose(rest);
      const w: Walker = { ...this.base(npc, spec), seated: true, rest, route: [at, at], d: 0, dir: 1 };
      this.walkers.push(w);
      return w;
    };
    const face = (from: Vector3, to: Vector3) => Math.atan2(to.x - from.x, to.z - from.z);
    /** A ring of people facing the middle, talking in turn. */
    const huddle = (cx: number, cz: number, count: number, y = 0.06) => {
      const c = new Vector3(cx, y, cz);
      const members: Walker[] = [];
      const a0 = G() * Math.PI * 2;
      for (let i = 0; i < count; i++) {
        const a = a0 + (i / count) * Math.PI * 2 + (G() - 0.5) * 0.4;
        const r = count === 2 ? 0.55 : 0.72;
        const at = new Vector3(cx + Math.sin(a) * r, y, cz + Math.cos(a) * r);
        members.push(put(towns(), at, face(at, c), "none"));
      }
      this.groups.push({ members, centre: c, t: 2 + G() * 6, lines: [], next: 0 });
      return members;
    };

    // ---- chai stall: two on the bench with their glasses, a few standing about the counter's end
    {
      const ch = POI.chai;
      const benchZ = ch.z + 4.8; // (north of the stall, out of the bazaar's lanes: District)
      // (on the footpath it stands on, 6 cm back from its middle toward the backrest, as Arjun sits: they were put on
      // the ground under the footpath, 6 cm forward, their feet 10 cm into it)
      const sit = [put(towns(), new Vector3(-7.0 - 0.45, 0.1, benchZ + 0.06), Math.PI, "bench")];
      if (more) sit.push(put(towns(), new Vector3(-7.0 + 0.45, 0.1, benchZ + 0.06), Math.PI, "bench"));
      // standing at the counter's wall end with their glasses, clear of Ramesh's way to his flap and the lanes
      // (bazaar.ts: the counter line u 2.5, the lanes from u 3.4 out)
      const spots: [number, number][] = [[-8.55, ch.z - 2.6], [-8.45, ch.z - 1.6]];
      if (more) spots.push([-8.5, ch.z - 3.45]);
      if (most) spots.push([-8.55, ch.z - 0.7]);
      const standing = spots.map(([x, z]) => {
        const at = new Vector3(x, 0.1, z);
        return put(towns(), at, face(at, new Vector3(-7.4, 0, ch.z - 1.9)), "none");
      });
      const all = [...sit, ...standing];
      this.groups.push({ members: all, centre: new Vector3(-7.9, 0, ch.z - 1.9), t: 3, lines: [], next: 0 });
    }

    // ---- the S.T. bus stand: sitting on the benches, standing at the kerb looking for the bus
    {
      const back = -(OUTER + WALK_W) - 3.8;
      const benches = [BUS_STAND.shelterX0 + 2.2, BUS_STAND.shelterX0 + 5.2, (BUS_STAND.shelterX0 + BUS_STAND.shelterX1) / 2 + 4.2, (BUS_STAND.shelterX0 + BUS_STAND.shelterX1) / 2 + 7.2];
      const seats: [number, number][] = [[benches[0], -0.45], [benches[2], 0.45]];
      if (more) seats.push([benches[1], 0.4], [benches[3], -0.4]);
      if (most) seats.push([benches[0], 0.45]);
      for (const [bx, o] of seats) put(towns(), new Vector3(bx + o, BUS_PLATFORM_Y, back + 0.75 - 0.06), 0, "bench");
      const waits: [number, number][] = [[27.6, -55.5], [30.4, -56.3], [33.6, -55.7]];
      if (more) waits.push([25.2, -56.6], [36.2, -56.0]);
      if (most) waits.push([31.4, -55.2]);
      for (const [x, z] of waits) {
        const at = new Vector3(x, 0.1, z);
        // looking east, up the road the bus comes along
        const yaw = Math.PI / 2 + (G() - 0.5) * 0.9;
        const w = put(towns(), at, yaw, "none");
        w.stand = { home: at.clone(), yaw, state: "wait" };
      }
    }

    // ---- neighbours stopped to talk: on the plaza, by the temple gate, in the park, in the north garden
    huddle(8, -41.2, more ? 3 : 2);
    if (more) {
      huddle(-9.4, -19.5, 3);
      huddle(-29.2, -6.5, 2, 0.04);
      huddle(-13.5, 38.3, 2, 0.08);
    }

    // ---- a family's picnic on the top of Ratna Tekri, on their durrie, looking out over the town
    if (more) {
      const a = (-48 * Math.PI) / 180;
      const cx = HILL.x + Math.cos(a) * 4.2;
      const cz = HILL.z + Math.sin(a) * 4.2;
      const out = Math.atan2(Math.cos(a), Math.sin(a));
      const spots: [number, number, PersonSpec][] = [
        [-0.65, 0.1, towns()],
        [0.0, -0.35, towns()],
        [0.65, 0.15, schoolKid(G, n++)],
      ];
      if (most) spots.push([0.2, 0.55, towns()]);
      const fam: Walker[] = [];
      for (const [u, v, spec] of spots) {
        // u across the durrie, v back from its front edge
        const at = new Vector3(cx + Math.cos(out) * u - Math.sin(out) * v, HILL.h + 0.03, cz - Math.sin(out) * u - Math.cos(out) * v);
        fam.push(put(spec, at, out + (G() - 0.5) * 0.6, "sit"));
      }
      this.groups.push({ members: fam, centre: new Vector3(cx, HILL.h, cz), t: 4, lines: [], next: 0 });
    }
    return n;
  }

  /** Groups talk among themselves: a short exchange in turn, then a quiet spell. */
  private groupTalk(dt: number, player: Vector3) {
    for (const g of this.groups) {
      g.t -= dt;
      if (g.t > 0) continue;
      const near = dist2D(g.centre, player) < 26;
      const free = g.members.filter((m) => m !== this.talking && m.npc.fallenTimer <= 0);
      if (!near || free.length < 2) {
        g.t = 3;
        continue;
      }
      if (g.next >= g.lines.length) {
        g.lines = CHATS[Math.floor(Math.random() * CHATS.length)];
        g.next = 0;
      }
      const who = free[g.next % free.length];
      who.npc.say(g.lines[g.next], 2.4);
      if (who.rest === "none") {
        who.npc.model.setPose("talk");
        who.gestureT = 2.2;
      }
      g.next++;
      g.t = g.next >= g.lines.length ? 14 + Math.random() * 16 : 2.4;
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
      benchCd: 10 + Math.random() * 50,
    };
  }

  /** Who is near enough to talk to (not mid-conversation, not knocked down). */
  nearest(p: Vector3, max = 2): Walker | null {
    let best: Walker | null = null;
    let bd = max;
    for (const w of this.walkers) {
      if (w.chat || w.npc.fallenTimer > 0 || !w.npc.model.root.isEnabled() || w.stand?.state === "ride") continue;
      // (on the way to a bench or getting up off it: not stopped mid-way; sat on it, they talk)
      if (w.bench && w.bench.state !== "sitting") continue;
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

  /** Those on their feet in the town (not the ones Boarding has on a bus). */
  onFoot() {
    return this.walkers.filter((w) => w.stand?.state !== "ride").map((w) => w.npc);
  }

  /**
   * mood: "greet" (high SH: people greet Arjun), "avoid" (low SH: people step away), "normal".
   */
  update(dt: number, player: Vector3, mood: "greet" | "avoid" | "normal") {
    this.startChats(dt);
    this.groupTalk(dt, player);
    this.sense.begin(dt, player);
    const cull = this.low ? 55 : 80;
    // where the camera looks: people behind it are posed only now and then
    const cam = this.scene.activeCamera;
    const cp = cam?.globalPosition;
    const fw = cam?.getDirection(Vector3.Forward());
    for (const w of this.walkers) {
      const npc = w.npc;
      if (w.stand?.state === "ride") continue; // getting on, riding or getting off: Boarding moves them
      // far away (and lost in the haze anyway): not drawn, and not posed
      const vis = Math.abs(npc.position.x - player.x) < cull && Math.abs(npc.position.z - player.z) < cull && dist2D(npc.position, player) < cull;
      if (npc.model.root.isEnabled() !== vis) npc.model.root.setEnabled(vis);
      npc.animate = vis;
      if (vis) {
        // people further off are re-posed less often: nobody sees a step skipped at 30 m
        const d2 = (npc.position.x - player.x) ** 2 + (npc.position.z - player.z) ** 2;
        npc.animEvery = d2 < 22 * 22 ? 1 : d2 < 45 * 45 ? 2 : 4;
        // sitting or waiting about: only breathing and glances, every other frame is plenty
        if ((w.seated || w.stand?.state === "wait") && this.talking !== w && !w.gestureT) npc.animEvery = Math.max(2, npc.animEvery);
        if (cp && fw) {
          const vx = npc.position.x - cp.x, vz = npc.position.z - cp.z;
          const len = Math.hypot(vx, vz);
          // outside a cone wider than the view (and not right beside the camera)
          if (len > 4 && (vx * fw.x + vz * fw.z) / (len * Math.hypot(fw.x, fw.z) || 1) < 0.35) npc.animEvery = 8;
        }
      }
      if (w.bench) {
        this.benchVisit(w, dt, vis);
        npc.update(dt);
        continue;
      }
      if (w.seated) {
        const rest = w.rest ?? "sit";
        if (w.gestureT !== undefined && w.gestureT > 0) w.gestureT -= dt;
        // (not while leaping clear of a car, or walking back to their place after; nor knocked down by one: the rest
        // pose every frame threw the fall away, and a sitter the car hit never went down)
        else if (this.talking !== w && npc.model.pose !== rest && !npc.leaping && !npc.target && npc.fallenTimer <= 0) npc.model.setPose(rest);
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

      if (this.sense.update(w, dt, player, dp < 30)) {
        npc.update(dt);
        continue;
      }
      // now and then a free bench just ahead: sit down on it a while
      if ((w.benchCd -= dt) <= 0 && this.takeBench(w, player, vis && dp < 35)) {
        npc.update(dt);
        continue;
      }

      let target: Vector3;
      // the point being walked to runs ahead only while the walker keeps up with it
      const keepUp = npc.pauseT > 0 ? 0 : 1;
      if (w.route instanceof LoopSampler) {
        if (dist2D(npc.position, w.route.sample(w.d).pos) < 1.6) w.d += w.dir * npc.walkSpeed * dt * keepUp;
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
    this.sense.end();
  }

  /**
   * A passer-by on the footpath thinks of sitting down a while: a free place on a bench a few steps ahead of them, on
   * their own level (the bus stand's platform, the footpath by the chai stall), with Arjun not on it; often they walk
   * on. Seen (`seen`: close to Arjun and drawn) or not at all: nobody sits down out of sight. True if they go to it.
   */
  private takeBench(w: Walker, player: Vector3, seen: boolean): boolean {
    w.benchCd = 6 + Math.random() * 10;
    const npc = w.npc;
    if (!seen || w.chat || w.stand || npc.model.pose !== "none" || npc.fallenTimer > 0 || npc.leaping || !npc.model.skin) return false;
    if (w.role === "kid" || w.role === "business" || w.role === "labourer") return false;
    if (this.walkers.filter((o) => o.bench).length >= this.visitCap) return false;
    const p = npc.position;
    const ahead = npc.target ? npc.target.subtract(p) : null;
    if (ahead) {
      ahead.y = 0;
      ahead.normalize();
    }
    const aim = this.playerAim();
    let best: BenchPlace | null = null, bd = 5.5;
    for (const at of this.places) {
      if (at.by || Math.abs(at.floor - p.y) > 0.15 || dist2D(at.pos, player) < 0.8 || (aim && dist2D(at.pos, aim) < 0.8)) continue;
      const d = dist2D(at.pos, p);
      if (d >= bd) continue;
      // (from in front of it, the way one sits facing, never round its ends: shrubs and posts stand beside them)
      if ((p.x - at.pos.x) * Math.sin(at.yaw) + (p.z - at.pos.z) * Math.cos(at.yaw) < 0.8) continue;
      // (one they are coming up to, not one behind them)
      if (ahead && (at.pos.x - p.x) * ahead.x + (at.pos.z - p.z) * ahead.z < -0.5) continue;
      // (nobody else standing on it: a walker passing, Arjun's own place)
      if (Npc.all.some((n) => n !== npc && n.model.root.isEnabled() && dist2D(n.position, at.pos) < 0.45)) continue;
      best = at;
      bd = d;
    }
    if (!best || Math.random() > 0.4) return false;
    const at = best;
    at.by = w;
    w.bench = { at, state: "going", t: 0 };
    // up to the bench from straight in front of their place (off to one side of it: by a step in front of it), then
    // round and down onto it
    const fwd = new Vector3(Math.sin(at.yaw), 0, Math.cos(at.yaw));
    const side = new Vector3(fwd.z, 0, -fwd.x);
    const u = Vector3.Dot(p.subtract(at.pos), side);
    const via = Math.abs(u) > 0.6 ? [at.pos.add(fwd.scale(1.15))] : [];
    npc.model.seat = benchSeat(npc.model, at.floor, at.floor);
    void npc.sitOnBench(at.pos, at.yaw, via, false, () => {
      if (w.bench?.at !== at) return;
      w.bench.state = "sitting";
      w.bench.t = 18 + Math.random() * 40;
    });
    return true;
  }

  /** On the way to a bench, sitting on it, or getting up off it (takeBench); then back on their way. */
  private benchVisit(w: Walker, dt: number, vis: boolean) {
    const v = w.bench!;
    const npc = w.npc;
    if (npc.fallenTimer > 0) return; // (knocked down on the way, or off the bench: the Npc's own; then on as it was)
    v.t += v.state === "going" ? dt : 0;
    if (v.state === "going") {
      // (out of sight, held up somewhere a long while, or the walk to it cut short (knocked down and up again, an
      // argument with Arjun): not going after all)
      const lost = !npc.onTheWay && npc.model.pose === "none" && !npc.model.settling && !npc.leaping;
      if (!vis || v.t > 40 || lost) this.endVisit(w, true);
      return;
    }
    if (v.state === "sitting") {
      if (this.talking === w) return; // (Arjun is talking to them: they stay)
      v.t -= dt;
      if (v.t > 0) return;
      if (!vis || !npc.model.skin) return this.endVisit(w, true);
      v.state = "rising";
      void npc.upFromBench(() => this.endVisit(w, false));
    }
  }

  /** Done with the bench: the place is free, and they go on along their way (cut: at once, nobody looking). */
  private endVisit(w: Walker, cut: boolean) {
    const v = w.bench;
    if (!v) return;
    w.bench = undefined;
    if (v.at.by === w) v.at.by = null;
    w.benchCd = 90 + Math.random() * 120;
    const npc = w.npc;
    this.rejoin(w);
    if (cut) {
      npc.cancelSit();
      if (npc.model.pose === "bench") {
        // (up off the seat at once, onto the spot in front of it)
        const r = npc.model.benchReach();
        npc.place(v.at.pos.add(new Vector3(Math.sin(v.at.yaw) * r, 0, Math.cos(v.at.yaw) * r)));
        npc.model.setPose("none", true);
      }
    }
    npc.model.seat = null;
  }

  /** Back on their way from where they are: on from their route's point nearest them, a step along it (they went
   *  back to the point they left it at first, a few steps the wrong way). */
  private rejoin(w: Walker) {
    const p = w.npc.position;
    if (w.route instanceof LoopSampler) {
      let best = w.d, bd = Infinity;
      for (let s = -8; s <= 8; s += 0.5) {
        const d = dist2D(w.route.sample(w.d + s).pos, p);
        if (d < bd) {
          bd = d;
          best = w.d + s;
        }
      }
      w.d = best + w.dir * 1.2;
    } else {
      const [a, b] = w.route;
      const ab = b.subtract(a);
      const len = ab.length() || 1;
      w.d = Math.min(1, Math.max(0, Vector3.Dot(p.subtract(a), ab) / (len * len) + (w.dir * 1.2) / len));
    }
  }

  /** Whether a place on a bench near `p` is spoken for: someone sitting on it, or on their way to. */
  benchTaken(p: Vector3) {
    return this.places.some((a) => a.by && dist2D(a.pos, p) < 0.45);
  }

  /** Now and then two passers-by who know each other stop for a word. */
  private startChats(dt: number) {
    for (const w of this.walkers) if (!w.chat && w.chatCd > 0) w.chatCd -= dt;
    for (let i = 0; i < this.walkers.length; i++) {
      const a = this.walkers[i];
      if (a.chat || a.chatCd > 0 || a.npc.fallenTimer > 0 || a.npc.model.pose !== "none" || a.seated || a.bench || a === this.talking || this.sense.busy(a)) continue;
      if (a.role !== "towns" && a.role !== "elder") continue;
      for (let k = i + 1; k < this.walkers.length; k++) {
        const b = this.walkers[k];
        if (b.chat || b.chatCd > 0 || b.npc.fallenTimer > 0 || b.npc.model.pose !== "none" || b.seated || b.bench || b === this.talking || this.sense.busy(b)) continue;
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

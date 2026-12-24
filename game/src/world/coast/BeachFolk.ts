/**
 * The people on Ratnapur Chowpatty, and the gulls:
 * - fishermen sitting on the sand by the drying nets, mending them (heads down, hands at the mesh);
 * - the bhel-chana-wala at his cart, calling out now and then;
 * - children running down after each wave as it drains and racing back up the sand as the next comes in;
 * - a family strolling along the damp sand, up the beach and back (under the jetty, round its piles);
 * - an old man throwing grain to the gulls, who wheel over him, drop to the sand to peck and lift off again when
 *   Arjun walks into them.
 * They are the town's own Npcs (the same bodies and animation), made the first time Arjun comes towards the beach,
 * and only moved while he is near it; the children, the family, the menders and the old man go home after dark, the
 * vendor stays with his lamp lit. Phones get fewer of them and fewer gulls.
 */
import { Matrix, Mesh, Quaternion, Scene, StandardMaterial, Color3, Vector3 } from "@babylonjs/core";
import { rng } from "../../core/helpers";
import { schoolKid } from "../../npc/Folk";
import { Npc } from "../../npc/Npc";
import { type PersonSpec, skinTone } from "../../npc/PersonModel";
import { Geo } from "./boatModels";
import { CART, FEEDER, NETS, beachY } from "./Shore";
import { WAVE_PERIOD, shoreX } from "./shoreline";

type Role = "mender" | "vendor" | "kid" | "walker" | "feeder";

interface Folk {
  role: Role;
  npc: Npc;
  home: Vector3;
  t: number;
  i: number;
}

const VENDOR_CALLS = ["Bhel puri! Garam chana!", "Sing chana, sing chana!", "Aao, bhel khao!"];
const KID_CALLS = ["Aaya, aaya! Bhaago!", "Pakdo mujhe!", "Paani aa raha hai!"];

const fisherman = (R: () => number, i: number): PersonSpec => ({
  name: `Machhimar${i}`,
  glb: "labourer",
  skin: skinTone(0.65 + R() * 0.3, R() - 0.5),
  top: ["#c0392b", "#2c7fb8", "#e9c46a", "#f4f1ea"][i % 4],
  lower: ["#3f6b5a", "#6b3f5a", "#8a7550"][i % 3],
  lowerStyle: "dhoti",
  hair: "short",
  hairColour: i % 2 ? "#7a746c" : "#1c1612",
  beard: "#2a231d",
  beardStyle: "stubble",
  height: 1.62 + R() * 0.08,
  build: 0.85,
  extras: ["gamcha"],
  accent: "#a04000",
});

export class BeachFolk {
  private folk: Folk[] = [];
  private built = false;
  private gulls: Gulls;
  private callT = 6;

  constructor(private scene: Scene, private low: boolean, private piles: { x: number; z: number }[]) {
    this.gulls = new Gulls(scene, low ? 5 : 10);
  }

  npcs(): Npc[] {
    return this.folk.map((f) => f.npc);
  }

  private build() {
    this.built = true;
    const s = this.scene;
    const R = rng(5531);
    const add = (role: Role, spec: PersonSpec, at: Vector3, yaw: number, speed = 1.2) => {
      const npc = new Npc(s, spec, at.clone(), yaw);
      npc.walkSpeed = speed;
      npc.rank = 0;
      this.folk.push({ role, npc, home: at.clone(), t: R() * 5, i: this.folk.length });
      return npc;
    };
    // the menders, sitting east of the nets, facing them
    for (let i = 0; i < (this.low ? 1 : 2); i++) {
      const z = NETS.z - 3 + i * 4.6;
      const x = NETS.x + 1.3;
      const n = add("mender", fisherman(R, i), new Vector3(x, beachY(x, z), z), -Math.PI / 2);
      n.model.setPose("sit", true);
    }
    // the bhel-chana-wala behind his cart
    const vend: PersonSpec = {
      name: "Bhelwala", glb: "shop_halfshirt", skin: skinTone(0.5, 0.1), top: "#f4f1ea", lower: "#5d5547", lowerStyle: "pants",
      hair: "short", hairColour: "#1c1612", beard: "#1c1612", beardStyle: "moustache", height: 1.66, belly: 0.25, extras: ["tilak"], accent: "#7b241c",
    };
    add("vendor", vend, new Vector3(CART.x + 1.0, beachY(CART.x + 1, CART.z), CART.z - 0.2), -Math.PI / 2);
    // two children at the water's edge
    for (let i = 0; i < 2; i++) {
      const spec = { ...schoolKid(R, 40 + i), name: `BeachKid${i}`, extras: [] as PersonSpec["extras"] };
      const z = -6 + i * 3.2;
      add("kid", spec, new Vector3(shoreX(z) - 9, 0, z), Math.PI / 2, 2.6);
    }
    // a family strolling (father, mother, child): on phones only the couple
    const dad: PersonSpec = {
      name: "BeachDad", glb: "young_man", skin: skinTone(0.45, 0), top: "#5dade2", lower: "#2e4053", lowerStyle: "pants", hair: "short", hairColour: "#141210",
      beard: "#141210", beardStyle: "stubble", height: 1.72, accent: "#1a5276",
    };
    const mum: PersonSpec = {
      name: "BeachMum", glb: "lady_salwar1", skin: skinTone(0.4, 0.2), top: "#c0392b", lower: "#f5cba7", lowerStyle: "pants", hair: "long", hairColour: "#141210",
      female: true, height: 1.56, topLength: 0.5, extras: ["bindi"], accent: "#f4d03f",
    };
    const walkers: PersonSpec[] = this.low ? [dad, mum] : [dad, mum, { ...schoolKid(R, 50), name: "BeachChild", extras: [] }];
    walkers.forEach((sp, i) => {
      const z = -40 - i * 1.4;
      add("walker", sp, new Vector3(shoreX(z) - 5.5 - (i % 2) * 0.9, 0, z), 0, 1.05);
    });
    // the old man and his gulls
    const old: PersonSpec = {
      name: "BirdDada", glb: "poor_elder", skin: skinTone(0.7, 0), top: "#ece6d6", lower: "#ddd5c0", lowerStyle: "dhoti", hair: "short", hairColour: "#c9c5bd",
      beard: "#d6d2ca", beardStyle: "full", height: 1.6, stoop: 0.1, build: 0.84, extras: ["gamcha", "tilak"], accent: "#7b5e3b",
    };
    add("feeder", old, new Vector3(FEEDER.x, beachY(FEEDER.x, FEEDER.z), FEEDER.z), Math.PI / 2, 0.8);
    // the piles under the jetty: people walk round them
    for (const p of this.piles) Npc.obstacles.push({ p: new Vector3(p.x, 0, p.z), r: 0.35 });
  }

  /** dark 0..1, wavePhase 0..1 (the run-up's cycle), player: where Arjun is (to scatter the gulls). */
  update(dt: number, focus: Vector3, dark: number, seaT: number, player: Vector3 | null) {
    const near = focus.x > 55 && Math.abs(focus.z) < 200;
    this.gulls.update(dt, focus, dark, player, this.folk.find((f) => f.role === "feeder"));
    if (!near) {
      for (const f of this.folk) f.npc.model.root.setEnabled(false);
      return;
    }
    if (!this.built) this.build();
    const night = dark > 0.7;
    this.callT -= dt;
    for (const f of this.folk) {
      const npc = f.npc;
      const m = npc.model;
      const away = night && f.role !== "vendor";
      m.root.setEnabled(!away);
      if (away) continue;
      f.t += dt;
      const d2 = (npc.position.x - focus.x) ** 2 + (npc.position.z - focus.z) ** 2;
      npc.animEvery = d2 < 22 * 22 ? 1 : d2 < 45 * 45 ? 2 : 4;
      switch (f.role) {
        case "mender": {
          if (m.pose !== "sit") m.setPose("sit");
          // working the mesh in the lap: needle hand going in and out, head down
          const w = Math.sin(f.t * 2.2 + f.i);
          m.tune = { hd: 0.45, sRx: -0.75 + 0.12 * w, eR: -1.5 + 0.25 * w, sLx: -0.6, eL: -1.4 + 0.08 * Math.sin(f.t * 1.3) };
          break;
        }
        case "vendor": {
          if (this.callT <= 0 && d2 < 30 * 30) {
            this.callT = 9 + Math.random() * 8;
            npc.say(VENDOR_CALLS[Math.floor(Math.random() * VENDOR_CALLS.length)], 3);
            m.setPose("call");
            setTimeout(() => m.pose === "call" && m.setPose("none"), 1800);
          }
          break;
        }
        case "kid": {
          // down after the water as it drains, back up the sand as the next wave runs in
          const surge = Math.sin((seaT * Math.PI * 2) / WAVE_PERIOD);
          const z = f.home.z + Math.sin(f.t * 0.07 + f.i * 2) * 6;
          const sx = shoreX(z);
          const draining = Math.cos((seaT * Math.PI * 2) / WAVE_PERIOD) < 0;
          const tx = draining ? sx - 1.2 - surge * 0.8 : sx - 8.5 - f.i;
          if (!npc.target || Math.abs(npc.target.x - tx) > 1.5) npc.walkTo(new Vector3(tx, 0, z + f.i * 1.5));
          if (!draining && f.i === 0 && Math.random() < dt * 0.08 && d2 < 25 * 25) npc.say(KID_CALLS[Math.floor(Math.random() * KID_CALLS.length)], 2);
          break;
        }
        case "walker": {
          // up and down the beach on the damp sand, the family keeping together
          if (!npc.target) {
            const leg = Math.floor(f.t / 150) % 2;
            const z = leg ? -70 + f.i * 1.2 : 95 - f.i * 1.2;
            npc.walkTo(new Vector3(shoreX(z) - 5.5 - (f.i % 2) * 0.9, 0, z));
          }
          break;
        }
        case "feeder": {
          // a handful of grain thrown every few seconds
          const k = f.t % 6;
          const want = k < 1.6 ? "give" : "none";
          if (m.pose !== want) m.setPose(want);
          if (k < dt) this.gulls.feed();
          break;
        }
      }
      npc.update(dt);
    }
  }
}

// ------------------------------------------------------------------ gulls

interface Gull {
  ang: number;
  r: number;
  h: number;
  spin: number;
  mode: "fly" | "land" | "up";
  t: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  flap: number;
}

/** Gulls wheeling over the old man, landing to peck at the grain, flapping off when someone walks into them. */
class Gulls {
  private g: Gull[] = [];
  private body: Mesh;
  private wing: Mesh;
  private bodyBuf: Float32Array;
  private wingBuf: Float32Array;
  private q = new Quaternion();
  private m = new Matrix();
  private m2 = new Matrix();
  private mS = new Matrix();
  private mR = new Matrix();
  private mT = new Matrix();
  private v = new Vector3();
  private s = new Vector3(1, 1, 1);
  private fed = 0;

  constructor(scene: Scene, n: number) {
    const R = rng(8821);
    for (let i = 0; i < n; i++) {
      this.g.push({ ang: R() * 6.3, r: 3 + R() * 5, h: 4 + R() * 5, spin: (R() < 0.5 ? 1 : -1) * (0.4 + R() * 0.3), mode: "fly", t: R() * 10, x: FEEDER.x, y: 5, z: FEEDER.z, yaw: 0, flap: R() * 6 });
    }
    const white: [number, number, number] = [0.95, 0.95, 0.93];
    const grey: [number, number, number] = [0.62, 0.65, 0.68];
    const b = new Geo();
    b.ball(0, 0, 0, 0.13, white, 6, 0.75);
    b.ball(0, 0.06, 0.15, 0.07, white, 6);
    b.box(0, 0.06, 0.25, 0.025, 0.025, 0.07, [0.95, 0.75, 0.15]);
    b.box(0, 0.01, -0.18, 0.1, 0.03, 0.12, grey);
    b.box(0, -0.12, 0.02, 0.02, 0.1, 0.02, [0.9, 0.6, 0.3]);
    const w = new Geo();
    w.sheet([[0, 0, 0.08], [0.42, 0.02, -0.02], [0.5, 0.02, -0.08], [0, 0, -0.08]], grey);
    w.sheet([[0.42, 0.02, -0.02], [0.58, 0.02, -0.07], [0.5, 0.02, -0.08]], [0.1, 0.1, 0.1]);
    const mat = new StandardMaterial("gullMat", scene);
    mat.diffuseColor = Color3.White();
    mat.specularColor = Color3.Black();
    mat.backFaceCulling = false;
    mat.twoSidedLighting = true;
    this.body = b.mesh("gullBody", scene);
    this.wing = w.mesh("gullWing", scene);
    this.bodyBuf = new Float32Array(n * 16);
    this.wingBuf = new Float32Array(n * 32);
    for (const [mesh, buf] of [[this.body, this.bodyBuf], [this.wing, this.wingBuf]] as const) {
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      mesh.doNotSyncBoundingInfo = true;
      mesh.thinInstanceSetBuffer("matrix", buf, 16, false);
    }
  }

  /** Grain on the sand: a few of the gulls come down for it. */
  feed() {
    this.fed = 4;
    let k = 0;
    for (const g of this.g) if (g.mode === "fly" && k < 4 && Math.random() < 0.6) {
      g.mode = "land";
      g.t = 0;
      k++;
    }
  }

  update(dt: number, focus: Vector3, dark: number, player: Vector3 | null, feeder: Folk | undefined) {
    const show = dark < 0.6 && Math.hypot(focus.x - FEEDER.x, focus.z - FEEDER.z) < 180;
    this.body.setEnabled(show);
    this.wing.setEnabled(show);
    if (!show) return;
    this.fed -= dt;
    const fx = feeder ? feeder.npc.position.x + 1.6 : FEEDER.x + 1.6;
    const fz = feeder ? feeder.npc.position.z : FEEDER.z;
    this.g.forEach((g, i) => {
      g.t += dt;
      let tx: number, ty: number, tz: number;
      if (g.mode === "fly") {
        g.ang += g.spin * dt;
        tx = fx + Math.cos(g.ang) * g.r;
        tz = fz + Math.sin(g.ang) * g.r;
        ty = beachY(tx, tz) + g.h + Math.sin(g.t * 0.6) * 0.8;
      } else if (g.mode === "land") {
        // a spot on the grain, then pecking
        tx = fx + Math.cos(i * 2.4) * (0.6 + (i % 3) * 0.5);
        tz = fz + Math.sin(i * 2.4) * (0.6 + (i % 3) * 0.5);
        ty = beachY(tx, tz) + 0.12;
        if (g.t > 12 + (i % 4) * 3) g.mode = "up";
      } else {
        tx = g.x + Math.cos(g.ang) * 4;
        tz = g.z + Math.sin(g.ang) * 4;
        ty = g.y + 3;
        if (g.t > 1.5) {
          g.mode = "fly";
          g.t = 0;
        }
      }
      // someone walking into them: up they go
      if (g.mode === "land" && player && Math.hypot(player.x - g.x, player.z - g.z) < 2.4) {
        g.mode = "up";
        g.t = 0;
        g.ang = Math.atan2(g.z - player.z, g.x - player.x);
      }
      const k = Math.min(1, dt * (g.mode === "land" ? 1.6 : 1.1));
      const dx = tx - g.x, dz = tz - g.z;
      g.x += dx * k;
      g.y += (ty - g.y) * k;
      g.z += dz * k;
      const onSand = g.mode === "land" && g.y < beachY(g.x, g.z) + 0.25;
      if (Math.hypot(dx, dz) > 0.05) g.yaw = Math.atan2(dx, dz);
      const peck = onSand ? Math.max(0, Math.sin(g.t * 5 + i)) * 0.5 : 0;
      Quaternion.RotationYawPitchRollToRef(g.yaw, peck + (onSand ? 0 : -0.1), onSand ? 0 : Math.sin(g.ang) * 0.25 * Math.sign(g.spin), this.q);
      this.v.set(g.x, g.y, g.z);
      Matrix.ComposeToRef(this.s, this.q, this.v, this.m);
      this.m.copyToArray(this.bodyBuf, i * 16);
      // wings: beating in flight, gliding now and then, folded on the sand
      g.flap += dt * (g.mode === "up" ? 14 : 9);
      const glide = Math.sin(g.t * 0.4 + i) > 0.3 && g.mode === "fly";
      const a = onSand ? 1.35 : glide ? 0.08 : Math.sin(g.flap) * 0.75;
      const foldS = onSand ? 0.55 : 1;
      for (const side of [1, -1]) {
        // (mirrored for the left wing) folded shorter on the sand, raised or lowered about the body's axis
        Matrix.ScalingToRef(side * foldS, 1, 1, this.mS);
        Matrix.RotationZToRef(side * a, this.mR);
        this.mS.multiplyToRef(this.mR, this.m2);
        Matrix.TranslationToRef(side * 0.06, 0.04, 0, this.mT);
        this.m2.multiplyToRef(this.mT, this.m2);
        this.m2.multiplyToRef(this.m, this.m2);
        this.m2.copyToArray(this.wingBuf, (i * 2 + (side > 0 ? 0 : 1)) * 16);
      }
    });
    this.body.thinInstanceBufferUpdated("matrix");
    this.wing.thinInstanceBufferUpdated("matrix");
  }
}

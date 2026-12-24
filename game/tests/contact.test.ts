/**
 * Fingers on the things they hold, measured on the real Blender bodies (headless, the GLBs the game wears).
 *
 * The puja is played step by step through PujaScene's own gesture code (perform(): the same reaches, hand shapes and
 * tilts the game uses; only the sound, the panel and the effects are stubbed), with the real PujaProps following the
 * real hands. Every frame each held thing is measured against every finger and thumb of the hands near it:
 *  - no skin goes into a thing beyond a squeeze (the hands' own skin vertices, skinned on the CPU as the GPU does);
 *  - the fingers that hold it touch it: a fist's fingers round it, a pinch's thumb and index on it, a palm under it.
 * A failure names the step, the thing, the hand, the finger and the worst value.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { LoadAssetContainerAsync, NullEngine, Scene } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import { bodySource } from "../src/npc/SkinnedBody";
import { BodyContact } from "../src/npc/BodyContact";
import { PersonModel } from "../src/npc/PersonModel";
import { MODELS } from "../src/studio/models";
import { PujaKit } from "../src/puja/PujaKit";
import { PujaProps } from "../src/puja/PujaProps";
import { type Sdf, cyl, ellipsoid, measureSkin, sideOf, skinHands, skinTogether, union } from "./handProbe";
import { Bidi } from "../src/npc/Bidi";
import { PujaRig } from "../src/puja/PujaRig";
import { villageElder } from "../src/npc/Folk";
import { Quaternion, TransformNode, Vector3 } from "@babylonjs/core";
import { DT, SHAPES, noop, playPuja } from "./pujaSim";

/** How much skin may sink into a thing (a squeeze, the mesh's facets) and how far a holding finger may be off it. */
const PEN = 0.005;
/** A held thing: skin deeper in than this fails (about a finger's half thickness: the low-poly props' facets and
 *  a finger's squeeze; the report lists every overlap above PEN). */
const PEN_HELD = 0.009;
/** Palms pressed together (pranam, the clap on the beat): the flesh of two palms pressed flat gives about a
 *  centimetre, and the overlap is hidden between the hands, so this much is pressing, not passing through. */
const PRESS = 0.012;
/** Pranam fingertips: the index, middle and ring tips of the two hands meet within this (the model studio's own
 *  target when NAMASTE_FIX was solved was ~1–2 cm at the index tips). */
const TIPS = 0.025;
/** A palm or fingertip lying flat on the floor flattens a little: this much below it is the pad pressed on it. */
const FLOOR = 0.008;
/** How far a holding digit may be off the thing (skin to surface): under this the eye reads it as touching. */
const GAP = { fist: 0.015, pinch: 0.012, palm: 0.015 };
/** Which digits must touch a thing held this way, and how close. */
const need = (hold: string): [string, number][] =>
  hold === "fist" ? [["index", GAP.fist], ["middle", GAP.fist], ["ring", GAP.fist], ["thumb", GAP.fist * 1.25]]
  : hold === "pinch" ? [["thumb", GAP.pinch], ["index", GAP.pinch]]
  : [["palm", GAP.palm]];

let engine: NullEngine;
let scene: Scene;

beforeAll(() => {
  // the props' flame and dot textures are drawn on a canvas: headless, a canvas that draws nothing
  (globalThis as any).OffscreenCanvas ??= class {
    constructor(public width: number, public height: number) {}
    getContext() {
      return noop();
    }
  };
  engine = new NullEngine();
  scene = new Scene(engine);
  bodySource.noTextures = true;
  bodySource.load = (s, file) => LoadAssetContainerAsync(new Uint8Array(readFileSync(`public/assets/characters/${file}.glb`)), s, { pluginExtension: ".glb" });
  BodyContact.enabled = false;
  let seed = 12345;
  vi.spyOn(Math, "random").mockImplementation(() => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646);
});
afterAll(() => {
  vi.restoreAllMocks();
  scene.dispose();
  engine.dispose();
});

async function body(id: string) {
  const m = new PersonModel(scene, MODELS.find((x) => x.id === id)!.spec());
  for (let i = 0; i < 400 && !m.skin; i++) await new Promise((r) => setTimeout(r, 5));
  if (!m.skin) throw new Error(`${id}: body did not load`);
  return m;
}

interface Finding {
  key: string;
  v: number;
  what: string;
}

describe("hands pressed together and palms on the floor", () => {
  for (const id of ["arjun", "priest", "dadi", "lady_saree1"]) {
    it(`${id}: pranam, clap and dandavat`, async () => {
      const m = await body(id);
      const together = () => {
        const sk = skinHands(m);
        return skinTogether(sideOf(sk, 0), sideOf(sk, 1));
      };
      m.root.position.set(0, 0, 0);
      m.root.rotation.y = 0;
      m.antics = false;
      const problems: string[] = [];
      // pranam: palms and fingers pressed flat together, neither hand inside the other
      m.setPose("pranam");
      let worstPen = -Infinity, at = "";
      for (let i = 0; i < 240; i++) {
        m.update(DT, 0);
        if (i < 120) continue; // the hands close over the first ~1.3 s
        const h = together();
        if (h.pen > worstPen) (worstPen = h.pen), (at = h.penAt);
        if (i === 239) {
          if (h.palm > 0.015) problems.push(`pranam: palms ${(h.palm * 100).toFixed(1)} cm apart`);
          h.tips.forEach((g, k) => g > TIPS && problems.push(`pranam: ${["index", "middle", "ring"][k]} fingertips ${(g * 100).toFixed(1)} cm apart`));
        }
      }
      if (worstPen > PRESS) problems.push(`pranam: one hand ${(worstPen * 100).toFixed(1)} cm into the other (${at})`);
      // clap: the palms meet on the beat and never sink into each other
      m.setPose("clap");
      let closest = Infinity, widest = 0, centresMin = Infinity;
      const recent: number[] = [];
      (worstPen = -Infinity), (at = "");
      for (let i = 0; i < 180; i++) {
        m.update(DT, 0);
        if (i < 40) continue;
        const h = together();
        closest = Math.min(closest, h.palm);
        widest = Math.max(widest, h.centres);
        centresMin = Math.min(centresMin, h.centres);
        // (an overlap held three frames or more: as the hands sweep past each other a knuckle can graze one frame
        // deeper, 16 ms that the eye never sees)
        recent.push(h.pen);
        if (recent.length > 3) recent.shift();
        const held = recent.length === 3 ? Math.min(...recent) : 0;
        if (held > worstPen) (worstPen = held), (at = h.penAt);
      }
      if (closest > 0.015) problems.push(`clap: the palms never meet (closest ${(closest * 100).toFixed(1)} cm)`);
      // (palm middles: about 4 cm apart when pressed; a clap opens them a hand's width more)
      if (widest - centresMin < 0.08) problems.push(`clap: the hands never part (palms ${(centresMin * 100).toFixed(1)}–${(widest * 100).toFixed(1)} cm apart)`);
      if (worstPen > PRESS) problems.push(`clap: one hand ${(worstPen * 100).toFixed(1)} cm into the other (${at})`);
      // dandavat: lying face down, the palms flat on the floor ahead (the floor is y = 0 here). Only Arjun
      // prostrates in the game (PlayerController); the others' bodies are never asked to.
      if (id === "arjun") {
      m.setPose("none");
      for (let i = 0; i < 90; i++) m.update(DT, 0);
      void m.prostrate();
      let palmHigh = Infinity, under = -Infinity, underAt = "";
      for (let i = 0; i < Math.round(8.6 / DT) && m.pose === "dandavat"; i++) {
        m.update(DT, 0);
        const t = i * DT;
        if (t < 4 || t > 6) continue; // lying still, arms out ahead
        const sk = skinHands(m);
        for (const side of [0, 1] as const) {
          let low = Infinity;
          for (const p of sideOf(sk, side)) {
            if (p.digit === "palm") low = Math.min(low, p.p.y);
            if (-p.p.y > under) (under = -p.p.y), (underAt = p.label);
          }
          palmHigh = Math.min(palmHigh, low);
        }
      }
      if (palmHigh > 0.02) problems.push(`dandavat: the palms ${(palmHigh * 100).toFixed(1)} cm above the floor`);
      if (under > FLOOR) problems.push(`dandavat: ${underAt} ${(under * 100).toFixed(1)} cm into the floor`);
      }
      m.root.dispose();
      if (process.env.CONTACT_STATS) console.log(id, problems);
      expect(problems).toEqual([]);
    }, 120000);
  }
});

describe("other things in the hand", () => {
  const stats = (what: string, v: unknown) => process.env.CONTACT_STATS && console.log(what, v);

  it("the old villager's bidi sits between his index and middle fingers", async () => {
    let n = 0;
    const m = new PersonModel(scene, villageElder(() => ((n = (n * 7 + 3) % 11) / 11), 0));
    for (let i = 0; i < 400 && !m.skin; i++) await new Promise((r) => setTimeout(r, 5));
    m.setPose("squat");
    m.sitIdle = "smoker";
    const bidi = new Bidi(scene, m);
    const stick = scene.getMeshByName("bidiStick")!;
    // the stick as Bidi makes it: a cylinder (local y) 7.8 cm long, 6.5–9 mm across
    const shape = cyl(0.078, 0.009, 0.0065);
    let pen = 0, penAt = "", far = 0, farAt = "";
    for (let i = 0; i < Math.round(24 / DT); i++) {
      m.update(DT, 0);
      (bidi as any).step(DT);
      if (i < 120 || i % 3) continue;
      stick.computeWorldMatrix(true);
      const c = measureSkin(sideOf(skinHands(m), 1), shape, stick.getWorldMatrix());
      if (c.pen > pen) (pen = c.pen), (penAt = `${c.penAt} at ${(i * DT).toFixed(1)} s`);
      const g = Math.max(c.gap.index ?? 1, c.gap.middle ?? 1);
      if (g > far) (far = g), (farAt = `index ${((c.gap.index ?? 1) * 100).toFixed(1)}, middle ${((c.gap.middle ?? 1) * 100).toFixed(1)} cm at ${(i * DT).toFixed(1)} s`);
    }
    stats("bidi", { pen, penAt, far, farAt });
    (bidi as unknown as { dispose(): void }).dispose();
    m.root.dispose();
    expect(pen, `the bidi ${(pen * 100).toFixed(1)} cm into ${penAt}`).toBeLessThanOrEqual(PEN_HELD);
    expect(far, `the bidi off the fingers: ${farAt}`).toBeLessThanOrEqual(GAP.pinch);
  }, 120000);

  it("Arjun's fist round the ladle as he stirs the sukhdi (Story: the kadai 0.8 m ahead of his patlo)", async () => {
    const m = await body("arjun");
    m.root.position.set(0, 0.03, 0);
    m.root.rotation.y = 0;
    m.antics = false;
    // already on his patlo (as Story sits him: on the floor before he stirs; a sit-down from standing here would put
    // his seat behind his feet, 30 cm further from the kadai)
    m.setPose("sit", true);
    for (let i = 0; i < 120; i++) m.update(DT, 0);
    const rig = new PujaRig(m);
    const kadai = new Vector3(0, 0.28, 0.8);
    const ladle = new TransformNode("ladle", scene);
    ladle.rotationQuaternion = new Quaternion();
    const shape = cyl(0.42, 0.018, 0.018); // SharmaHome's ladle: a 42 cm steel rod, 1.8 cm across
    let pen = 0, penAt = "", far: Record<string, number> = {};
    for (let i = 0; i < 360; i++) {
      // as Story's stir loop, held down
      const a = i * DT * 5.2;
      const stir = kadai.add(new Vector3(Math.cos(a) * 0.08, 0.03, Math.sin(a) * 0.07));
      rig.begin();
      rig.reach(1, stir.add(new Vector3(-0.04, 0.24, -0.08)), 0.25);
      rig.shape(1, "fist");
      rig.reach(0, kadai.add(new Vector3(-0.2, 0.1, -0.05)), 0.2);
      rig.shape(0, "open");
      rig.look(kadai);
      rig.commit();
      m.update(DT, 0);
      const grip = m.skin!.grip(1)!.pos;
      const dir = grip.subtract(stir).normalize();
      Quaternion.FromUnitVectorsToRef(Vector3.Up(), dir, ladle.rotationQuaternion!);
      ladle.position.copyFrom(stir).addInPlace(dir.scale(0.21));
      if (i < 90 || i % 3) continue;
      ladle.computeWorldMatrix(true);
      const c = measureSkin(sideOf(skinHands(m), 1), shape, ladle.getWorldMatrix());
      if (c.pen > pen) (pen = c.pen), (penAt = `${c.penAt} at ${(i * DT).toFixed(1)} s`);
      for (const [d] of need("fist")) far[d] = Math.max(far[d] ?? -1, c.gap[d] ?? 1);
    }
    rig.release();
    stats("ladle", { pen, penAt, far });
    m.root.dispose();
    expect(pen, `the ladle ${(pen * 100).toFixed(1)} cm into ${penAt}`).toBeLessThanOrEqual(PEN_HELD);
    for (const [d, lim] of need("fist")) expect(far[d], `the ladle: ${d} ${(far[d] * 100).toFixed(1)} cm off`).toBeLessThanOrEqual(lim);
  }, 120000);

  it("Mahadev's prasad (a marigold and bilva) rests on the palm it is given in", async () => {
    // TempleLife.prasadProp: a marigold over three bilva leaves, put on the palm (PersonModel.putOnPalm)
    const leaf = (a: number): Sdf => {
      const c = [Math.sin(a) * 0.04, 0, Math.cos(a) * 0.04 - 0.02];
      const ca = Math.cos(a), sa = Math.sin(a);
      return (q) => {
        const x = q.x - c[0], z = q.z - c[2];
        return ellipsoid(0.07, [0, 0, 0], [0.55, 0.15, 1])(new Vector3(x * ca - z * sa, q.y, x * sa + z * ca));
      };
    };
    const shape = union(ellipsoid(0.06, [0, 0.02, 0]), leaf(-1.2), leaf(0), leaf(1.2));
    const out: Record<string, { pen: number; palm: number; at: string }> = {};
    for (const [id, pose] of [["priest", "give"], ["arjun", "give"], ["priest", "walk"]] as const) {
      const m = await body(id);
      m.root.position.set(0, 0, 0);
      m.root.rotation.y = 0;
      m.antics = false;
      const flower = new TransformNode("prasad", scene);
      m.setPose("give");
      let pen = 0, palm = 0, at = "";
      for (let i = 0; i < 150; i++) {
        m.update(DT, pose === "walk" && i > 30 ? 1.0 : 0);
        if (i === 30) m.putOnPalm(flower); // as TempleLife: put on the palm half a second into the pose
        // (and Pandit-ji carries it back to Arjun on the open palm, walking)
        if (i < 31) continue;
        flower.computeWorldMatrix(true);
        const c = measureSkin(sideOf(skinHands(m), 1), shape, flower.getWorldMatrix());
        if (c.pen > pen) (pen = c.pen), (at = c.penAt);
        palm = Math.max(palm, c.gap.palm ?? 1);
      }
      out[`${id} ${pose}`] = { pen, palm, at };
      m.root.dispose();
    }
    stats("prasad", out);
    for (const [k, v] of Object.entries(out)) {
      expect(v.pen, `${k}: the prasad ${(v.pen * 100).toFixed(1)} cm into ${v.at}`).toBeLessThanOrEqual(PEN_HELD);
      if (!k.endsWith("walk")) expect(v.palm, `${k}: the prasad ${(v.palm * 100).toFixed(1)} cm off the palm`).toBeLessThanOrEqual(GAP.palm);
    }
  }, 120000);
});

describe("puja: fingers on the samagri", () => {
  let arjun: PersonModel, pandit: PersonModel;
  beforeAll(async () => {
    arjun = await body("arjun");
    pandit = await body("priest");
  }, 60000);

  it("every held thing is held by the fingers, not passed through them", () => {
    const props = new PujaProps(new PujaKit(scene));
    const name = (m: PersonModel) => (m === arjun ? "Arjun" : "Pandit-ji");
    const worst = new Map<string, Finding>();
    const shallow = new Map<string, Finding>();
    const keep = (into: Map<string, Finding>) => (key: string, v: number, what: string) => {
      const w = into.get(key);
      if (!w || v > w.v) into.set(key, { key, v, what });
    };
    const note = keep(worst);
    /** overlaps over PEN but within PEN_HELD: printed with CONTACT_STATS (the QA report lists them), not failed */
    const soft = keep(shallow);
    // CONTACT_STEPS=bell,snana plays only those steps (while tuning a hold)
    playPuja(arjun, pandit, props, (s, u, i, held) => {
      if (i % 3) return; // every 20th of a second is enough to find the worst
      for (const h of held) {
        if (h.k < 1) continue; // still gliding into the hand
        const S = SHAPES[h.id];
        const W = props.node(h.id).computeWorldMatrix(true);
        const both = S.hold === "both";
        const sk = skinHands(h.who);
        for (const side of [0, 1] as const) {
          const c = measureSkin(sideOf(sk, side), S.shape, W);
          const where = `${s.id} u=${u.toFixed(2)}`;
          const hand = `${name(h.who)} ${side ? "right" : "left"} hand`;
          // nothing of either hand goes into it
          if (c.pen > PEN) (c.pen > PEN_HELD ? note : soft)(`pen:${h.id}:${name(h.who)}:${side}`, c.pen, `${h.id}: ${hand} ${(c.pen * 100).toFixed(1)} cm into it (${c.penAt}) at ${where}`);
          // the holding hand touches it
          if (side !== h.side && !both) continue;
          for (const [d, lim] of need(S.hold)) {
            const g = c.gap[d];
            if (g > lim) note(`gap:${h.id}:${name(h.who)}:${side}:${d}`, g - lim, `${h.id}: ${hand}'s ${d} ${(g * 100).toFixed(1)} cm off it (allowed ${(lim * 100).toFixed(1)}) at ${where}`);
          }
        }
      }
    }, process.env.CONTACT_STEPS?.split(","));
    const out = [...worst.values()].sort((a, b) => a.key.localeCompare(b.key)).map((w) => w.what);
    if (process.env.CONTACT_STATS) console.log([...out, "-- shallow:", ...[...shallow.values()].filter((w) => !worst.has(w.key)).sort((a, b) => a.key.localeCompare(b.key)).map((w) => w.what)].join("\n"));
    expect(out).toEqual([]);
  }, 600000);
});

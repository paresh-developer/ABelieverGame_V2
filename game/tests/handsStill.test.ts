/**
 * Hands that should be still are still. A pose held (a moment of the puja, sitting, a pranam, a bench) leaves each palm
 * where it was from frame to frame, with the body contact on (it pushes the arms out of the body) and the worn bodies.
 * (The contact used to let a pushed arm sink 4 mm back into the side every frame and push it out again whenever that
 * went past its tolerance: a resting hand jumped by 1-2 cm every few frames, in the puja most of all, where Arjun's
 * namaste held the palms right at the edge of "joined" and each push carried them across it and back.)
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { LoadAssetContainerAsync, NullEngine, Scene, Vector3 } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import { bodySource } from "../src/npc/SkinnedBody";
import { BodyContact } from "../src/npc/BodyContact";
import { PersonModel } from "../src/npc/PersonModel";
import { MODELS } from "../src/studio/models";
import { PujaKit } from "../src/puja/PujaKit";
import { PujaProps } from "../src/puja/PujaProps";
import { STEPS } from "../src/puja/PujaData";
import { noop, pujaStage } from "./pujaSim";

/** The most a palm may move in one frame of a pose held still (mm): a breath carries it a little, and a reach re-solved
 *  as the shoulder rises with it settles by a step of the solver's now and then. 2 mm is about a pixel at 2 m on a
 *  phone; the shaking this guards against was 20-80 mm. */
const STILL_MAX = 2;
/** ... and on average over the held frames (mm) */
const STILL_MEAN = 0.4;

let engine: NullEngine;
let scene: Scene;
let contactWas = true;

beforeAll(() => {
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
  contactWas = BodyContact.enabled;
  BodyContact.enabled = true;
  let seed = 12345;
  vi.spyOn(Math, "random").mockImplementation(() => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646);
});
afterAll(() => {
  BodyContact.enabled = contactWas;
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

function palms(m: PersonModel) {
  const r = m.rig();
  return [r.palmL, r.palmR].map((n) => {
    n.computeWorldMatrix(true);
    return n.getAbsolutePosition().clone();
  });
}

/** Play `frame` for `secs` at `fps`; once `settle` s have passed, how far each one's palms move a frame (mm). */
function shake(models: PersonModel[], fps: number, secs: number, settle: number, frame: (dt: number) => void) {
  const dt = 1 / fps;
  const last = models.map((m) => palms(m));
  const res = models.map(() => ({ max: 0, sum: 0, n: 0, side: 0, at: 0 }));
  for (let i = 0; i < Math.round(secs * fps); i++) {
    frame(dt);
    models.forEach((m, k) => {
      const now = palms(m);
      if (i * dt >= settle) {
        for (let s = 0; s < 2; s++) {
          const d = Vector3.Distance(now[s], last[k][s]) * 1000;
          if (d > res[k].max) (res[k].max = d), (res[k].side = s), (res[k].at = i * dt);
          res[k].sum += d;
          res[k].n++;
        }
      }
      last[k] = now;
    });
  }
  return res.map((r) => ({ max: r.max, mean: r.sum / Math.max(1, r.n), side: r.side ? "right" : "left", at: r.at }));
}

describe("hands held still are still", () => {
  let arjun: PersonModel, pandit: PersonModel;
  beforeAll(async () => {
    arjun = await body("arjun");
    pandit = await body("priest");
  }, 60000);

  // the puja's still moments: the namaste of settling in and of the end, the thumb tilak, a hand held out over the
  // kalash, the palm held out for achamana, fingertips on the linga, the lamp at the side of a circle, the toss's end
  const MOMENTS: [string, number][] = [
    ["settle", 0.5], ["dhyana", 0.5], ["blessing", 0.13], ["blessing", 0.45], ["kalash", 0.5], ["achamana", 0.12],
    ["gandha", 0.3], ["nirajana", 0.45], ["pushpanjali", 0.9], ["ganesha", 0.6], ["naivedya", 0.5],
  ];

  it("in the puja, at every still moment, at 30 and 60 frames a second", () => {
    const props = new PujaProps(new PujaKit(scene));
    const stage = pujaStage(arjun, pandit, props);
    const bad: string[] = [];
    const seen: string[] = [];
    for (const [id, u] of MOMENTS) {
      const idx = STEPS.findIndex((s) => s.id === id);
      expect(idx, id).toBeGreaterThanOrEqual(0);
      for (const fps of [30, 60]) {
        stage.enter(idx);
        const [a, p] = shake([arjun, pandit], fps, 3, 1.6, (dt) => stage.frame(STEPS[idx], u, dt));
        for (const [who, r] of [["Arjun", a], ["Pandit-ji", p]] as const) {
          const line = `${id}@${u} ${fps}fps ${who}: ${r.max.toFixed(2)} mm (${r.side} at ${r.at.toFixed(2)} s), mean ${r.mean.toFixed(2)}`;
          seen.push(line);
          if (r.max > STILL_MAX || r.mean > STILL_MEAN) bad.push(line);
        }
      }
      props.putAll();
    }
    if (process.env.STILL_STATS) console.log(seen.join("\n"));
    expect(bad, `palms moving in a held pose (most a frame, mean; allowed ${STILL_MAX}, ${STILL_MEAN} mm):\n${bad.join("\n")}`).toEqual([]);
  }, 300000);

  it("sitting cross-legged, on a bench and in a pranam, for each body", async () => {
    const bad: string[] = [];
    const seen: string[] = [];
    for (const id of ["arjun", "priest", "dadi", "lady_saree1"]) {
      const m = await body(id);
      m.antics = false;
      const poses: [string, () => void][] = [
        ["sit", () => m.setPose("sit", true)],
        ["bench", () => ((m.seat = { h: 0.45, full: true }), m.setPose("bench", true))],
        // (standing: from the bench a pranam is made seated, and that one ends by itself after three seconds)
        ["pranam", () => ((m.seat = null), m.setPose("none", true), m.setPose("pranam", true))],
      ];
      for (const [name, set] of poses) {
        set();
        for (const fps of [30, 60]) {
          // (a pranam closes the palms slowly over its first 1.3 s)
          const [r] = shake([m], fps, 3.4, 2, (dt) => m.update(dt, 0));
          const line = `${id} ${name} ${fps}fps: ${r.max.toFixed(2)} mm (${r.side} at ${r.at.toFixed(2)} s), mean ${r.mean.toFixed(2)}`;
          seen.push(line);
          if (r.max > STILL_MAX || r.mean > STILL_MEAN) bad.push(line);
        }
      }
      m.root.dispose();
    }
    if (process.env.STILL_STATS) console.log(seen.join("\n"));
    expect(bad, `palms moving in a held pose (allowed ${STILL_MAX}, ${STILL_MEAN} mm):\n${bad.join("\n")}`).toEqual([]);
  }, 300000);
});

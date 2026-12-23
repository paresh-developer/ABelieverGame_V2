/**
 * The dhoti (and the sadhu's lower robe, the same lofted cloth) drapes as one cloth in every pose: standing, walking,
 * sitting cross-legged, on a bench, lying in dandavat and in the deep ukdu squat by the chai stall, where the old
 * villager's dhoti used to tear open between the thighs (the middle front sank into a pit while the lap rose with the
 * thighs, triangles pulled into long spikes and the inside showed through the gaps).
 *
 * Headless, on the real GLBs (full and phone bodies), skinned on the CPU as the GPU does it:
 *  - the cloth is there (Pandit-ji's and the sadhu's phone bodies once came out of the decimation with no dhoti and
 *    no legs at all);
 *  - the cloth's leg weights come from the GLB (scripts/assets/15_game_export.py, dhoti_weights): the game's load-time
 *    loosening of skirts (SkinnedBody.loosenSkirts) leaves them as they are;
 *  - no edge of the cloth is pulled far past its length (a tear, a spike: the old weights reached 5-16x walking and
 *    sitting on Pandit-ji, the sadhu and the old man);
 *  - seen from a standing person's eye (ahead and to either side, from above), little of the cloth shows its inside;
 *  - squatting and sitting, the middle front between the thighs rides with the lap beside it instead of sinking into
 *    a pit between them.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { LoadAssetContainerAsync, type Mesh, NullEngine, Scene, VertexBuffer } from "@babylonjs/core";
import "@babylonjs/loaders/glTF";
import { bodySource } from "../src/npc/SkinnedBody";
import { BodyContact } from "../src/npc/BodyContact";
import { PersonModel, type PersonSpec } from "../src/npc/PersonModel";
import { ANIMS } from "../src/studio/anims";
import { MODELS } from "../src/studio/models";

const DT = 1 / 60;
/** limits */
const MAX_STRETCH = 3.6; // longest cloth edge / its bind length
const MAX_INSIDE = 0.2; // share of the visible cloth showing its inside, from a standing person's eye
const MAX_PIT = 0.08; // m: the middle front below the lap either side of it, near the crotch (the old ukdu: 10+ cm)
const POSES = ["stand", "walk", "run", "sit", "bench", "squat", "squatSmoker", "dandavat"];
const PIT_POSES = new Set(["sit", "squat", "squatSmoker"]);
/** the eyes: ahead, ahead-left and ahead-right, from above (in the body's own space: y up, +z ahead) */
const EYES = [[0, 0.7, 1], [0.8, 0.6, 0.8], [-0.8, 0.6, 0.8]];

let engine: NullEngine;
let scene: Scene;
// (DHOTI_GLB_DIR: measure other GLBs, e.g. the ones before a change, against the same limits)
const DIR = process.env.DHOTI_GLB_DIR ?? "public/assets/characters";
const read = (file: string) => new Uint8Array(readFileSync(`${DIR}/${file}.glb`));

beforeAll(() => {
  engine = new NullEngine();
  scene = new Scene(engine);
  bodySource.noTextures = true;
  bodySource.load = (s, file) => LoadAssetContainerAsync(read(file), s, { pluginExtension: ".glb" });
  BodyContact.enabled = false;
  let seed = 4242;
  vi.spyOn(Math, "random").mockImplementation(() => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646);
});

afterAll(() => {
  vi.restoreAllMocks();
  scene.dispose();
  engine.dispose();
});

type V3 = number[];
const sub = (a: V3, b: V3) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3) => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** The cloth: the connected pieces (welded by position, across UV seams) that hang from above the hip joints to below
 *  the knees. The biggest is the tube; the smaller ones are its front pleats. */
function clothOf(pos: ArrayLike<number>, ind: ArrayLike<number>, hipY: number, kneeY: number) {
  const n = pos.length / 3;
  const key = new Map<string, number>();
  const weld = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(pos[i * 3] * 2e4)},${Math.round(pos[i * 3 + 1] * 2e4)},${Math.round(pos[i * 3 + 2] * 2e4)}`;
    let w = key.get(k);
    if (w === undefined) key.set(k, (w = i));
    weld[i] = w;
  }
  const parent = new Int32Array(n).map((_, i) => i);
  const find = (a: number): number => (parent[a] === a ? a : (parent[a] = find(parent[a])));
  for (let t = 0; t < ind.length; t += 3) {
    const a = find(weld[ind[t]]), b = find(weld[ind[t + 1]]), c = find(weld[ind[t + 2]]);
    parent[b] = a;
    parent[find(c)] = a;
  }
  const box = new Map<number, [number, number, number]>();
  for (let i = 0; i < n; i++) {
    const r = find(weld[i]);
    const b = box.get(r) ?? [Infinity, -Infinity, 0];
    b[0] = Math.min(b[0], pos[i * 3 + 1]);
    b[1] = Math.max(b[1], pos[i * 3 + 1]);
    b[2]++;
    box.set(r, b);
  }
  const pieces = [...box].filter(([, b]) => b[1] > hipY && b[0] < kneeY && b[1] < hipY + 0.35);
  const tube = pieces.reduce((a, b) => (b[1][2] > a[1][2] ? b : a))[0];
  const keep = new Set(pieces.map(([r]) => r));
  const verts = new Set<number>(), pleats = new Set<number>(), tris: number[] = [];
  for (let i = 0; i < n; i++) {
    const r = find(weld[i]);
    if (!keep.has(r)) continue;
    verts.add(i);
    if (r !== tube) pleats.add(i);
  }
  for (let t = 0; t < ind.length; t += 3) if (verts.has(ind[t])) tris.push(t);
  return { verts, pleats, tris };
}

/** Linear blend skinning on the CPU, with the matrices the GPU gets: every vertex, in the body's own space. */
function skinned(pos: ArrayLike<number>, idx: ArrayLike<number>, wts: ArrayLike<number>, M: Float32Array) {
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length / 3; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    let X = 0, Y = 0, Z = 0;
    for (let k = 0; k < 4; k++) {
      const w = wts[i * 4 + k];
      if (!w) continue;
      const o = idx[i * 4 + k] * 16;
      X += w * (x * M[o] + y * M[o + 4] + z * M[o + 8] + M[o + 12]);
      Y += w * (x * M[o + 1] + y * M[o + 5] + z * M[o + 9] + M[o + 13]);
      Z += w * (x * M[o + 2] + y * M[o + 6] + z * M[o + 10] + M[o + 14]);
    }
    out[i * 3] = X;
    out[i * 3 + 1] = Y;
    out[i * 3 + 2] = Z;
  }
  return out;
}

const at = (p: ArrayLike<number>, i: number) => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];

/** The longest cloth edge against its bind length. */
function stretchOf(bind: ArrayLike<number>, posed: ArrayLike<number>, ind: ArrayLike<number>, tris: number[]) {
  let worst = 0, a0 = 0, b0 = 0;
  for (const t of tris)
    for (let k = 0; k < 3; k++) {
      const a = ind[t + k], b = ind[t + ((k + 1) % 3)];
      const l0 = Math.hypot(...sub(at(bind, a), at(bind, b)));
      if (l0 < 0.004) continue; // (slivers from decimation: their ratio is noise)
      const r = Math.hypot(...sub(at(posed, a), at(posed, b))) / l0;
      if (r > worst) [worst, a0, b0] = [r, a, b];
    }
  return { worst, a: a0, b: b0 };
}

/** The posed body seen from `eye` (orthographic, with a depth buffer over every triangle): of the cloth's visible
 *  pixels, the share where its inside faces the eye. `outward`: each cloth triangle's winding sign, outward = +1. */
function insideShare(posed: ArrayLike<number>, ind: ArrayLike<number>, cloth: Map<number, number>, eye: V3, N = 200) {
  const d = norm(eye.map((x) => -x));
  const u = norm(cross([0, 1, 0], d)), v = cross(d, u);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const t of cloth.keys())
    for (let k = 0; k < 3; k++) {
      const p = at(posed, ind[t + k]);
      u0 = Math.min(u0, dot(p, u));
      u1 = Math.max(u1, dot(p, u));
      v0 = Math.min(v0, dot(p, v));
      v1 = Math.max(v1, dot(p, v));
    }
  const s = (N - 1) / Math.max(u1 - u0, v1 - v0);
  const depth = new Float32Array(N * N).fill(Infinity);
  const what = new Int8Array(N * N); // 1 other, 2 cloth outside, 3 cloth inside
  for (let t = 0; t < ind.length; t += 3) {
    const P = [0, 1, 2].map((k) => at(posed, ind[t + k]));
    const q = P.map((p) => [(dot(p, u) - u0) * s, (dot(p, v) - v0) * s, dot(p, d)]);
    const sign = cloth.get(t);
    const kind = sign === undefined ? 1 : dot(cross(sub(P[1], P[0]), sub(P[2], P[0])), d) * sign < 0 ? 2 : 3;
    const den = (q[1][1] - q[2][1]) * (q[0][0] - q[2][0]) + (q[2][0] - q[1][0]) * (q[0][1] - q[2][1]);
    if (Math.abs(den) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(q[0][0], q[1][0], q[2][0]))), x1 = Math.min(N - 1, Math.ceil(Math.max(q[0][0], q[1][0], q[2][0])));
    const y0 = Math.max(0, Math.floor(Math.min(q[0][1], q[1][1], q[2][1]))), y1 = Math.min(N - 1, Math.ceil(Math.max(q[0][1], q[1][1], q[2][1])));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const w0 = ((q[1][1] - q[2][1]) * (x - q[2][0]) + (q[2][0] - q[1][0]) * (y - q[2][1])) / den;
        const w1 = ((q[2][1] - q[0][1]) * (x - q[2][0]) + (q[0][0] - q[2][0]) * (y - q[2][1])) / den;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * q[0][2] + w1 * q[1][2] + w2 * q[2][2];
        if (z < depth[y * N + x]) {
          depth[y * N + x] = z;
          what[y * N + x] = kind;
        }
      }
  }
  let out = 0, inn = 0;
  for (const w of what) {
    if (w === 2) out++;
    else if (w === 3) inn++;
  }
  return inn / Math.max(1, out + inn);
}

/** Bodies wearing a dhoti (the sadhu: his lower robe), full and as phones load them. */
const BODIES = ["poor_elder", "labourer", "priest", "sadhu"].flatMap((id) => [
  { id, lo: false },
  { id, lo: true },
]);

for (const { id, lo } of BODIES) {
  const model = MODELS.find((x) => x.id === id)!;
  describe(`${model.label}${lo ? " (phone body)" : ""}: the dhoti stays one cloth`, () => {
    let m: PersonModel, mesh: Mesh, ind: ArrayLike<number>, bind: ArrayLike<number>;
    let cloth: ReturnType<typeof clothOf>, outward: Map<number, number>;
    let hipY = 0, hipZ = 0;
    beforeAll(async () => {
      const spec: PersonSpec = model.spec();
      if (lo) spec.glb = `${spec.glb}_lo`;
      m = new PersonModel(scene, spec);
      for (let i = 0; i < 400 && !m.skin; i++) await new Promise((r) => setTimeout(r, 5));
      if (!m.skin) throw new Error(`${spec.glb}: body did not load`);
      // the opaque body (atlas: skin and clothes): the biggest skinned mesh
      mesh = (m.skin.meshes.filter((x) => x.skeleton) as Mesh[]).reduce((a, b) => (b.getTotalVertices() > a.getTotalVertices() ? b : a));
      ind = mesh.getIndices()!;
      bind = mesh.getVerticesData(VertexBuffer.PositionKind)!;
      const sk = mesh.skeleton!;
      const head = (n: string) => sk.bones[sk.getBoneIndexByName(n)].getAbsoluteInverseBindMatrix().clone().invert().getTranslation();
      hipY = (head("thigh_l").y + head("thigh_r").y) / 2;
      hipZ = (head("thigh_l").z + head("thigh_r").z) / 2;
      cloth = clothOf(bind, ind, hipY, (head("calf_l").y + head("calf_r").y) / 2);
      // each cloth triangle's outward side, from the bind pose: away from the body's middle line
      outward = new Map();
      for (const t of cloth.tris) {
        const [A, B, C] = [0, 1, 2].map((k) => at(bind, ind[t + k]));
        const c = [(A[0] + B[0] + C[0]) / 3, 0, (A[2] + B[2] + C[2]) / 3 - hipZ];
        outward.set(t, dot(cross(sub(B, A), sub(C, A)), c) >= 0 ? 1 : -1);
      }
    }, 60000);
    afterAll(() => m.root.dispose());

    it("finds the cloth and its pleats", () => {
      expect(cloth.tris.length).toBeGreaterThan(lo ? 120 : 300);
      expect(cloth.pleats.size).toBeGreaterThan(10);
    });

    it("carries its own leg weights from the GLB (the game leaves them as they are)", async () => {
      const raw = await LoadAssetContainerAsync(read(lo ? `${model.spec().glb}_lo` : model.spec().glb!), scene, { pluginExtension: ".glb" });
      const rm = (raw.meshes.filter((x) => (x as Mesh).skeleton) as Mesh[]).reduce((a, b) => (b.getTotalVertices() > a.getTotalVertices() ? b : a));
      const rw = rm.getVerticesData(VertexBuffer.MatricesWeightsKind)!, ri = rm.getVerticesData(VertexBuffer.MatricesIndicesKind)!;
      const gw = mesh.getVerticesData(VertexBuffer.MatricesWeightsKind)!, gi = mesh.getVerticesData(VertexBuffer.MatricesIndicesKind)!;
      const thighs = new Set(["thigh_l", "thigh_r"].map((n) => rm.skeleton!.getBoneIndexByName(n)));
      let changed = 0, onThighs = 0;
      for (const i of cloth.verts) {
        for (let k = 0; k < 4; k++) {
          if (Math.abs(rw[i * 4 + k] - gw[i * 4 + k]) > 1e-4 || (rw[i * 4 + k] > 0 && ri[i * 4 + k] !== gi[i * 4 + k])) changed++;
          if (thighs.has(ri[i * 4 + k]) && rw[i * 4 + k] > 0.3) onThighs++;
        }
      }
      raw.dispose();
      expect(changed).toBe(0);
      expect(onThighs).toBeGreaterThan(cloth.verts.size / 4);
    });

    for (const pose of POSES) {
      it(`${pose}: no tear, no spike, little of its inside showing${PIT_POSES.has(pose) ? ", no pit between the thighs" : ""}`, () => {
        const anim = ANIMS.find((a) => a.id === pose)!;
        m.setPose("none");
        m.antics = false;
        m.stopAnticNow();
        m.sitIdle = null;
        m.tune = null;
        for (let i = 0; i < 150; i++) m.update(DT, 0);
        anim.start(m);
        const idx = mesh.getVerticesData(VertexBuffer.MatricesIndicesKind)!, wts = mesh.getVerticesData(VertexBuffer.MatricesWeightsKind)!;
        const sk = mesh.skeleton!;
        // the middle front near the crotch, and the lap either side of it (bind: front, from the hip joints 20 cm down)
        const band = (i: number) => Math.floor((hipY - bind[i * 3 + 1]) / 0.03);
        const front = [...cloth.verts].filter((i) => !cloth.pleats.has(i) && bind[i * 3 + 2] > hipZ + 0.03 && bind[i * 3 + 1] < hipY && bind[i * 3 + 1] > hipY - 0.2);
        let stretch = 0, inside = 0, pit = 0, where = "";
        // the pose settles, then several seconds of it (a walk cycle, the seated and squatting habits)
        for (let f = 0; f < 6 / DT; f++) {
          m.update(DT, anim.speed ?? 0);
          if (f < 90 || f % 15) continue;
          m.root.computeWorldMatrix(true);
          for (const n of m.skin!.root.getDescendants(false)) (n as Mesh).computeWorldMatrix?.(true);
          sk.prepare(true);
          const posed = skinned(bind, idx, wts, sk.getTransformMatrices(mesh));
          const s = stretchOf(bind, posed, ind, cloth.tris);
          if (s.worst > stretch) {
            stretch = s.worst;
            // (where: the worst edge's middle in bind space, in cm from the hip joints' midpoint)
            where = [0, 1, 2].map((k) => (((bind[s.a * 3 + k] + bind[s.b * 3 + k]) / 2 - [0, hipY, hipZ][k]) * 100).toFixed(0)).join(",");
          }
          for (const e of EYES) inside = Math.max(inside, insideShare(posed, ind, outward, e));
          const mid = new Map<number, number[]>(), lap = new Map<number, number[]>();
          for (const i of front) {
            const ax = Math.abs(bind[i * 3]);
            const into = ax < 0.03 ? mid : ax > 0.07 && ax < 0.15 ? lap : null;
            if (!into) continue;
            const b = band(i);
            if (!into.has(b)) into.set(b, []);
            into.get(b)!.push(posed[i * 3 + 1]);
          }
          const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
          for (const [b, ys] of mid) if (lap.has(b)) pit = Math.max(pit, avg(lap.get(b)!) - avg(ys));
        }
        const report = `${id}${lo ? "_lo" : ""} ${pose}: stretch ${stretch.toFixed(2)}x (at ${where} cm), inside ${(inside * 100).toFixed(1)}%, pit ${(pit * 100).toFixed(1)} cm`;
        if (process.env.DHOTI_LOG) console.log(`[dhoti] ${report}`);
        expect(stretch, report).toBeLessThan(MAX_STRETCH);
        if (pose !== "dandavat") expect(inside, report).toBeLessThan(MAX_INSIDE); // (face down: seen from above is its back)
        if (PIT_POSES.has(pose)) expect(pit, report).toBeLessThan(MAX_PIT);
      }, 60000);
    }
  });
}

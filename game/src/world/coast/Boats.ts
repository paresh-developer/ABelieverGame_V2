/**
 * Draws the boats of boatSim: every hull, crew figure, oar, cast net and lantern is a thin instance, so the whole
 * bay is about sixteen draw calls however many boats there are, all on one shared vertex-coloured material.
 *
 * - hulls ride the swell (heave, pitch, roll from boatSim.pose), each in its own paint colour;
 * - people aboard sit (or stand, casting) at their seats and move with the boat; their arms row, steer, cast, hold a
 *   line; past ~160 m they are not drawn at all (a speck);
 * - rowing boats' oars sweep and dip with the stroke and are shipped along the gunwales at anchor;
 * - the cast net flies out from the bow and settles on the water;
 * - lanterns (a hot core and a soft additive halo) are lit after dark;
 * - boats pulled up on the beach (addBeached) share the same meshes, set once.
 * The wakes are drawn by the sea's shader from `wakes()` (the nearest boats under way).
 */
import { Color3, Matrix, Mesh, Quaternion, Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { type Boat, type BoatKind, BoatSim, CONFIG_HIGH, CONFIG_LOW, type SimConfig } from "./boatSim";
import { LAMP_AT, SHOULDER_SIT, SHOULDER_STAND, buildBoat, buildCrew, type CrewMeshes, type KindMeshes } from "./boatModels";
import { SEA_Y } from "./shoreline";

const KIND_LIST: BoatKind[] = ["fishing", "row", "dhow", "ferry"];

/** Hull colours, by kind (Gujarat's boats are bright: blues, greens, reds, yellow; the launch white). */
const PAINT: Record<BoatKind, string[]> = {
  fishing: ["#2c7fb8", "#1fa187", "#d1495b", "#3d9a4a", "#f2b134", "#4361ee", "#e76f51", "#2a9d8f"],
  row: ["#e9c46a", "#7fb7be", "#d98e73", "#9bc53d", "#ffffff"],
  dhow: ["#c9a77c", "#b88b5c", "#d8b98d", "#a97c50"],
  ferry: ["#ffffff"],
};
const SKIN = ["#c68a5a", "#a8693f", "#8a5532", "#6b3f24", "#b5794c", "#9a5e38"];
const SHIRT = ["#f4f1ea", "#9cc3e6", "#f08a24", "#c0392b", "#5aa469", "#e9c46a", "#b9a58a", "#2c3e70", "#e07aa0", "#8e44ad", "#f4d35e"];

/** The floor of a boat (feet of someone standing), by kind. */
const FLOOR: Record<BoatKind, number> = { fishing: 0.12, row: 0.1, dhow: 1.4, ferry: 1.0 };

/** How far the crews are drawn. */
const CREW_FAR = 160;

interface Slot {
  boat: Boat;
  seat: number;
}

const ZERO = new Float32Array(16);

function hexRGB(h: string) {
  const c = Color3.FromHexString(h);
  return [c.r, c.g, c.b];
}

export class Boats {
  readonly sim: BoatSim;
  readonly material: StandardMaterial;
  private kinds = {} as Record<BoatKind, KindMeshes & { list: Boat[]; mat: Float32Array; col: Float32Array; beached: number }>;
  private crew: CrewMeshes;
  private slots: Slot[] = [];
  private crewBuf: Record<keyof CrewMeshes, Float32Array>;
  private lampCore: Mesh;
  private lampHalo: Mesh;
  private lampBuf: Float32Array;
  private lampMat: StandardMaterial;
  private haloMat: StandardMaterial;
  private rows: Boat[];
  private fishers: Boat[];
  private beachedTodo: Record<BoatKind, { m: Matrix; c: number[] }[]> = { fishing: [], row: [], dhow: [], ferry: [] };
  private built = false;
  // scratch
  private mS = new Matrix();
  private mT = new Matrix();
  private mR = new Matrix();
  private mA = new Matrix();
  private q = new Quaternion();
  private v = new Vector3();
  private one = new Vector3(1, 1, 1);
  /** The boats' world matrices this frame (boat order), for tests and the shore. */
  readonly boatMatrix: Matrix[] = [];

  constructor(private scene: Scene, readonly low: boolean, config?: SimConfig) {
    this.sim = new BoatSim(config ?? (low ? CONFIG_LOW : CONFIG_HIGH));
    const m = new StandardMaterial("boatMat", scene);
    m.diffuseColor = Color3.White();
    m.specularColor = new Color3(0.08, 0.08, 0.08);
    m.specularPower = 24;
    m.backFaceCulling = false;
    m.twoSidedLighting = true;
    this.material = m;
    for (const k of KIND_LIST) {
      const km = buildBoat(k, scene, low);
      for (const mesh of [km.paint, km.trim]) this.prep(mesh);
      this.kinds[k] = { ...km, list: this.sim.boats.filter((b) => b.kind === k), mat: new Float32Array(0), col: new Float32Array(0), beached: 0 };
    }
    this.crew = buildCrew(scene);
    for (const mesh of Object.values(this.crew)) this.prep(mesh);
    for (const b of this.sim.boats) b.spec.seats.forEach((_s, i) => b.taken[i] && this.slots.push({ boat: b, seat: i }));
    this.rows = this.sim.boats.filter((b) => b.kind === "row");
    this.fishers = this.sim.boats.filter((b) => b.kind === "fishing");
    const n = this.slots.length;
    this.crewBuf = {
      sitSkin: new Float32Array(n * 16), sitCloth: new Float32Array(n * 16), standSkin: new Float32Array(n * 16), standCloth: new Float32Array(n * 16),
      arms: new Float32Array(n * 16), net: new Float32Array(Math.max(1, this.fishers.length) * 16), oar: new Float32Array(Math.max(1, this.rows.length * 2) * 16),
    };
    // each person their own skin tone and shirt (seeded, so the bay is the same every time)
    let s = 77;
    const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const skinC = new Float32Array(n * 4), shirtC = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const sk = hexRGB(SKIN[Math.floor(R() * SKIN.length)]);
      const sh = hexRGB(SHIRT[Math.floor(R() * SHIRT.length)]);
      skinC.set([...sk, 1], i * 4);
      shirtC.set([...sh, 1], i * 4);
    }
    for (const k of ["sitSkin", "standSkin", "arms"] as const) this.crew[k].thinInstanceSetBuffer("color", skinC.slice(), 4, true);
    for (const k of ["sitCloth", "standCloth"] as const) this.crew[k].thinInstanceSetBuffer("color", shirtC.slice(), 4, true);
    for (const k of Object.keys(this.crewBuf) as (keyof CrewMeshes)[]) this.crew[k].thinInstanceSetBuffer("matrix", this.crewBuf[k], 16, false);

    // lanterns
    this.lampCore = this.lampMesh("boatLampCore", 0.09, 1);
    this.lampHalo = this.lampMesh("boatLampHalo", 0.4, 0.16);
    this.lampMat = this.lampCore.material as StandardMaterial;
    this.haloMat = this.lampHalo.material as StandardMaterial;
    this.lampBuf = new Float32Array(this.sim.boats.length * 16);
    for (const l of [this.lampCore, this.lampHalo]) l.thinInstanceSetBuffer("matrix", this.lampBuf, 16, false);
    for (let i = 0; i < this.sim.boats.length; i++) this.boatMatrix.push(new Matrix());
  }

  private prep(mesh: Mesh) {
    mesh.material = this.material;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true; // spread over the whole bay: never culled as one box
    mesh.doNotSyncBoundingInfo = true;
  }

  private lampMesh(name: string, r: number, alpha: number) {
    const geo = buildLampBall(this.scene, name, r);
    const mat = new StandardMaterial(name + "Mat", this.scene);
    mat.disableLighting = true;
    mat.emissiveColor = new Color3(1, 0.78, 0.42);
    mat.alpha = alpha;
    if (alpha < 1) {
      mat.alphaMode = 1; // additive
      mat.disableDepthWrite = true;
    }
    geo.material = mat;
    geo.isPickable = false;
    geo.alwaysSelectAsActiveMesh = true;
    geo.doNotSyncBoundingInfo = true;
    return geo;
  }

  /** A boat pulled up on the sand (fixed; call before the first update). */
  addBeached(kind: BoatKind, x: number, y: number, z: number, yaw: number, roll: number, colour?: string) {
    const q = Quaternion.RotationYawPitchRoll(yaw, -0.03, roll);
    const m = Matrix.Compose(new Vector3(1, 1, 1), q, new Vector3(x, y, z));
    const pal = PAINT[kind];
    const c = hexRGB(colour ?? pal[this.beachedTodo[kind].length % pal.length]);
    this.beachedTodo[kind].push({ m, c: [...c, 1] });
  }

  private build() {
    this.built = true;
    for (const k of KIND_LIST) {
      const K = this.kinds[k];
      const extra = this.beachedTodo[k];
      const n = K.list.length + extra.length;
      K.beached = extra.length;
      K.mat = new Float32Array(Math.max(1, n) * 16);
      K.col = new Float32Array(Math.max(1, n) * 4);
      const pal = PAINT[k];
      K.list.forEach((b, i) => K.col.set([...hexRGB(pal[(b.id * 3 + i) % pal.length]), 1], i * 4));
      extra.forEach((e, j) => {
        e.m.copyToArray(K.mat, (K.list.length + j) * 16);
        K.col.set(e.c, (K.list.length + j) * 4);
      });
      for (const mesh of [K.paint, K.trim]) {
        mesh.thinInstanceSetBuffer("matrix", K.mat, 16, false);
        if (n === 0) mesh.setEnabled(false);
      }
      // only the topsides take the boat's own colour; the trim keeps its own
      K.paint.thinInstanceSetBuffer("color", K.col, 4, true);
    }
  }

  /** Step the boats and lay every instance where it is now. seaT: the sea's clock; dark 0..1 (dusk, night). */
  update(dt: number, seaT: number, gust: number, cam: Vector3, dark: number) {
    if (!this.built) this.build();
    const sim = this.sim;
    sim.seaT = seaT;
    sim.gust = gust;
    sim.dark = dark;
    sim.step(dt);
    // hulls
    const idx: Record<BoatKind, number> = { fishing: 0, row: 0, dhow: 0, ferry: 0 };
    sim.boats.forEach((b, bi) => {
      Quaternion.RotationYawPitchRollToRef(b.yaw, b.pitch, b.roll, this.q);
      this.v.set(b.x, SEA_Y + b.y, b.z);
      const M = this.boatMatrix[bi];
      Matrix.ComposeToRef(this.one, this.q, this.v, M);
      const K = this.kinds[b.kind];
      M.copyToArray(K.mat, idx[b.kind]++ * 16);
    });
    for (const k of KIND_LIST) {
      const K = this.kinds[k];
      if (!K.list.length) continue;
      K.paint.thinInstanceBufferUpdated("matrix");
      K.trim.thinInstanceBufferUpdated("matrix");
    }

    // people aboard
    const C = this.crewBuf;
    this.slots.forEach((sl, i) => {
      const b = sl.boat;
      const far = (b.x - cam.x) ** 2 + (b.z - cam.z) ** 2 > CREW_FAR * CREW_FAR;
      if (far) {
        for (const k of ["sitSkin", "sitCloth", "standSkin", "standCloth", "arms"] as const) C[k].set(ZERO, i * 16);
        return;
      }
      const act = b.act[sl.seat];
      const standing = act === "net";
      this.seatMatrix(b, sl.seat, standing, this.mS);
      const a = standing ? C.standSkin : C.sitSkin;
      const c = standing ? C.standCloth : C.sitCloth;
      this.mS.copyToArray(a, i * 16);
      this.mS.copyToArray(c, i * 16);
      (standing ? C.sitSkin : C.standSkin).set(ZERO, i * 16);
      (standing ? C.sitCloth : C.standCloth).set(ZERO, i * 16);
      // the arms from the shoulders
      Matrix.RotationXToRef(-b.arm[sl.seat], this.mR);
      Matrix.TranslationToRef(0, standing ? SHOULDER_STAND - 0.85 : SHOULDER_SIT, 0, this.mT);
      this.mR.multiplyToRef(this.mT, this.mA);
      this.mA.multiplyToRef(this.mS, this.mA);
      this.mA.copyToArray(C.arms, i * 16);
    });

    // the cast nets: thrown from the bow, opening as they fly, settling on the water
    this.fishers.forEach((b, i) => {
      const u = ((sim.time + b.phase) / 9) % 1;
      const M = this.boatMatrix[b.id];
      if (b.mode !== "fish" || u < 0.33 || u > 0.66) {
        C.net.set(ZERO, i * 16);
        return;
      }
      const k = (u - 0.33) / 0.33;
      const r = 0.4 + 1.9 * Math.min(1, k * 1.6);
      const fly = Math.min(1, k * 2);
      const y = 1.6 * Math.sin(fly * Math.PI) * (1 - k) + 0.05;
      Matrix.ScalingToRef(r, 1 - 0.6 * Math.min(1, k * 2), r, this.mT);
      Matrix.TranslationToRef(0.6, y, 3.8 + fly * 2.6, this.mR);
      this.mT.multiplyToRef(this.mR, this.mA);
      this.mA.multiplyToRef(M, this.mA);
      this.mA.copyToArray(C.net, i * 16);
    });

    // oars: sweeping and dipping with the stroke, shipped along the gunwales at anchor
    this.rows.forEach((b, i) => {
      const M = this.boatMatrix[b.id];
      const u = (((sim.time + b.phase) * 2.6) / (Math.PI * 2)) % 1;
      for (const side of [1, -1]) {
        let sweep: number, dip: number;
        if (b.mode === "go") {
          const pull = u < 0.55;
          const k = pull ? u / 0.55 : (u - 0.55) / 0.45;
          sweep = pull ? -0.55 + 1.1 * k : 0.55 - 1.1 * k;
          dip = pull ? 0.27 : 0.08;
        } else {
          sweep = 1.35; // pointing aft along the hull
          dip = -0.05;
        }
        Matrix.RotationXToRef(dip, this.mR);
        Matrix.RotationYToRef(side * (Math.PI / 2 + sweep), this.mT);
        this.mR.multiplyToRef(this.mT, this.mA);
        Matrix.TranslationToRef(side * 0.66, 0.5, -0.2, this.mT);
        this.mA.multiplyToRef(this.mT, this.mA);
        this.mA.multiplyToRef(M, this.mA);
        this.mA.copyToArray(C.oar, (i * 2 + (side > 0 ? 0 : 1)) * 16);
      }
    });
    for (const k of Object.keys(C) as (keyof CrewMeshes)[]) this.crew[k].thinInstanceBufferUpdated("matrix");

    // lanterns
    const lit = dark > 0.05;
    this.lampCore.setEnabled(lit);
    this.lampHalo.setEnabled(lit);
    if (lit) {
      sim.boats.forEach((b, i) => {
        if (!b.lamp) {
          this.lampBuf.set(ZERO, i * 16);
          return;
        }
        const p = LAMP_AT[b.kind];
        // a lantern is a point of light seen from far off: grow it with distance so it never shrinks below a pixel
        const k = Math.min(4, Math.max(1, Math.sqrt((b.x - cam.x) ** 2 + (b.z - cam.z) ** 2) / 30));
        Matrix.ScalingToRef(k, k, k, this.mT);
        this.mT.setTranslationFromFloats(p[0], p[1], p[2]);
        this.mT.multiplyToRef(this.boatMatrix[i], this.mA);
        this.mA.copyToArray(this.lampBuf, i * 16);
      });
      this.lampCore.thinInstanceBufferUpdated("matrix");
      this.lampHalo.thinInstanceBufferUpdated("matrix");
      const flick = 0.92 + 0.08 * Math.sin(sim.time * 13.1) * Math.sin(sim.time * 7.3);
      this.lampMat.emissiveColor.set(1, 0.8, 0.45).scaleInPlace(Math.min(1, dark * 1.5) * flick);
      this.haloMat.alpha = 0.16 * Math.min(1, dark * 1.4);
    }
  }

  /** A person's figure matrix at a seat: turned to face the seat's way, at its hip point (feet on the floor if standing). */
  seatMatrix(b: Boat, seat: number, standing: boolean, out: Matrix) {
    const s = b.spec.seats[seat];
    Matrix.RotationYToRef(s.yaw, this.mR);
    Matrix.TranslationToRef(s.x, standing ? FLOOR[b.kind] + 0.85 : s.y, s.z, this.mT);
    this.mR.multiplyToRef(this.mT, out);
    out.multiplyToRef(this.boatMatrix[b.id], out);
    return out;
  }

  /** The crew's instance slots (boat and seat), in buffer order, and their current buffers (tests). */
  get crewSlots(): readonly Slot[] {
    return this.slots;
  }
  crewBuffer(part: keyof CrewMeshes) {
    return this.crewBuf[part];
  }

  /**
   * The wakes for the sea's shader: the `max` boats under way nearest the camera, as two vec4 each:
   * (x, z, forward x, forward z) and (strength 0..1, half length, half beam, 0). Unused slots are zero.
   */
  wakes(cam: Vector3, max: number, a: Float32Array, b: Float32Array) {
    a.fill(0);
    b.fill(0);
    const moving = this.sim.boats.filter((o) => o.wake > 0.05);
    moving.sort((p, q) => (p.x - cam.x) ** 2 + (p.z - cam.z) ** 2 - ((q.x - cam.x) ** 2 + (q.z - cam.z) ** 2));
    const n = Math.min(max, moving.length);
    for (let i = 0; i < n; i++) {
      const o = moving[i];
      a.set([o.x, o.z, Math.sin(o.yaw), Math.cos(o.yaw)], i * 4);
      b.set([o.wake, o.spec.len / 2, o.spec.beam / 2, 0], i * 4);
    }
    return n;
  }

  /** Every mesh this draws (for counting draw calls in tests). */
  meshes(): Mesh[] {
    const out: Mesh[] = [];
    for (const k of KIND_LIST) out.push(this.kinds[k].paint, this.kinds[k].trim);
    out.push(...Object.values(this.crew), this.lampCore, this.lampHalo);
    return out;
  }
}

/** A small low-poly ball (no MeshBuilder needed for a dozen faces). */
function buildLampBall(scene: Scene, name: string, r: number) {
  // octahedron, subdivided once: enough for a glow
  const pos: number[] = [];
  const idx: number[] = [];
  const base = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const faces = [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5]];
  const norm = (p: number[]) => {
    const l = Math.hypot(p[0], p[1], p[2]);
    return [(p[0] / l) * r, (p[1] / l) * r, (p[2] / l) * r];
  };
  for (const [a, b, c] of faces) {
    const A = base[a], B = base[b], Cc = base[c];
    const ab = norm(A.map((v, i) => v + B[i])), bc = norm(B.map((v, i) => v + Cc[i])), ca = norm(Cc.map((v, i) => v + A[i]));
    for (const t of [[norm(A), ab, ca], [ab, norm(B), bc], [ca, bc, norm(Cc)], [ab, bc, ca]]) {
      const i0 = pos.length / 3;
      for (const p of t) pos.push(...p);
      idx.push(i0, i0 + 1, i0 + 2);
    }
  }
  const m = new Mesh(name, scene);
  m.setVerticesData("position", pos);
  m.setIndices(idx);
  return m;
}

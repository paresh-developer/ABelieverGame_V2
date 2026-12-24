/**
 * Ratnapur Chowpatty's shore, built in code:
 * - the jetty: sandstone ghat steps up from the sand, then a timber deck on piles out into the sea (green with weed
 *   where the sea wets them), railed both sides, with a T head where the launch ties up; walkable (deck, rails and
 *   the steps' ramp are colliders; the steps are a Stairs flight so feet find the treads);
 * - lamps along the jetty and at the bhel cart, lit at dusk (their glints are on the sea too);
 * - the groyne at the south end: dark wet rocks running out into the surf, spray bursting off them as the swells hit;
 * - fishing boats pulled up on the sand (the boats' own meshes, see Boats.addBeached), nets hung to dry on bamboo
 *   poles with floats along the top, nets heaped by the boats, a few baskets;
 * - the bhel-chana cart where the lane comes down to the beach;
 * - shells, seaweed and the wrack of the tide line on the sand, and footprints: down from the lane to the water and
 *   along the damp sand.
 * Everything shares a few vertex-coloured materials; the small things are thin instances.
 */
import {
  Color3,
  Color4,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  ParticleSystem,
  PhysicsShapeType,
  Quaternion,
  Scene,
  StandardMaterial,
  Texture,
  Vector3,
  VertexData,
} from "@babylonjs/core";
import { addStatic, bound, collider, rng, sign } from "../../core/helpers";
import { Stairs } from "../Stairs";
import { vnoise } from "../Terrain";
import { Wind } from "../Wind";
import type { Boats } from "./Boats";
import { Geo } from "./boatModels";
import { BEACH_X0, JETTY, ROCKS, SEA_Y, WAVE_PERIOD, sandY, shoreX } from "./shoreline";

type RGB = [number, number, number];
const hex = (h: string): RGB => {
  const c = Color3.FromHexString(h);
  return [c.r, c.g, c.b];
};

/** Height of the drawn sand at x,z (the beach mesh adds a little noise between the berm and the water). */
export function beachY(x: number, z: number) {
  const n = x > BEACH_X0 + 1 && x < shoreX(z) - 2 ? (vnoise(x * 0.4, z * 0.4) - 0.5) * 0.05 : 0;
  return sandY(x, z) + n;
}

/** The bhel-chana cart, where the lane comes down onto the sand. */
export const CART = { x: 106.2, z: 10.5, yaw: -Math.PI / 2 };
/** The nets drying on poles (and the fishermen mending them) north of the jetty. */
export const NETS = { x: 108.5, z: 62 };
/** The coconut-water seller's barrow, across the lane's mouth from the bhel cart. */
export const NARIYAL = { x: 104.6, z: -2.6 };
/** Coconut palms along the back of the beach (x, z, height, lean): clear of the lane's mouth, the carts and the jetty. */
export const PALMS: [number, number, number, number][] = [
  [102.2, -42, 7.8, 0.22], [103.6, -35.5, 6.6, 0.3], [101.8, -27, 8.6, 0.16], [103.2, -19.5, 7.2, 0.28],
  [102.0, -11, 8.2, 0.2], [103.9, 14.5, 6.9, 0.32], [101.9, 21, 8.8, 0.18], [103.4, 27.5, 7.4, 0.26],
  [102.3, 40.5, 8.0, 0.22], [103.8, 46, 6.4, 0.34], [101.9, 53, 8.4, 0.18], [103.1, 74, 7.6, 0.25],
  [102.0, 81.5, 8.9, 0.15], [103.7, 88, 6.8, 0.3],
];
/** Where the old man feeds the birds. */
export const FEEDER = { x: 119, z: -34 };

export interface Lamp {
  pos: Vector3;
}

export class Shore {
  readonly lamps: Lamp[] = [];
  /** the piles standing on the sand (people walk round them) */
  readonly piles: { x: number; z: number }[] = [];
  private lampMat: StandardMaterial;
  private haloMat: StandardMaterial;
  private spray: ParticleSystem | null = null;
  private sprayAt = new Vector3(ROCKS[ROCKS.length - 1][0], SEA_Y + 0.3, ROCKS[ROCKS.length - 1][1]);
  private t = 0;
  readonly mat: StandardMaterial;

  constructor(private scene: Scene, private low: boolean, boats: Boats) {
    const m = new StandardMaterial("shoreMat", scene);
    m.diffuseColor = Color3.White();
    m.specularColor = new Color3(0.05, 0.05, 0.05);
    m.backFaceCulling = false;
    m.twoSidedLighting = true;
    this.mat = m;
    this.lampMat = new StandardMaterial("shoreLampMat", scene);
    this.lampMat.disableLighting = true;
    this.lampMat.emissiveColor = new Color3(0.35, 0.3, 0.22);
    this.haloMat = new StandardMaterial("shoreHaloMat", scene);
    this.haloMat.disableLighting = true;
    this.haloMat.emissiveColor = new Color3(1, 0.75, 0.4);
    this.haloMat.alpha = 0;
    this.haloMat.alphaMode = 1;
    this.haloMat.disableDepthWrite = true;

    const g = new Geo();
    this.jetty(g);
    this.groyne();
    this.nets(g);
    this.cart(g);
    this.palms(g);
    this.nariyal(g);
    const mesh = g.mesh("shore", scene);
    mesh.material = m;
    mesh.receiveShadows = true;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    this.lampMeshes();
    this.beached(boats);
    this.decals();
    if (!low) this.spray = this.makeSpray();
  }

  // ------------------------------------------------------------------ the jetty

  private jetty(g: Geo) {
    const J = JETTY;
    const stone = hex("#b49a74");
    const stoneDark = hex("#8f7a5c");
    const plankA = hex("#8a6f52"), plankB = hex("#7a6148"), beam = hex("#5b4634");
    const pileDry = hex("#6e6253"), pileWet = hex("#2f3a2c");
    const rail = hex("#d8cfbf");
    const top = J.deckY;
    const halfW = J.w / 2;
    const headX0 = J.x2 - J.headL;
    // the ghat: steps up from the sand, a stone landing where the deck begins, low parapets
    const foot = beachY(J.x0, J.z);
    const n = J.steps;
    const tread = (J.x1 - J.x0) / n;
    for (let i = 0; i < n; i++) {
      const y1 = foot + ((top - foot) * (i + 1)) / n;
      const xa = J.x0 + tread * i;
      // each step a block of sandstone (a lighter nosing on the edge), the parapets stepping up beside it
      g.box(xa + tread / 2, (y1 - 0.6) / 2, J.z, tread, y1 + 0.6, J.w, i % 2 ? stone : hex("#bca27c"));
      g.box(xa + 0.04, y1 - 0.03, J.z, 0.08, 0.06, J.w, hex("#cdb48c"));
      for (const s of [1, -1]) g.box(xa + tread / 2, (y1 + 0.55 - 0.6) / 2, J.z + s * (halfW + 0.3), tread, y1 + 0.55 + 0.6, 0.6, i % 3 ? stoneDark : hex("#9a8466"));
    }
    // the landing where the deck begins, on its abutment
    g.box(J.x1 + 0.6, (top - 0.6) / 2, J.z, 1.2, top + 0.6, J.w + 1.2, hex("#a68d68"));
    for (const s of [1, -1]) g.box(J.x1 + 0.6, top + 0.27, J.z + s * (halfW + 0.3), 1.2, 0.55, 0.6, stoneDark);
    // the deck: planks across, on beams, on piles
    const deck = (xa: number, xb: number, w: number) => {
      let k = 0;
      for (let x = xa; x < xb - 0.01; x += 0.3) {
        const xe = Math.min(xb, x + 0.28);
        g.box((x + xe) / 2, top - 0.05, J.z, xe - x, 0.1, w, k++ % 2 ? plankA : plankB);
      }
    };
    deck(J.x1 + 1.2, headX0, J.w);
    deck(headX0, J.x2, J.headW);
    for (let x = J.x1 + 3; x < J.x2; x += 4) {
      const w = x > headX0 ? J.headW : J.w;
      g.box(x, top - 0.22, J.z, 0.25, 0.22, w + 0.3, beam);
      for (const s of x > headX0 ? [1, 0.33, -0.33, -1] : [1, -1]) {
        const pz = J.z + s * (w / 2 + 0.05);
        const bed = sandY(x, pz) - 0.3;
        const wetTop = SEA_Y + 0.45;
        if (wetTop > bed) g.cyl(x, bed, pz, 0.16, wetTop - bed, pileWet, 7);
        g.cyl(x, Math.max(bed, wetTop), pz, 0.15, top - 0.2 - Math.max(bed, wetTop), pileDry, 7);
        // the piles on the beach are solid, and people walking under the jetty go round them
        if (x < 133) {
          collider(this.scene, 0.34, top, 0.34, x, bed, pz);
          this.piles.push({ x, z: pz });
        }
      }
    }
    // rails: posts and two rails along both sides of the walk and round the head (bollards on the berth side)
    const railRun = (xa: number, za: number, xb: number, zb: number) => {
      const len = Math.hypot(xb - xa, zb - za);
      const steps = Math.max(1, Math.round(len / 2));
      for (let i = 0; i <= steps; i++) {
        const x = xa + ((xb - xa) * i) / steps, z = za + ((zb - za) * i) / steps;
        g.box(x, top + 0.5, z, 0.1, 1.0, 0.1, rail);
      }
      for (const h of [0.55, 1.0]) g.rod([xa, top + h, za], [xb, top + h, zb], 0.035, rail);
    };
    const zN = J.z + halfW, zS = J.z - halfW;
    railRun(J.x1 + 1.2, zN, headX0, zN);
    railRun(J.x1 + 1.2, zS, headX0, zS);
    railRun(headX0, J.z + J.headW / 2, headX0, zN);
    railRun(headX0, J.z - J.headW / 2, headX0, zS);
    railRun(headX0, J.z - J.headW / 2, J.x2, J.z - J.headW / 2);
    railRun(J.x2, J.z - J.headW / 2, J.x2, J.z + J.headW / 2);
    railRun(headX0, J.z + J.headW / 2, J.x2, J.z + J.headW / 2);
    for (const x of [headX0 + 1, J.x2 - 1]) g.cyl(x, top, J.z + J.headW / 2 - 0.3, 0.14, 0.45, hex("#2b2b2b"), 8);
    // a coil of rope and a couple of crates on the head
    g.cyl(J.x2 - 3, top, J.z + 2.5, 0.35, 0.12, hex("#c9b48a"), 10, 0.3);
    g.box(J.x2 - 2, top + 0.25, J.z - 3, 0.7, 0.5, 0.5, hex("#6d8a96"));
    g.box(J.x2 - 2.1, top + 0.68, J.z - 3, 0.55, 0.36, 0.45, hex("#a0522d"));

    // colliders: the steps' ramp, the deck, the rails, and under the deck (no walking beneath it)
    const rampLen = Math.hypot(J.x1 - J.x0, top - foot);
    const ramp = MeshBuilder.CreateBox("jettyRamp", { width: rampLen + 0.4, height: 0.2, depth: J.w }, this.scene);
    ramp.position.set((J.x0 + J.x1) / 2, (foot + top) / 2 - 0.1, J.z);
    ramp.rotation.z = Math.atan2(top - foot, J.x1 - J.x0);
    ramp.isVisible = false;
    ramp.metadata = { ...(ramp.metadata ?? {}), ground: true };
    addStatic(ramp);
    collider(this.scene, headX0 - J.x1, 0.4, J.w, (J.x1 + headX0) / 2, top - 0.4, J.z);
    collider(this.scene, J.headL, 0.4, J.headW, (headX0 + J.x2) / 2, top - 0.4, J.z);
    collider(this.scene, headX0 - J.x1, 1.4, 0.2, (J.x1 + headX0) / 2, top, zN + 0.1);
    collider(this.scene, headX0 - J.x1, 1.4, 0.2, (J.x1 + headX0) / 2, top, zS - 0.1);
    collider(this.scene, J.headL, 1.4, 0.2, (headX0 + J.x2) / 2, top, J.z + J.headW / 2 + 0.1);
    collider(this.scene, J.headL, 1.4, 0.2, (headX0 + J.x2) / 2, top, J.z - J.headW / 2 - 0.1);
    collider(this.scene, 0.2, 1.4, J.headW, J.x2 + 0.1, top, J.z);
    collider(this.scene, 0.2, 1.4, J.headW / 2 - halfW, headX0 - 0.1, top, (J.z + J.headW / 2 + zN) / 2);
    collider(this.scene, 0.2, 1.4, J.headW / 2 - halfW, headX0 - 0.1, top, (J.z - J.headW / 2 + zS) / 2);
    // closed underneath only where it crosses the town's bound in the surf (on the beach you walk under it)
    bound(this.scene, 4, top - 0.15 + 4, J.w + 0.4, 133, -4, J.z);
    for (const s of [1, -1]) collider(this.scene, J.x1 + 1.2 - J.x0, top + 0.55, 0.6, (J.x0 + J.x1 + 1.2) / 2, 0, J.z + s * (halfW + 0.3));
    collider(this.scene, 1.2, top, J.w + 1.2, J.x1 + 0.6, -0.4, J.z);
    Stairs.add({ axis: "x", a0: J.x0, a1: J.x1, c0: J.z - halfW, c1: J.z + halfW, y0: foot, y1: top, n });

    // lamps: along both sides of the walk, and on the head
    for (let x = J.x1 + 4; x < headX0; x += 12) this.lamps.push({ pos: new Vector3(x, top + 2.55, (x / 12) % 2 < 1 ? zN : zS) });
    this.lamps.push({ pos: new Vector3(J.x2 - 0.3, top + 2.55, J.z - J.headW / 2 + 0.3) }, { pos: new Vector3(J.x2 - 0.3, top + 2.55, J.z + J.headW / 2 - 0.3) });
    for (const l of this.lamps) {
      g.cyl(l.pos.x, top + 1.0, l.pos.z, 0.06, 1.45, hex("#3a3a3a"), 6);
      g.box(l.pos.x, l.pos.y + 0.28, l.pos.z, 0.34, 0.06, 0.34, hex("#2a2a2a"));
    }
  }

  // ------------------------------------------------------------------ the groyne

  private groyne() {
    // a lumpy rock: an icosphere pushed about by noise, wet and dark low down, paler and crusted above
    const g = new Geo();
    const R = rng(4219);
    const t = (1 + Math.sqrt(5)) / 2;
    const v0 = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
    const f0 = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
    const lump = (p: number[]) => {
      const l = Math.hypot(p[0], p[1], p[2]);
      const q = p.map((v) => v / l);
      const k = 0.78 + 0.4 * vnoise(q[0] * 2.1 + 5, q[2] * 2.1 + q[1] * 1.3);
      return [q[0] * k, q[1] * k * 0.72, q[2] * k];
    };
    for (const [a, b, c] of f0) {
      const A = v0[a], B = v0[b], C = v0[c];
      const mid = (P: number[], Q: number[]) => P.map((v, i) => (v + Q[i]) / 2);
      for (const [p, q, r] of [[A, mid(A, B), mid(C, A)], [mid(A, B), B, mid(B, C)], [mid(C, A), mid(B, C), C], [mid(A, B), mid(B, C), mid(C, A)]]) {
        const P = lump(p), Q = lump(q), Rr = lump(r);
        const yc = (P[1] + Q[1] + Rr[1]) / 3;
        const col: RGB = yc < -0.05 ? [0.2, 0.22, 0.19] : yc < 0.25 ? [0.33, 0.31, 0.28] : [0.45, 0.42, 0.37];
        g.tri(P, Q, Rr, col);
      }
    }
    const rock = g.mesh("groyneRock", this.scene);
    rock.material = this.mat;
    rock.isPickable = false;
    const buf = new Float32Array(ROCKS.length * 16);
    ROCKS.forEach(([x, z, r], i) => {
      const y = sandY(x, z) + r * 0.25;
      const q = Quaternion.RotationYawPitchRoll(R() * 6.28, (R() - 0.5) * 0.4, (R() - 0.5) * 0.4);
      Matrix.Compose(new Vector3(r * (0.9 + R() * 0.3), r, r * (0.9 + R() * 0.3)), q, new Vector3(x, y, z)).copyToArray(buf, i * 16);
      // the ones you can walk up to are solid
      if (x < 133) {
        const s = MeshBuilder.CreateSphere("rockCol", { diameter: r * 1.7, segments: 4 }, this.scene);
        s.position.set(x, y, z);
        s.isVisible = false;
        addStatic(s, PhysicsShapeType.SPHERE);
      }
    });
    rock.thinInstanceSetBuffer("matrix", buf, 16, true);
    rock.receiveShadows = true;
  }

  // ------------------------------------------------------------------ nets, baskets

  private nets(g: Geo) {
    const bamboo = hex("#b9a06a");
    const net = hex("#3f6b5a"), netB = hex("#6b5a3f"), float = hex("#f06a1c"), floatW = hex("#eeeeee");
    // three frames of nets hung to dry: two poles, a sagging net between them
    for (let f = 0; f < 3; f++) {
      const z0 = NETS.z - 6 + f * 5.5;
      const x = NETS.x + (f % 2) * 0.8;
      const z1 = z0 + 4.2;
      const y0 = beachY(x, z0), y1 = beachY(x, z1);
      g.cyl(x, y0 - 0.2, z0, 0.05, 2.5, bamboo, 5);
      g.cyl(x, y1 - 0.2, z1, 0.05, 2.5, bamboo, 5);
      g.rod([x, y0 + 2.15, z0], [x, y1 + 2.15, z1], 0.015, hex("#d8cfb0"));
      // the net: a see-through curtain sagging between the poles, ragged at the bottom (its own mesh, below)
      const cols = 10;
      const sag = (u: number) => 0.25 * Math.sin(u * Math.PI);
      const hang = (u: number) => 1.6 + 0.25 * Math.sin(u * 9 + f);
      const P = (u: number, down: number) => [x + 0.05 * Math.sin(u * 7), y0 + (y1 - y0) * u + 2.1 - sag(u) - down, z0 + (z1 - z0) * u];
      const c = f === 1 ? netB : net;
      for (let i = 0; i <= cols; i++) {
        const u = i / cols;
        for (const [down, v] of [[0, 0], [hang(u), 1]] as const) {
          const q = P(u, down);
          this.netPos.push(q[0], q[1], q[2]);
          this.netUV.push(u * 4.2 * 3, v * hang(u) * 3);
          this.netCol.push(c[0], c[1], c[2], 1);
        }
        if (i < cols) {
          const a = this.netPos.length / 3 - 2;
          this.netIdx.push(a, a + 1, a + 3, a, a + 3, a + 2);
        }
        // floats along the top
        if (i % 2 === 0 && i < cols) g.ball(P(u + 0.05, 0)[0], P(u + 0.05, 0)[1] - 0.05, P(u + 0.05, 0)[2], 0.07, i % 4 ? floatW : float, 6);
      }
    }
    this.netMesh();
    // nets heaped on the sand, baskets, a plastic crate
    for (const [dx, dz, r, c] of [[2.4, -2, 0.7, net], [2.9, 3.5, 0.55, netB], [1.8, 9, 0.6, net]] as [number, number, number, RGB][]) {
      const x = NETS.x + dx, z = NETS.z + dz;
      g.ball(x, beachY(x, z) + 0.02, z, r, c, 8, 0.4);
    }
    for (const [dx, dz] of [[3.6, 0.5], [4.1, 1.4], [-1.2, 6]]) {
      const x = NETS.x + dx, z = NETS.z + dz;
      g.cyl(x, beachY(x, z), z, 0.28, 0.32, hex("#9c7b4a"), 8, 0.34);
    }
    const cx = NETS.x + 3.4, cz = NETS.z - 3.6;
    g.box(cx, beachY(cx, cz) + 0.18, cz, 0.6, 0.36, 0.42, hex("#1f6fb2"));
  }

  private netPos: number[] = [];
  private netUV: number[] = [];
  private netCol: number[] = [];
  private netIdx: number[] = [];

  /** The hanging nets: knotted mesh you can see through (a small tiled cut-out texture). */
  private netMesh() {
    const S = 32;
    const tex = new DynamicTexture("netTex", { width: S, height: S }, this.scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, S, S);
    ctx.strokeStyle = "rgba(255,255,255,1)";
    ctx.lineWidth = 2;
    // diamond mesh
    ctx.beginPath();
    ctx.moveTo(0, S / 2);
    ctx.lineTo(S / 2, 0);
    ctx.lineTo(S, S / 2);
    ctx.lineTo(S / 2, S);
    ctx.closePath();
    ctx.stroke();
    tex.update();
    tex.hasAlpha = true;
    tex.wrapU = Texture.WRAP_ADDRESSMODE;
    tex.wrapV = Texture.WRAP_ADDRESSMODE;
    const mat = new StandardMaterial("netMat", this.scene);
    mat.diffuseTexture = tex as unknown as Texture;
    mat.diffuseTexture.hasAlpha = true;
    mat.backFaceCulling = false;
    mat.twoSidedLighting = true;
    mat.specularColor = Color3.Black();
    const m = new Mesh("dryingNets", this.scene);
    const vd = new VertexData();
    vd.positions = this.netPos;
    vd.indices = this.netIdx;
    vd.uvs = this.netUV;
    vd.colors = this.netCol;
    const n: number[] = [];
    VertexData.ComputeNormals(this.netPos, this.netIdx, n);
    vd.normals = n;
    vd.applyToMesh(m);
    m.material = mat;
    m.isPickable = false;
    m.freezeWorldMatrix();
  }

  // ------------------------------------------------------------------ the bhel-chana cart

  private cart(g: Geo) {
    const { x, z } = CART;
    const y = beachY(x, z);
    const wood = hex("#8a5a2b"), steel = hex("#c9ccce"), red = hex("#b03a2e");
    // a handcart: the bed on two big wheels and a stand, a glass box of puffed rice, steel pots, the umbrella
    g.box(x, y + 0.85, z, 1.0, 0.1, 1.8, wood);
    g.box(x, y + 0.55, z, 0.95, 0.5, 1.7, red);
    for (const s of [1, -1]) {
      // a bicycle-style wheel: the rim and tyre, six spokes, the hub
      const wx = x + s * 0.55, wy = y + 0.41, wz = z - 0.4, wr = 0.39;
      const at = (a: number, r: number) => [wx, wy + Math.cos(a) * r, wz + Math.sin(a) * r];
      for (let k = 0; k < 14; k++) g.rod(at((k / 14) * Math.PI * 2, wr), at(((k + 1) / 14) * Math.PI * 2, wr), 0.025, hex("#1e1e1e"));
      for (let k = 0; k < 6; k++) g.rod(at((k / 6) * Math.PI * 2, 0.04), at((k / 6) * Math.PI * 2, wr), 0.008, hex("#9a9a9a"));
      g.box(wx, wy, wz, 0.1, 0.08, 0.08, hex("#444444"));
    }
    g.box(x, y + 0.41, z - 0.4, 1.1, 0.04, 0.04, hex("#555555")); // the axle
    g.box(x, y + 0.2, z + 0.75, 0.1, 0.4, 0.1, wood);
    g.box(x, y + 1.08, z - 0.35, 0.8, 0.36, 0.6, hex("#dfe9ea")); // the glass case
    g.box(x, y + 1.0, z - 0.35, 0.74, 0.18, 0.54, hex("#e8d6a0")); // kurmura inside
    for (const [dx, dz, r] of [[-0.25, 0.3, 0.14], [0.05, 0.35, 0.12], [0.3, 0.28, 0.1], [-0.2, 0.7, 0.11], [0.2, 0.72, 0.13]]) g.cyl(x + dx, y + 0.9, z + dz, r, 0.2, steel, 8);
    g.cyl(x, y + 0.9, z + 0.1, 0.03, 1.6, hex("#444444"), 5);
    // the umbrella, in stripes
    for (let k = 0; k < 8; k++) {
      const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2;
      g.sheet([[x, y + 2.75, z + 0.1], [x + Math.cos(a0) * 1.3, y + 2.3, z + 0.1 + Math.sin(a0) * 1.3], [x + Math.cos(a1) * 1.3, y + 2.3, z + 0.1 + Math.sin(a1) * 1.3]], k % 2 ? hex("#f2c14e") : hex("#d1495b"));
    }
    this.lamps.push({ pos: new Vector3(x + 0.35, y + 1.45, z - 0.8) });
    g.cyl(x + 0.35, y + 1.3, z - 0.8, 0.07, 0.12, hex("#6b4c2a"), 6);
    const board = sign(this.scene, ["ભેળ · ચણા", "Bhel · Chana · Sing"], 1.0, 0.42, new Vector3(x - 0.51, y + 0.62, z), -Math.PI / 2, "#7b241c");
    board.isPickable = false;
    collider(this.scene, 1.1, 1.1, 1.9, x, y, z);
  }

  // ------------------------------------------------------------------ coconut palms

  /**
   * A row of coconut palms along the back of the sand, as on any beach of this coast: tall ringed trunks curving out
   * towards the sea, a crown of drooping fronds (a dry brown one hanging among them), a bunch of coconuts under it.
   */
  private palms(g: Geo) {
    const R = rng(3107);
    const bark = hex("#7d6b55"), ring = hex("#5e5040"), nut = hex("#5f7d2a"), nutOld = hex("#8a6a3a");
    const greens = [hex("#3d6b2c"), hex("#4f7d31"), hex("#5a8a36"), hex("#466f2a")];
    for (const [x, z, H, lean] of PALMS) {
      const y = beachY(x, z);
      const dir = Math.PI / 2 + (R() - 0.5) * 0.7; // leaning seaward (+x), a little to either side
      const dx = Math.sin(dir), dz = Math.cos(dir);
      // the trunk: a curve, straight at the foot and leaning more towards the top
      const N = 9;
      const at = (t: number) => {
        const off = lean * H * t * t;
        return [x + dx * off, y + H * t, z + dz * off];
      };
      for (let i = 0; i < N; i++) {
        const a = at(i / N), b = at((i + 1) / N);
        const r = 0.2 - 0.07 * (i / N);
        g.rod(a, b, r, i % 2 ? bark : ring);
      }
      g.cyl(x, y - 0.05, z, 0.3, 0.35, ring, 7, 0.2); // the root flare
      const top = at(1);
      // the crown: fronds round the top, arching out and drooping, leaflets either side of the rib
      const n = 10 + Math.floor(R() * 3);
      for (let f = 0; f < n; f++) {
        const a = (f / n) * Math.PI * 2 + R() * 0.3;
        const ux = Math.cos(a), uz = Math.sin(a);
        const L = 2.6 + R() * 1.1;
        const rise = 0.5 + R() * 0.5; // how far up the frond reaches before it droops
        const dry = f === 3 && R() < 0.7;
        const col = dry ? hex("#8a7647") : greens[Math.floor(R() * greens.length)];
        const pt = (t: number) => {
          const h = dry ? -2.2 * t : rise * Math.sin(t * Math.PI * 0.75) - 1.4 * t * t;
          const out = dry ? L * 0.35 * t : L * t;
          return [top[0] + ux * out, top[1] + h, top[2] + uz * out];
        };
        const S = 6;
        for (let s = 0; s < S; s++) {
          const t0 = s / S, t1 = (s + 1) / S;
          const p0 = pt(t0), p1 = pt(t1);
          const w0 = 0.55 * Math.sin(Math.max(0.15, t0) * Math.PI) * (dry ? 0.4 : 1), w1 = 0.55 * Math.sin(Math.max(0.15, t1) * Math.PI) * (dry ? 0.4 : 1);
          // the leaflets hang a little below the rib on each side (a shallow V)
          for (const side of [1, -1]) {
            const sx = -uz * side, sz = ux * side;
            g.quad(p0, p1, [p1[0] + sx * w1, p1[1] - 0.16 * w1, p1[2] + sz * w1], [p0[0] + sx * w0, p0[1] - 0.16 * w0, p0[2] + sz * w0], col);
          }
        }
      }
      // the coconuts, bunched under the crown
      const k = 3 + Math.floor(R() * 4);
      for (let c = 0; c < k; c++) {
        const a = (c / k) * Math.PI * 2 + R();
        g.ball(top[0] + Math.cos(a) * 0.22, top[1] - 0.25 - R() * 0.15, top[2] + Math.sin(a) * 0.22, 0.12, R() < 0.3 ? nutOld : nut, 6);
      }
      collider(this.scene, 0.42, 2.2, 0.42, x, y, z);
      this.piles.push({ x, z }); // (people walking on the sand go round the trunk)
    }
  }

  /** The coconut-water seller's barrow: green coconuts heaped on it and on a sack beside, a sickle, a shade. */
  private nariyal(g: Geo) {
    const { x, z } = NARIYAL;
    const y = beachY(x, z);
    const R = rng(3111);
    const wood = hex("#7a5230"), green = [hex("#5f8a2a"), hex("#6f9a30"), hex("#557d26")], sack = hex("#b9a27a");
    // the barrow: a plank bed on four legs, waist high
    g.box(x, y + 0.72, z, 1.0, 0.08, 1.6, wood);
    for (const [sx, sz] of [[-0.42, -0.7], [0.42, -0.7], [-0.42, 0.7], [0.42, 0.7]]) g.box(x + sx, y + 0.34, z + sz, 0.07, 0.68, 0.07, wood);
    // the heap on it: a pyramid of coconuts
    for (let layer = 0; layer < 3; layer++) {
      const nx = 3 - layer, nz = 5 - layer;
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < nz; j++) {
          const cx = x + (i - (nx - 1) / 2) * 0.26 + (R() - 0.5) * 0.04;
          const cz = z + (j - (nz - 1) / 2) * 0.28 + (R() - 0.5) * 0.04;
          g.ball(cx, y + 0.89 + layer * 0.2, cz, 0.13, green[Math.floor(R() * 3)], 10, 1.15);
        }
    }
    // more on a sack on the sand, and a few cut ones (the white tops) by the seller's place
    g.box(x - 1.0, y + 0.03, z + 0.3, 0.9, 0.06, 0.8, sack);
    for (let i = 0; i < 9; i++) g.ball(x - 1.0 + (R() - 0.5) * 0.7, y + 0.16, z + 0.3 + (R() - 0.5) * 0.6, 0.13, green[i % 3], 10, 1.15);
    for (let i = 0; i < 3; i++) g.cyl(x + 0.32, y + 0.76, z - 0.45 + i * 0.2, 0.06, 0.03, hex("#efe9d8"), 6);
    g.rod([x + 0.25, y + 0.77, z + 0.55], [x + 0.3, y + 0.77, z + 0.85], 0.015, hex("#3a3a3a")); // the sickle's blade
    // a big shade on a pole, in faded blue and white
    g.cyl(x - 0.2, y + 0.76, z, 0.03, 1.9, hex("#444444"), 5);
    for (let k = 0; k < 8; k++) {
      const a0 = (k / 8) * Math.PI * 2, a1 = ((k + 1) / 8) * Math.PI * 2;
      g.sheet([[x - 0.2, y + 2.8, z], [x - 0.2 + Math.cos(a0) * 1.4, y + 2.35, z + Math.sin(a0) * 1.4], [x - 0.2 + Math.cos(a1) * 1.4, y + 2.35, z + Math.sin(a1) * 1.4]], k % 2 ? hex("#e8eef2") : hex("#3d7fb0"));
    }
    const board = sign(this.scene, ["નારિયેળ પાણી", "Nariyal Pani · ₹40"], 0.95, 0.4, new Vector3(x - 0.51, y + 0.5, z), -Math.PI / 2, "#1d6b4a");
    board.isPickable = false;
    collider(this.scene, 1.05, 1.1, 1.65, x, y, z);
  }

  // ------------------------------------------------------------------ lamps

  private lampMeshes() {
    const core = MeshBuilder.CreateSphere("shoreLamp", { diameter: 0.2, segments: 4 }, this.scene);
    const halo = MeshBuilder.CreateSphere("shoreLampHalo", { diameter: 0.85, segments: 6 }, this.scene);
    core.material = this.lampMat;
    halo.material = this.haloMat;
    const buf = new Float32Array(this.lamps.length * 16);
    this.lamps.forEach((l, i) => Matrix.Translation(l.pos.x, l.pos.y, l.pos.z).copyToArray(buf, i * 16));
    for (const m of [core, halo]) {
      m.thinInstanceSetBuffer("matrix", buf.slice(), 16, true);
      m.isPickable = false;
    }
  }

  // ------------------------------------------------------------------ boats on the sand

  private beached(boats: Boats) {
    // north of the jetty by the nets, and a couple south of the lane
    const spots: [number, number, number, number][] = [
      [113.5, 50, 1.35, 0.12], [114.2, 56.5, 1.5, -0.1], [112.8, 72, 1.25, 0.14], [114.8, 78.5, 1.65, -0.13],
      [115.5, -14, 1.55, 0.11], [114.6, -21, 1.4, -0.12],
    ];
    const n = this.low ? 4 : spots.length;
    for (let i = 0; i < n; i++) {
      const [x, z, yaw, roll] = spots[i];
      boats.addBeached("fishing", x, beachY(x, z) + 0.42, z, yaw, roll);
      const c = MeshBuilder.CreateBox("beachedCol", { width: 2.2, height: 1.4, depth: 8.6 }, this.scene);
      c.position.set(x, beachY(x, z) + 0.5, z);
      c.rotation.y = yaw;
      c.isVisible = false;
      addStatic(c);
    }
    const rows: [number, number, number][] = [[118.5, -42, 0.4], [117.8, 88, -0.6]];
    for (const [x, z, yaw] of rows) {
      boats.addBeached("row", x, beachY(x, z) + 0.2, z, yaw, 0.1);
      collider(this.scene, 1.3, 0.8, 4.3, x, beachY(x, z), z, 0, yaw);
    }
  }

  // ------------------------------------------------------------------ shells, seaweed, wrack, footprints

  private decals() {
    const S = 64;
    const tex = new DynamicTexture("beachDecals", { width: S * 4, height: S }, this.scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, S * 4, S);
    const R = rng(311);
    // 0: shells
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = ["#f3e9dc", "#e8c9b5", "#f6f0e6", "#d9b8a0"][i % 4];
      ctx.beginPath();
      ctx.ellipse(8 + R() * 48, 8 + R() * 48, 2 + R() * 4, 1.5 + R() * 3, R() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // 1: seaweed
    ctx.strokeStyle = "#2f4a26";
    ctx.lineWidth = 3;
    for (let i = 0; i < 7; i++) {
      ctx.beginPath();
      let px = S + 10 + R() * 44, py = 10 + R() * 44;
      ctx.moveTo(px, py);
      for (let k = 0; k < 5; k++) ctx.lineTo((px += (R() - 0.5) * 14), (py += (R() - 0.5) * 14));
      ctx.stroke();
    }
    ctx.fillStyle = "#3b5a2c";
    for (let i = 0; i < 5; i++) ctx.fillRect(S + 14 + R() * 36, 14 + R() * 36, 4, 4);
    // 2: a pair of bare footprints (darker, pressed sand)
    ctx.fillStyle = "rgba(95,75,52,0.55)";
    for (const [cx, cy, fl] of [[2 * S + 22, 40, 1], [2 * S + 42, 22, -1]] as [number, number, number][]) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, 5, 10, 0.1 * fl, 0, Math.PI * 2);
      ctx.fill();
      for (let k = 0; k < 5; k++) {
        ctx.beginPath();
        ctx.arc(cx - 4 + k * 2 * fl * 0 + k * 2, cy - 12 - (k === 0 ? 1 : 0), 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // 3: wrack: twigs, a coconut husk, bits of weed
    ctx.strokeStyle = "#6b5236";
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      const px = 3 * S + 8 + R() * 48, py = 8 + R() * 48;
      ctx.moveTo(px, py);
      ctx.lineTo(px + (R() - 0.5) * 30, py + (R() - 0.5) * 30);
      ctx.stroke();
    }
    ctx.fillStyle = "#5a4024";
    ctx.beginPath();
    ctx.ellipse(3 * S + 32, 32, 8, 6, 0.5, 0, Math.PI * 2);
    ctx.fill();
    tex.update();
    tex.hasAlpha = true;
    const mat = new StandardMaterial("beachDecalMat", this.scene);
    mat.diffuseTexture = tex as unknown as Texture;
    mat.diffuseTexture.hasAlpha = true;
    mat.useAlphaFromDiffuseTexture = true;
    mat.specularColor = Color3.Black();
    mat.zOffset = -2;
    mat.backFaceCulling = false;

    const quad = (cell: number, name: string) => {
      const m = new Mesh(name, this.scene);
      const vd = new VertexData();
      vd.positions = [-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5];
      vd.indices = [0, 2, 1, 0, 3, 2];
      vd.normals = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0];
      const u0 = cell / 4 + 0.002, u1 = (cell + 1) / 4 - 0.002;
      vd.uvs = [u0, 0, u1, 0, u1, 1, u0, 1];
      vd.applyToMesh(m);
      m.material = mat;
      m.isPickable = false;
      m.receiveShadows = true;
      m.alwaysSelectAsActiveMesh = true;
      m.doNotSyncBoundingInfo = true;
      return m;
    };
    const place = (m: Mesh, list: [number, number, number, number][]) => {
      const buf = new Float32Array(Math.max(1, list.length) * 16);
      list.forEach(([x, z, yaw, s], i) => Matrix.Compose(new Vector3(s, 1, s), Quaternion.RotationYawPitchRoll(yaw, 0, 0), new Vector3(x, beachY(x, z) + 0.015, z)).copyToArray(buf, i * 16));
      m.thinInstanceSetBuffer("matrix", buf, 16, true);
    };
    const k = this.low ? 0.5 : 1;
    const shells: [number, number, number, number][] = [];
    const weed: [number, number, number, number][] = [];
    const wrack: [number, number, number, number][] = [];
    const feet: [number, number, number, number][] = [];
    const D = rng(902);
    // shells scattered over the damp and wet sand; seaweed and wrack along the tide line
    for (let i = 0; i < 90 * k; i++) {
      const z = -110 + D() * 220;
      const x = shoreX(z) - 2 - D() * 12;
      if (Math.abs(z - JETTY.z) < 3) continue;
      shells.push([x, z, D() * 6.3, 0.35 + D() * 0.35]);
    }
    for (let i = 0; i < 110 * k; i++) {
      const z = -115 + D() * 230;
      const x = shoreX(z) - 11.5 + (D() - 0.5) * 2.2;
      if (Math.abs(z - JETTY.z) < 3) continue;
      (i % 3 ? weed : wrack).push([x, z, D() * 6.3, 0.6 + D() * 0.6]);
    }
    // footprints: trails down from the lane to the water, and along the damp sand
    const trail = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const yaw = Math.atan2(x1 - x0, z1 - z0);
      for (let s = 0; s < len; s += 1.35) {
        const x = x0 + ((x1 - x0) * s) / len + (D() - 0.5) * 0.15, z = z0 + ((z1 - z0) * s) / len + (D() - 0.5) * 0.15;
        if (x > shoreX(z) - 2.5) break; // the sea has washed them away
        feet.push([x, z, yaw + (D() - 0.5) * 0.2, 0.32]);
      }
    };
    for (let i = 0; i < (this.low ? 4 : 9); i++) {
      const z0 = 4 + (D() - 0.5) * 5;
      const z1 = z0 + (D() - 0.5) * 50;
      trail(BEACH_X0 + 1, z0, shoreX(z1), z1);
    }
    for (let i = 0; i < (this.low ? 3 : 6); i++) {
      const za = -90 + D() * 120;
      const zb = za + (D() < 0.5 ? 1 : -1) * (30 + D() * 50);
      trail(shoreX(za) - 4 - D() * 3, za, shoreX(zb) - 4 - D() * 3, zb);
    }
    place(quad(0, "beachShells"), shells);
    place(quad(1, "beachWeed"), weed);
    place(quad(2, "beachFeet"), feet);
    place(quad(3, "beachWrack"), wrack);
  }

  // ------------------------------------------------------------------ spray off the rocks

  private makeSpray() {
    const dot = new DynamicTexture("rockSprayDot", { width: 32, height: 32 }, this.scene, false);
    const ctx = dot.getContext() as unknown as CanvasRenderingContext2D;
    const grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, "rgba(255,255,255,0.95)");
    grad.addColorStop(0.5, "rgba(240,250,255,0.5)");
    grad.addColorStop(1, "rgba(240,250,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 32);
    dot.hasAlpha = true;
    dot.update();
    const ps = new ParticleSystem("rockSpray", 220, this.scene);
    ps.particleTexture = dot as unknown as Texture;
    ps.color1 = new Color4(0.97, 0.99, 1, 0.75);
    ps.color2 = new Color4(0.88, 0.94, 0.97, 0.5);
    ps.colorDead = new Color4(0.85, 0.93, 0.96, 0);
    ps.minSize = 0.3;
    ps.maxSize = 1.4;
    ps.minLifeTime = 0.6;
    ps.maxLifeTime = 1.5;
    ps.minEmitPower = 2.5;
    ps.maxEmitPower = 6;
    ps.gravity = new Vector3(Wind.dirX * 2, -7, Wind.dirZ * 2);
    ps.createBoxEmitter(new Vector3(-1.5, 2.5, -1), new Vector3(0.5, 4, 1), new Vector3(-3, 0, -2.5), new Vector3(3, 0.5, 2.5));
    ps.emitter = this.sprayAt;
    ps.emitRate = 0;
    ps.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    ps.start();
    return ps;
  }

  /** Lamps by the hour, spray off the rocks as the waves hit (only with someone near enough to see it). */
  update(dt: number, focus: Vector3, dark: number, seaT: number) {
    this.t += dt;
    const lit = Math.min(1, Math.max(0, (dark - 0.15) / 0.5));
    this.lampMat.emissiveColor.set(0.35 + 0.65 * lit, 0.3 + 0.5 * lit, 0.22 + 0.2 * lit);
    this.haloMat.alpha = 0.13 * lit;
    if (this.spray) {
      const near = Math.hypot(focus.x - 130, focus.z - ROCKS[0][1]) < 130;
      // the burst as each swell reaches the groyne (in step with the foam in the sea's shader)
      const burst = Math.pow(Math.max(0, Math.sin((seaT * Math.PI * 2) / WAVE_PERIOD + 1.2)), 3);
      // the spray moves from rock to rock along the seaward end
      const i = ROCKS.length - 1 - (Math.floor(seaT / WAVE_PERIOD) % 5);
      this.sprayAt.set(ROCKS[i][0], SEA_Y + 0.2, ROCKS[i][1]);
      this.spray.emitRate = near ? burst * 260 * (0.6 + Wind.gust) : 0;
    }
  }
}

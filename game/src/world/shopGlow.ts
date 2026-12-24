import { Color3, Constants, DynamicTexture, Matrix, Mesh, type Material, type Scene, StandardMaterial, VertexData } from "@babylonjs/core";

/**
 * The light inside the bazaar's shops (cheap enough for phones: no extra real lights).
 *
 * A shop is a deep room under a slab, so by evening the street's light never reaches its back wall: what makes it read
 * as open is its tube light. Here that is faked three ways, all driven from ShopLife each frame:
 *  - the inside surfaces (the stock on the shelves, the painted wall of goods, the steel shelves, the floor and the
 *    slab's underside) have their own materials whose emissive rises with the tubes, tinted the tube's cool white;
 *  - each lit shop throws a soft pool of light over its floor and out across the pavement to the street (one
 *    thin-instanced additive quad for the whole bazaar, each shop's brightness its instance colour);
 *  - the tubes themselves are bright enough to bloom (ShopLife).
 * ShopFronts builds the interiors with these materials before District merges the town; the merge keeps them apart.
 */
export interface ShopGlowMats {
  /** the 3D stock on the shelves (vertex-coloured, so the whole bazaar's stock is one draw) */
  stock: StandardMaterial;
  steel: StandardMaterial;
  floor: StandardMaterial;
  ceil: StandardMaterial;
  /** clones of the sign atlas pages that the painted walls of goods sit on */
  atlas: Map<Material, StandardMaterial>;
}

const TUBE = new Color3(0.93, 0.97, 1.0);
const reg = new WeakMap<Scene, ShopGlowMats>();

function flat(scene: Scene, name: string, hex: string) {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = Color3.FromHexString(hex);
  m.specularColor = new Color3(0.04, 0.04, 0.04);
  return m;
}

export function shopGlowMats(scene: Scene): ShopGlowMats {
  let g = reg.get(scene);
  if (g) return g;
  const stock = new StandardMaterial("shopStockMat", scene);
  stock.diffuseColor = Color3.White();
  stock.specularColor = new Color3(0.12, 0.12, 0.12);
  g = { stock, steel: flat(scene, "shopSteelMat", "#b7bec2"), floor: flat(scene, "shopFloorMat", "#a89a84"), ceil: flat(scene, "shopCeilMat", "#e4ddcf"), atlas: new Map() };
  reg.set(scene, g);
  return g;
}

/** The inside copy of a sign atlas page's material (same picture, its own glow). */
export function interiorAtlas(scene: Scene, page: Material): StandardMaterial {
  const g = shopGlowMats(scene);
  let m = g.atlas.get(page);
  if (!m) {
    m = (page as StandardMaterial).clone(`${page.name}_inside`) as StandardMaterial;
    g.atlas.set(page, m);
  }
  return m;
}

/**
 * How lit the insides are: `tube` 0..1 (the shops' tubes, on average), `dark` 0..1 (how dark the street is: the
 * glow shows most against an evening street).
 */
export function setShopGlow(scene: Scene, tube: number, dark: number) {
  const g = reg.get(scene);
  if (!g) return;
  // a little light inside by day too (the slab's shade is not black), the tubes on top
  const k = 0.12 + tube * (0.32 + 0.22 * dark);
  g.stock.emissiveColor.copyFrom(TUBE).scaleInPlace(k * 1.05);
  for (const m of [g.steel, g.floor, g.ceil]) m.emissiveColor.set(m.diffuseColor.r * TUBE.r * k, m.diffuseColor.g * TUBE.g * k, m.diffuseColor.b * TUBE.b * k);
  // the ceiling right over the tube catches the most
  g.ceil.emissiveColor.scaleInPlace(1.5);
  for (const m of g.atlas.values()) m.emissiveColor.set(0.35 + k * 0.9, 0.35 + k * 0.95, 0.35 + k);
}

/** One pool per shop: (x, z) the middle of its back wall on the ground, `w` across the room, `yaw` turning the pool
 *  to run out of the shop. */
export interface PoolSpot {
  x: number;
  z: number;
  w: number;
  yaw: number;
}

/** How far a pool runs out from the back wall, and where the earth in front of the shops steps up to the paving
 *  (the pool steps with it, so it lies on both). The earth strip's top is at 0.05 and the paving's dust decals reach
 *  0.104, so the pool sits just above each (else it flickers under them). */
export const POOL = { d: 5.0, step: 3.45, low: 0.07, high: 0.116 };

/** The pool's shape, 1 m across: the low part over the room and the earth strip, a riser, the high part on the
 *  paving; v runs 0 at the back wall .. 1 at the far edge. */
function poolMesh(scene: Scene) {
  const { d, step, low, high } = POOL;
  const t = step / d;
  // x, y, z per corner; quads: low floor, riser, paving
  const pos = [
    -0.5, low, 0, 0.5, low, 0, 0.5, low, step, -0.5, low, step,
    -0.5, low, step, 0.5, low, step, 0.5, high, step, -0.5, high, step,
    -0.5, high, step, 0.5, high, step, 0.5, high, d, -0.5, high, d,
  ];
  const uv = [0, 0, 1, 0, 1, t, 0, t, 0, t, 1, t, 1, t, 0, t, 0, t, 1, t, 1, 1, 0, 1];
  const ind: number[] = [];
  for (let q = 0; q < 3; q++) {
    const b = q * 4;
    ind.push(b, b + 2, b + 1, b, b + 3, b + 2);
  }
  const vd = new VertexData();
  vd.positions = pos;
  vd.indices = ind;
  vd.uvs = uv;
  const norms: number[] = [];
  VertexData.ComputeNormals(pos, ind, norms);
  vd.normals = norms;
  const m = new Mesh("shopPool", scene);
  vd.applyToMesh(m);
  return m;
}

/** The light pools: brightest just inside the counter, gone by the street's edge. */
export class ShopPools {
  readonly mesh: Mesh;
  private mat: StandardMaterial;
  private colors: Float32Array;

  constructor(scene: Scene, spots: PoolSpot[]) {
    // the pool's texture: v runs from the back wall (bottom) out to the street (top)
    const tex = new DynamicTexture("shopPoolTex", { width: 64, height: 128 }, scene, true);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    const img = ctx.createImageData(64, 128);
    for (let y = 0; y < 128; y++)
      for (let x = 0; x < 64; x++) {
        const out = 1 - y / 127; // 0 at the back wall .. 1 at the far edge (canvas y runs down)
        const across = Math.abs(x / 63 - 0.5) * 2;
        // rises from the back wall, peaks round the counter (u 1.75 of 5), then spills out over the paving and fades
        const pk = 0.35;
        const along = out < pk ? 0.55 + 0.45 * (out / pk) : Math.max(0, 1 - (out - pk) / (1 - pk)) ** 1.5;
        const side = Math.max(0, 1 - Math.max(0, across - 0.55) / 0.45);
        const v = along * side * side;
        const i = (y * 64 + x) * 4;
        img.data[i] = 235 * v;
        img.data[i + 1] = 245 * v;
        img.data[i + 2] = 255 * v;
        img.data[i + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
    tex.update();
    this.mat = new StandardMaterial("shopPoolMat", scene);
    this.mat.diffuseColor = Color3.Black();
    this.mat.specularColor = Color3.Black();
    this.mat.emissiveTexture = tex;
    this.mat.disableLighting = true;
    this.mat.alphaMode = Constants.ALPHA_ADD;
    this.mat.backFaceCulling = false;
    this.mat.zOffset = -2;
    this.mesh = poolMesh(scene);
    this.mesh.material = this.mat;
    this.mesh.isPickable = false;
    const buf = new Float32Array(spots.length * 16);
    spots.forEach((s, i) =>
      Matrix.Scaling(s.w, 1, 1)
        .multiply(Matrix.RotationY(s.yaw))
        .multiply(Matrix.Translation(s.x, 0, s.z))
        .copyToArray(buf, i * 16),
    );
    this.mesh.thinInstanceSetBuffer("matrix", buf, 16, true);
    this.colors = new Float32Array(spots.length * 4);
    this.mesh.thinInstanceSetBuffer("color", this.colors, 4, false);
    this.mesh.thinInstanceRefreshBoundingInfo(false);
    this.mesh.setEnabled(false);
  }

  /** Each shop's brightness now (0 off .. 1 its tube full on), times how dark the street is. */
  set(levels: number[], dark: number) {
    let any = false;
    levels.forEach((l, i) => {
      const v = Math.max(0, l) * (0.18 + 0.62 * dark);
      if (v > 0.005) any = true;
      this.colors[i * 4] = v;
      this.colors[i * 4 + 1] = v;
      this.colors[i * 4 + 2] = v;
      this.colors[i * 4 + 3] = 1;
    });
    this.mesh.setEnabled(any);
    if (any) this.mesh.thinInstanceBufferUpdated("color");
  }
}

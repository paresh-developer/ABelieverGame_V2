import { Color3, DynamicTexture, Mesh, MeshBuilder, Scene, StandardMaterial, Texture, TransformNode, Vector3, VertexData } from "@babylonjs/core";

/**
 * Small building kit for the puja: materials that read well in lamp light (brass shines, flowers
 * glow a little), soft procedural textures (no image files), and mesh helpers. Everything the puja
 * makes is kept in one list so it can be put in its render layer and disposed at once.
 */
export class PujaKit {
  readonly meshes: Mesh[] = [];
  private mats = new Map<string, StandardMaterial>();
  private texs = new Map<string, Texture>();

  constructor(readonly scene: Scene) {}

  /** A lit material, shared by colour and finish. */
  mat(hex: string, o: { emissive?: number; spec?: number; alpha?: number; power?: number } = {}) {
    const key = `${hex}|${o.emissive ?? 0}|${o.spec ?? 0}|${o.alpha ?? 1}`;
    let m = this.mats.get(key);
    if (!m) {
      m = new StandardMaterial(`puja_${hex}`, this.scene);
      const c = Color3.FromHexString(hex);
      m.diffuseColor = c;
      m.specularColor = new Color3(1, 0.9, 0.7).scale(o.spec ?? 0.05);
      m.specularPower = o.power ?? 40;
      if (o.emissive) m.emissiveColor = c.scale(o.emissive);
      if (o.alpha !== undefined && o.alpha < 1) m.alpha = o.alpha;
      this.mats.set(key, m);
    }
    return m;
  }

  /** Polished brass and copper: strong warm highlights. */
  brass() {
    return this.mat("#c9971f", { spec: 0.6, emissive: 0.08, power: 64 });
  }
  copper() {
    return this.mat("#b0653a", { spec: 0.45, emissive: 0.05, power: 48 });
  }

  /** An unlit glowing material (flames, light): emissive above the bloom threshold when `glow` > 1.4. */
  glow(hex: string, glow = 2, alpha = 1, tex?: Texture) {
    const key = `glow|${hex}|${glow}|${alpha}|${tex?.name ?? ""}`;
    let m = this.mats.get(key);
    if (!m) {
      m = new StandardMaterial(`pujaGlow_${hex}`, this.scene);
      m.disableLighting = true;
      m.emissiveColor = Color3.FromHexString(hex).scale(glow);
      m.diffuseColor = Color3.Black();
      m.specularColor = Color3.Black();
      if (tex) {
        m.emissiveTexture = tex;
        m.opacityTexture = tex;
      }
      if (alpha < 1 || tex) {
        m.alpha = alpha;
        m.alphaMode = 1; // additive: light adds up
      }
      m.backFaceCulling = false;
      this.mats.set(key, m);
    }
    return m;
  }

  /** Radial soft dot (smoke, sparks, glows). */
  softDot(name = "dot", inner = "rgba(255,255,255,1)", outer = "rgba(255,255,255,0)") {
    const key = `dot|${name}`;
    let t = this.texs.get(key);
    if (!t) {
      const d = new DynamicTexture(`pujaTex_${name}`, 64, this.scene, true);
      const c = d.getContext() as unknown as CanvasRenderingContext2D;
      const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, inner);
      g.addColorStop(0.35, inner.replace(/[\d.]+\)$/, "0.55)"));
      g.addColorStop(1, outer);
      c.fillStyle = g;
      c.fillRect(0, 0, 64, 64);
      d.update();
      d.hasAlpha = true;
      t = d;
      this.texs.set(key, t);
    }
    return t;
  }

  /** A teardrop flame: white-yellow core, orange edge, fading at the tip. */
  flameTex() {
    let t = this.texs.get("flame");
    if (!t) {
      const d = new DynamicTexture("pujaTex_flame", { width: 64, height: 128 }, this.scene, true);
      const c = d.getContext() as unknown as CanvasRenderingContext2D;
      c.clearRect(0, 0, 64, 128);
      const g = c.createRadialGradient(32, 92, 2, 32, 80, 50);
      g.addColorStop(0, "rgba(255,255,240,1)");
      g.addColorStop(0.25, "rgba(255,226,120,1)");
      g.addColorStop(0.55, "rgba(255,140,30,0.85)");
      g.addColorStop(1, "rgba(255,60,0,0)");
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(32, 4);
      c.bezierCurveTo(52, 50, 58, 92, 32, 124);
      c.bezierCurveTo(6, 92, 12, 50, 32, 4);
      c.fill();
      d.update();
      d.hasAlpha = true;
      t = d;
      this.texs.set("flame", t);
    }
    return t;
  }

  /** Keep a mesh in the puja's list (render layer, disposal). */
  keep<T extends Mesh>(m: T, parent?: TransformNode | null): T {
    if (parent) m.parent = parent;
    m.isPickable = false;
    this.meshes.push(m);
    return m;
  }

  sphere(name: string, d: number, mat: StandardMaterial, parent: TransformNode | null, p: [number, number, number], s: [number, number, number] = [1, 1, 1], seg = 10) {
    const m = this.keep(MeshBuilder.CreateSphere(name, { diameter: d, segments: seg }, this.scene), parent);
    m.material = mat;
    m.position.set(...p);
    m.scaling.set(...s);
    return m;
  }

  cyl(name: string, h: number, dTop: number, dBot: number, mat: StandardMaterial, parent: TransformNode | null, p: [number, number, number], tess = 18) {
    const m = this.keep(MeshBuilder.CreateCylinder(name, { height: h, diameterTop: dTop, diameterBottom: dBot, tessellation: tess }, this.scene), parent);
    m.material = mat;
    m.position.set(...p);
    return m;
  }

  box(name: string, w: number, h: number, d: number, mat: StandardMaterial, parent: TransformNode | null, p: [number, number, number], r: [number, number, number] = [0, 0, 0]) {
    const m = this.keep(MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene), parent);
    m.material = mat;
    m.position.set(...p);
    m.rotation.set(...r);
    return m;
  }

  torus(name: string, d: number, t: number, mat: StandardMaterial, parent: TransformNode | null, p: [number, number, number], r: [number, number, number] = [0, 0, 0]) {
    const m = this.keep(MeshBuilder.CreateTorus(name, { diameter: d, thickness: t, tessellation: 24 }, this.scene), parent);
    m.material = mat;
    m.position.set(...p);
    m.rotation.set(...r);
    return m;
  }

  /** A turned vessel (lota, kalash, katori) from a profile of [radius, height] points, base up. */
  lathe(name: string, profile: [number, number][], mat: StandardMaterial, parent: TransformNode | null, p: [number, number, number], tess = 24) {
    const shape = profile.map(([r, h]) => new Vector3(r, h, 0));
    const m = this.keep(MeshBuilder.CreateLathe(name, { shape, tessellation: tess, sideOrientation: Mesh.DOUBLESIDE }, this.scene), parent);
    m.material = mat;
    m.position.set(...p);
    return m;
  }

  /** A flat leaf (bilva, mango, betel) as a little curved plane: tip along +z, face up. */
  leaf(name: string, len: number, width: number, mat: StandardMaterial, parent: TransformNode | null) {
    const seg = 6;
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const u = i / seg;
      const w = Math.sin(Math.PI * Math.pow(u, 0.8)) * width * 0.5;
      const bend = Math.sin(u * Math.PI) * len * 0.06; // the leaf arches a little
      pos.push(-w, bend - w * 0.15, u * len, 0, bend + 0.002, u * len, w, bend - w * 0.15, u * len);
    }
    for (let i = 0; i < seg; i++) {
      const a = i * 3;
      idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
    }
    const vd = new VertexData();
    vd.positions = pos;
    vd.indices = idx;
    const normals: number[] = [];
    VertexData.ComputeNormals(pos, idx, normals);
    vd.normals = normals;
    const m = this.keep(new Mesh(name, this.scene), parent);
    vd.applyToMesh(m);
    m.material = mat;
    mat.backFaceCulling = false;
    return m;
  }

  /** Merge a node's meshes per material into a few meshes (fewer draw calls); returns them. */
  merge(root: TransformNode): Mesh[] {
    const byMat = new Map<StandardMaterial, Mesh[]>();
    for (const m of root.getChildMeshes(false) as Mesh[]) {
      const mt = m.material as StandardMaterial;
      if (!mt || !(m instanceof Mesh) || m.getTotalVertices() === 0 || m.billboardMode) continue;
      (byMat.get(mt) ?? byMat.set(mt, []).get(mt)!).push(m);
    }
    const out: Mesh[] = [];
    for (const list of byMat.values()) {
      if (list.length === 1) {
        out.push(list[0]);
        continue;
      }
      for (const m of list) m.computeWorldMatrix(true);
      const merged = Mesh.MergeMeshes(list, true, true);
      if (!merged) continue;
      merged.isPickable = false;
      // MergeMeshes bakes world space: put it back under the root so the group still moves together
      root.computeWorldMatrix(true);
      merged.setParent(root);
      out.push(merged);
      for (const m of list) {
        const i = this.meshes.indexOf(m);
        if (i >= 0) this.meshes.splice(i, 1);
      }
      this.meshes.push(merged);
    }
    return out;
  }

  dispose() {
    for (const m of this.meshes) m.dispose(false, false);
    this.meshes.length = 0;
    for (const m of this.mats.values()) m.dispose();
    this.mats.clear();
    for (const t of this.texs.values()) t.dispose();
    this.texs.clear();
  }
}

/** Smoothstep 0..1. */
export const smooth = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};
/** 0..1 over [a, b]. */
export const span = (t: number, a: number, b: number) => Math.max(0, Math.min(1, (t - a) / (b - a)));
/** A hump: rises over [a, a+r], holds, falls over [b-r, b]. */
export const hump = (t: number, a: number, b: number, r = 0.3) => Math.min(smooth((t - a) / r), smooth((b - t) / r));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

import { Color3, DynamicTexture, Mesh, MeshBuilder, type Scene, StandardMaterial, Vector3, VertexBuffer } from "@babylonjs/core";

/**
 * Builds a set of simple shapes coloured per vertex and merges them into one mesh (one draw call
 * for a whole room), the way the town keeps phones fast.
 */
export class VertexKit {
  private parts: Mesh[] = [];
  constructor(private scene: Scene, private origin: Vector3) {}

  private paint(m: Mesh, hex: string, shade = 1) {
    const c = Color3.FromHexString(hex).scale(shade);
    const n = m.getTotalVertices();
    const col = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b, 1], i * 4);
    m.setVerticesData(VertexBuffer.ColorKind, col);
    this.parts.push(m);
    return m;
  }

  /** A box by its bottom centre (local to the origin). */
  box(w: number, h: number, d: number, x: number, y: number, z: number, hex: string, rotY = 0, shade = 1) {
    const m = MeshBuilder.CreateBox("hk", { width: w, height: h, depth: d }, this.scene);
    m.position.set(this.origin.x + x, this.origin.y + y + h / 2, this.origin.z + z);
    m.rotation.y = rotY;
    return this.paint(m, hex, shade);
  }

  cyl(dTop: number, dBot: number, h: number, x: number, y: number, z: number, hex: string, tess = 10, rotX = 0, rotZ = 0) {
    const m = MeshBuilder.CreateCylinder("hk", { diameterTop: dTop, diameterBottom: dBot, height: h, tessellation: tess }, this.scene);
    m.position.set(this.origin.x + x, this.origin.y + y + h / 2, this.origin.z + z);
    m.rotation.x = rotX;
    m.rotation.z = rotZ;
    return this.paint(m, hex);
  }

  sphere(d: number, x: number, y: number, z: number, hex: string, seg = 6, sy = 1) {
    const m = MeshBuilder.CreateSphere("hk", { diameter: d, segments: seg }, this.scene);
    m.position.set(this.origin.x + x, this.origin.y + y, this.origin.z + z);
    m.scaling.y = sy;
    return this.paint(m, hex);
  }

  torus(d: number, t: number, x: number, y: number, z: number, hex: string, rotX = 0) {
    const m = MeshBuilder.CreateTorus("hk", { diameter: d, thickness: t, tessellation: 16 }, this.scene);
    m.position.set(this.origin.x + x, this.origin.y + y, this.origin.z + z);
    m.rotation.x = rotX;
    return this.paint(m, hex);
  }

  /** Merge everything added so far into one mesh. */
  build(name: string, spec = 0.12, emissive = 0): Mesh {
    const m = Mesh.MergeMeshes(this.parts, true, true)!;
    m.name = name;
    const mt = new StandardMaterial(`${name}Mat`, this.scene);
    mt.diffuseColor = Color3.White();
    mt.specularColor = new Color3(spec, spec, spec);
    mt.emissiveColor = new Color3(emissive, emissive * 0.95, emissive * 0.9);
    m.material = mt;
    m.isPickable = false;
    this.parts = [];
    return m;
  }
}

/** A flat painted board (Gujarati and Devanagari through the system's Nirmala UI). */
export function board(
  scene: Scene,
  name: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, W: number, H: number) => void,
  px = 256,
): Mesh {
  const W = Math.round(px * (w / h));
  const tex = new DynamicTexture(`${name}Tex`, { width: W, height: px }, scene, true);
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  draw(ctx, W, px);
  tex.update();
  const m = MeshBuilder.CreatePlane(name, { width: w, height: h }, scene);
  const mt = new StandardMaterial(`${name}Mat`, scene);
  mt.diffuseTexture = tex;
  mt.emissiveColor = new Color3(0.25, 0.22, 0.2);
  mt.specularColor = Color3.Black();
  m.material = mt;
  m.isPickable = false;
  return m;
}

export const FONT = '"Nirmala UI", "Segoe UI", sans-serif';

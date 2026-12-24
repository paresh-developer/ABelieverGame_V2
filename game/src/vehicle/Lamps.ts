import { Color3, Mesh, MeshBuilder, Scene, StandardMaterial, TransformNode, VertexBuffer } from "@babylonjs/core";
import { rigidMerge } from "../core/rigidMerge";

/**
 * A vehicle's lamps that light up: the brake lamps, the left and right indicators, and the headlamps (with the
 * marker lamps and, in a bus, the tube light over the aisle). Each group is a few glowing boxes laid just proud of the
 * unlit lamp painted on the body; all the groups are ONE mesh on one shared unlit material, each group on its own bone,
 * shown by scaling its bone to 1 and hidden at 0, so a lamp switching on or off costs nothing, and with every lamp
 * off the mesh isn't drawn at all.
 */
export type LampGroup = "brake" | "left" | "right" | "head";
export const LAMP_GROUPS: LampGroup[] = ["brake", "left", "right", "head"];

export interface Lamps {
  mesh: Mesh;
  pivots: Record<LampGroup, TransformNode>;
  on: Record<LampGroup, boolean>;
}

let lampMat: StandardMaterial | null = null;
function lampMaterial(scene: Scene) {
  if (lampMat && lampMat.getScene() === scene) return lampMat;
  lampMat = new StandardMaterial("vehicleLampMat", scene);
  lampMat.diffuseColor = Color3.White();
  lampMat.specularColor = Color3.Black();
  lampMat.disableLighting = true; // the vertex colour itself, at full strength, day or night
  return lampMat;
}

/** A glowing box for a lamp group: w×h×d at (x, y, z) in the vehicle's frame. */
export interface LampBox {
  g: LampGroup;
  hex: string;
  w: number;
  h: number;
  d: number;
  x: number;
  y: number;
  z: number;
  ry?: number;
}

export function buildLamps(scene: Scene, root: TransformNode, boxes: LampBox[]): Lamps {
  const holder = new TransformNode(`${root.name}_lamps`, scene);
  holder.parent = root;
  const movers: Mesh[] = [];
  for (const g of LAMP_GROUPS) {
    const parts = boxes.filter((b) => b.g === g).map((b) => {
      const m = MeshBuilder.CreateBox("lamp", { width: b.w, height: b.h, depth: b.d }, scene);
      m.position.set(b.x, b.y, b.z);
      if (b.ry) m.rotation.y = b.ry;
      const c = Color3.FromHexString(b.hex);
      const n = m.getTotalVertices();
      const cols = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) cols.set([c.r, c.g, c.b, 1], i * 4);
      m.setVerticesData(VertexBuffer.ColorKind, cols);
      return m;
    });
    // an empty group still gets a (degenerate) part, so every group has its bone
    if (!parts.length) {
      const m = MeshBuilder.CreateBox("lamp", { size: 0.001 }, scene);
      m.position.set(0, -5, 0);
      parts.push(m);
    }
    const merged = Mesh.MergeMeshes(parts, true, true)!;
    merged.name = `lamp_${g}`;
    merged.metadata = { keepColours: true };
    // the bone's pivot: the group's middle (scaling to 0 there collapses the group onto it)
    merged.refreshBoundingInfo();
    const c = merged.getBoundingInfo().boundingBox.center.clone();
    // geometry relative to its middle, the mesh placed there: rigidMerge pivots a mover at its position
    const pos = merged.getVerticesData(VertexBuffer.PositionKind)!;
    for (let i = 0; i < pos.length; i += 3) {
      pos[i] -= c.x;
      pos[i + 1] -= c.y;
      pos[i + 2] -= c.z;
    }
    merged.updateVerticesData(VertexBuffer.PositionKind, pos);
    merged.refreshBoundingInfo();
    merged.position.copyFrom(c);
    merged.parent = holder;
    movers.push(merged);
  }
  const { mesh, pivots } = rigidMerge(scene, holder, movers);
  mesh.material = lampMaterial(scene);
  mesh.isPickable = false;
  const piv = {} as Record<LampGroup, TransformNode>;
  const on = {} as Record<LampGroup, boolean>;
  LAMP_GROUPS.forEach((g, i) => {
    piv[g] = pivots[i];
    pivots[i].scaling.setAll(0);
    on[g] = false;
  });
  mesh.setEnabled(false);
  return { mesh, pivots: piv, on };
}

/** Switch lamp groups on and off (the mesh is drawn only while one is lit). */
export function setLamps(l: Lamps, want: Partial<Record<LampGroup, boolean>>) {
  let any = false;
  for (const g of LAMP_GROUPS) {
    const v = want[g] ?? l.on[g];
    if (v !== l.on[g]) {
      l.on[g] = v;
      l.pivots[g].scaling.setAll(v ? 1 : 0);
    }
    any ||= v;
  }
  if (l.mesh.isEnabled() !== any) l.mesh.setEnabled(any);
}

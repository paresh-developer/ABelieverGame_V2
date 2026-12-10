import { AbstractMesh, Bone, BoundingInfo, Color3, Matrix, Mesh, Scene, Skeleton, StandardMaterial, TransformNode, Vector3, VertexBuffer } from "@babylonjs/core";

let vcMat: StandardMaterial | null = null;
/** One shared, vertex-coloured material for everything merged this way. */
export function vertexColourMat(scene: Scene) {
  if (vcMat && vcMat.getScene() === scene) return vcMat;
  vcMat = new StandardMaterial("vertexColourMat", scene);
  vcMat.diffuseColor = Color3.White();
  vcMat.specularColor = new Color3(0.18, 0.18, 0.18);
  vcMat.specularPower = 40;
  return vcMat;
}

/**
 * Merge a model made of many coloured primitives into ONE mesh (one draw call). Parts that must
 * move on their own (wheels) are given as `movers`: each becomes a bone that follows a pivot node,
 * so turning the pivot still turns that part. Each part's material colour (diffuse + emissive)
 * becomes its vertex colour.
 */
export function rigidMerge(scene: Scene, root: TransformNode, movers: Mesh[] = [], keep: Mesh[] = []): { mesh: Mesh; pivots: TransformNode[] } {
  root.computeWorldMatrix(true);
  const rootInv = root.getWorldMatrix().clone().invert();
  const skel = new Skeleton(`${root.name}_skel`, `${root.name}_skel`, scene);
  const base = new Bone("base", skel, null);
  const pivots: TransformNode[] = [];
  const parts: Mesh[] = [];

  const colourise = (m: Mesh) => {
    // parts that already carry their own vertex colours (lofted bodies, pre-merged wheels) keep them
    if (m.metadata?.keepColours && m.isVerticesDataPresent(VertexBuffer.ColorKind)) return;
    const mt = m.material as StandardMaterial | null;
    const c = (mt?.diffuseColor ?? Color3.White()).add(mt?.emissiveColor ?? Color3.Black());
    const n = m.getTotalVertices();
    const cols = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) cols.set([Math.min(1, c.r), Math.min(1, c.g), Math.min(1, c.b), 1], i * 4);
    m.setVerticesData(VertexBuffer.ColorKind, cols);
  };
  const bind = (m: Mesh, boneIndex: number) => {
    const n = m.getTotalVertices();
    const idx = new Float32Array(n * 4);
    const w = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      idx[i * 4] = boneIndex;
      w[i * 4] = 1;
    }
    m.setVerticesData(VertexBuffer.MatricesIndicesKind, idx, false, 4);
    m.setVerticesData(VertexBuffer.MatricesWeightsKind, w, false, 4);
  };
  const toRootSpace = (m: Mesh) => {
    const world = m.computeWorldMatrix(true).multiply(rootInv);
    m.parent = null;
    m.position.setAll(0);
    m.rotation.setAll(0);
    m.rotationQuaternion = null;
    m.scaling.setAll(1);
    m.bakeTransformIntoVertices(world);
  };

  for (const mv of movers) {
    // a pivot at the part's centre, then the part's geometry in pivot space
    const pivot = new TransformNode(`${mv.name}_pivot`, scene);
    pivot.parent = root;
    pivot.position.copyFrom(mv.position);
    pivots.push(pivot);
    const bone = new Bone(pivot.name, skel, base, Matrix.Translation(mv.position.x, mv.position.y, mv.position.z));
    bone.linkTransformNode(pivot);
    colourise(mv);
    toRootSpace(mv);
    bind(mv, skel.bones.indexOf(bone));
    parts.push(mv);
  }
  for (const m of root.getChildMeshes(false) as Mesh[]) {
    // `keep`: children that stay separate meshes (a car's see-through glass)
    if (movers.includes(m) || keep.includes(m) || !(m instanceof Mesh) || m.getTotalVertices() === 0) continue;
    colourise(m);
    toRootSpace(m);
    bind(m, 0);
    parts.push(m);
  }
  const mesh = Mesh.MergeMeshes(parts, true, true)!;
  mesh.name = `${root.name}_merged`;
  mesh.parent = root;
  mesh.material = vertexColourMat(scene);
  mesh.skeleton = skel;
  mesh.numBoneInfluencers = 1;
  const bb = mesh.getBoundingInfo().boundingBox;
  mesh.setBoundingInfo(new BoundingInfo(bb.minimum.clone(), bb.maximum.clone()));
  return { mesh, pivots };
}

/**
 * Merge a jointed model (animals: a hierarchy of TransformNode joints with coloured parts hanging
 * off them) into ONE skinned mesh. Every joint becomes a bone that follows its node, so all the
 * existing animation code that rotates the joints keeps working: only the draw count changes.
 */
export function skinMerge(scene: Scene, root: TransformNode, pad = 0.4): Mesh {
  const rootInv = root.computeWorldMatrix(true).clone().invert();
  const rel = (n: TransformNode) => n.computeWorldMatrix(true).multiply(rootInv);
  const skel = new Skeleton(`${root.name}_skel`, `${root.name}_skel`, scene);
  const base = new Bone("base", skel, null);
  const boneOf = new Map<unknown, Bone>([[root, base]]);
  const joints = root.getDescendants(false, (n) => n instanceof TransformNode && !(n instanceof AbstractMesh)) as TransformNode[];
  for (const n of joints) {
    const parent = n.parent as TransformNode;
    const pb = boneOf.get(parent) ?? base;
    const local = pb === base ? rel(n) : rel(n).multiply(rel(parent).clone().invert());
    const b = new Bone(n.name, skel, pb, local);
    b.linkTransformNode(n);
    boneOf.set(n, b);
  }
  const parts: Mesh[] = [];
  for (const m of root.getChildMeshes(false)) {
    if (!(m instanceof Mesh) || m.getTotalVertices() === 0) continue;
    let owner = m.parent;
    while (owner && owner instanceof AbstractMesh) owner = owner.parent;
    const bone = boneOf.get(owner) ?? base;
    const mt = m.material as StandardMaterial | null;
    const c = (mt?.diffuseColor ?? Color3.White()).add(mt?.emissiveColor ?? Color3.Black());
    const n = m.getTotalVertices();
    const cols = new Float32Array(n * 4);
    const idx = new Float32Array(n * 4);
    const w = new Float32Array(n * 4);
    const bi = skel.bones.indexOf(bone);
    for (let i = 0; i < n; i++) {
      cols.set([Math.min(1, c.r), Math.min(1, c.g), Math.min(1, c.b), 1], i * 4);
      idx[i * 4] = bi;
      w[i * 4] = 1;
    }
    const world = m.computeWorldMatrix(true).multiply(rootInv);
    m.parent = null;
    m.position.setAll(0);
    m.rotation.setAll(0);
    m.rotationQuaternion = null;
    m.scaling.setAll(1);
    m.bakeTransformIntoVertices(world);
    m.setVerticesData(VertexBuffer.ColorKind, cols);
    m.setVerticesData(VertexBuffer.MatricesIndicesKind, idx, false, 4);
    m.setVerticesData(VertexBuffer.MatricesWeightsKind, w, false, 4);
    parts.push(m);
  }
  const mesh = Mesh.MergeMeshes(parts, true, true)!;
  mesh.name = `${root.name}_body`;
  mesh.parent = root;
  mesh.material = vertexColourMat(scene);
  mesh.skeleton = skel;
  mesh.numBoneInfluencers = 1;
  mesh.isPickable = false;
  const bb = mesh.getBoundingInfo().boundingBox;
  const p = new Vector3(pad, pad, pad);
  mesh.setBoundingInfo(new BoundingInfo(bb.minimum.subtract(p), bb.maximum.add(p)));
  return mesh;
}

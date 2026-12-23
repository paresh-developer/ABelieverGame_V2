import { Color3, DynamicTexture, Mesh, MeshBuilder, Quaternion, Scene, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import { mat } from "../core/helpers";

/**
 * Lord Shiva (Mahadev) seated in meditation on a tiger skin, built from primitives for the sanctum:
 * blue (Neelkanth) skin, jata-mukuta with the crescent moon and Ganga, third eye and tripundra,
 * Vasuki around the neck, rudraksha malas, right hand in abhaya mudra, trishul with damru,
 * golden prabhavali behind, and a Shiva lingam in front.
 * Faces +Z in local space; place and rotate with the returned node. Origin = floor under the seat.
 */
export function buildShivaMurti(scene: Scene, pos: Vector3, rotY: number) {
  const root = new TransformNode("shivaMurti", scene);
  root.position.copyFrom(pos);
  root.rotation.y = rotY;
  const E = 0.32; // murtis glow softly in the diya light
  const M = (hex: string, emissive = E, spec = 0.15) => mat(scene, hex, { emissive, spec });

  const SKIN = "#6f97cf";
  const SKIN_DARK = "#5a7fb5"; // Neelkanth: the throat that held the poison
  const HAIR = "#2a1d14";
  const GOLD = "#e0b030";
  const ASH = "#f4f1ea";

  const add = (m: Mesh, hex: string, emissive = E, spec = 0.15) => {
    m.parent = root;
    m.material = M(hex, emissive, spec);
    return m;
  };
  const sph = (hex: string, d: number, p: [number, number, number], s: [number, number, number] = [1, 1, 1], emissive = E) => {
    const m = add(MeshBuilder.CreateSphere("murti", { diameter: d, segments: 10 }, scene), hex, emissive);
    m.position.set(...p);
    m.scaling.set(...s);
    return m;
  };
  const bx = (hex: string, w: number, h: number, d: number, p: [number, number, number], r: [number, number, number] = [0, 0, 0], emissive = E) => {
    const m = add(MeshBuilder.CreateBox("murti", { width: w, height: h, depth: d }, scene), hex, emissive);
    m.position.set(...p);
    m.rotation.set(...r);
    return m;
  };
  const cy = (hex: string, h: number, dTop: number, dBot: number, p: [number, number, number], tess = 14, emissive = E) => {
    const m = add(MeshBuilder.CreateCylinder("murti", { height: h, diameterTop: dTop, diameterBottom: dBot, tessellation: tess }, scene), hex, emissive);
    m.position.set(...p);
    return m;
  };
  /** Capsule limb from a to b (local coordinates). */
  const limb = (hex: string, a: [number, number, number], b: [number, number, number], r: number, rEnd = r) => {
    const va = new Vector3(...a);
    const vb = new Vector3(...b);
    const dir = vb.subtract(va);
    const len = dir.length();
    const m = add(
      MeshBuilder.CreateCapsule("murti", { height: len + 2 * Math.max(r, rEnd), radius: r, radiusTop: rEnd, radiusBottom: r, tessellation: 12, capSubdivisions: 4 }, scene),
      hex,
    );
    m.position.copyFrom(va.add(vb).scale(0.5));
    m.rotationQuaternion = new Quaternion();
    Quaternion.FromUnitVectorsToRef(Vector3.Up(), dir.normalize(), m.rotationQuaternion);
    return m;
  };
  const tube = (hex: string, pts: Vector3[], radius: number | ((i: number) => number), emissive = E) => {
    const m = add(
      MeshBuilder.CreateTube(
        "murti",
        typeof radius === "number" ? { path: pts, radius, tessellation: 10, cap: Mesh.CAP_ALL } : { path: pts, radiusFunction: (i) => radius(i), tessellation: 10, cap: Mesh.CAP_ALL },
        scene,
      ),
      hex,
      emissive,
    );
    return m;
  };

  // ---------------------------------------------------------------- pedestal (peetham)
  bx("#e9dfcf", 2.0, 0.35, 1.5, [0, 0.175, 0], [0, 0, 0], 0.15);
  bx("#c0392b", 2.04, 0.08, 1.54, [0, 0.39, 0], [0, 0, 0], 0.2);
  bx("#efe6d6", 1.8, 0.45, 1.3, [0, 0.655, 0], [0, 0, 0], 0.15);
  // marigold garland along the pedestal front
  for (let i = 0; i <= 12; i++) {
    const x = -0.85 + (i / 12) * 1.7;
    sph(i % 2 ? "#f39c12" : "#f1c40f", 0.085, [x, 0.75 - Math.sin((i / 12) * Math.PI) * 0.12, 0.67], [1, 1, 1], 0.4);
  }
  const seatY = 0.88;

  // tiger skin (vyaghra charma) with stripes
  const tigerTex = new DynamicTexture("tigerTex", { width: 256, height: 128 }, scene, true);
  const ctx = tigerTex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = "#d98b2b";
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = "#2b1a0b";
  for (let i = 0; i < 14; i++) {
    const x = 10 + i * 18;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.quadraticCurveTo(x + 10, 40, x - 2, 70 + (i % 3) * 10);
    ctx.lineTo(x + 5, 70 + (i % 3) * 10);
    ctx.quadraticCurveTo(x + 16, 40, x + 7, 0);
    ctx.fill();
  }
  tigerTex.update();
  const tigerMat = new StandardMaterial("tigerSkinMat", scene);
  tigerMat.diffuseTexture = tigerTex;
  tigerMat.emissiveColor = new Color3(0.28, 0.2, 0.12);
  tigerMat.specularColor = Color3.Black();
  const skinRug = MeshBuilder.CreateBox("murtiTiger", { width: 1.5, height: 0.04, depth: 1.05 }, scene);
  skinRug.parent = root;
  skinRug.position.set(0, seatY - 0.0, 0.05);
  skinRug.material = tigerMat;
  const rugFall = MeshBuilder.CreatePlane("murtiTiger", { width: 1.2, height: 0.4 }, scene);
  rugFall.parent = root;
  rugFall.position.set(0, seatY - 0.2, 0.66);
  rugFall.rotation.y = Math.PI;
  rugFall.material = tigerMat;

  // ---------------------------------------------------------------- seated body (padmasana), scale 1.15
  const hipY = seatY + 0.14;
  // folded legs wrapped in tiger skin, shins crossed in front
  limb("#d98b2b", [-0.13, hipY - 0.04, 0], [-0.46, seatY + 0.11, 0.38], 0.105, 0.085);
  limb("#d98b2b", [0.13, hipY - 0.04, 0], [0.46, seatY + 0.11, 0.38], 0.105, 0.085);
  limb(SKIN, [-0.46, seatY + 0.1, 0.4], [0.18, seatY + 0.13, 0.3], 0.07, 0.055);
  limb(SKIN, [0.46, seatY + 0.13, 0.42], [-0.18, seatY + 0.17, 0.26], 0.07, 0.055);
  sph(SKIN, 0.13, [0.22, seatY + 0.16, 0.28], [0.8, 0.5, 1.2]); // soles turned up
  sph(SKIN, 0.13, [-0.22, seatY + 0.2, 0.24], [0.8, 0.5, 1.2]);
  sph("#d98b2b", 0.5, [0, hipY, 0.02], [1.15, 0.6, 0.85]); // tiger-skin wrap at the hips
  // torso
  const chestTop = hipY + 0.64;
  limb(SKIN, [0, hipY + 0.05, 0], [0, chestTop - 0.08, 0], 0.17, 0.215).scaling.z = 0.66;
  sph(SKIN, 0.24, [-0.1, chestTop - 0.2, 0.08], [1, 0.75, 0.55]);
  sph(SKIN, 0.24, [0.1, chestTop - 0.2, 0.08], [1, 0.75, 0.55]);
  sph("#4e6f9f", 0.03, [0, hipY + 0.2, 0.13], [1, 1, 0.4]); // navel
  for (const x of [-0.25, 0.25]) sph(SKIN, 0.16, [x, chestTop - 0.06, 0], [1, 0.85, 0.9]); // shoulders
  // janeu (sacred thread) and rudraksha malas
  limb(ASH, [-0.2, chestTop - 0.03, 0.12], [0.17, hipY + 0.12, 0.15], 0.008);
  const mala1 = add(MeshBuilder.CreateTorus("murti", { diameter: 0.34, thickness: 0.03, tessellation: 20 }, scene), "#5d3a1a", 0.25);
  mala1.position.set(0, chestTop - 0.15, 0.08);
  mala1.rotation.x = 1.2;
  mala1.scaling.z = 1.35;
  const mala2 = add(MeshBuilder.CreateTorus("murti", { diameter: 0.44, thickness: 0.032, tessellation: 22 }, scene), "#4a2c14", 0.25);
  mala2.position.set(0, chestTop - 0.24, 0.08);
  mala2.rotation.x = 1.25;
  mala2.scaling.z = 1.45;

  // arms: right hand in abhaya mudra, left hand resting on the knee
  const shR: [number, number, number] = [0.27, chestTop - 0.08, 0];
  const elR: [number, number, number] = [0.4, chestTop - 0.38, 0.1];
  const wrR: [number, number, number] = [0.38, chestTop - 0.1, 0.24];
  limb(SKIN, shR, elR, 0.065, 0.055);
  limb(SKIN, elR, wrR, 0.05, 0.045);
  bx(SKIN, 0.12, 0.15, 0.04, [wrR[0], wrR[1] + 0.09, wrR[2] + 0.02], [-0.15, 0, 0]); // palm facing the devotee
  for (let f = 0; f < 4; f++) bx(SKIN, 0.022, 0.07, 0.03, [wrR[0] - 0.045 + f * 0.03, wrR[1] + 0.2, wrR[2] + 0.005], [-0.15, 0, 0]);
  const shL: [number, number, number] = [-0.27, chestTop - 0.08, 0];
  const elL: [number, number, number] = [-0.42, chestTop - 0.4, 0.08];
  const wrL: [number, number, number] = [-0.44, seatY + 0.22, 0.34];
  limb(SKIN, shL, elL, 0.065, 0.055);
  limb(SKIN, elL, wrL, 0.05, 0.045);
  sph(SKIN, 0.12, [wrL[0], wrL[1] - 0.02, wrL[2] + 0.04], [0.8, 0.5, 1.1]); // hand in jnana mudra on the knee
  // gold armlets and bracelets, rudraksha on the arms
  for (const [p, d] of [
    [[0.33, chestTop - 0.22, 0.05], 0.15],
    [[-0.34, chestTop - 0.23, 0.04], 0.15],
    [[0.385, chestTop - 0.16, 0.22], 0.11],
    [[-0.44, seatY + 0.28, 0.3], 0.11],
  ] as [[number, number, number], number][]) {
    const t = add(MeshBuilder.CreateTorus("murti", { diameter: d, thickness: 0.022, tessellation: 16 }, scene), GOLD, 0.4, 0.6);
    t.position.set(...p);
    t.rotation.x = Math.PI / 2;
  }

  // ---------------------------------------------------------------- neck, Vasuki, head
  const neckY = chestTop + 0.02;
  limb(SKIN_DARK, [0, neckY - 0.04, 0], [0, neckY + 0.12, 0.01], 0.075);
  // Vasuki coiled around the neck, hood raised over the right shoulder
  const coil = add(MeshBuilder.CreateTorus("murti", { diameter: 0.24, thickness: 0.045, tessellation: 20 }, scene), "#2e5d3a", 0.3);
  coil.position.set(0, neckY + 0.02, 0.01);
  const snakePath: Vector3[] = [];
  for (let i = 0; i <= 10; i++) {
    const u = i / 10;
    snakePath.push(new Vector3(0.12 + u * 0.12, neckY + 0.02 + Math.sin(u * Math.PI * 0.9) * 0.28, 0.02 + u * 0.08));
  }
  tube("#2e5d3a", snakePath, (i) => 0.022 - i * 0.0008, 0.3);
  sph("#3d7a4c", 0.2, [0.24, neckY + 0.3, 0.1], [0.9, 1.0, 0.28], 0.3); // hood
  sph("#e8d9a8", 0.1, [0.24, neckY + 0.28, 0.125], [0.8, 1.0, 0.2], 0.35); // hood marking
  sph("#2e5d3a", 0.06, [0.24, neckY + 0.38, 0.15], [0.8, 0.7, 1.2], 0.3); // head

  const headY = neckY + 0.27;
  sph(SKIN, 0.29, [0, headY, 0], [0.86, 1.02, 0.95]); // cranium
  sph(SKIN, 0.22, [0, headY - 0.07, 0.03], [0.84, 0.78, 0.92]); // jaw
  const fz = 0.135;
  // eyes half closed in meditation: lowered lids
  for (const x of [-0.05, 0.05]) {
    bx("#203048", 0.06, 0.012, 0.02, [x, headY + 0.01, fz - 0.005], [0, 0, x > 0 ? -0.08 : 0.08], 0.2);
    bx(SKIN_DARK, 0.065, 0.02, 0.02, [x, headY + 0.022, fz - 0.009], [0, 0, 0], 0.3); // lid
    bx(HAIR, 0.06, 0.012, 0.02, [x, headY + 0.05, fz - 0.008], [0, 0, x > 0 ? -0.14 : 0.14], 0.2); // brow
    sph(SKIN, 0.08, [x * 1.95, headY, 0], [0.35, 1, 0.6]); // ear
    const ring = add(MeshBuilder.CreateTorus("murti", { diameter: 0.06, thickness: 0.012, tessellation: 12 }, scene), GOLD, 0.45, 0.6);
    ring.position.set(x * 2.0, headY - 0.06, 0.01); // kundala
  }
  // third eye and tripundra
  bx("#b0302a", 0.016, 0.04, 0.012, [0, headY + 0.08, fz - 0.008], [0, 0, 0], 0.5);
  for (let i = 0; i < 3; i++) bx(ASH, 0.12, 0.009, 0.012, [0, headY + 0.1 + i * 0.017, fz - 0.018 - i * 0.003], [0, 0, 0], 0.5);
  bx(SKIN, 0.03, 0.07, 0.04, [0, headY - 0.02, fz + 0.005], [-0.25, 0, 0]); // nose
  sph(SKIN, 0.045, [0, headY - 0.05, fz + 0.012], [1.2, 0.75, 0.75]);
  bx("#7a5a8a", 0.06, 0.014, 0.014, [0, headY - 0.085, fz - 0.004], [0, 0, 0], 0.25); // lips, a calm half-smile
  bx("#7a5a8a", 0.052, 0.014, 0.014, [0, headY - 0.1, fz - 0.008], [0, 0, 0], 0.25);

  // jata-mukuta: matted locks piled high, locks falling behind the shoulders
  sph(HAIR, 0.31, [0, headY + 0.03, -0.02], [0.9, 0.95, 1.02]).scaling.y = 0.95;
  cy(HAIR, 0.34, 0.16, 0.26, [0, headY + 0.3, -0.02], 12, 0.2);
  sph(HAIR, 0.18, [0, headY + 0.48, -0.02], [1, 0.8, 1], 0.2);
  for (const y of [headY + 0.2, headY + 0.34]) {
    const band = add(MeshBuilder.CreateTorus("murti", { diameter: y < headY + 0.3 ? 0.25 : 0.2, thickness: 0.025, tessellation: 18 }, scene), "#5d3a1a", 0.3);
    band.position.set(0, y, -0.02);
  }
  for (const x of [-0.17, 0.17]) bx(HAIR, 0.12, 0.5, 0.06, [x * 1.1, headY - 0.22, -0.08], [0.1, 0, x > 0 ? -0.15 : 0.15], 0.2);
  // crescent moon (chandra) on the left of the jata
  const moon: Vector3[] = [];
  for (let i = 0; i <= 14; i++) {
    const a = -1.2 + (i / 14) * 2.4;
    moon.push(new Vector3(-0.15 + Math.cos(a) * 0.01, headY + 0.32 + Math.sin(a) * 0.12, 0.06 + Math.cos(a) * 0.06));
  }
  tube("#f8f3e0", moon, (i) => 0.006 + Math.sin((i / 14) * Math.PI) * 0.022, 0.75);
  // Ganga flowing from the jata
  const ganga: Vector3[] = [];
  for (let i = 0; i <= 10; i++) {
    const u = i / 10;
    ganga.push(new Vector3(0.05 + u * 0.22, headY + 0.5 + Math.sin(u * Math.PI) * 0.16 - u * 0.1, -0.02 + u * 0.05));
  }
  tube("#8fd3f4", ganga, (i) => 0.02 - i * 0.0012, 0.6);

  // ---------------------------------------------------------------- trishul with damru, kamandal
  const tx = 0.86;
  cy("#8a8f96", 2.5, 0.045, 0.05, [tx, seatY + 1.15, -0.1], 8, 0.25);
  cy("#c9ccd1", 0.42, 0.0, 0.07, [tx, seatY + 2.6, -0.1], 6, 0.35); // centre prong
  for (const s of [-1, 1]) {
    const prong: Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const u = i / 8;
      prong.push(new Vector3(tx + s * (0.05 + Math.sin(u * Math.PI * 0.5) * 0.17 - u * u * 0.06), seatY + 2.38 + u * 0.38, -0.1));
    }
    tube("#c9ccd1", prong, (i) => 0.03 - i * 0.003, 0.35);
  }
  bx("#c9ccd1", 0.46, 0.05, 0.06, [tx, seatY + 2.38, -0.1], [0, 0, 0], 0.35);
  // damru tied below the prongs
  cy("#8b5a2b", 0.12, 0.0, 0.16, [tx + 0.12, seatY + 2.12, -0.06], 12, 0.3);
  cy("#8b5a2b", 0.12, 0.16, 0.0, [tx + 0.12, seatY + 2.24, -0.06], 12, 0.3);
  limb("#c0392b", [tx, seatY + 2.2, -0.1], [tx + 0.12, seatY + 2.18, -0.06], 0.012);
  // saffron cloth on the trishul
  bx("#e67e22", 0.06, 0.3, 0.12, [tx - 0.04, seatY + 2.05, -0.06], [0, 0, 0.2], 0.3);
  // kamandal
  sph("#6b4a2b", 0.24, [-0.72, seatY + 0.12, 0.25], [1, 0.85, 1], 0.25);
  cy("#6b4a2b", 0.1, 0.07, 0.1, [-0.72, seatY + 0.26, 0.25], 10, 0.25);

  // ---------------------------------------------------------------- prabhavali (golden aura) behind
  const aura = add(MeshBuilder.CreateTorus("murti", { diameter: 1.7, thickness: 0.07, tessellation: 40 }, scene), GOLD, 0.55, 0.6);
  aura.position.set(0, seatY + 1.05, -0.45);
  aura.rotation.x = Math.PI / 2;
  const aura2 = add(MeshBuilder.CreateTorus("murti", { diameter: 1.48, thickness: 0.03, tessellation: 40 }, scene), "#f5cb5c", 0.6, 0.6);
  aura2.position.set(0, seatY + 1.05, -0.45);
  aura2.rotation.x = Math.PI / 2;
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const f = sph("#ffcf4a", 0.09, [Math.cos(a) * 0.92, seatY + 1.05 + Math.sin(a) * 0.92, -0.45], [1, 1, 0.5], 0.7);
    f.scaling.y = 1.6;
    f.rotation.z = a - Math.PI / 2;
  }

  // ---------------------------------------------------------------- Shiva lingam in front
  // The Shivling on its jaladhari (yoni-pitha): moulded black stone, wet and oiled from abhishek,
  // the spout (pranala) to Mahadev's left (+x here, which is -x in the temple) carrying the water
  // away. Bhasma tripundra and a chandan dot on the linga (kumkum is not offered to Shiva), bilva
  // on its crown and white aak flowers at its foot.
  const lz = 1.55;
  const STONE = "#262423";
  const pitha = add(
    MeshBuilder.CreateLathe(
      "murti",
      {
        shape: [
          [0, 0],
          [0.43, 0],
          [0.44, 0.05],
          [0.38, 0.09],
          [0.35, 0.2],
          [0.4, 0.24],
          [0.475, 0.29],
          [0.48, 0.38],
          [0.465, 0.42],
          [0.38, 0.425],
          [0.2, 0.395],
          [0, 0.39],
        ].map(([r, h]) => new Vector3(r, h, 0)),
        tessellation: 28,
      },
      scene,
    ),
    STONE,
    0.12,
    0.45,
  );
  pitha.position.set(0, 0, lz);
  // the spout: a tapering channel out to x 0.66, its groove dark with water
  bx(STONE, 0.28, 0.08, 0.2, [0.53, 0.35, lz], [0, 0, -0.06], 0.12);
  bx(STONE, 0.1, 0.06, 0.13, [0.66, 0.345, lz], [0, 0, -0.06], 0.12);
  bx("#141313", 0.3, 0.012, 0.07, [0.53, 0.393, lz], [0, 0, -0.06], 0.1);
  const linga = add(MeshBuilder.CreateCapsule("murti", { height: 0.62, radius: 0.16, tessellation: 18, capSubdivisions: 6 }, scene), "#1b1a1a", 0.12, 0.75);
  linga.position.set(0, 0.62, lz);
  for (let i = 0; i < 3; i++) bx(ASH, 0.24, 0.016, 0.02, [0, 0.66 + i * 0.03, lz + 0.155], [0, 0, 0], 0.6);
  sph("#e9c77d", 0.03, [0, 0.715, lz + 0.165], [1, 1, 0.5], 0.55); // chandan
  // bilva (three leaves to a stalk) on the crown, more on the pitha
  for (let i = 0; i < 3; i++) {
    const leaf = sph("#3f8f3a", 0.09, [Math.cos(i * 2.1) * 0.05, 0.93, lz + Math.sin(i * 2.1) * 0.05], [1, 0.25, 1.8], 0.3);
    leaf.rotation.y = i * 2.1;
  }
  for (const [a, r] of [
    [2.3, 0.3],
    [3.6, 0.33],
    [4.4, 0.29],
  ] as [number, number][]) {
    for (let i = 0; i < 3; i++) {
      const leaf = sph("#3b8636", 0.08, [Math.cos(a) * r + Math.cos(a + i * 2.1) * 0.04, 0.435, lz + Math.sin(a) * r + Math.sin(a + i * 2.1) * 0.04], [1, 0.2, 1.8], 0.28);
      leaf.rotation.y = a + i * 2.1;
    }
  }
  // white aak (arka) flowers and a strand of mogra round the pitha's rim
  for (const [a, r] of [
    [0.9, 0.3],
    [1.6, 0.34],
    [5.3, 0.31],
  ] as [number, number][]) {
    sph("#f4f1e8", 0.07, [Math.cos(a) * r, 0.44, lz + Math.sin(a) * r], [1, 0.7, 1], 0.5);
    sph("#d9cfa8", 0.025, [Math.cos(a) * r, 0.47, lz + Math.sin(a) * r], [1, 1, 1], 0.5);
  }
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    if (Math.abs(a) < 0.35 || a > Math.PI * 2 - 0.35) continue; // not over the spout
    sph("#f8f6ee", 0.035, [Math.cos(a) * 0.47, 0.4, lz + Math.sin(a) * 0.47], [1, 1, 1], 0.5);
  }
  // a brass naga coiled behind the linga, his five hoods raised over it from behind
  const BRASS = "#c39a3a";
  const nagaCoil: Vector3[] = [];
  for (let i = 0; i <= 24; i++) {
    const a = Math.PI * 0.15 + (i / 24) * Math.PI * 0.7;
    nagaCoil.push(new Vector3(Math.cos(a) * 0.41, 0.44 + (i / 24) * 0.02, lz - Math.sin(a) * 0.41));
  }
  const up: Vector3[] = [];
  for (let i = 0; i <= 10; i++) {
    const u = i / 10;
    up.push(new Vector3(Math.sin(u * 3) * 0.02, 0.46 + u * 0.62, lz - 0.41 + u * 0.11));
  }
  tube(BRASS, nagaCoil, (i) => 0.035 - i * 0.0004, 0.2);
  tube(BRASS, up, (i) => 0.034 - i * 0.0012, 0.2);
  for (let k = -2; k <= 2; k++) {
    const hood = sph(BRASS, 0.17, [k * 0.09, 1.13 - Math.abs(k) * 0.04, lz - 0.28 + Math.abs(k) * 0.012], [0.8, 1, 0.35], 0.24);
    hood.rotation.z = -k * 0.22;
    hood.rotation.x = 0.35;
  }
  for (const mx of [-0.025, 0.025]) sph("#7a1010", 0.014, [mx, 1.15, lz - 0.22], [1, 1, 1], 0.4);
  // the abhishek kalash (galantika): a copper pot on three chains from the ceiling, dripping
  const pot = add(
    MeshBuilder.CreateLathe(
      "murti",
      {
        shape: [
          [0, 0],
          [0.035, 0.0],
          [0.09, 0.04],
          [0.16, 0.13],
          [0.17, 0.2],
          [0.13, 0.28],
          [0.1, 0.31],
          [0.13, 0.34],
          [0.11, 0.36],
          [0, 0.36],
        ].map(([r, h]) => new Vector3(r, h, 0)),
        tessellation: 16,
      },
      scene,
    ),
    "#b0602f",
    0.3,
    0.55,
  );
  pot.position.set(0, 2.62, lz);
  cy("#c99a3a", 0.03, 0.026, 0.015, [0, 2.61, lz], 8, 0.3); // the nozzle
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    limb("#8a6a3a", [Math.cos(a) * 0.12, 2.96, lz + Math.sin(a) * 0.12], [0, 4.6, lz], 0.006);
  }
  limb("#8a6a3a", [0, 4.6, lz], [0, 4.95, lz], 0.008);
  const drop = add(MeshBuilder.CreateSphere("murtiDrop", { diameter: 0.03, segments: 6 }, scene), "#bfe9ff", 0.8);
  drop.position.set(0, 2.6, lz);
  drop.scaling.y = 1.6;

  return { root, drop, lingamTop: new Vector3(0, 0.95, lz) };
}

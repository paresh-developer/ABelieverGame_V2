import { Color3, Mesh, MeshBuilder, PointLight, type Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { collider } from "../core/helpers";
import { FONT, VertexKit, board } from "./HomeKit";

/** The camera's bit for the inside of the home: while Arjun is in, the town is not drawn at all. */
export const HOME_BIT = 0x20000000;

/** Where the inside of the house is built: far out of town and below it (inland, away from the sea and the river), so nothing overlaps. */
const IN = new Vector3(-420, -80, 420);
const L = (x: number, y: number, z: number) => new Vector3(IN.x + x, IN.y + y, IN.z + z);

/** The room: 10 m across (x), 12 m deep (z), the front door at z -6. */
const HW = 5;
const HD = 6;
const CEIL = 3.2;

/**
 * Sharma Niwas, Arjun's home (story plan S5): the middle house of the colony lane east of the
 * temple, with a nameplate, a toran and a tulsi kyaro at the door. Inside, a Gujarati home: the
 * hichko (swing) in the front room, Pappa's khaat, Arjun's bed and desk, the home mandir with its
 * diya, and Mummy's kitchen with the steel vessels shining on their racks.
 *
 * The inside is a set of its own, built out of sight; going through the door moves Arjun there and
 * the camera draws only the home (HOME_BIT), which is cheaper than the town.
 */
export class SharmaHome {
  /** The door in the colony lane (the house at z -2, its front at x 29). */
  readonly door = new Vector3(28.35, 0, -2);
  readonly doorYaw = -Math.PI / 2;
  /** Just inside the front door, facing in. */
  readonly entry = L(0, 0.05, -5.0);
  readonly exitAt = L(0, 0, -5.6);
  readonly bed = L(-3.55, 0, 1.2);
  readonly bedSitYaw = Math.PI / 2;
  readonly mandir = L(-1.0, 0, 5.55);
  readonly mandirSeat = L(-1.0, 0, 4.55);
  readonly cot = L(3.3, 0, -2.0);
  readonly cotSitYaw = -Math.PI / 2;
  readonly hichko = L(-2.6, 0, -4.35);
  readonly stove = L(3.0, 0, 4.25);
  readonly cookSeat = L(3.0, 0, 3.45);
  readonly mummyKitchen = L(4.1, 0, 3.7);
  readonly mummyDoor = L(0.9, 0, -3.9);
  readonly floorY = IN.y;

  inside = false;
  private root: Mesh[] = [];
  private fan: Mesh;
  private swing: Mesh;
  private flame: Mesh;
  private windows: StandardMaterial;
  private bulb: PointLight;
  private kitchenBulb: PointLight;
  private t = 0;
  /** The kadai's contents while cooking (colour and how full). */
  readonly kadai: Mesh;
  readonly ladle: Mesh;

  constructor(private scene: Scene, low: boolean) {
    this.dressDoor();
    const k = new VertexKit(scene, IN);
    // ---- floor: kota stone in two tones, a border of darker tiles
    for (let x = -HW; x < HW; x++)
      for (let z = -HD; z < HD; z++) {
        const edge = x === -HW || x === HW - 1 || z === -HD || z === HD - 1;
        const tone = edge ? "#5e6f63" : (x + z) % 2 === 0 ? "#9aa597" : "#8c998b";
        k.box(0.995, 0.06, 0.995, x + 0.5, -0.06, z + 0.5, tone);
      }
    // ---- walls: cream above, a teal dado below, a white skirting
    const wall = (w: number, d: number, x: number, z: number) => {
      k.box(w, CEIL, d, x, 0, z, "#efe3c8");
      k.box(w + (d < w ? 0 : 0.02), 1.0, d + (w < d ? 0 : 0.02), x, 0, z, "#3f8f8a", 0, 1);
      k.box(w + 0.03, 0.1, d + 0.03, x, 1.0, z, "#e9e2cf");
    };
    // back, left, right
    wall(HW * 2, 0.2, 0, HD + 0.1);
    wall(0.2, HD * 2, -HW - 0.1, 0);
    wall(0.2, HD * 2, HW + 0.1, 0);
    // front wall with the door opening (1.2 m)
    wall(HW - 0.6, 0.2, -(HW + 0.6) / 2, -HD - 0.1);
    wall(HW - 0.6, 0.2, (HW + 0.6) / 2, -HD - 0.1);
    k.box(1.2, CEIL - 2.2, 0.2, 0, 2.2, -HD - 0.1, "#efe3c8");
    // the door, open inward against the wall, carved teak
    k.box(0.08, 2.15, 1.15, 0.62, 0, -HD + 0.6, "#6b3f1f");
    k.box(0.1, 0.12, 1.2, 0.62, 1.4, -HD + 0.6, "#8a5a2e");
    // a partition between the front room and the kitchen (a half wall with an arch feel)
    k.box(0.15, CEIL, 2.6, 1.4, 0, 4.7, "#efe3c8");
    k.box(0.16, 1.0, 2.62, 1.4, 0, 4.7, "#3f8f8a");
    // ceiling
    k.box(HW * 2 + 0.4, 0.1, HD * 2 + 0.4, 0, CEIL, 0, "#fffaf0", 0, 1.6);

    // ---- the hichko: a teak swing plank with brass on chains from the ceiling
    // (the plank itself sways: built separately below)
    for (const sx of [-0.85, 0.85]) k.box(0.1, 0.06, 0.6, -2.6 + sx, CEIL - 0.06, -4.35, "#b8863b");

    // ---- Pappa's khaat (rope cot) with a shawl and a pillow, a stool with a steel glass
    const cx = 3.3, cz = -2.0;
    for (const [dx, dz] of [[-0.42, -0.92], [0.42, -0.92], [-0.42, 0.92], [0.42, 0.92]]) k.cyl(0.07, 0.06, 0.42, cx + dx, 0, cz + dz, "#5a3a1e", 6);
    k.box(0.92, 0.06, 1.95, cx, 0.4, cz, "#6b4423");
    k.box(0.82, 0.05, 1.85, cx, 0.45, cz, "#d9c49a"); // the woven rope bed
    k.box(0.8, 0.06, 1.7, cx, 0.5, cz + 0.05, "#f4efe3"); // the cotton sheet
    k.box(0.55, 0.12, 0.32, cx, 0.53, cz + 0.72, "#ffffff"); // pillow
    k.box(0.8, 0.04, 0.9, cx, 0.56, cz - 0.4, "#8e2f2f"); // a maroon shawl folded
    k.box(0.4, 0.42, 0.4, cx - 0.75, 0, cz + 0.6, "#7a4e2a"); // stool
    k.cyl(0.08, 0.07, 0.12, cx - 0.75, 0.42, cz + 0.6, "#cfd4d8", 10); // steel glass
    k.box(0.1, 0.01, 0.05, cx - 0.65, 0.42, cz + 0.5, "#e0e6f0"); // a strip of tablets

    // ---- Arjun's bed, desk and laptop, a shelf of engineering books
    const bx = -3.55, bz = 1.2;
    k.box(1.05, 0.32, 2.05, bx, 0, bz, "#6d4526");
    k.box(1.0, 0.16, 1.95, bx, 0.32, bz, "#f1ead8"); // mattress
    k.box(1.0, 0.04, 1.4, bx, 0.48, bz - 0.25, "#2f5d8a"); // the blue bedsheet
    k.box(0.6, 0.12, 0.35, bx, 0.48, bz + 0.72, "#ffffff"); // pillow
    k.box(0.1, 0.9, 1.05, bx - 0.48, 0, bz + 1.0, "#6d4526", Math.PI / 2); // headboard
    const dx0 = -4.35, dz0 = 3.4;
    k.box(0.6, 0.75, 1.2, dx0, 0, dz0, "#8a5a2e"); // desk
    k.box(0.32, 0.02, 0.42, dx0 + 0.05, 0.75, dz0, "#2a2d33"); // laptop base
    k.box(0.02, 0.26, 0.42, dx0 - 0.11, 0.77, dz0, "#1d2026"); // laptop lid
    for (let i = 0; i < 6; i++) k.box(0.18, 0.24, 0.05, dx0 + 0.1, 0.75, dz0 + 0.4 - i * 0.055, ["#b03a2e", "#1f618d", "#117a65", "#7d3c98", "#d68910", "#566573"][i]);
    k.box(0.45, 0.45, 0.45, dx0 + 0.6, 0, dz0, "#5d4037"); // a stool for the desk
    // a wall shelf over the desk with a trophy and a framed photo
    k.box(0.25, 0.04, 1.1, -4.85, 1.65, 3.4, "#8a5a2e");
    k.cyl(0.06, 0.1, 0.22, -4.85, 1.69, 3.1, "#d4a017", 8);

    // ---- the home mandir: a carved wooden temple on a ledge, with a dome and kalash
    const mx = -1.0, mz = 5.75;
    k.box(1.3, 0.85, 0.6, mx, 0, mz, "#7a4a24"); // the ledge cabinet
    k.box(1.34, 0.06, 0.64, mx, 0.85, mz, "#9c6a35");
    k.box(1.0, 0.9, 0.5, mx, 0.91, mz + 0.02, "#a26a33"); // the shrine box
    k.box(0.84, 0.78, 0.04, mx, 0.95, mz - 0.2, "#4a2a12"); // its dark inner back
    for (const sx of [-0.44, 0.44]) k.cyl(0.07, 0.07, 0.9, mx + sx, 0.91, mz - 0.22, "#c8963e", 8); // pillars
    k.box(1.1, 0.08, 0.56, mx, 1.81, mz + 0.02, "#c8963e");
    k.cyl(0.0, 0.8, 0.45, mx, 1.89, mz + 0.02, "#c8963e", 8); // the shikhar
    k.sphere(0.12, mx, 2.37, mz + 0.02, "#e0b030", 6);
    // inside: a small black Shivling on its yoni, a Ganesha in orange, a framed Krishna (on a board below)
    k.cyl(0.24, 0.26, 0.06, mx, 0.95, mz - 0.05, "#2b2b2b", 12);
    k.cyl(0.08, 0.09, 0.14, mx, 1.01, mz - 0.05, "#1e1e1e", 10);
    k.sphere(0.09, mx, 1.15, mz - 0.05, "#1e1e1e", 8);
    k.sphere(0.16, mx - 0.3, 1.03, mz - 0.04, "#e67e22", 6, 1.1); // Ganesha's body
    k.sphere(0.11, mx - 0.3, 1.18, mz - 0.04, "#e67e22", 6); // his head
    k.cyl(0.035, 0.05, 0.1, mx + 0.3, 0.95, mz - 0.1, "#b87333", 8); // the brass diya stand
    // marigold garland across the top
    for (let i = 0; i < 9; i++) {
      const u = i / 8;
      k.sphere(0.07, mx - 0.45 + u * 0.9, 1.74 - Math.sin(u * Math.PI) * 0.1, mz - 0.24, i % 2 ? "#f39c12" : "#e67e22", 5);
    }
    // a small asana before the mandir
    k.box(0.6, 0.03, 0.6, mx, 0, mz - 1.2, "#8e2f2f");
    k.box(0.5, 0.032, 0.5, mx, 0.002, mz - 1.2, "#d4a017");

    // ---- the kitchen: counter along the back and right walls, the steel rack, the water pot
    k.box(3.4, 0.85, 0.6, 3.3, 0, 5.7, "#5f5148"); // counter
    k.box(3.42, 0.04, 0.62, 3.3, 0.85, 5.7, "#2f3b3a"); // black granite top
    k.box(0.6, 0.85, 2.2, 4.7, 0, 3.7, "#5f5148");
    k.box(0.62, 0.04, 2.22, 4.7, 0.85, 3.7, "#2f3b3a");
    k.box(0.5, 0.1, 0.35, 2.6, 0.89, 5.65, "#20252a"); // the gas stove on the counter
    for (const sx of [-0.12, 0.12]) k.torus(0.12, 0.02, 2.6 + sx, 1.0, 5.65, "#3a3f44");
    // the steel rack: rows of thalis and vatkis shining on the wall
    for (let r = 0; r < 3; r++) {
      k.box(2.4, 0.03, 0.18, 3.4, 1.4 + r * 0.42, 5.9, "#9aa1a6");
      for (let i = 0; i < 9; i++) k.cyl(0.32 - r * 0.07, 0.32 - r * 0.07, 0.02, 2.4 + i * 0.26, 1.58 + r * 0.42, 5.94, "#dfe5ea", 14, Math.PI / 2);
    }
    // jars of the masala dabba, rice and flour
    for (let i = 0; i < 4; i++) k.cyl(0.18, 0.18, 0.26, 4.65, 0.89, 4.4 + i * 0.3, ["#d4ac0d", "#c0392b", "#e5e8e8", "#a04000"][i], 10);
    // the matlu: a clay water pot on its stand, with a steel lota on top
    k.cyl(0.4, 0.4, 0.25, 4.55, 0, 2.45, "#6d4c41", 8);
    k.sphere(0.5, 4.55, 0.55, 2.45, "#a0522d", 10, 0.95);
    k.cyl(0.16, 0.2, 0.12, 4.55, 0.78, 2.45, "#a0522d", 10);
    k.cyl(0.12, 0.1, 0.13, 4.55, 0.9, 2.45, "#dfe5ea", 10);
    // the floor stove (sagdi) and patlo for cooking bhog sitting down, as it is done for the Lord
    k.cyl(0.42, 0.36, 0.22, 3.0, 0, 4.25, "#3b3b3b", 10);
    k.torus(0.34, 0.04, 3.0, 0.23, 4.25, "#5a5a5a");
    k.box(0.5, 0.06, 0.4, 3.0, 0, 3.45, "#8a5a2e"); // Arjun's patlo
    k.box(0.5, 0.06, 0.4, 4.1, 0, 3.7, "#8a5a2e"); // Mummy's patlo

    // ---- front room: a rug, the wall clock, a calendar of Ambe Maa, photos of the ancestors
    k.box(2.4, 0.015, 1.6, -0.4, 0, -1.6, "#8e3b2e");
    k.box(2.0, 0.017, 1.2, -0.4, 0, -1.6, "#c98b3a");
    k.cyl(0.42, 0.42, 0.05, 2.0, 2.3, HD - 0.02, "#f5f0e1", 16, Math.PI / 2);
    k.cyl(0.46, 0.46, 0.04, 2.0, 2.3, HD + 0.0, "#6b3f1f", 16, Math.PI / 2);
    // a low brass urli with floating flowers by the door
    k.cyl(0.6, 0.45, 0.12, -1.1, 0, -5.2, "#b8863b", 14);
    for (let i = 0; i < 5; i++) k.sphere(0.08, -1.1 + Math.cos(i * 1.26) * 0.16, 0.13, -5.2 + Math.sin(i * 1.26) * 0.16, i % 2 ? "#f1c40f" : "#e74c3c", 5, 0.5);

    const room = k.build("homeRoom", 0.12, 0.11);
    this.root.push(room);

    // ---- the parts that move or glow
    const wood = new StandardMaterial("homeWood", scene);
    wood.diffuseColor = Color3.FromHexString("#8a5a2e");
    wood.specularColor = new Color3(0.15, 0.12, 0.1);
    // the swing: a carved plank on four chains, swaying a little
    this.swing = MeshBuilder.CreateBox("hichko", { width: 1.9, height: 0.07, depth: 0.62 }, scene);
    this.swing.setPivotPoint(new Vector3(0, CEIL - 0.48, 0));
    this.swing.position = L(-2.6, 0.48, -4.35);
    this.swing.material = wood;
    const brass = new StandardMaterial("homeBrass", scene);
    brass.diffuseColor = Color3.FromHexString("#c8963e");
    brass.specularColor = new Color3(0.6, 0.5, 0.3);
    for (const sx of [-0.85, 0.85])
      for (const sz of [-0.26, 0.26]) {
        const ch = MeshBuilder.CreateCylinder("hichkoChain", { diameter: 0.025, height: CEIL - 0.52, tessellation: 4 }, scene);
        ch.parent = this.swing;
        ch.position.set(sx, (CEIL - 0.52) / 2, sz);
        ch.material = brass;
      }
    this.root.push(this.swing);
    // the ceiling fan
    this.fan = MeshBuilder.CreateBox("fan", { width: 1.3, height: 0.02, depth: 0.14 }, scene);
    const blade2 = MeshBuilder.CreateBox("fan2", { width: 0.14, height: 0.02, depth: 1.3 }, scene);
    blade2.parent = this.fan;
    const hub = MeshBuilder.CreateCylinder("fanHub", { diameter: 0.18, height: 0.12, tessellation: 10 }, scene);
    hub.parent = this.fan;
    this.fan.position = L(-0.3, CEIL - 0.42, -1.4);
    const fanMat = new StandardMaterial("fanMat", scene);
    fanMat.diffuseColor = Color3.FromHexString("#e9e4d8");
    for (const m of [this.fan, blade2, hub]) m.material = fanMat;
    const rod = MeshBuilder.CreateCylinder("fanRod", { diameter: 0.04, height: 0.38, tessellation: 5 }, scene);
    rod.position = L(-0.3, CEIL - 0.2, -1.4);
    rod.material = fanMat;
    this.root.push(this.fan, rod);
    // the diya in the mandir
    this.flame = MeshBuilder.CreateSphere("homeDiya", { diameter: 0.05, segments: 5 }, scene);
    this.flame.scaling.y = 1.8;
    this.flame.position = L(-0.7, 1.08, 5.65);
    const fm = new StandardMaterial("homeDiyaMat", scene);
    fm.emissiveColor = new Color3(1, 0.7, 0.25);
    fm.disableLighting = true;
    this.flame.material = fm;
    this.root.push(this.flame);
    // windows on the left wall: their glass shows the hour (a dawn glow, the day, the night)
    this.windows = new StandardMaterial("homeWindow", scene);
    this.windows.disableLighting = true;
    this.windows.emissiveColor = new Color3(0.7, 0.8, 0.95);
    for (const z of [-2.6, 2.4]) {
      const w = MeshBuilder.CreatePlane("homeWin", { width: 1.3, height: 1.2 }, scene);
      w.position = L(-HW + 0.01, 1.75, z);
      w.rotation.y = -Math.PI / 2;
      w.material = this.windows;
      this.root.push(w);
      // the grill and frame
      const g = new VertexKit(scene, IN);
      // the frame round the glass, a sill below
      g.box(0.07, 0.08, 1.44, -HW + 0.03, 2.35, z, "#2f5d50");
      g.box(0.07, 0.08, 1.44, -HW + 0.03, 1.07, z, "#2f5d50");
      g.box(0.07, 1.3, 0.08, -HW + 0.03, 1.09, z - 0.68, "#2f5d50");
      g.box(0.07, 1.3, 0.08, -HW + 0.03, 1.09, z + 0.68, "#2f5d50");
      g.box(0.16, 0.05, 1.5, -HW + 0.08, 1.05, z, "#e9e2cf");
      for (let i = 0; i < 5; i++) g.box(0.03, 1.2, 0.025, -HW + 0.06, 1.15, z - 0.52 + i * 0.26, "#26332e");
      const grill = g.build("homeGrill");
      grill.scaling.set(1, 1, 1);
      this.root.push(grill);
    }
    // the cooking things: a kadai on the sagdi and a ladle (held by Arjun while he stirs)
    // open at the top (only the bottom is capped), so the ghee and flour inside show
    this.kadai = MeshBuilder.CreateCylinder("kadai", { diameterTop: 0.36, diameterBottom: 0.2, height: 0.1, tessellation: 16, cap: Mesh.CAP_START }, scene);
    this.kadai.position = L(3.0, 0.28, 4.25);
    const iron = new StandardMaterial("kadaiMat", scene);
    iron.diffuseColor = Color3.FromHexString("#2b2b2b");
    iron.specularColor = new Color3(0.3, 0.3, 0.3);
    iron.backFaceCulling = false;
    this.kadai.material = iron;
    const fill = MeshBuilder.CreateDisc("kadaiFill", { radius: 0.15, tessellation: 16 }, scene);
    fill.rotation.x = Math.PI / 2;
    fill.parent = this.kadai;
    fill.position.y = 0.02;
    const fillMat = new StandardMaterial("kadaiFillMat", scene);
    fillMat.diffuseColor = Color3.FromHexString("#f2c94c");
    fillMat.specularColor = new Color3(0.5, 0.45, 0.3);
    fill.material = fillMat;
    fill.isVisible = false;
    this.ladle = MeshBuilder.CreateCylinder("ladle", { diameter: 0.018, height: 0.42, tessellation: 5 }, scene);
    const bowl = MeshBuilder.CreateSphere("ladleBowl", { diameter: 0.07, segments: 5, slice: 0.5 }, scene);
    bowl.parent = this.ladle;
    bowl.position.y = -0.21;
    bowl.rotation.x = Math.PI;
    const steel = new StandardMaterial("ladleMat", scene);
    steel.diffuseColor = Color3.FromHexString("#cfd4d8");
    steel.specularColor = new Color3(0.7, 0.7, 0.7);
    this.ladle.material = steel;
    bowl.material = steel;
    this.ladle.isVisible = false;
    bowl.isVisible = false;
    this.root.push(this.kadai, fill, this.ladle, bowl);

    // lights: the tube light in the front room, a bulb over the kitchen
    this.bulb = new PointLight("homeLight", L(-0.3, CEIL - 0.3, -0.5), scene);
    this.bulb.diffuse = new Color3(1, 0.9, 0.75);
    this.bulb.range = 11;
    this.kitchenBulb = new PointLight("homeKitchenLight", L(3.2, CEIL - 0.3, 4.2), scene);
    this.kitchenBulb.diffuse = new Color3(1, 0.82, 0.6);
    this.kitchenBulb.range = 6;
    // the lights touch only the home's own meshes (and the people in it, added on entering)
    this.bulb.includedOnlyMeshes = [...this.root];
    this.kitchenBulb.includedOnlyMeshes = [...this.root];

    // walls and furniture to walk against
    const c = (w: number, h: number, d: number, x: number, y: number, z: number) => collider(scene, w, h, d, IN.x + x, IN.y + y, IN.z + z);
    c(HW * 2 + 2, 0.4, HD * 2 + 2, 0, -0.4, 0); // the floor
    c(HW * 2 + 1, CEIL, 0.3, 0, 0, HD + 0.15);
    c(0.3, CEIL, HD * 2 + 1, -HW - 0.15, 0, 0);
    c(0.3, CEIL, HD * 2 + 1, HW + 0.15, 0, 0);
    c(HW - 0.6, CEIL, 0.3, -(HW + 0.6) / 2, 0, -HD - 0.15);
    c(HW - 0.6, CEIL, 0.3, (HW + 0.6) / 2, 0, -HD - 0.15);
    c(1.2, CEIL, 0.3, 0, 0, -HD - 0.5); // the doorway is closed behind the threshold
    c(0.95, 0.55, 2.0, cx, 0, cz);
    c(1.05, 0.5, 2.05, bx, 0, bz);
    c(0.6, 0.75, 1.2, dx0, 0, dz0);
    c(1.3, 0.85, 0.6, mx, 0, mz);
    c(3.4, 0.9, 0.6, 3.3, 0, 5.7);
    c(0.6, 0.9, 2.2, 4.7, 0, 3.7);
    c(0.15, CEIL, 2.6, 1.4, 0, 4.7);
    c(0.55, 0.9, 0.55, 4.55, 0, 2.45);
    c(0.45, 0.3, 0.45, 3.0, 0, 4.25);
    c(1.9, 0.5, 0.62, -2.6, 0, -4.35);

    if (low) this.kitchenBulb.setEnabled(false);
    this.show(false);
  }

  /** Nameplate, toran, rangoli and the tulsi kyaro at the door in the colony lane. */
  private dressDoor() {
    const s = this.scene;
    const k = new VertexKit(s, Vector3.Zero());
    const fx = 28.93; // the house front (x 29), a hair in front of it
    // the tulsi kyaro: a small painted planter beside the door, the plant above it
    k.box(0.34, 0.5, 0.34, 28.74, 0, -3.25, "#c0392b");
    k.box(0.36, 0.06, 0.36, 28.74, 0.5, -3.25, "#f5f0e1");
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9;
      k.sphere(0.13, 28.74 + Math.cos(a) * 0.05, 0.62 + i * 0.045, -3.25 + Math.sin(a) * 0.05, i % 2 ? "#2e7d32" : "#388e3c", 5);
    }
    // the toran: a string of mango leaves and marigolds over the door
    for (let i = 0; i < 11; i++) {
      const u = i / 10;
      const z = -2.65 + u * 1.3;
      const y = 2.28 - Math.sin(u * Math.PI) * 0.06;
      k.sphere(0.06, fx - 0.03, y, z, "#f39c12", 4);
      if (i % 2 === 0) k.box(0.01, 0.16, 0.06, fx - 0.03, y - 0.2, z, "#2e7d32");
    }
    // a step at the threshold, and the rangoli before it
    k.box(0.3, 0.08, 1.4, fx - 0.15, 0, -2, "#bfb6a3");
    const dress = k.build("sharmaDoor");
    dress.receiveShadows = true;
    const rangoli = board(s, "sharmaRangoli", 0.62, 0.62, (ctx, W, H) => {
      ctx.clearRect(0, 0, W, H);
      const cx = W / 2, cy = H / 2;
      const ring = (r: number, col: string, n: number, pr: number) => {
        ctx.fillStyle = col;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          ctx.beginPath();
          ctx.ellipse(cx + Math.cos(a) * r, cy + Math.sin(a) * r, pr, pr * 0.55, a, 0, Math.PI * 2);
          ctx.fill();
        }
      };
      ctx.fillStyle = "rgba(240,235,220,0.9)";
      ctx.beginPath();
      ctx.arc(cx, cy, W * 0.48, 0, Math.PI * 2);
      ctx.fill();
      ring(W * 0.36, "#c0392b", 12, W * 0.08);
      ring(W * 0.24, "#f39c12", 8, W * 0.07);
      ring(W * 0.12, "#27ae60", 6, W * 0.05);
      ctx.fillStyle = "#8e44ad";
      ctx.beginPath();
      ctx.arc(cx, cy, W * 0.06, 0, Math.PI * 2);
      ctx.fill();
    });
    (rangoli.material as StandardMaterial).diffuseTexture!.hasAlpha = true;
    (rangoli.material as StandardMaterial).useAlphaFromDiffuseTexture = true;
    rangoli.rotation.x = Math.PI / 2;
    rangoli.position.set(28.5, 0.015, -2);
    // the nameplate: "શર્મા નિવાસ" with Shubh and Labh and the swastik
    const plate = board(s, "sharmaPlate", 1.2, 0.34, (ctx, W, H) => {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, "#7a4a24");
      g.addColorStop(1, "#5a3418");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = "#d4a017";
      ctx.lineWidth = 8;
      ctx.strokeRect(6, 6, W - 12, H - 12);
      ctx.fillStyle = "#f7d774";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `bold ${Math.round(H * 0.4)}px ${FONT}`;
      ctx.fillText("શર્મા નિવાસ", W / 2, H * 0.38);
      ctx.font = `${Math.round(H * 0.2)}px ${FONT}`;
      ctx.fillText("卐  Sharma Niwas  ·  શુભ · લાભ  卐", W / 2, H * 0.76);
    });
    plate.position.set(fx - 0.02, 2.55, -2);
    plate.rotation.y = Math.PI / 2;
  }

  show(on: boolean) {
    for (const m of this.root) {
      m.setEnabled(on);
      m.layerMask = 0x0fffffff | HOME_BIT;
      for (const c of m.getChildMeshes()) c.layerMask = 0x0fffffff | HOME_BIT;
    }
    this.bulb.setEnabled(on);
    this.kitchenBulb.setEnabled(on);
  }

  /** Light the people in the room with the home's own lamps. */
  lightPeople(meshes: Mesh[]) {
    this.bulb.includedOnlyMeshes = [...this.root, ...meshes];
    this.kitchenBulb.includedOnlyMeshes = [...this.root, ...meshes];
  }

  /** Keep the camera inside the walls (and under the ceiling), still looking at Arjun. */
  clampCamera(pos: Vector3) {
    pos.x = Math.max(IN.x - HW + 0.35, Math.min(IN.x + HW - 0.35, pos.x));
    pos.z = Math.max(IN.z - HD + 0.35, Math.min(IN.z + HD - 0.35, pos.z));
    pos.y = Math.max(IN.y + 0.6, Math.min(IN.y + CEIL - 0.25, pos.y));
  }

  /** Is a point inside the house (the set)? */
  contains(p: Vector3) {
    return Math.abs(p.x - IN.x) < HW + 2 && Math.abs(p.z - IN.z) < HD + 2 && Math.abs(p.y - IN.y) < 6;
  }

  /** The hour (0..24) lights the room: the windows' glass, the tube light on in the dark. */
  update(dt: number, hour: number, dark: number) {
    if (!this.inside) return;
    this.t += dt;
    this.fan.rotation.y += dt * (hour > 9 && hour < 21 ? 7 : 3.5);
    this.swing.rotation.x = Math.sin(this.t * 1.1) * 0.06;
    const k = 0.86 + Math.sin(this.t * 13) * 0.06 + Math.random() * 0.06;
    this.flame.scaling.set(1, 1.8 * k, 1);
    const day = new Color3(0.78, 0.88, 1.0);
    const dawn = new Color3(1.0, 0.66, 0.42);
    const night = new Color3(0.08, 0.11, 0.24);
    const warm = hour < 9 ? dawn : new Color3(1.0, 0.72, 0.45);
    const sky = Color3.Lerp(Color3.Lerp(day, warm, Math.max(0, Math.min(1, dark * 1.6))), night, Math.max(0, (dark - 0.55) / 0.45));
    this.windows.emissiveColor = sky;
    this.bulb.intensity = 0.35 + dark * 0.75;
    this.kitchenBulb.intensity = 0.25 + dark * 0.5;
  }

  /** The kadai's fill: how much is in it (0 empty) and its colour. */
  setKadai(amount: number, hex: string) {
    const fill = this.kadai.getChildMeshes()[0] as Mesh;
    fill.isVisible = amount > 0.01;
    fill.scaling.setAll(0.6 + amount * 0.4);
    fill.position.y = 0.0 + amount * 0.035;
    (fill.material as StandardMaterial).diffuseColor = Color3.FromHexString(hex);
  }
}

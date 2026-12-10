import { Color3, Constants, DynamicTexture, Mesh, MeshBuilder, PointLight, Scene, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";

/**
 * The aarti thali Pandit-ji holds: a brass plate with a five-wick panch-aarti diya, kumkum,
 * rice and marigolds, and a brass ghanti for the other hand. The plate is kept level and
 * placed on the right palm every frame, so it moves exactly with the hand; its flames light the scene.
 */
export class AartiThali {
  readonly root: TransformNode;
  private flames: Mesh[] = [];
  private light: PointLight;
  private bell: TransformNode;
  private halo!: Mesh;
  private t = 0;

  constructor(private scene: Scene, palmL: TransformNode) {
    const m = (hex: string, opts: { emissive?: number; spec?: number } = {}) => {
      const mt = new StandardMaterial("thaliMat", scene);
      mt.diffuseColor = Color3.FromHexString(hex);
      mt.specularColor = new Color3(1, 0.85, 0.5).scale(opts.spec ?? 0.1);
      mt.specularPower = 48;
      if (opts.emissive) mt.emissiveColor = Color3.FromHexString(hex).scale(opts.emissive);
      return mt;
    };
    const brass = m("#c9971f", { spec: 0.7, emissive: 0.15 });
    const root = new TransformNode("aartiThali", scene);
    this.root = root;
    const add = <T extends Mesh>(mesh: T, mt: StandardMaterial, x: number, y: number, z: number, parent: TransformNode = root) => {
      mesh.parent = parent;
      mesh.position.set(x, y, z);
      mesh.material = mt;
      mesh.isPickable = false;
      return mesh;
    };

    // the plate rests on the fingers: its underside is at the palm
    add(MeshBuilder.CreateCylinder("thaliPlate", { diameter: 0.3, height: 0.012, tessellation: 28 }, scene), brass, 0, 0.02, 0.06);
    const rim = add(MeshBuilder.CreateTorus("thaliRim", { diameter: 0.3, thickness: 0.014, tessellation: 28 }, scene), brass, 0, 0.028, 0.06);
    rim.scaling.y = 0.6;
    // panch-aarti diya on a short stem in the middle
    add(MeshBuilder.CreateCylinder("thaliStem", { diameterTop: 0.035, diameterBottom: 0.06, height: 0.05, tessellation: 12 }, scene), brass, 0, 0.05, 0.06);
    add(MeshBuilder.CreateCylinder("thaliDiya", { diameterTop: 0.11, diameterBottom: 0.05, height: 0.03, tessellation: 16 }, scene), brass, 0, 0.088, 0.06);
    const flameMat = m("#ffc640", { emissive: 1.6 });
    const coreMat = m("#fff4c2", { emissive: 1.8 });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const fx = Math.sin(a) * 0.036;
      const fz = 0.06 + Math.cos(a) * 0.036;
      const f = add(MeshBuilder.CreateSphere("thaliFlame", { diameter: 0.046, segments: 6 }, scene), flameMat, fx, 0.13, fz);
      f.scaling.y = 1.9;
      add(MeshBuilder.CreateSphere("thaliFlameCore", { diameter: 0.02, segments: 4 }, scene), coreMat, 0, -0.006, 0, f);
      this.flames.push(f);
    }
    // a soft halo of light round the five flames (always faces the camera, adds light)
    const tex = new DynamicTexture("thaliHaloTex", { width: 128, height: 128 }, scene, false);
    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
    const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0, "rgba(255,220,140,0.95)");
    grad.addColorStop(0.25, "rgba(255,170,60,0.45)");
    grad.addColorStop(1, "rgba(255,120,20,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    tex.update();
    tex.hasAlpha = true;
    const haloMat = new StandardMaterial("thaliHaloMat", scene);
    haloMat.diffuseTexture = tex;
    haloMat.emissiveTexture = tex;
    haloMat.opacityTexture = tex;
    haloMat.disableLighting = true;
    haloMat.alphaMode = Constants.ALPHA_ADD;
    haloMat.backFaceCulling = false;
    const halo = add(MeshBuilder.CreatePlane("thaliHalo", { size: 0.42 }, scene), haloMat, 0, 0.14, 0.06);
    halo.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.halo = halo;

    // offerings on the plate: kumkum, rice, marigolds, a small kalash of water
    add(MeshBuilder.CreateSphere("kumkum", { diameter: 0.04, segments: 6 }, scene), m("#b3141b"), -0.085, 0.03, 0.02).scaling.y = 0.45;
    add(MeshBuilder.CreateSphere("akshat", { diameter: 0.045, segments: 6 }, scene), m("#f2ede0"), 0.085, 0.03, 0.02).scaling.y = 0.4;
    for (const [x, z] of [[-0.07, 0.13], [0.07, 0.13], [0.0, 0.175], [-0.1, 0.07], [0.1, 0.08]]) {
      add(MeshBuilder.CreateSphere("genda", { diameter: 0.035, segments: 6 }, scene), m("#f39c12", { emissive: 0.1 }), x, 0.035, z).scaling.y = 0.7;
    }
    add(MeshBuilder.CreateSphere("kalash", { diameter: 0.05, segments: 8 }, scene), brass, 0.02, 0.045, -0.05);

    // the warm light of the flames
    this.light = new PointLight("aartiLight", Vector3.Zero(), scene);
    this.light.diffuse = new Color3(1, 0.65, 0.25);
    this.light.specular = new Color3(1, 0.7, 0.3);
    this.light.range = 9;
    this.light.intensity = 1.4;

    // ghanti in the left hand: handle in the fist, bell hanging below with a clapper
    const bell = new TransformNode("ghanti", scene);
    bell.parent = palmL;
    bell.position.set(0, -0.02, 0.02);
    this.bell = bell;
    add(MeshBuilder.CreateCylinder("ghantiHandle", { diameter: 0.022, height: 0.11, tessellation: 8 }, scene), brass, 0, 0.04, 0, bell);
    add(MeshBuilder.CreateSphere("ghantiTop", { diameter: 0.035, segments: 6 }, scene), brass, 0, 0.1, 0, bell);
    add(MeshBuilder.CreateCylinder("ghantiBell", { diameterTop: 0.03, diameterBottom: 0.085, height: 0.08, tessellation: 16 }, scene), brass, 0, -0.045, 0, bell);
    add(MeshBuilder.CreateSphere("ghantiClapper", { diameter: 0.02, segments: 4 }, scene), m("#7a5a14"), 0, -0.085, 0, bell);
  }

  /** Put the plate on the right palm, level, turned with the priest; flicker the flames. */
  follow(palmR: TransformNode, yaw: number, dt: number) {
    this.t += dt;
    palmR.computeWorldMatrix(true);
    const p = palmR.getAbsolutePosition();
    this.root.position.copyFrom(p);
    this.root.rotation.set(0, yaw, 0);
    // flames lean back as the plate moves, and flicker
    this.flames.forEach((f, i) => {
      const k = 0.85 + Math.sin(this.t * 17 + i * 1.7) * 0.1 + Math.random() * 0.08;
      f.scaling.set(1, 1.9 * k, 1);
    });
    this.halo.scaling.setAll(0.9 + Math.sin(this.t * 9) * 0.06 + Math.random() * 0.05);
    this.light.position.set(p.x, p.y + 0.2, p.z);
    this.light.intensity = 1.3 + Math.sin(this.t * 13) * 0.12 + Math.random() * 0.08;
    // the bell swings as it is rung
    this.bell.rotation.z = Math.sin(this.t * 11) * 0.35;
  }

  dispose() {
    this.light.dispose();
    this.bell.dispose(false, true);
    this.root.dispose(false, true);
    void this.scene;
  }
}

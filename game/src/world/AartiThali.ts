import { Color3, Constants, DynamicTexture, Mesh, MeshBuilder, PointLight, Quaternion, Scene, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";

/** Where a closed hand holds something: the middle of the fist's hollow and the way through it
 *  (toward the thumb side). See SkinnedBody.grip. */
export interface Grip {
  pos: Vector3;
  axis: Vector3;
}

/**
 * The aarti thali Pandit-ji holds: a brass plate with a five-wick panch-aarti diya, kumkum,
 * rice and marigolds, and a brass ghanti for the other hand. The plate is kept level and
 * placed on the right palm every frame, so it moves exactly with the hand; its flames light the scene.
 */
/** The point of the ghanti's handle (up from the bell's mouth end of the handle) held in the fist. */
const GRIP_Y = 0.06;
/** The plate: radius, its centre from the root (up, forward), and how far its rim sits in the hand. */
const PLATE_R = 0.15;
const PLATE_Y = 0.02;
const PLATE_Z = 0.06;
const RIM_IN = 0.025;

/** Where a hand pinches a plate's rim, and the way the fingers point (level). See SkinnedBody.pinch. */
export interface Rim {
  pos: Vector3;
  dir: Vector3;
}

/** A hand's joints (SkinnedBody.handPoints): the plate is seated on them. */
export interface HandPts {
  wrist: Vector3;
  thumb: Vector3[];
  fingers: Vector3[][];
}
/** A finger's half thickness at the joints (the bones run down the middle of the finger). */
const FINGER_R = 0.009;
const PLATE_H = 0.012;

/**
 * Where the plate sits when held the way a pujari holds the aarti thali: on the upturned fingers, the thumb over
 * the rim. The rim's edge comes to the knuckles (the web of the thumb), the plate's underside rests on the highest
 * finger joint under it, and its top keeps clear of the thumb's pad. Returns the plate's centre (its underside)
 * and the way out from the hand, level.
 */
export function seatOnFingers(h: HandPts): { centre: Vector3; dir: Vector3 } {
  const dir = h.fingers[1][0].subtract(h.wrist);
  dir.y = 0;
  dir.normalize();
  // the rim's edge: at the knuckles, measured out along dir from the wrist
  const along = (p: Vector3) => Vector3.Dot(p.subtract(h.wrist), dir);
  const mids = h.fingers.map((f) => f[1]);
  const edge = Math.min(...h.fingers.map((f) => along(f[0]))) - 0.008;
  const base = h.wrist.add(dir.scale(edge + PLATE_R));
  const centre = new Vector3(base.x, 0, base.z);
  // the underside rests on the fingers under the plate (any joint within the rim)
  let under = -Infinity;
  for (const f of h.fingers)
    for (const p of f) {
      const r = Math.hypot(p.x - centre.x, p.z - centre.z);
      if (r < PLATE_R) under = Math.max(under, p.y + FINGER_R);
    }
  if (!Number.isFinite(under)) under = Math.max(...mids.map((p) => p.y)) + FINGER_R;
  // the thumb's pad should be on top: where the fingers would push the plate into the thumb, the plate gives up to
  // 3 mm into the fingers' skin (they carry its weight) and the rest presses under the thumb
  const thumbPad = h.thumb[2].y - FINGER_R;
  if (under + PLATE_H > thumbPad) under = Math.max(under - 0.003, thumbPad - PLATE_H);
  centre.y = under;
  return { centre, dir };
}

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
    // (the handle runs through the fist: GRIP_Y is the point held, in the middle of the fist)
    add(MeshBuilder.CreateCylinder("ghantiHandle", { diameter: 0.022, height: 0.13, tessellation: 8 }, scene), brass, 0, 0.055, 0, bell);
    add(MeshBuilder.CreateSphere("ghantiTop", { diameter: 0.035, segments: 6 }, scene), brass, 0, 0.125, 0, bell);
    add(MeshBuilder.CreateCylinder("ghantiBell", { diameterTop: 0.03, diameterBottom: 0.085, height: 0.08, tessellation: 16 }, scene), brass, 0, -0.045, 0, bell);
    add(MeshBuilder.CreateSphere("ghantiClapper", { diameter: 0.02, segments: 4 }, scene), m("#7a5a14"), 0, -0.085, 0, bell);
  }

  /** Put the plate on the right palm, level, turned with the priest; flicker the flames. With a
   *  grip (bodies with finger bones), the ghanti's handle goes through the left fist. */
  follow(palmR: TransformNode, yaw: number, dt: number, grip?: Grip | null, rim?: Rim | null, hand?: HandPts | null) {
    this.t += dt;
    let p: Vector3;
    if (hand) {
      // seated on the real fingers: thumb over the rim, fingers curled under it
      const { centre, dir } = seatOnFingers(hand);
      const yawR = Math.atan2(dir.x, dir.z);
      // the plate's underside is (0, PLATE_Y - PLATE_H/2, PLATE_Z) from the root, turned with it
      p = centre.subtract(new Vector3(Math.sin(yawR) * PLATE_Z, PLATE_Y - PLATE_H / 2, Math.cos(yawR) * PLATE_Z));
      this.root.position.copyFrom(p);
      this.root.rotation.set(0, yawR, 0);
    } else if (rim) {
      // held by the rim: the plate reaches out past the fingers, its edge between thumb and fingers
      const yawR = Math.atan2(rim.dir.x, rim.dir.z);
      const c = rim.pos.add(rim.dir.scale(PLATE_R - RIM_IN));
      // the plate's centre sits (0, PLATE_Y, PLATE_Z) from the root, turned with it
      p = c.subtract(new Vector3(Math.sin(yawR) * PLATE_Z, PLATE_Y, Math.cos(yawR) * PLATE_Z));
      this.root.position.copyFrom(p);
      this.root.rotation.set(0, yawR, 0);
    } else {
      palmR.computeWorldMatrix(true);
      p = palmR.getAbsolutePosition();
      this.root.position.copyFrom(p);
      this.root.rotation.set(0, yaw, 0);
    }
    // flames lean back as the plate moves, and flicker
    this.flames.forEach((f, i) => {
      const k = 0.85 + Math.sin(this.t * 17 + i * 1.7) * 0.1 + Math.random() * 0.08;
      f.scaling.set(1, 1.9 * k, 1);
    });
    this.halo.scaling.setAll(0.9 + Math.sin(this.t * 9) * 0.06 + Math.random() * 0.05);
    this.light.position.set(p.x, p.y + 0.2, p.z);
    this.light.intensity = 1.3 + Math.sin(this.t * 13) * 0.12 + Math.random() * 0.08;
    // the bell swings as it is rung
    const swing = Math.sin(this.t * 11) * 0.35;
    if (grip) {
      // handle along the fist's axis, held at GRIP_Y, swinging a little about the forward axis
      const b = this.bell;
      b.parent = null;
      const q = (b.rotationQuaternion ??= new Quaternion());
      Quaternion.FromUnitVectorsToRef(Vector3.Up(), grip.axis, q);
      q.multiplyInPlace(Quaternion.RotationAxis(Vector3.Forward(), swing * 0.4));
      const up = grip.axis.scale(GRIP_Y);
      b.position.copyFrom(grip.pos).subtractInPlace(up);
    } else this.bell.rotation.z = swing;
  }

  dispose() {
    this.light.dispose();
    this.bell.dispose(false, true);
    this.root.dispose(false, true);
    void this.scene;
  }
}

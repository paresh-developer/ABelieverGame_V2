import {
  type AbstractMesh,
  ArcRotateCamera,
  Color3,
  Color4,
  DirectionalLight,
  Engine,
  HemisphericLight,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
} from "@babylonjs/core";
import { type Antic, type Expression, type Joints, type Pose, PersonModel } from "../npc/PersonModel";
import type { FacePose } from "../npc/SkinnedBody";
import { setCharacterTextures } from "../npc/SkinnedBody";
import { AartiThali } from "../world/AartiThali";
import { Wind } from "../world/Wind";
import { MODELS, type StudioModel } from "./models";

/** An animation recorded for Blender: see Studio.recordClip. */
export interface ClipRecording {
  clip: string;
  model: string;
  glb: string;
  fps: number;
  loop: boolean;
  note: string;
  bones: string[];
  /** Per frame, per bone: quaternion x, y, z, w then position x, y, z (glTF, armature space). */
  frames: number[][];
}

/** One animation the studio can play: how to start it, and (looping) when to start it again. */
export interface Anim {
  id: string;
  label: string;
  group: string;
  /** Walking / running on the spot at this speed (m/s). */
  speed?: number;
  start(m: PersonModel): void;
  /** True when a one-off has ended (so "Loop" plays it again). */
  ended?(m: PersonModel): boolean;
}

const pose = (id: Pose, label: string, group: string): Anim => ({
  id, label, group,
  start: (m) => m.setPose(id),
  ended: (m) => m.pose !== id,
});
const antic = (id: Antic, label: string): Anim => ({
  id, label, group: "Warm-ups and idle antics",
  start: (m) => {
    m.antics = true;
    m.doAntic(id);
  },
  ended: (m) => m.anticKind === null,
});

export const ANIMS: Anim[] = [
  { id: "stand", label: "Standing", group: "Stand and move", start: () => undefined },
  { id: "walk", label: "Walk", group: "Stand and move", speed: 1.6, start: () => undefined },
  { id: "run", label: "Run", group: "Stand and move", speed: 4.5, start: () => undefined },
  { id: "elderWalk", label: "Slow walk", group: "Stand and move", speed: 0.9, start: () => undefined },
  pose("pranam", "Pranam", "Prayer and greeting"),
  { id: "dandavat", label: "Dandavat (lie down)", group: "Prayer and greeting", start: (m) => void m.prostrate(), ended: (m) => m.pose !== "dandavat" },
  pose("bless", "Bless (aashirvad)", "Prayer and greeting"),
  pose("aarti", "Aarti", "Prayer and greeting"),
  pose("clap", "Clap (bhajan)", "Prayer and greeting"),
  pose("wave", "Wave", "Prayer and greeting"),
  pose("call", "Call out", "Prayer and greeting"),
  pose("talk", "Talk (hands)", "Everyday"),
  pose("give", "Give", "Everyday"),
  pose("push", "Push", "Everyday"),
  { id: "shoesOff", label: "Take shoes off", group: "Everyday", start: (m) => void m.changeShoes(true), ended: (m) => m.pose !== "shoes" },
  { id: "shoesOn", label: "Put shoes on", group: "Everyday", start: (m) => void m.changeShoes(false), ended: (m) => m.pose !== "shoes" },
  pose("bench", "Sit on a bench", "Everyday"),
  pose("fallen", "Fallen", "Everyday"),
  { id: "sit", label: "Sit cross-legged", group: "Seated", start: (m) => m.setPose("sit") },
  { id: "sitSadhu", label: "Sadhu's habits (jap, dhyana...)", group: "Seated", start: (m) => ((m.sitIdle = "sadhu"), m.setPose("sit")) },
  { id: "sitPoor", label: "Poor man's habits (begging...)", group: "Seated", start: (m) => ((m.sitIdle = "poor"), m.setPose("sit")) },
  { id: "holdR", label: "Holding a hand (right)", group: "Holding hands", start: (m) => (m.holdHand = 1) },
  { id: "holdL", label: "Holding a hand (left)", group: "Holding hands", start: (m) => (m.holdHand = -1) },
  { id: "holdWalk", label: "Walking someone across", group: "Holding hands", speed: 1.0, start: (m) => (m.holdHand = 1) },
  antic("armCircles", "Arm circles"),
  antic("sideBend", "Side bend"),
  antic("toeTouch", "Toe touch"),
  antic("stretch", "Stretch"),
  antic("twist", "Twist"),
  antic("neckRoll", "Neck roll"),
  antic("kneeLift", "Knee lift"),
  antic("squat", "Desi squat"),
  antic("garba", "Garba"),
  antic("hum", "Humming"),
  antic("meditate", "Meditate"),
];

/** Camera spots: [label, alpha, beta, radius, what to look at]. The model faces +Z (alpha = π/2). */
export const VIEWS: [string, number, number, number, "body" | "face" | "hands" | "handL" | "handR" | "feet"][] = [
  ["Full body", Math.PI / 2, 1.38, 3.2, "body"],
  ["¾ view", Math.PI / 2 - 0.7, 1.3, 3, "body"],
  ["Back", -Math.PI / 2, 1.38, 3.2, "body"],
  ["Their left", Math.PI, 1.38, 3.2, "body"],
  ["Their right", 0, 1.38, 3.2, "body"],
  ["Face", Math.PI / 2, 1.5, 0.55, "face"],
  ["Hands", Math.PI / 2, 1.3, 1.1, "hands"],
  ["Left hand", Math.PI / 2 + 0.6, 1.25, 0.5, "handL"],
  ["Right hand", Math.PI / 2 - 0.6, 1.25, 0.5, "handR"],
  ["Feet", Math.PI / 2 - 0.4, 1.15, 1.2, "feet"],
];

export const LIGHTS = ["Studio", "Golden hour", "Night"] as const;

/** Facts about the loaded model, shown under the model list. */
export interface ModelStats {
  label: string;
  file: string;
  triangles: number;
  vertices: number;
  bones: number;
  texture: string;
  loadMs: number;
  blender: boolean;
}

/**
 * The model studio: one person on a turntable in a small scene of their own (no town, no
 * mission), with every animation the game gives them and controls to slow, freeze, pose and
 * light it. Runs on the admin page; `window.studio` drives it from the console too.
 */
export class Studio {
  readonly engine: Engine;
  readonly scene: Scene;
  readonly camera: ArcRotateCamera;
  model: PersonModel | null = null;
  def: StudioModel | null = null;
  anim: Anim = ANIMS[0];
  /** Play the animation again when it ends. */
  loop = true;
  /** Playback rate (0 = frozen). */
  rate = 1;
  paused = false;
  /** Walk / run speed on the spot (m/s). */
  speed = 0;
  /** The breeze in the hair (0 calm .. 1 strong). */
  breeze = 0.35;
  /** Keep the camera on the part it looks at as it moves. */
  follow = true;
  stats: ModelStats | null = null;
  /** Called when the model finishes loading (and on every change the panel should show). */
  onChange: (() => void) | null = null;

  private sun: DirectionalLight;
  private hemi: HemisphericLight;
  private shadows: ShadowGenerator;
  private ground: Mesh;
  private focus: (typeof VIEWS)[number][4] = "body";
  private stepOnce = false;
  private loading = 0;
  private loadT0 = 0;
  private running = false;
  /** People switched away from before their body arrived: it is cleared when it does. */
  private stale: { m: PersonModel; t: number }[] = [];
  /** The aarti thali and ghanti, in the hands while the aarti plays (as in the mission). */
  private thali: AartiThali | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    readonly low: boolean,
  ) {
    setCharacterTextures(low);
    this.engine = new Engine(canvas, true, { stencil: true, preserveDrawingBuffer: true }, true);
    const scene = (this.scene = new Scene(this.engine));
    scene.skipPointerMovePicking = true;
    const cam = (this.camera = new ArcRotateCamera("studioCam", Math.PI / 2, 1.38, 3.2, new Vector3(0, 0.95, 0), scene));
    cam.attachControl(canvas, true);
    cam.minZ = 0.02;
    cam.lowerRadiusLimit = 0.25;
    cam.upperRadiusLimit = 14;
    cam.wheelPrecision = 80;
    cam.pinchPrecision = 120;
    cam.panningSensibility = 900;
    cam.lowerBetaLimit = 0.05;
    cam.upperBetaLimit = Math.PI - 0.05;

    this.hemi = new HemisphericLight("hemi", new Vector3(0, 1, 0), scene);
    this.sun = new DirectionalLight("sun", new Vector3(-0.5, -1, 0.7).normalize(), scene);
    this.sun.position = new Vector3(3, 6, -4);
    this.shadows = new ShadowGenerator(1024, this.sun);
    this.shadows.useBlurExponentialShadowMap = true;
    this.shadows.blurKernel = 16;

    const ground = (this.ground = MeshBuilder.CreateDisc("floor", { radius: 3.2, tessellation: 64 }, scene));
    ground.rotation.x = Math.PI / 2;
    ground.receiveShadows = true;
    const gm = new StandardMaterial("floorMat", scene);
    gm.specularColor = Color3.Black();
    ground.material = gm;
    this.setLight("Studio");

    scene.onBeforeRenderObservable.add(() => this.frame());
    window.addEventListener("resize", () => this.engine.resize());
  }

  /** Draw only while the studio is on screen (the admin page's other tab costs nothing). */
  setRunning(on: boolean) {
    if (on === this.running) return;
    this.running = on;
    if (on) {
      this.engine.resize();
      this.engine.runRenderLoop(() => this.scene.render());
    } else this.engine.stopRenderLoop();
  }

  setLight(kind: (typeof LIGHTS)[number]) {
    const s = this.scene;
    const g = this.ground.material as StandardMaterial;
    if (kind === "Studio") {
      s.clearColor = new Color4(0.16, 0.15, 0.15, 1);
      this.hemi.intensity = 0.75;
      this.hemi.diffuse = new Color3(1, 0.98, 0.95);
      this.hemi.groundColor = new Color3(0.35, 0.32, 0.3);
      this.sun.intensity = 1.6;
      this.sun.diffuse = new Color3(1, 0.97, 0.92);
      g.diffuseColor = new Color3(0.24, 0.23, 0.22);
    } else if (kind === "Golden hour") {
      s.clearColor = new Color4(0.86, 0.62, 0.42, 1);
      this.hemi.intensity = 0.6;
      this.hemi.diffuse = new Color3(1, 0.85, 0.7);
      this.hemi.groundColor = new Color3(0.4, 0.3, 0.22);
      this.sun.intensity = 2;
      this.sun.diffuse = new Color3(1, 0.72, 0.45);
      g.diffuseColor = new Color3(0.62, 0.5, 0.38);
    } else {
      s.clearColor = new Color4(0.04, 0.05, 0.1, 1);
      this.hemi.intensity = 0.35;
      this.hemi.diffuse = new Color3(0.55, 0.62, 0.9);
      this.hemi.groundColor = new Color3(0.08, 0.08, 0.12);
      this.sun.intensity = 0.9;
      this.sun.diffuse = new Color3(1, 0.75, 0.45); // a lamp's warm light
      g.diffuseColor = new Color3(0.2, 0.2, 0.24);
    }
  }

  /** Show this person (by id from MODELS) in place of the one shown now. */
  load(id: string) {
    const def = MODELS.find((m) => m.id === id) ?? MODELS[0];
    this.unload();
    this.def = def;
    const spec = def.spec();
    const m = new PersonModel(this.scene, spec);
    if (def.mood) m.mood = { ...def.mood };
    this.model = m;
    this.loading = spec.glb ? 1 : 0;
    this.loadT0 = performance.now();
    this.stats = null;
    if (!spec.glb) this.loaded();
    this.play(this.anim.id);
  }

  private unload() {
    this.thali?.dispose();
    this.thali = null;
    const m = this.model;
    if (!m) return;
    if (this.loading && !m.skin) this.stale.push({ m, t: performance.now() });
    this.dispose(m);
    this.model = null;
  }

  private dispose(m: PersonModel) {
    const meshes = new Set<AbstractMesh>([...m.meshes(), ...m.root.getChildMeshes()]);
    for (const x of meshes) {
      x.skeleton?.dispose();
      x.dispose(false, false);
    }
    m.root.dispose(false, false);
  }

  private loaded() {
    const m = this.model!;
    const meshes = m.skin ? m.skin.meshes : m.root.getChildMeshes();
    this.shadows.getShadowMap()!.renderList = [...meshes, ...m.meshes()];
    let tris = 0;
    let verts = 0;
    let bones = 0;
    let tex = "";
    for (const x of meshes) {
      if (!(x instanceof Mesh) || !x.isVisible) continue;
      tris += (x.getTotalIndices() || 0) / 3;
      verts += x.getTotalVertices();
      bones = Math.max(bones, x.skeleton?.bones.length ?? 0);
      const t = (x.material as StandardMaterial | null)?.diffuseTexture as Texture | null;
      if (t && !tex) {
        const size = () => `${t.getSize().width}×${t.getSize().height}`;
        if (t.isReady()) tex = size();
        else {
          tex = "loading…";
          t.onLoadObservable.addOnce(() => {
            if (this.stats && this.model === m) {
              this.stats.texture = size();
              this.onChange?.();
            }
          });
        }
      }
    }
    const glb = m.spec.glb;
    this.stats = {
      label: this.def!.label,
      file: glb ? `${this.low ? `${glb}_lo` : glb}.glb` : "built in code",
      triangles: Math.round(tris),
      vertices: verts,
      bones,
      texture: tex || "colours only",
      loadMs: Math.round(performance.now() - this.loadT0),
      blender: !!glb,
    };
    this.onChange?.();
  }

  /** Start an animation (by id from ANIMS) from its beginning. */
  play(id: string) {
    const a = ANIMS.find((x) => x.id === id) ?? ANIMS[0];
    this.anim = a;
    const m = this.model;
    this.thali?.dispose();
    this.thali = null;
    if (!m) return;
    if (a.id === "aarti") this.thali = new AartiThali(this.scene, m.palmL);
    // back to a plain standing person first
    m.stopAnticNow();
    m.antics = false;
    m.holdHand = 0;
    m.sitIdle = null;
    m.setPose("none");
    if (!m.hasShoes && a.id !== "shoesOn") m.setShoes(true);
    if (a.id === "shoesOn") m.setShoes(false);
    this.speed = a.speed ?? 0;
    a.start(m);
    this.onChange?.();
  }

  setView(label: string) {
    const v = VIEWS.find((x) => x[0] === label) ?? VIEWS[0];
    const c = this.camera;
    c.alpha = v[1];
    c.beta = v[2];
    c.radius = v[3];
    this.focus = v[4];
    c.target.copyFrom(this.focusPoint());
  }

  express(kind: Expression) {
    this.model?.express(kind, 2.5);
  }

  setFace(f: Partial<FacePose> | null) {
    if (this.model) this.model.faceTune = f;
  }

  /** Hold these joints over the animation (null: let it play). */
  setJoints(j: Partial<Joints> | null) {
    if (this.model) this.model.tune = j && Object.keys(j).length ? j : null;
  }

  step() {
    this.stepOnce = true;
  }

  /**
   * Record an animation for Blender (scripts/assets/16_anims_to_blend.py): every body bone's pose,
   * 30 times a second, as its glTF matrix relative to the armature (rotation x,y,z,w + position).
   * One-offs run from their start to their end. `hold`: a held pose (pranam, give) goes in, is held
   * that many seconds and released back to standing, as the game does. Animations that never end
   * (or `loop`) are recorded after they
   * settle and cut to one cycle when the pose comes back round (`loop`); with no clean cycle (the
   * random seated habits) the first `maxSeconds` are kept as they are. Steps the model itself,
   * faster than real time, then hands back to normal playback.
   */
  recordClip(id: string, opts: { hold?: number; loop?: boolean; maxSeconds?: number } = {}): ClipRecording {
    const maxSeconds = opts.maxSeconds ?? 20;
    const m = this.model;
    const glb = m?.spec.glb;
    const skel = m?.skin?.meshes.find((x) => x.skeleton)?.skeleton;
    if (!m || !glb || !skel) throw new Error("load a Blender character first");
    const pre = `${m.root.name}_`;
    const bones = skel.bones
      .map((b) => ({ name: b.name.startsWith(pre) ? b.name.slice(pre.length) : b.name, node: b.getTransformNode()! }))
      .filter((b) => b.node);
    const rootNode = bones.find((b) => b.name === "Root")!.node;
    const arm = rootNode.parent as TransformNode;
    const fps = 30;
    const wasPaused = this.paused;
    this.paused = true;
    this.play(id);
    const a = this.anim;
    const speed = this.speed;
    arm.computeWorldMatrix(true);
    const ref = arm.getWorldMatrix().clone().invert();
    const tmp = new Matrix(), s = new Vector3(), q = new Quaternion(), t = new Vector3();
    const tick = () => {
      m.holdStill();
      m.update(1 / fps, speed);
    };
    const grab = () => {
      const f: number[] = [];
      for (const b of bones) {
        b.node.computeWorldMatrix(true);
        b.node.getWorldMatrix().multiplyToRef(ref, tmp);
        tmp.decompose(s, q, t);
        f.push(q.x, q.y, q.z, q.w, t.x, t.y, t.z);
      }
      return f.map((v) => Math.round(v * 1e5) / 1e5);
    };
    const frames: number[][] = [];
    let loop = false;
    let note = "";
    const moved = (x: number[], y: number[]) => {
      let d = 0;
      for (let k = 0; k < x.length; k++) d = Math.max(d, Math.abs(x[k] - y[k]));
      return d;
    };
    if (opts.hold !== undefined) {
      frames.push(grab());
      for (let i = 0; i < opts.hold * fps; i++) (tick(), frames.push(grab()));
      m.setPose("none");
      // back to standing: until the pose stops changing (or 3 s)
      let still = 0;
      for (let i = 0; i < 3 * fps && still < 4; i++) {
        tick();
        frames.push(grab());
        still = i > 8 && moved(frames[frames.length - 2], frames[frames.length - 1]) < 2e-4 ? still + 1 : 0;
      }
      note = `in, held ${opts.hold} s, back to standing`;
    } else if (a.ended && !opts.loop) {
      frames.push(grab());
      let after = -1;
      for (let i = 0; i < maxSeconds * fps && after !== 0; i++) {
        tick();
        frames.push(grab());
        if (after < 0 && a.ended(m)) after = Math.round(0.3 * fps);
        else if (after > 0) after--;
      }
      note = after === 0 ? "one-off" : `did not end within ${maxSeconds} s`;
    } else {
      for (let i = 0; i < 3 * fps; i++) tick(); // settle into it
      for (let i = 0; i <= maxSeconds * fps; i++) {
        frames.push(grab());
        tick();
      }
      // the first time the pose comes back to frame 0 (mean bone turn, radians)
      const dist = (x: number[], y: number[]) => {
        let d = 0;
        for (let k = 0; k < x.length; k += 7) d += 1 - Math.abs(x[k] * y[k] + x[k + 1] * y[k + 1] + x[k + 2] * y[k + 2] + x[k + 3] * y[k + 3]);
        return d / (x.length / 7);
      };
      const ds = frames.map((f) => dist(frames[0], f));
      let best = -1;
      let min = Infinity;
      for (let i = Math.round(0.5 * fps); i < ds.length - 1; i++) if (ds[i] < min) (min = ds[i]), (best = i);
      // the shortest cycle nearly as good as the best one
      let cut = best;
      for (let i = Math.round(0.5 * fps); i < best; i++) {
        if (ds[i] <= Math.max(min * 1.5, 2e-6) && ds[i] <= ds[i - 1] && ds[i] <= ds[i + 1]) {
          cut = i;
          break;
        }
      }
      if (best > 0 && ds[cut] < 2e-4) {
        frames.length = cut + 1;
        frames[cut] = frames[0].slice(); // close the loop exactly
        loop = true;
        note = `loop of ${(cut / fps).toFixed(2)} s (miss ${ds[cut].toExponential(1)})`;
      } else note = `no clean cycle in ${maxSeconds} s: kept whole`;
    }
    this.paused = wasPaused;
    this.play(id);
    return { clip: id, model: this.def?.id ?? "", glb, fps, loop, note, bones: bones.map((b) => b.name), frames };
  }

  private focusPoint(): Vector3 {
    const m = this.model;
    if (!m) return new Vector3(0, 0.95, 0);
    const at = (n: TransformNode) => n.getAbsolutePosition().clone();
    const head = m.root.getDescendants(false, (n) => /_head$/.test(n.name))[0] as TransformNode | undefined;
    switch (this.focus) {
      case "face":
        return head ? at(head).add(new Vector3(0, 0.08 * (m.height / 1.7), 0)) : new Vector3(0, m.height - 0.1, 0);
      case "hands":
        return at(m.palmL).add(at(m.palmR)).scale(0.5);
      case "handL":
        return at(m.palmL);
      case "handR":
        return at(m.palmR);
      case "feet":
        return new Vector3(0, 0.12, 0.05);
      default: {
        // the middle of the body, wherever the pose puts it (lying, sitting)
        const hips = m.root.getDescendants(false, (n) => /_hips$/.test(n.name))[0] as TransformNode | undefined;
        const p = hips ? at(hips) : new Vector3(0, 0.9, 0);
        return new Vector3(p.x, Math.max(0.35, p.y), p.z);
      }
    }
  }

  private frame() {
    const m = this.model;
    let dt = Math.min(0.05, this.engine.getDeltaTime() / 1000);
    if (this.paused) dt = this.stepOnce ? 1 / 30 : 0;
    this.stepOnce = false;
    dt *= this.rate;
    Wind.t += dt;
    Wind.gust = this.breeze;
    for (let i = this.stale.length - 1; i >= 0; i--) {
      const s = this.stale[i];
      if (s.m.skin || performance.now() - s.t > 30000) {
        if (s.m.skin) for (const x of s.m.skin.meshes) (x.skeleton?.dispose(), x.dispose(false, false));
        this.stale.splice(i, 1);
      }
    }
    if (!m) return;
    if (this.loading && m.skin) {
      this.loading = 0;
      this.loaded();
    }
    // warm-ups would otherwise start by themselves after standing a while
    m.holdStill();
    if (this.loop && this.anim.ended?.(m) && dt > 0) this.restart();
    m.update(dt, this.speed);
    if (this.thali) {
      const f = m.root.getDirection(Vector3.Forward());
      this.thali.follow(m.palmR, Math.atan2(f.x, f.z), dt, m.skin?.grip(0), m.skin?.pinch(1));
    }
    if (this.follow) {
      const p = this.focusPoint();
      // close-ups track the part closely; the whole body only drifts after it
      Vector3.LerpToRef(this.camera.target, p, this.focus === "body" ? 0.05 : 0.3, this.camera.target);
    }
  }

  private restart() {
    const a = this.anim;
    const m = this.model!;
    if (a.id === "shoesOff" || a.id === "shoesOn") {
      // swap back without the animation, then play it again
      m.setPose("none");
      m.setShoes(a.id === "shoesOff");
    }
    a.start(m);
  }
}

export { MODELS };

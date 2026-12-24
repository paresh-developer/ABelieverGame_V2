import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  PhysicsBody,
  PhysicsMotionType,
  PhysicsShapeCapsule,
  Quaternion,
  Scene,
  StandardMaterial,
  Vector3,
} from "@babylonjs/core";
import { GROUP, angleDiff, dist2D } from "../core/helpers";
import { PersonModel, type PersonSpec } from "./PersonModel";
import { tr } from "../i18n/lang";
import { Stairs } from "../world/Stairs";

/** What people say when they walk into each other, and the reply. */
const BUMP_LINES: [string, string][] = [
  ["Arre, dhyaan se!", "Sorry, bhai!"],
  ["Maaf kijiye.", "Koi baat nahi."],
  ["Oh! Sorry, sorry.", "Arre, koi baat nahi."],
  ["Dekh ke chalo, bhai!", "Haan haan, sorry."],
];

/** Shouted on landing after leaping clear of a car (the street lines, which have recorded voices). */
const LEAP_LINES = ["Arre! Dhyaan se chalao!", "Arre baap re! Aankhen kahan hain?"];

/** A moving vehicle as people on foot see it: where, which way it is moving, its half size, how fast (m/s). */
export interface Mover {
  pos: Vector3;
  yaw: number;
  halfL: number;
  halfW: number;
  speed: number;
}

/** A speech bubble with the line in it (already translated), facing the camera: parent it over the speaker's head. */
export function speechBubble(scene: Scene, text: string): Mesh {
  const w = Math.min(4.5, 0.5 + text.length * 0.11);
  const plane = MeshBuilder.CreatePlane("bubble", { width: w, height: 0.5 }, scene);
  plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
  const tex = new DynamicTexture("bubbleTex", { width: Math.round(w * 128), height: 64 }, scene, true);
  tex.hasAlpha = true;
  const ctx = tex.getContext() as unknown as CanvasRenderingContext2D;
  ctx.fillStyle = "rgba(255,248,231,0.92)";
  ctx.beginPath();
  ctx.roundRect(2, 2, w * 128 - 4, 60, 18);
  ctx.fill();
  ctx.fillStyle = "#3b2a1a";
  ctx.font = 'bold 30px "Nirmala UI", "Segoe UI", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, (w * 128) / 2, 33);
  tex.update();
  const m = new StandardMaterial("bubbleMat", scene);
  m.diffuseTexture = tex;
  m.useAlphaFromDiffuseTexture = true;
  m.emissiveColor = Color3.White();
  m.disableLighting = true;
  m.backFaceCulling = false;
  plane.material = m;
  return plane;
}

/**
 * A townsperson: stand-in model + kinematic capsule so the car can hit them.
 * Movement is script-driven (walkTo / follow / path).
 */
export class Npc {
  readonly model: PersonModel;
  readonly collider: Mesh;
  readonly body: PhysicsBody;
  yaw = 0;
  speed = 0;
  walkSpeed = 1.3;
  target: Vector3 | null = null;
  onArrive: (() => void) | null = null;
  fallenTimer = 0;
  frozen = false;
  /** Walking hand in hand: keep to this spot and face this way (overrides walkTo). */
  led: { pos: Vector3; yaw: number } | null = null;
  /** Walking hand in hand with (a mother and her son): the two are not pushed apart. */
  handIn: Npc | null = null;
  private bubble: Mesh | null = null;
  private bubbleTimer = 0;
  private talkTimer = 0;
  /** Set by the game each frame: where the player is, so people glance at and turn towards them. */
  static player: Vector3 | null = null;
  private wantYaw: number | null = null;
  private turnDone: (() => void) | null = null;
  /** Set by the game: speaks bubble lines aloud when the player is near. */
  static onSay: ((npc: Npc, text: string) => void) | null = null;
  /** Set by the game: how visible a speech bubble at this place is (0..1): passing talk too far away to be heard fades out. */
  static hearing: ((at: Vector3) => number) | null = null;
  /** Everyone, so people can keep out of each other's way. */
  static all: Npc[] = [];
  /** Other things people walk around (the cow): a centre and a radius. */
  static obstacles: { p: Vector3; r: number }[] = [];
  /** 0 = crowd (gives way to everybody), 1 = story characters (keep their marks). */
  rank = 1;
  /** Seconds to stand still (after a bump, while chatting). */
  pauseT = 0;
  moving = false;
  private bumpCd = 0;
  /** Set by the game: the cars and Arjun's car, to leap clear of (read once a frame for everyone). */
  static vehicles: () => Mover[] = () => [];
  private static moverCache: Mover[] = [];
  private static moverFrame = -1;
  /** One remark for the whole street at a time. */
  private static leapSaidAt = -99;
  /** Leaping clear of a car: seconds in (-1 = not), from where, to where, and what to go back to after. */
  private leapT = -1;
  private leapFrom = new Vector3();
  private leapTo = new Vector3();
  private leapBase = 0;
  private leapYaw = 0;
  private leapResume: { target: Vector3 | null; onArrive: (() => void) | null; yaw: number } | null = null;
  /** Clear of any car's way: no new leap until this has run out (a car circling back is still seen). */
  private leapCd = 0;

  constructor(private scene: Scene, spec: PersonSpec, pos: Vector3, yaw = 0) {
    this.model = new PersonModel(scene, spec);
    this.collider = MeshBuilder.CreateCapsule(spec.name + "_col", { height: this.model.height, radius: 0.3 }, scene);
    this.collider.isVisible = false;
    this.collider.metadata = { npc: this };
    this.collider.rotationQuaternion = Quaternion.Identity();
    this.body = new PhysicsBody(this.collider, PhysicsMotionType.ANIMATED, false, scene);
    const h = this.model.height / 2 - 0.3;
    const shape = new PhysicsShapeCapsule(new Vector3(0, -h, 0), new Vector3(0, h, 0), 0.3, scene);
    shape.filterMembershipMask = GROUP.NPC;
    this.body.shape = shape;
    this.body.disablePreStep = false;
    this.place(pos, yaw);
    // standing up off a floor, their place goes over their feet (ahead of where they sat)
    this.model.onShift = (v) => this.place(this.position.add(v));
    Npc.all.push(this);
  }

  get name() {
    return this.model.spec.name;
  }

  get position() {
    return this.model.root.position;
  }

  place(p: Vector3, yaw?: number) {
    this.model.root.position.copyFrom(p);
    if (yaw !== undefined) this.yaw = yaw;
    this.sync();
  }

  walkTo(p: Vector3, onArrive?: () => void) {
    this.target = p.clone();
    this.onArrive = onArrive ?? null;
  }

  face(p: Vector3) {
    this.yaw = Math.atan2(p.x - this.position.x, p.z - this.position.z);
    this.wantYaw = null;
  }

  /** Turn smoothly to face a point (shuffling the feet); resolves once facing it. Sitting (on a bench, the floor) the
   *  body stays as it sits and only the head turns (it turned on the seat, round through the backrest). */
  turnTo(p: Vector3): Promise<void> {
    if (this.model.pose === "bench" || this.model.pose === "sit" || this.model.settling) return Promise.resolve();
    this.turnDone?.();
    this.wantYaw = Math.atan2(p.x - this.position.x, p.z - this.position.z);
    return new Promise((res) => (this.turnDone = res));
  }

  /** Turn on the spot to face `yaw`, then `done` (called from update, the same frame). */
  turn(yaw: number, done?: () => void) {
    this.turnDone?.();
    this.wantYaw = yaw;
    this.turnDone = done ?? null;
  }

  /** Carried a short way without walking (easing back onto a seat as they sit down), over `secs`; then `done`. */
  private slide: { from: Vector3; to: Vector3; secs: number; t: number; done: (() => void) | null; yaw0: number; yaw: number | null; step: number } | null = null;
  /** yaw: turning to face it on the way; step: a small step or two as it goes (else carried, the feet still). */
  slideTo(p: Vector3, secs: number, done?: () => void, yaw: number | null = null, step = false) {
    this.target = null;
    const d = dist2D(this.position, p);
    this.slide = { from: this.position.clone(), to: p.clone(), secs, t: 0, done: done ?? null, yaw0: this.yaw, yaw, step: step ? Math.max(0.45, d / secs) : 0 };
  }

  /** told once they have sat down on the floor (sitDown) */
  private sitDone: (() => void) | null = null;
  /**
   * Sit down on a floor at `seat` (its surface), facing `yaw`, as people do: walk (through `via`) to where one stands
   * to sit (a step in front of the seat), step onto the spot turning to face the way, and sit down (PersonModel's
   * keys bring the seat down exactly on `seat`, the feet staying where they stood). Resolves once sitting.
   * instant: put there already sitting (no walk, no sitting down).
   */
  sitDown(seat: Vector3, yaw: number, via: Vector3[] = [], instant = false): Promise<void> {
    this.sitDone?.();
    this.sitDone = null;
    if (instant) {
      this.target = null;
      this.slide = null;
      this.place(seat, yaw);
      this.model.setPose("sit", true);
      return Promise.resolve();
    }
    if (this.model.pose !== "none") this.model.setPose("none");
    const spot = this.model.standSpot(seat, yaw);
    spot.y = seat.y;
    return new Promise((done) => {
      const pts = [...via, spot];
      const next = (i: number) => {
        if (i < pts.length - 1 || (i === pts.length - 1 && dist2D(this.position, pts[i]) > 0.5)) return this.walkTo(pts[i], () => next(i + 1));
        // the last little step onto the spot, turning to face the way, then down
        const turn = Math.abs(angleDiff(this.yaw, yaw));
        const secs = Math.min(1.1, 0.35 + dist2D(this.position, spot) * 0.9 + turn * 0.18);
        this.slideTo(spot, secs, () => {
          this.model.setPose("sit");
          this.sitDone = done;
        }, yaw, true);
      };
      next(0);
    });
  }

  /**
   * Sit down on a bench at `seat` (the place on it), facing `yaw`, as people do: walk (through `via`) to where one stands
   * in front of it, step onto the spot turning round, and sit back onto it (PersonModel.sitOnBench: the feet stay where
   * they stood, the hips go back and down onto the seat). Set model.seat (its height) first. Resolves once sitting,
   * and `then` is told in that very update (a scene's next step without waiting a frame for the promise).
   * instant: put there already sitting.
   */
  sitOnBench(seat: Vector3, yaw: number, via: Vector3[] = [], instant = false, then?: () => void): Promise<void> {
    this.sitDone?.();
    this.sitDone = null;
    if (instant || !this.model.skin) {
      this.target = null;
      this.slide = null;
      this.place(seat, yaw);
      this.model.setPose("bench", instant);
      then?.();
      return Promise.resolve();
    }
    if (this.model.pose !== "none") this.model.setPose("none");
    const spot = this.model.benchSpot(seat, yaw);
    spot.y = seat.y;
    return new Promise((done) => {
      const pts = [...via, spot];
      const next = (i: number) => {
        if (i < pts.length - 1 || (i === pts.length - 1 && dist2D(this.position, pts[i]) > 0.5)) return this.walkTo(pts[i], () => next(i + 1));
        // the last little step onto the spot, turning round to put the back to the bench, then down onto it
        const turn = Math.abs(angleDiff(this.yaw, yaw));
        const secs = Math.min(1.2, 0.35 + dist2D(this.position, spot) * 0.9 + turn * 0.22);
        this.slideTo(spot, secs, () => {
          this.model.sitOnBench();
          this.sitDone = () => {
            then?.();
            done();
          };
        }, yaw, true);
      };
      next(0);
    });
  }

  /** told once they stand again (upFromBench) */
  private upDone: (() => void) | null = null;
  /** Up off the bench the way they sat down (PersonModel.upFromBench): they end standing in front of it. Resolves then,
   *  and `then` is told in that very update. */
  upFromBench(then?: () => void): Promise<void> {
    if (this.model.pose !== "bench") {
      then?.();
      return Promise.resolve();
    }
    this.target = null;
    this.slide = null;
    this.upDone?.();
    this.model.upFromBench();
    return new Promise((done) => {
      this.upDone = () => {
        then?.();
        done();
      };
    });
  }

  /** the pace on a flight of steps, as a share of the walk's (0.62: a tread a step), eased in and out at its ends */
  private stairPace = 1;

  /** On the way somewhere: walking to a point, or the last step onto a spot. */
  get onTheWay() {
    return !!this.target || !!this.slide;
  }

  /** Not going to sit after all, nor waiting for a sit-down or a stand-up to end: they stay where they are, as they
   *  are (the caller puts them right). */
  cancelSit() {
    this.sitDone = null;
    this.upDone = null;
    this.slide = null;
    this.target = null;
    this.onArrive = null;
  }

  /** After a knock-down: lying, getting up (through a crouch), then going to have it out with the driver. */
  private fallStage: "lie" | "rise" | "argue" = "lie";
  private fallT = 0;
  /** where whoever ran them down is now (Arjun, or his car); null: nobody to blame */
  private grudge: (() => Vector3) | null = null;
  private argueN = 0;
  private argueNext = 0;
  private walkBefore = 0;
  /** what they were doing when knocked down: carry on walking there after, or go back to their place */
  private fallResume: { target: Vector3 | null; onArrive: (() => void) | null; pos: Vector3; yaw: number } | null = null;
  static ARGUE = ["Andha hai kya? Dekh ke chalao!", "Gaadi chalana seekho pehle!", "Meri taang tod di! Ab ilaaj ke paise kaun dega?", "Sharam nahi aati? Abhi police bulaata hoon!", "Bas! Aage se dhyaan rakhna, samjhe?"];

  /**
   * Knocked down (by a car: `push` its velocity, m/s): a ragdoll fall where physics allows. They lie a few seconds,
   * get up through a crouch, and, told who did it (`by`: where the driver is), walk up to them and argue (the old
   * version stood straight up after 5 s and walked on as if nothing had happened). The crowd's own steering leaves
   * them alone all that time (fallenTimer > 0).
   */
  knockDown(push?: Vector3, by?: () => Vector3) {
    this.fallenTimer = 30;
    this.fallStage = "lie";
    this.fallT = 0;
    this.grudge = by ?? null;
    this.walkBefore = this.walkSpeed;
    this.argueN = 0;
    this.argueNext = 0;
    // (a walk's arrival must not fire where they end up arguing: kept, and given back after, as a leap does)
    this.fallResume ??= { target: this.target, onArrive: this.onArrive, pos: this.position.clone(), yaw: this.yaw };
    this.target = null;
    this.onArrive = null;
    this.model.onFallen ??= (shift) => this.place(this.position.add(shift));
    this.model.fall(push ?? Vector3.Zero());
  }

  /** The knock-down's course (see knockDown). True while it holds them still; false lets them walk this frame. */
  private fallAfter(dt: number): boolean {
    this.fallenTimer -= dt;
    this.fallT += dt;
    const done = () => {
      this.fallenTimer = 0;
      this.grudge = null;
      this.target = null;
      if (this.walkBefore > 0) this.walkSpeed = this.walkBefore;
      if (this.model.pose !== "none") this.model.setPose("none");
      // on their way again, or back to their place (a seated one sat down wherever the row ended; a story walker's
      // arrival fired beside Arjun)
      const r = this.fallResume;
      this.fallResume = null;
      if (r?.target) this.walkTo(r.target, r.onArrive ?? undefined);
      else if (r && !this.frozen && dist2D(this.position, r.pos) > 0.3) {
        const yaw = r.yaw;
        this.walkTo(r.pos, () => {
          this.yaw = yaw;
          r.onArrive?.();
        });
      }
      return false;
    };
    if (this.fallStage === "lie") {
      if (this.fallT > 1.2 && this.fallT - dt <= 1.2) this.model.express("pain", 3);
      if (this.fallT > 3.4) {
        this.fallStage = "rise";
        this.fallT = 0;
        this.model.setPose("squat"); // up onto the knees and feet first
      }
      this.anim(dt, 0);
      return true;
    }
    if (this.fallStage === "rise") {
      if (this.fallT > 1.3) {
        this.model.setPose("none");
        this.fallT = 0;
        if (!this.grudge) return done();
        this.fallStage = "argue";
        this.model.express("angry", 4);
      }
      this.anim(dt, 0);
      return true;
    }
    // arguing: to within two metres of the driver, then at them, line by line, with angry gestures
    const p = this.grudge!();
    const d = dist2D(this.position, p);
    // (the last line is given its time before they go: it ended the moment it was said)
    const said = this.argueN >= Npc.ARGUE.length && this.argueNext <= 0;
    // someone held at their post (a story's) argues from where they stand, and lets it go if he is far
    const away = this.frozen ? 12 : 30;
    if (d > away || this.fallenTimer <= 0 || said) {
      if (d > away) this.say("Bhaag gaya! Darpok!", 2.5);
      return done();
    }
    // (walking on only once he is past 3 m: they stopped 2.15-2.25 m off and anything past 2.2 sent them stepping
    // to and fro between every line)
    if (!this.frozen && (d > 3 || (this.target && d > 2.2))) {
      const to = p.subtract(this.position);
      to.y = 0;
      to.normalize();
      this.target = new Vector3(p.x - to.x * 1.9, this.position.y, p.z - to.z * 1.9);
      this.walkSpeed = Math.max(this.walkSpeed, 1.6);
      return false; // the usual walking takes them there
    }
    this.target = null;
    this.wantYaw = Math.atan2(p.x - this.position.x, p.z - this.position.z);
    this.argueNext -= dt;
    if (this.argueNext <= 0 && this.argueN < Npc.ARGUE.length) {
      this.say(Npc.ARGUE[this.argueN++], 2.6);
      this.model.setPose(this.argueN % 2 ? "talk" : "call");
      this.model.express("angry", 3);
      this.argueNext = 2.9;
    }
    return false;
  }

  /** Leaping clear of a car right now. */
  get leaping() {
    return this.leapT >= 0;
  }

  /** A car that will reach this spot in the next ~1.2 s (and not so soon that there is no time to jump). */
  private carComing(): Mover | null {
    const frame = this.scene.getFrameId();
    if (Npc.moverFrame !== frame) {
      Npc.moverFrame = frame;
      Npc.moverCache = Npc.vehicles().filter((v) => v.speed > 3);
    }
    const p = this.position;
    for (const v of Npc.moverCache) {
      const rx = p.x - v.pos.x, rz = p.z - v.pos.z;
      if (Math.abs(rx) > 20 || Math.abs(rz) > 20) continue;
      const s = Math.sin(v.yaw), c = Math.cos(v.yaw);
      const along = rx * s + rz * c;
      const across = rx * c - rz * s;
      if (along < v.halfL * 0.3 || Math.abs(across) > v.halfW + 0.5) continue;
      const tti = (along - v.halfL) / v.speed; // seconds until the bumper is here
      if (tti > 0.14 && tti < 1.2) return v;
    }
    return null;
  }

  /** Spring sideways out of the car's path, away from the road if they stand dead in its middle. */
  private startLeap(v: Mover) {
    const p = this.position;
    const right = new Vector3(Math.cos(v.yaw), 0, -Math.sin(v.yaw));
    const across = (p.x - v.pos.x) * right.x + (p.z - v.pos.z) * right.z;
    let side = Math.sign(across);
    if (Math.abs(across) < 0.25 || side === 0) {
      // dead ahead: the side further from the car's line of travel through the town (the nearer kerb), or a guess
      side = Math.random() < 0.5 ? -1 : 1;
    }
    const dist = Math.max(1.3, Math.min(2.6, v.halfW + 1.3 - Math.abs(across)));
    this.leapFrom.copyFrom(p);
    this.leapTo.copyFrom(p).addInPlace(right.scale(side * dist));
    this.leapTo.y = p.y;
    this.leapBase = p.y;
    this.leapYaw = Math.atan2(this.leapTo.x - p.x, this.leapTo.z - p.z);
    // walking somewhere: carry on after; standing or sitting: back to the spot
    this.leapResume = { target: this.target, onArrive: this.onArrive, yaw: this.yaw };
    this.target = null;
    this.onArrive = null;
    this.wantYaw = null;
    this.leapT = 0;
    this.model.setPose("leap");
    this.model.express("surprised", 1.4);
  }

  private leapStep(dt: number) {
    this.leapT += dt;
    const t = this.leapT;
    const ss = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
    // a quick turn to face the way out while crouching, the push and flight carry most of the distance, a short
    // skid as the feet land
    this.yaw += angleDiff(this.yaw, this.leapYaw) * Math.min(1, dt * 22);
    const u = 0.9 * ss((t - 0.12) / 0.5) + 0.1 * ss((t - 0.6) / 0.22);
    Vector3.LerpToRef(this.leapFrom, this.leapTo, u, this.position);
    const air = (t - 0.2) / 0.44;
    this.position.y = this.leapBase + (air > 0 && air < 1 ? 0.32 * Math.sin(air * Math.PI) : 0);
    this.model.look = 0;
    this.sync();
    this.anim(dt, 0);
    if (t > 0.75 && t - dt <= 0.75 && Npc.player && dist2D(this.position, Npc.player) < 22) {
      const now = performance.now() / 1000;
      if (now - Npc.leapSaidAt > 2.5) {
        Npc.leapSaidAt = now;
        this.say(LEAP_LINES[Math.floor(Math.random() * LEAP_LINES.length)], 2.4);
        this.model.express("angry", 2.2);
      }
    }
    if (t < 1.6) return;
    // landed and caught their breath: on their way again, or back to where they were
    this.leapT = -1;
    this.leapCd = 1.5;
    const r = this.leapResume;
    this.leapResume = null;
    if (this.model.pose === "leap") this.model.setPose("none");
    if (r?.target) this.walkTo(r.target, r.onArrive ?? undefined);
    else if (r) {
      const back = this.leapFrom.clone();
      const yaw = r.yaw;
      this.walkTo(back, () => {
        this.yaw = yaw;
        r.onArrive?.();
      });
    }
  }

  /** Floating speech bubble above the head. */
  say(english: string, seconds = 3) {
    const text = tr(english);
    this.bubble?.dispose(false, true);
    this.model.talking = true;
    this.talkTimer = Math.min(seconds, 0.6 + text.length * 0.06);
    Npc.onSay?.(this, text);
    const plane = speechBubble(this.scene, text);
    plane.parent = this.model.root;
    plane.position.y = this.model.height + 0.45;
    this.bubble = plane;
    this.bubbleTimer = seconds;
  }

  /**
   * Carried and steered by someone else (a vehicle's rider: getting on and off, riding in a seat): the place and the
   * facing are set from outside, so here only the speech runs and the body is posed (walking at `speed`).
   * `away`: the physics capsule is put out of everyone's way (inside a moving bus a car would "hit" it).
   */
  ride(dt: number, speed: number, away = false) {
    if (this.talkTimer > 0) {
      this.talkTimer -= dt;
      if (this.talkTimer <= 0) this.model.talking = false;
    }
    if (this.bubble) {
      this.bubbleTimer -= dt;
      // (a rider's line fades with the distance too; its capsule may be put away, so from the body)
      this.bubble.visibility = Npc.hearing ? Npc.hearing(this.model.root.position) : 1;
      if (this.bubbleTimer <= 0) {
        this.bubble.dispose(false, true);
        this.bubble = null;
      }
    }
    this.target = null;
    this.speed = speed;
    this.moving = speed > 0.1;
    this.sync();
    if (away) this.collider.position.y = -60;
    this.anim(dt, speed);
  }

  update(dt: number) {
    if (this.talkTimer > 0) {
      this.talkTimer -= dt;
      if (this.talkTimer <= 0) this.model.talking = false;
    }
    if (this.bubble) {
      this.bubbleTimer -= dt;
      this.bubble.visibility = Npc.hearing ? Npc.hearing(this.position) : 1;
      if (this.bubbleTimer <= 0) {
        this.bubble.dispose(false, true);
        this.bubble = null;
      }
    }
    if (this.fallenTimer > 0 && this.fallAfter(dt)) return;
    if (this.sitDone && !this.model.settling && (this.model.pose === "sit" || this.model.pose === "bench")) {
      const done = this.sitDone;
      this.sitDone = null;
      done();
    }
    if (this.upDone && !this.model.settling && this.model.pose === "none") {
      const done = this.upDone;
      this.upDone = null;
      done();
    }
    if (this.slide) {
      const s = this.slide;
      s.t += dt;
      const u = Math.min(1, s.t / s.secs);
      const k = u * u * (3 - 2 * u);
      Vector3.LerpToRef(s.from, s.to, k, this.position);
      if (s.yaw !== null) this.yaw = s.yaw0 + angleDiff(s.yaw0, s.yaw) * k;
      this.speed = 0;
      this.moving = false;
      this.sync();
      this.anim(dt, u < 1 ? s.step * (1 - u * 0.6) : 0);
      if (u >= 1) {
        this.slide = null;
        s.done?.();
      }
      return;
    }
    if (this.leapCd > 0) this.leapCd -= dt;
    if (this.leapT >= 0) {
      this.leapStep(dt);
      return;
    }
    // a car coming at them: leap clear (not while led across by the hand, held in a scene, or lying in dandavat)
    if (!this.frozen && !this.led && this.leapCd <= 0 && this.model.pose !== "dandavat" && this.model.root.isEnabled()) {
      const v = this.carComing();
      if (v) {
        this.startLeap(v);
        this.leapStep(dt);
        return;
      }
    }
    if (this.led) {
      // arm in arm: stay at the given spot beside the leader, no sidestepping round him
      const to = this.led.pos.subtract(this.position);
      to.y = 0;
      const d = to.length();
      const step = Math.min(d, 1.4 * dt);
      if (d > 0.01) this.position.addInPlace(to.scale(step / d));
      this.position.y += (this.led.pos.y - this.position.y) * Math.min(1, dt * 4);
      this.yaw += angleDiff(this.yaw, d > 0.3 ? Math.atan2(to.x, to.z) : this.led.yaw) * Math.min(1, dt * 5);
      this.speed = d > 0.05 ? step / Math.max(dt, 1e-3) : 0;
      this.moving = this.speed > 0.1;
      this.model.look = 0;
      this.sync();
      this.anim(dt, this.speed);
      return;
    }
    this.speed = 0;
    if (this.bumpCd > 0) this.bumpCd -= dt;
    // (and while sitting down onto a floor or getting up off it: they walk on once they are up)
    const paused = this.pauseT > 0 || this.model.settling;
    if (this.pauseT > 0) this.pauseT -= dt;
    this.moving = false;
    if (this.target && !this.frozen && !paused) {
      const d = dist2D(this.position, this.target);
      if (d < 0.25) {
        this.target = null;
        const cb = this.onArrive;
        this.onArrive = null;
        cb?.();
      } else {
        const dir = this.target.subtract(this.position);
        dir.y = 0;
        dir.normalize();
        const { side, slow } = this.steer(dir, d);
        // sidestep: bend the heading to the side, more the closer the other person is
        dir.addInPlace(new Vector3(dir.z, 0, -dir.x).scale(side)).normalize();
        const want = Math.atan2(dir.x, dir.z);
        this.yaw += angleDiff(this.yaw, want) * Math.min(1, dt * 6);
        // one tread a step on a flight (slower than a stride on the level): eased down over the last strides to its foot
        // or its top and back up past it (the pace dropped by a third in one frame there, a lurch at every flight)
        const pace = Stairs.near(this.position.x, this.position.z, 0.6) ? 0.62 : 1;
        this.stairPace += (pace - this.stairPace) * Math.min(1, dt * 5);
        const sp = this.walkSpeed * slow * this.stairPace;
        const step = Math.min(d, sp * dt);
        this.position.addInPlace(dir.scale(step));
        // on a flight of steps the body is carried up its even slope (the feet find the treads: PersonModel's
        // stair gait); elsewhere it eases to the target's height
        const onStairs = Stairs.slope(this.position.x, this.position.z);
        if (onStairs !== null) this.position.y = onStairs;
        else {
          // a kerb or a mat's few cm: eased into on the way; a whole level up or down (the mandir's jagati, the
          // sanctum's floor) only where it is reached, by its flight or at the target itself: easing toward a target
          // up a flight from the far side lifted the devotees ~1 m into the air on their way to its foot
          const dy = this.target.y - this.position.y;
          if (Math.abs(dy) < 0.3 || d < 0.6) this.position.y += dy * Math.min(1, dt * 4);
        }
        this.speed = sp;
        this.moving = true;
      }
    }
    if (this.moving || this.rank === 0) this.separate();
    let turning = 0;
    if (!this.target || this.frozen || paused) {
      const me = Npc.player;
      const pose = this.model.pose;
      if (this.wantYaw === null && me && pose === "none") {
        // turn the body towards someone who comes close and is not in view
        const d = dist2D(this.position, me);
        const want = Math.atan2(me.x - this.position.x, me.z - this.position.z);
        if (d < 3.2 && Math.abs(angleDiff(this.yaw, want)) > 1.0) this.wantYaw = want;
      }
      if (this.wantYaw !== null) {
        const diff = angleDiff(this.yaw, this.wantYaw);
        const step = Math.sign(diff) * Math.min(Math.abs(diff), dt * 2.6);
        this.yaw += step;
        turning = Math.abs(step) / Math.max(dt, 1e-3);
        if (Math.abs(diff) < 0.05) {
          this.wantYaw = null;
          const done = this.turnDone;
          this.turnDone = null;
          done?.();
        }
      }
      // glance: head follows the player within 7 m (limited to what a neck can do)
      if (me && dist2D(this.position, me) < 7) {
        const rel = angleDiff(this.yaw, Math.atan2(me.x - this.position.x, me.z - this.position.z));
        this.model.look = Math.max(-1.05, Math.min(1.05, rel)) * (Math.abs(rel) < 2.2 ? 1 : 0);
      } else this.model.look = 0;
    } else this.model.look = 0;
    this.sync();
    // a turn on the spot reads as small steps
    this.anim(dt, this.speed || (turning > 0.3 ? 0.45 : 0));
  }

  /**
   * Look ahead for people (and the cow) in the way. Returns a sideways nudge (+ right, - left)
   * and a slow-down factor. Indians keep left, so when someone is straight ahead both step left
   * and pass each other naturally.
   */
  private steer(dir: Vector3, toTarget: number): { side: number; slow: number } {
    const p = this.position;
    const rx = dir.z;
    const rz = -dir.x;
    let side = 0;
    let slow = 1;
    const consider = (q: Vector3, r: number, moving: boolean) => {
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const d = Math.hypot(dx, dz);
      const look = 2.4 + r;
      if (d > look || d < 1e-3 || d > toTarget + 0.6) return;
      const ahead = dx * dir.x + dz * dir.z;
      if (ahead < -0.05) return;
      const lat = dx * rx + dz * rz;
      const clear = r + 0.42;
      if (Math.abs(lat) > clear + 0.2) return;
      const urgency = 1 - d / look;
      const s = lat > 0.06 ? -1 : lat < -0.06 ? 1 : -1;
      side += s * urgency * (0.6 + (clear - Math.abs(lat)) * 1.6);
      if (ahead < 1.0 + r && Math.abs(lat) < clear) slow = Math.min(slow, moving ? 0.5 : 0.7);
    };
    for (const o of Npc.all) {
      if (o === this || !o.model.root.isEnabled()) continue;
      consider(o.position, o.fallenTimer > 0 ? 0.7 : 0.3, o.moving);
    }
    for (const ob of Npc.obstacles) consider(ob.p, ob.r, false);
    if (Npc.player && this.rank === 0) consider(Npc.player, 0.32, true);
    return { side: Math.max(-1.4, Math.min(1.4, side)), slow };
  }

  /** Never stand inside someone else: push apart, the crowd giving way to story characters. */
  private separate() {
    const p = this.position;
    const MIN = 0.62;
    for (const o of Npc.all) {
      if (o === this || o.rank < this.rank || !o.model.root.isEnabled() || o === this.handIn) continue;
      const dx = p.x - o.position.x;
      const dz = p.z - o.position.z;
      const d = Math.hypot(dx, dz);
      if (d >= MIN) continue;
      if (d < 1e-3) {
        p.x += 0.05;
        continue;
      }
      const share = o.rank > this.rank || !o.moving ? 1 : 0.5;
      const push = (MIN - d) * share;
      p.x += (dx / d) * push;
      p.z += (dz / d) * push;
      if (d < 0.52 && this.rank === 0 && this.moving) this.bump(o);
    }
    const push = (q: Vector3, min: number) => {
      const dx = p.x - q.x;
      const dz = p.z - q.z;
      const d = Math.hypot(dx, dz);
      if (d < min && d > 1e-3) {
        p.x += (dx / d) * (min - d);
        p.z += (dz / d) * (min - d);
      }
    };
    for (const ob of Npc.obstacles) push(ob.p, ob.r + 0.3);
    if (Npc.player && this.rank === 0) push(Npc.player, 0.6);
  }

  /** Two people walk into each other: both stop, look, and one says something. */
  private bump(o: Npc) {
    if (this.bumpCd > 0 || o.bumpCd > 0 || this.model.pose !== "none") return;
    this.bumpCd = 9 + Math.random() * 6;
    o.bumpCd = 9 + Math.random() * 6;
    this.pauseT = Math.max(this.pauseT, 1.2);
    void this.turnTo(o.position);
    if (o.rank === 0) {
      o.pauseT = Math.max(o.pauseT, 1.4);
      void o.turnTo(this.position);
    }
    if (Math.random() < 0.75) {
      const [a, b] = BUMP_LINES[Math.floor(Math.random() * BUMP_LINES.length)];
      this.say(a, 2);
      if (o.rank === 0) setTimeout(() => o.say(b, 2), 800);
    }
  }

  /** Off in the haze (culled by the crowd): still walks its route, but the body isn't posed. */
  animate = true;
  /** Pose every Nth frame (the crowd sets 2 or 4 for people further off), with the time saved up. */
  animEvery = 1;
  private animAcc = 0;
  private animN = Math.floor(Math.random() * 4);
  private anim(dt: number, speed: number) {
    if (!this.animate) {
      this.animAcc = 0;
      return;
    }
    this.animAcc += dt;
    if (++this.animN % this.animEvery !== 0) return;
    this.model.update(Math.min(this.animAcc, 0.15), speed);
    this.animAcc = 0;
  }

  private sync() {
    this.model.root.rotation.y = this.yaw;
    const p = this.model.root.position;
    this.collider.position.set(p.x, p.y + this.model.height / 2, p.z);
  }
}

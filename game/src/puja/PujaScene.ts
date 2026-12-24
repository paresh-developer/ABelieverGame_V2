import { AbstractMesh, Color3, type IParticleSystem, Mesh, MeshBuilder, Quaternion, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import { Control, Ellipse, Rectangle, StackPanel, TextBlock } from "@babylonjs/gui";
import type { AudioSynth } from "../audio/AudioSynth";
import { type Voice, voiceProfile } from "../audio/Voice";
import type { VoiceSource } from "../audio/SpatialVoice";
import { lang, tr } from "../i18n/lang";
import type { Input } from "../input/Input";
import type { Npc } from "../npc/Npc";
import type { PlayerController } from "../player/PlayerController";
import type { ThirdPersonCamera } from "../player/ThirdPersonCamera";
import type { Hud } from "../ui/Hud";
import { buildShivaMurti } from "../world/ShivaMurti";
import { LAYER_PUJA, LOK_BIT, LokDarshan } from "./LokDarshan";
import { devNumber, panchang, sankalpa } from "./Panchang";
import { PujaAudio } from "./PujaAudio";
import { AARTI_CIRCLES, PANCHAMRIT, type PujaLength, type PujaMode, type PujaStep, STEPS, stepsFor } from "./PujaData";
import { PujaFx } from "./PujaFx";
import { PujaKit, hump, smooth, span } from "./PujaKit";
import { BOWLS, type HandProp, PujaProps } from "./PujaProps";
import { PujaRig } from "./PujaRig";
import { DECK, FLOOR, KALASH, GANESHA, LINGA, MURTI, PANDIT, PANDIT_YAW, SEAT, SEAT_YAW, THALI } from "./place";

export interface PujaDeps {
  hud: Hud;
  audio: AudioSynth;
  voice: Voice;
  input: Input;
  player: PlayerController;
  cam: ThirdPersonCamera;
  /** Pandit-ji (the mission's priest, borrowed for the puja and put back after). */
  priest: () => Npc;
  low: () => boolean;
  /** Not now (the evening aarti, driving, another scene). */
  blocked: () => string | null;
  cinematic: (on: boolean) => void;
  deed: (id: string) => void;
  save: () => void;
}

type Phase = "show" | "wait" | "do" | "rest";

/**
 * A puja the story asks for (Chapter 2): its own steps, and maybe without Pandit-ji beside Arjun
 * (Pappa ill at home, guiding on the phone, or Arjun alone at dawn remembering his words).
 */
export interface CustomPuja {
  /** Step ids from PujaData, in order. */
  ids: string[];
  mode: "guided" | "flow";
  /** Arjun alone on the asana: Pandit-ji's place is empty and the shankh is Arjun's. */
  solo: boolean;
  /** Who speaks the mantras and the whys (a voice label: "Pappa (on the phone)"). */
  speaker: string;
  /** Shown above the step name. */
  title: string;
  /** How far the sanctum may open into Kailash (0 keeps it the sanctum). */
  lokMax: number;
  /** Lines said once it is complete, before standing up. */
  farewell: { speaker: string; text: string }[];
  /** Replace a step's words (the why, said as Pappa would on the phone). */
  why?: Record<string, string>;
}
type Shot = "over" | "linga" | "faces" | "wide" | "lok" | "flame" | "murti";

/** The views you can step through with C (or the eye button): the first follows the puja by itself. */
const VIEWS: { shot: Shot | "auto"; name: string }[] = [
  { shot: "auto", name: "Camera: follows the puja" },
  { shot: "linga", name: "Camera: close on the Shivling" },
  { shot: "over", name: "Camera: over Arjun's shoulder" },
  { shot: "faces", name: "Camera: Arjun and Pandit-ji" },
  { shot: "murti", name: "Camera: Mahadev's murti" },
  { shot: "wide", name: "Camera: the whole sanctum" },
];

const FONT = '"Nirmala UI", "Segoe UI", sans-serif';
const DOOR = new Vector3(0, DECK, 13.35);
const WATER = new Color3(0.78, 0.9, 1.0);
/** Where the tilak sits off the face, and where the kalava sits up the forearm from the hand (tuned to the Blender body). */
/** Wrist turn that shows a flower held up between the fingers to the camera (measured on the Blender body). */
const HOLD_UP_WT = -0.8;
const TILAK_UP = 0.152;
/** The shankh in both hands: how far each palm is from its middle, and the hands' shape round its shell. */
/** The lota's fist: the forearm turned so the thumb is up (the neck upright in the fist), measured on Arjun. */
const LOTA_WT = -1.1;
const LOTA_C = 0.65;
const SHANKH_HALF = 0.065;
const SHANKH_HAND = { c: 0.6, wt: -0.5, t: 0.4 };
const TILAK_OUT = 0.13;
const KALAVA_UP = 0.05;
const KALAVA_D = 0.086;

/**
 * The shodashopachara (or short panchopachara) puja of Ratneshwar Mahadev, seated in the
 * garbhagriha with Pandit-ji. Each step: Pandit-ji says the mantra (the panel shows it in
 * Devanagari, its sound in Roman letters and what it means, and why we do it), then the offering is
 * made with real hands: the lota pours on a true arc and the linga takes the milk, curd, ghee,
 * honey and water, which run off through the jaladhari; flowers and bilva fall and stay; the lamp
 * and the camphor circle in the order of the aarti. As the puja deepens the sanctum opens into
 * Kailash (LokDarshan), and at the aarti the radiant form of Mahadev rises behind his murti.
 *
 * Modes: guided (you offer each step with E; pouring and the lamps go on while you hold E), flow
 * (it goes on by itself; you sit and follow) and watch (Pandit-ji does the puja; Arjun sits with
 * folded hands).
 */
export class PujaScene {
  active = false;
  private built: {
    kit: PujaKit;
    props: PujaProps;
    fx: PujaFx;
    pa: PujaAudio;
    murti: TransformNode;
    murtiMeshes: AbstractMesh[];
    rest: Map<HandProp, Vector3>;
    particles: IParticleSystem[];
  } | null = null;
  private lok: LokDarshan | null = null;
  private ui: { root: Rectangle; head: TextBlock; mantra: TextBlock; lat: TextBlock; meaning: TextBlock; why: TextBlock; prompt: TextBlock; dots: Ellipse[]; dotRow: StackPanel } | null = null;
  private steps: PujaStep[] = [];
  private idx = -1;
  private phase: Phase = "show";
  private pt = 0;
  private u = 0;
  private mode: PujaMode = "guided";
  private length: PujaLength = "shodash";
  private arjun!: PujaRig;
  private pandit!: PujaRig;
  private priestHome: { pos: Vector3; yaw: number } | null = null;
  private fired = new Set<string>();
  private t = 0;
  private lokK = 0;
  private glow = 0;
  private layered = false;
  private camPos = new Vector3();
  private camTarget = new Vector3();
  private shot: Shot = "faces";
  private standHold = 0;
  private ghT = 0;
  private bellT = 0;
  private drumT = 0;
  private lastSeg = -1;
  private dress = { cloth: false, janeu: false };
  private speaking = false;
  private finishing = 0;
  private custom: CustomPuja | null = null;
  private customDone: ((complete: boolean) => void) | null = null;
  private completed = false;
  /** 1 while the offering goes on; eases to 0 while you let go of E in a "hold" step (the lota comes upright). */
  private holdK = 1;
  /** Your camera: which view, and how far you have turned (yaw, pitch) and zoomed it from there. */
  private view = 0;
  private orbit = { yaw: 0, pitch: 0, zoom: 1 };
  private touchedAt = -99;
  private autoShot: Shot = "faces";

  constructor(private d: PujaDeps) {}

  /** Where you ask for the puja: at the sanctum's door. */
  get pos() {
    return DOOR;
  }

  get label(): string | null {
    if (this.active) return null;
    return `[E] ${tr("Sit for puja with Pandit-ji")}`;
  }

  // ------------------------------------------------------------------ starting and ending
  async start() {
    const d = this.d;
    if (this.active) return;
    const why = d.blocked();
    if (why) return d.hud.toast(tr(why), false);
    const p = panchang(new Date());
    const which = await d.hud.dialogue(
      [
        { speaker: "Pandit-ji", text: `Aavo beta. Today is ${p.month} ${p.paksha.toLowerCase()} ${p.tithiName}, ${p.vara}. Sit with me: we will do Mahadev's puja together.` },
      ],
      [
        { label: "The full shodashopachara puja", hint: tr("sixteen offerings, about 9 minutes") },
        { label: "The short panchopachara puja", hint: tr("about 3 minutes") },
        { label: "Not now, Pandit-ji" },
      ],
    );
    if (which < 0 || which > 1) return;
    const how = await d.hud.dialogue(
      [{ speaker: "Pandit-ji", text: "Will you make the offerings yourself, or sit and watch me?" }],
      [
        { label: "I will offer (E to offer; hold E to pour and wave the lamp)" },
        { label: "Let it flow; I will follow along" },
        { label: "I will sit with folded hands and watch" },
      ],
    );
    if (how < 0) return;
    this.length = which === 0 ? "shodash" : "panch";
    this.mode = (["guided", "flow", "watch"] as const)[Math.min(2, how)];
    this.custom = null;
    this.begin();
  }

  /** A story puja; resolves true once it is complete, false if Arjun got up before the end. */
  runCustom(c: CustomPuja): Promise<boolean> {
    if (this.active) return Promise.resolve(false);
    this.custom = c;
    this.mode = c.mode;
    this.length = "panch";
    return new Promise((done) => {
      this.customDone = done;
      this.begin();
    });
  }

  private get solo() {
    return !!this.custom?.solo;
  }

  private begin() {
    const d = this.d;
    const b = this.build();
    this.active = true;
    this.finishing = 0;
    this.fired.clear();
    this.t = 0;
    this.lokK = 0;
    this.glow = 0;
    this.dress = { cloth: false, janeu: false };
    b.props.resetAll(b.rest);
    b.props.resetBowls();
    b.fx.reset();
    // today's sankalpa, with Arjun's name and gotra
    const sk = sankalpa(panchang(new Date()), { name: "Arjun", nameDev: "अर्जुन", gotra: "Bharadvaja", gotraDev: "भारद्वाज", full: this.length === "shodash" });
    const c = this.custom;
    const list = c ? c.ids.map((id) => STEPS.find((s) => s.id === id)!).filter(Boolean) : stepsFor(this.length);
    this.steps = list.map((s) => {
      const out = s.id === "sankalpa" ? { ...s, mantra: sk.mantra, lat: sk.lat, meaning: sk.meaning } : { ...s };
      if (c?.why?.[s.id]) out.why = c.why[s.id];
      return out;
    });
    this.completed = false;
    // Arjun sits on the asana
    d.player.enabled = false;
    d.player.teleport(SEAT.add(new Vector3(0, 0.03, 0)), SEAT_YAW);
    d.player.model.setPose("sit");
    this.arjun = new PujaRig(d.player.model);
    // Pandit-ji sits beside the linga (in a solo puja he is not here: his place stays empty)
    const pr = d.priest();
    if (this.solo) {
      this.priestHome = null;
    } else {
      this.priestHome = { pos: pr.position.clone(), yaw: pr.yaw };
      pr.frozen = true;
      pr.place(PANDIT.add(new Vector3(0, 0.03, 0)), PANDIT_YAW);
      pr.model.setPose("sit");
    }
    this.pandit = new PujaRig(pr.model);
    this.pandit.muted = this.solo;
    // not the murti: its materials are the town's (frozen, shared), which must not change their lights
    b.fx.lightOnly([...b.kit.meshes, ...this.personMeshes()] as Mesh[]);
    d.audio.pujaOn = true;
    d.cinematic(true);
    this.camPos.copyFrom(d.cam.camera.position);
    this.view = 0;
    this.orbit = { yaw: 0, pitch: 0, zoom: 1 };
    this.touchedAt = -99;
    this.camTarget.copyFrom(LINGA.pos.add(new Vector3(0, 0.6, 0)));
    this.ui!.root.isVisible = true;
    this.ui!.root.alpha = 0;
    this.buildDots();
    this.idx = -1;
    this.next();
  }

  /** Stand up and leave (finished, or you got up). */
  end() {
    const d = this.d;
    if (!this.active) return;
    this.active = false;
    const b = this.built!;
    b.props.putAll();
    b.fx.incense(null);
    b.fx.camphor(null);
    b.fx.pour(Vector3.Zero(), Vector3.Zero(), 0, WATER, 0.01);
    b.pa.stop();
    this.setLayered(false);
    if (this.lok) {
      this.lok.progress = 0;
      this.lok.glow = 0;
      this.lok.update(0, d.cam.camera.position);
    }
    this.arjun.release();
    if (!this.pandit.muted) this.pandit.release();
    d.player.model.breath = -1;
    d.player.model.setPose("none");
    d.player.teleport(DOOR, 0);
    d.player.enabled = true;
    const pr = d.priest();
    pr.model.talking = false;
    if (this.priestHome) {
      pr.model.setPose("none");
      pr.frozen = false;
      pr.place(this.priestHome.pos, this.priestHome.yaw);
    }
    d.voice.stop();
    d.audio.pujaOn = false;
    d.cam.override = null;
    d.cinematic(false);
    this.ui!.root.isVisible = false;
    const done = this.customDone;
    this.customDone = null;
    this.custom = null;
    done?.(this.completed);
  }

  private personMeshes(): AbstractMesh[] {
    if (this.solo) return this.d.player.model.root.getChildMeshes(false);
    return [...this.d.player.model.root.getChildMeshes(false), ...this.d.priest().model.root.getChildMeshes(false)];
  }

  // ------------------------------------------------------------------ building (the first time only)
  private build(): NonNullable<PujaScene["built"]> {
    if (this.built) return this.built;
    const scene = this.d.player.model.root.getScene();
    const kit = new PujaKit(scene);
    const props = new PujaProps(kit);
    const fx = new PujaFx(kit);
    const pa = new PujaAudio(this.d.audio);
    // a copy of the murti and linga that is drawn with the puja when the sanctum opens into Kailash
    // (the town's own murti is merged into the temple and stays behind with the walls)
    const m = buildShivaMurti(scene, MURTI.clone(), Math.PI);
    m.drop.dispose();
    const murtiMeshes = m.root.getChildMeshes(false);
    for (const x of murtiMeshes) x.isPickable = false;
    m.root.setEnabled(false);
    const particles = scene.particleSystems.filter((p) => p.name.startsWith("puja"));
    const built = { kit, props, fx, pa, murti: m.root, murtiMeshes, rest: props.restPlaces(), particles };
    this.built = built;
    this.ui = this.buildUi();
    return built;
  }

  /** While Kailash is showing, the puja (people, murti, set, effects) is drawn over it. */
  private setLayered(on: boolean) {
    if (on === this.layered || !this.built) return;
    this.layered = on;
    const b = this.built;
    const g = on ? LAYER_PUJA : 0;
    b.murti.setEnabled(on);
    const mask = on ? 0x0fffffff | LOK_BIT : 0x0fffffff;
    for (const m of [...b.kit.meshes, ...b.murtiMeshes, ...this.personMeshes()]) {
      m.renderingGroupId = g;
      m.layerMask = mask;
    }
    for (const p of b.particles) {
      p.renderingGroupId = g;
      p.layerMask = mask;
    }
    const gui = this.d.hud.ui.layer;
    if (gui) gui.layerMask = mask;
    if (!on) this.d.cam.camera.layerMask = 0x0fffffff;
  }

  // ------------------------------------------------------------------ the steps
  private get step() {
    return this.steps[this.idx];
  }

  private next() {
    const b = this.built!;
    b.props.putAll();
    b.fx.incense(null);
    b.fx.camphor(null);
    b.fx.pour(Vector3.Zero(), Vector3.Zero(), 0, WATER, 0.01);
    b.pa.setPour(0);
    this.d.player.model.breath = -1;
    this.idx++;
    if (this.idx >= this.steps.length) return this.finish();
    this.phase = "show";
    this.pt = 0;
    this.u = 0;
    this.holdK = 1;
    this.lastSeg = -1;
    const s = this.step;
    this.shot = this.shotFor(s);
    this.showPanel(s);
    this.chant(s);
  }

  /** Pandit-ji says the step's mantra (recorded or the device's own voice). */
  private chant(s: PujaStep) {
    const d = this.d;
    const pr = d.priest();
    const text = lang() === "en" ? s.lat : s.mantra;
    this.speaking = true;
    if (!this.solo) pr.model.talking = true;
    d.voice.speak(text, voiceProfile(this.custom?.speaker ?? "Pandit-ji", false), () => {
      this.speaking = false;
      pr.model.talking = false;
    }, true, this.solo ? 0.8 : 0.95, this.voiceAt());
  }

  private say(text: string) {
    const pr = this.d.priest();
    if (!this.solo) pr.model.talking = true;
    this.d.voice.speak(text, voiceProfile(this.custom?.speaker ?? "Pandit-ji", false), () => (pr.model.talking = false), true, this.solo ? 0.8 : 0.95, this.voiceAt());
  }

  /** Arjun's own puja: Pandit-ji's voice comes from where he sits (never too faint to follow); on the phone it has no place. */
  private voiceAt(): VoiceSource | undefined {
    if (this.solo) return undefined;
    const m = this.d.priest().model;
    return {
      own: true,
      at: () => {
        const r = m.root.getAbsolutePosition();
        return { x: r.x, y: r.y + m.height * 0.8, z: r.z };
      },
    };
  }

  private get guided() {
    return this.mode === "guided";
  }

  private once(key: string) {
    const k = `${this.idx}:${key}`;
    if (this.fired.has(k)) return false;
    this.fired.add(k);
    return true;
  }

  update(dt: number) {
    const b = this.built;
    if (!b) return;
    b.fx.update(dt);
    b.props.update(dt);
    this.flicker(b.props.flames);
    if (!this.active) {
      if (this.lok && this.lok.progress > 0) this.lok.update(dt, this.d.cam.camera.position);
      return;
    }
    const d = this.d;
    this.t += dt;
    const ui = this.ui!;
    const wantAlpha = this.shot === "lok" && this.lokK > 0.5 ? 0.72 : 1;
    ui.root.alpha += Math.sign(wantAlpha - ui.root.alpha) * Math.min(Math.abs(wantAlpha - ui.root.alpha), dt * 1.5);

    // getting up: hold back (S) for a moment
    if (d.input.held("back")) {
      this.standHold += dt;
      if (this.standHold > 1.1) return this.end();
    } else this.standHold = 0;

    // the realm opens and closes with the puja's depth
    const want = this.step ? Math.min(this.step.lok, this.custom ? this.custom.lokMax : 1) : 0;
    this.lokK += (want - this.lokK) * Math.min(1, dt * 0.35);
    if (this.lokK > 0.01 && !this.lok) this.lok = new LokDarshan(b.kit.scene, d.low());
    if (this.lok) {
      this.lok.progress = this.lokK;
      this.lok.glow = this.glow;
      this.lok.update(dt, d.cam.camera.position);
      this.setLayered(this.lokK > 0.01 || this.glow > 0.01);
      // once Kailash covers everything, the town behind it is not drawn at all (cheaper than the town)
      d.cam.camera.layerMask = this.layered && this.lok.covers ? LOK_BIT : 0x0fffffff;
      b.pa.setWind(smooth((this.lokK - 0.2) / 0.5) * 0.8);
    }
    this.glow = Math.max(0, this.glow - dt * 0.15);

    if (this.finishing > 0) {
      this.finishing -= dt;
      this.arjun.begin();
      this.pandit.begin();
      this.arjun.namaste(1);
      this.arjun.look(LINGA.pos.add(new Vector3(0, 0.7, 0)));
      this.pandit.namaste(1);
      this.pandit.look(d.player.model.root.position.add(new Vector3(0, 0.8, 0)));
      this.arjun.commit();
      this.pandit.commit();
      this.camera(dt);
      if (this.finishing <= 0) void this.farewell();
      return;
    }

    const s = this.step;
    this.pt += dt;
    // phases: the mantra, then (guided) waiting for you, then the offering, then a breath
    if (this.phase === "show") {
      if (this.pt > (this.guided ? 1.4 : 2.6)) {
        this.phase = this.guided && this.actorIsArjun(s) && s.action !== "settle" ? "wait" : "do";
        this.pt = 0;
      }
    } else if (this.phase === "wait") {
      ui.prompt.text = s.hold ? tr("Hold E to offer") : tr("Press E to offer");
      if (d.input.pressed("interact") || d.input.held("interact")) {
        this.phase = "do";
        this.pt = 0;
      }
    } else if (this.phase === "do") {
      const holding = d.input.held("interact");
      const rate = s.hold && this.guided && this.actorIsArjun(s) ? (holding ? 1 : 0) : 1;
      this.holdK += (rate - this.holdK) * Math.min(1, dt * 5);
      this.u = Math.min(1, this.u + (dt / s.dur) * rate);
      ui.prompt.text = s.hold && this.guided && this.actorIsArjun(s) ? (holding ? `${Math.round(this.u * 100)}%` : tr("Hold E to keep offering")) : "";
      if (this.u >= 1) {
        this.phase = "rest";
        this.pt = 0;
        ui.prompt.text = "";
        this.markDot(this.idx);
      }
    } else if (this.pt > 1.1) {
      this.next();
      return;
    }

    this.arjun.begin();
    this.pandit.begin();
    this.perform(s, this.phase === "do" || this.phase === "rest" ? this.u : 0, dt);
    this.arjun.commit();
    this.pandit.commit();
    this.camera(dt);
  }

  /** In watch mode Pandit-ji does the offerings; a few steps are always his (shankh, blessing). */
  private actorIsArjun(s: PujaStep) {
    if (s.action === "blessing") return false;
    return this.mode !== "watch";
  }

  // ------------------------------------------------------------------ what the hands do
  private perform(s: PujaStep, u: number, dt: number) {
    const d = this.d;
    const b = this.built!;
    const P = b.props;
    const fx = b.fx;
    const pa = b.pa;
    const arjunActs = this.actorIsArjun(s);
    const A = arjunActs ? this.arjun : this.pandit;
    const O = arjunActs ? this.pandit : this.arjun;
    const am = A.model;
    const L = LINGA;
    const lmid = new Vector3(L.pos.x, L.waist, L.pos.z);
    const ltop = new Vector3(L.pos.x, L.top, L.pos.z);
    const yaw = am.root.rotation.y;
    const fwd = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const up = Vector3.Up();
    // a point above the linga, `dist` toward the one offering, at height h above the floor
    const toA = am.root.position.subtract(L.pos);
    toA.y = 0;
    toA.normalize();
    const over = (dist: number, h: number) => new Vector3(L.pos.x + toA.x * dist, FLOOR + h, L.pos.z + toA.z * dist);
    const chest = A.point("chest");
    const working = u > 0 && u < 1;
    // bells ring only while the offering is going on (not while you have let go of E)
    const ringing = working && this.holdK > 0.5;

    // the other person: Pandit-ji chants with an open right hand; Arjun (in watch) sits with folded hands
    if (O === this.pandit && !this.solo) this.chanting(O);
    else {
      O.namaste(1);
      O.look(lmid);
      O.face({ lidL: 0.25, lidR: 0.25 });
    }

    // lean toward the work while the hands are out
    const reachLean = (k: number) => A.lean(0.05 + 0.32 * k);

    switch (s.action) {
      case "settle": {
        A.namaste(smooth(u * 2.5 + (this.phase === "show" ? 0 : 0.3)));
        A.look(lmid);
        A.face({ lidL: 0.2, lidR: 0.2 });
        if (u > 0.2 && this.once("om")) pa.om(4.2, 0.1);
        break;
      }
      case "achamana": {
        // three sips from the right palm; Pandit-ji pours a spoonful into it each time
        const c = Math.min(2.999, u * 3);
        const f = c - Math.floor(c);
        const receive = chest.add(fwd.scale(0.16)).add(right.scale(0.06)).add(up.scale(-0.12));
        const mouth = A.point("mouth").add(fwd.scale(0.06)).add(up.scale(-0.04));
        const toMouth = hump(f, 0.45, 0.85, 0.15);
        A.reach(1, Vector3.Lerp(receive, mouth, toMouth), 0.35);
        A.shape(1, "cup");
        A.set({ hd: -0.12 * toMouth + 0.15 * (1 - toMouth) });
        if (arjunActs && working) {
          const pr = this.pandit;
          if (!P.isHeld("spoon")) P.take("spoon", pr.model, 1);
          const pour = hump(f, 0.08, 0.4, 0.08);
          pr.reach(1, receive.add(up.scale(0.12)).add(right.scale(0.05)), 0.25);
          pr.shape(1, "pinch");
          pr.look(receive);
          P.tilt.set("spoon", { pitch: 0.2 + pour * 0.9, roll: 0, yaw: -1.2 });
          const tip = P.tipOf("spoon").add(new Vector3(0, -0.01, 0));
          fx.pour(tip, new Vector3(0, -1, 0), pour > 0.5 ? 0.35 : 0, WATER, 0.004);
          pa.setPour(pour > 0.5 ? 0.3 : 0);
        }
        if (f > 0.6 && this.once(`sip${Math.floor(c)}`)) d.audio.splash?.(0.05);
        A.look(Vector3.Lerp(lmid, receive, 0.7 * (1 - toMouth)));
        break;
      }
      case "pranayama": {
        A.reach(1, A.point("nose").add(fwd.scale(0.05)).add(right.scale(0.01)), 0.45);
        A.shape(1, "three", { wt: -0.3, wf: 0.35 });
        const cyc = u * 3;
        const ph = cyc - Math.floor(cyc);
        am.breath = ph < 0.45 ? smooth(ph / 0.45) : ph < 0.55 ? 1 : 1 - smooth((ph - 0.55) / 0.45);
        if (working && ph < 0.05 && this.once(`in${Math.floor(cyc)}`)) d.audio.breath(true, (s.dur / 3) * 0.45);
        if (working && ph > 0.55 && ph < 0.6 && this.once(`out${Math.floor(cyc)}`)) d.audio.breath(false, (s.dur / 3) * 0.45);
        A.face({ lidL: 0.95, lidR: 0.95 });
        A.set({ hd: 0.1 });
        break;
      }
      case "shankh": {
        // Pandit-ji blows the shankh; Arjun rings the ghanti in his left hand (alone, Arjun blows it)
        const pr = this.solo ? this.arjun : this.pandit;
        if (!P.isHeld("shankh")) P.take("shankh", pr.model, 1);
        const lift = hump(u, 0.05, 0.75, 0.12);
        const mouth = pr.point("mouth").add(new Vector3(Math.sin(pr.model.root.rotation.y), 0, Math.cos(pr.model.root.rotation.y)).scale(0.07));
        const pRight = new Vector3(Math.cos(pr.model.root.rotation.y), 0, -Math.sin(pr.model.root.rotation.y));
        const restAt = pr.point("lap").add(up.scale(0.12));
        const at = Vector3.Lerp(restAt, mouth, lift);
        // held by its sides, palms facing each other round the shell (cupped palms-up hands sat inside it)
        pr.reach(1, at.add(pRight.scale(SHANKH_HALF)), 0.3);
        pr.reach(0, at.add(pRight.scale(-SHANKH_HALF)), 0.3);
        pr.shape(1, "cup", SHANKH_HAND);
        pr.shape(0, "cup", SHANKH_HAND);
        pr.set({ hd: -0.25 * lift });
        P.tilt.set("shankh", { pitch: -0.35 * lift, roll: 0, yaw: 0 });
        if (lift > 0.9 && this.once("blow")) pa.shankh(Math.max(1.8, s.dur * 0.5));
        if (this.arjun !== pr) this.ghanta(this.arjun, dt, working);
        this.arjun.look(ltop);
        break;
      }
      case "ganesha": {
        const g = GANESHA.add(new Vector3(0, 0.62, 0));
        A.look(g);
        const off = hump(u, 0.45, 0.85, 0.12);
        if (off > 0.05) {
          if (!P.isHeld("akshat")) P.take("akshat", am, 1);
          const toG = g.subtract(chest);
          toG.y = 0;
          toG.normalize();
          A.reach(1, chest.add(toG.scale(0.38)).add(up.scale(-0.05)), 0.3);
          A.shape(1, "pinch");
          A.namaste(0, 0);
          A.lean(0.15 * off);
          if (u > 0.72 && this.once("throw")) {
            const hand = P.tipOf("akshat");
            P.put("akshat", true);
            fx.drop("grain", hand, 10, toG.scale(0.7).add(new Vector3(0, 0.6, 0)), 0.03);
            fx.drop("marigold", hand, 1, toG.scale(0.9).add(new Vector3(0, 0.8, 0)), 0.02);
          }
        } else A.namaste(1);
        break;
      }
      case "sankalpa": {
        // water, akshat and a flower in the cupped right hand, held through the resolve, then let go
        if (!P.isHeld("flower")) P.take("flower", am, 1);
        // held up in front of the chest, where the resolve is spoken over it
        const hand = chest.add(fwd.scale(0.22)).add(up.scale(0.0)).add(right.scale(-0.02));
        const release = span(u, 0.86, 0.95);
        // the flower (with the rice and water) held up between the fingers of the right hand, the left
        // hand under it; it is let go into the thali at the end
        A.reach(1, hand, 0.3);
        A.reach(0, hand.add(up.scale(-0.07)).add(right.scale(-0.03)), 0.3);
        A.shape(1, "pinch", { wt: HOLD_UP_WT + release * 0.6 });
        A.shape(0, "cup");
        A.look(hand.add(fwd.scale(0.5)));
        if (release > 0.5 && this.once("let")) {
          const at = P.tipOf("flower");
          P.put("flower", true);
          fx.drop("grain", at, 8, fwd.scale(0.25), 0.02);
          fx.drop("flower", at, 1, fwd.scale(0.3), 0.01);
          d.audio.splash?.(0.06);
        }
        break;
      }
      case "kalash": {
        const top = KALASH.add(new Vector3(0, 0.34, 0));
        A.look(top);
        const off = hump(u, 0.15, 0.85, 0.15);
        if (!P.isHeld("akshat") && off > 0.05 && u < 0.6) P.take("akshat", am, 1);
        A.reach(1, Vector3.Lerp(chest.add(fwd.scale(0.15)), top.add(up.scale(0.1)), off), 0.25);
        A.shape(1, "pinch");
        A.namaste(0);
        A.lean(0.2 * off);
        if (u > 0.55 && this.once("sprinkle")) {
          const hand = P.tipOf("akshat");
          P.put("akshat", true);
          fx.drop("grain", hand, 10, new Vector3(0, 0.2, 0), 0.04);
          fx.drop("flower", hand, 1, new Vector3(0, 0.1, 0), 0.02);
        }
        break;
      }
      case "dhyana": {
        A.namaste(1);
        A.look(lmid);
        A.face({ lidL: 1, lidR: 1 });
        A.set({ hd: 0.18 });
        if (u > 0.1 && this.once("om")) pa.om(5, 0.11);
        break;
      }
      case "invite": {
        // a flower in joined hands raised to the forehead, then offered on the linga's crown
        if (!P.isHeld("flower") && u < 0.7) P.take("flower", am, 1);
        const raise = hump(u, 0.05, 0.5, 0.15);
        const give = hump(u, 0.45, 0.9, 0.15);
        const brow = A.point("forehead").add(fwd.scale(0.16));
        const at = Vector3.Lerp(Vector3.Lerp(chest.add(fwd.scale(0.14)), brow, raise), over(0.14, L.top - FLOOR + 0.1), give);
        // the flower held up in the right fingers, the left hand joined under it
        A.reach(1, at.add(right.scale(0.02)), 0.3);
        A.reach(0, at.add(right.scale(-0.02)).add(up.scale(-0.06)), 0.3);
        A.shape(1, "pinch", { wt: HOLD_UP_WT });
        A.shape(0, "cup");
        reachLean(give);
        A.look(Vector3.Lerp(brow.add(fwd.scale(1)), ltop, give));
        if (u > 0.72 && this.once("offer")) {
          const hand = P.tipOf("flower");
          P.put("flower", true);
          fx.drop("flower", hand, 1, ltop.subtract(hand).scale(1.2), 0.01);
          pa.ghanti(0.07);
        }
        break;
      }
      case "akshat": {
        this.offerFrom(A, "akshat", over(0.2, L.yoniTop - FLOOR + 0.16), u, 0.55, (hand) => fx.drop("grain", hand, 14, new Vector3(0, 0, 0), 0.05));
        A.look(new Vector3(L.pos.x, L.yoniTop, L.pos.z));
        break;
      }
      case "water": {
        const h = s.id === "padya" ? L.yoniTop - FLOOR + 0.22 : s.id === "arghya" ? L.top - FLOOR + 0.1 : L.top - FLOOR + 0.16;
        const dist = s.id === "padya" ? 0.36 : 0.24;
        this.pourFrom(A, "lota", over(dist, h), u, WATER, 0.007, 1, false, dt);
        break;
      }
      case "abhishek": {
        const list = [...PANCHAMRIT.map((x) => ({ col: Color3.FromHexString(x.colour), flow: x.flow, thick: x.thick, dev: x.dev, lat: x.lat })), { col: WATER, flow: 1.1, thick: 0.009, dev: "शुद्धोदक स्नानं समर्पयामि", lat: "Shuddhodaka snanam samarpayami" }];
        const n = list.length;
        const c = Math.min(n - 0.001, u * n);
        const seg = Math.floor(c);
        const f = c - seg;
        const L1 = list[seg];
        if (seg !== this.lastSeg && working) {
          // the katori just poured goes back to the tray (empty); the next is taken up
          if (this.lastSeg >= 0 && this.lastSeg < 5) {
            P.drainBowl(this.lastSeg, 1);
            P.put(BOWLS[this.lastSeg]);
          }
          if (this.lastSeg === -1) for (let i = 0; i < seg && i < 5; i++) P.drainBowl(i, 1);
          this.lastSeg = seg;
          this.say(lang() === "en" ? L1.lat : L1.dev);
          this.ui!.lat.text = `${L1.dev}  ·  ${L1.lat}`;
          if (seg === n - 1) this.lotaColour(WATER);
        }
        if (seg < 5) {
          // milk, curd, ghee, honey, sugar: each poured from its own katori, held at the rim
          P.drainBowl(seg, smooth(span(f, 0.3, 0.88)));
          this.pourFrom(A, BOWLS[seg], over(0.2, L.top - FLOOR + 0.13), f, L1.col, L1.thick, L1.flow, false);
        } else this.pourFrom(A, "lota", over(0.22, L.top - FLOOR + 0.15), f, L1.col, L1.thick, L1.flow, f > 0.95, dt);
        break;
      }
      case "cloth":
      case "janeu": {
        const id: HandProp = s.action === "cloth" ? "cloth" : "janeu";
        this.offerFrom(A, id, over(0.2, L.waist - FLOOR - (id === "cloth" ? 0.1 : 0)), u, 0.6, () => {
          if (id === "cloth") this.dress.cloth = true;
          else this.dress.janeu = true;
          fx.dress(this.dress.cloth, this.dress.janeu);
        }, "flat");
        A.look(lmid);
        break;
      }
      case "tilak": {
        // three lines of chandan across the linga with three fingers, left to right
        const k = span(u, 0.18, 0.88);
        const line = Math.min(2, Math.floor(k * 3));
        const sweep = k * 3 - line;
        const toSeat = SEAT.subtract(L.pos);
        toSeat.y = 0;
        toSeat.normalize();
        const side = new Vector3(toSeat.z, 0, -toSeat.x);
        const onStone = lmid.add(toSeat.scale(L.r + 0.03)).add(new Vector3(0, 0.02 + line * 0.045, 0)).add(side.scale((sweep - 0.5) * 0.2));
        const reachK = hump(u, 0.06, 0.95, 0.12);
        if (!P.isHeld("chandan") && u > 0.05 && u < 0.9) P.take("chandan", am, 1);
        A.reach(1, Vector3.Lerp(chest.add(fwd.scale(0.15)), onStone, reachK), 0.3);
        A.shape(1, "three");
        reachLean(reachK);
        A.look(lmid);
        fx.tripundraAt(k);
        if (u > 0.9) P.put("chandan", true);
        break;
      }
      case "bilva": {
        // three times: a sprig (or a white flower) from the thali, laid on the crown
        const k = span(u, 0.05, 0.97) * 3;
        const i = Math.min(2, Math.floor(k));
        const f = k - i;
        const id: HandProp = i === 1 ? "flower" : "bilva";
        const thali = THALI.add(new Vector3(0, 0.1, 0));
        const above = over(0.1, L.top - FLOOR + 0.12);
        const toThali = 1 - smooth(span(f, 0.22, 0.5));
        const back = smooth(span(f, 0.78, 1));
        if (f > 0.2 && f < 0.72 && !P.isHeld(id)) P.take(id, am, 1);
        A.reach(1, Vector3.Lerp(Vector3.Lerp(thali, above, 1 - toThali), chest.add(fwd.scale(0.15)), back), 0.3);
        A.shape(1, "pinch");
        reachLean((1 - toThali) * (1 - back));
        A.look(Vector3.Lerp(thali, ltop, 1 - toThali));
        if (f > 0.68 && this.once(`leaf${i}`)) {
          const hand = P.tipOf(id);
          P.put(id, true);
          // laid on the crown: a small push from the fingers toward its centre
          const toCrown = ltop.subtract(hand);
          toCrown.y = 0;
          fx.drop(id === "bilva" ? "bilva" : "flower", hand, 1, toCrown.scale(2.2), 0.004);
        }
        break;
      }
      case "dhoop":
      case "deepa": {
        const id: HandProp = s.action === "dhoop" ? "dhoop" : "diya";
        const k = hump(u, 0.04, 0.96, 0.08);
        if (!P.isHeld(id)) P.take(id, am, 1);
        const centre = over(0.34, L.waist - FLOOR + 0.06);
        const th = span(u, 0.1, 0.9) * Math.PI * 2 * 3;
        const r = 0.11;
        const circ = centre.add(right.scale(Math.sin(th) * r)).add(up.scale(Math.cos(th) * r));
        A.reach(1, Vector3.Lerp(chest.add(fwd.scale(0.15)), circ, k), 0.35);
        // the sticks / the lamp's stem upright in a thumb-up fist, kept upright by the wrist as the hand circles
        A.shape(1, "fist", { wt: LOTA_WT, c: id === "dhoop" ? 0.95 : 0.8, t: 0.9 });
        if (P.isHeld(id)) A.steady(1, P.upOf(id), Vector3.Up(), dt);
        reachLean(k * 0.8);
        A.look(lmid);
        this.ghanta(A, dt, ringing);
        if (id === "dhoop") fx.incense(working || u < 0.02 ? P.tipOf("dhoop") : null);
        else fx.warmth = Math.max(fx.warmth, 0.4 + 0.3 * k);
        break;
      }
      case "naivedya": {
        if (!P.isHeld("naivedya")) P.take("naivedya", am, 1);
        const k = hump(u, 0.08, 0.9, 0.15);
        const at = Vector3.Lerp(chest.add(fwd.scale(0.2)).add(up.scale(-0.1)), over(0.36, L.yoniTop - FLOOR + 0.04), k);
        A.reach(1, at.add(right.scale(0.12)), 0.3);
        A.reach(0, at.add(right.scale(-0.12)), 0.3);
        A.shape(1, "flat");
        A.shape(0, "flat");
        reachLean(k * 0.7);
        A.look(Vector3.Lerp(at, ltop, 0.5));
        // the five pranas: a little wave of the right hand from the food to the Lord, five times
        if (k > 0.9) {
          const w = Math.sin(span(u, 0.35, 0.75) * Math.PI * 5);
          A.set({ wtR: 1.5 - Math.max(0, w) * 0.6 });
        }
        break;
      }
      case "tambula": {
        const spot = over(0.36, L.yoniTop - FLOOR + 0.015);
        this.offerFrom(A, "paan", spot.add(new Vector3(0, 0.05, 0)), u, 0.6, () => P.leaveAt("paan", spot, Math.atan2(toA.x, toA.z) + Math.PI), "flat", false);
        A.look(spot);
        break;
      }
      case "aarti": {
        if (!P.isHeld("aarti")) P.take("aarti", am, 1);
        const k = hump(u, 0.03, 0.97, 0.06);
        const n = AARTI_CIRCLES.length;
        const c = Math.min(n - 0.001, span(u, 0.08, 0.92) * n);
        const i = Math.floor(c);
        const [hf, sz] = AARTI_CIRCLES[i];
        const low = L.yoniTop - 0.05;
        const high = L.top + 0.35;
        const centre = new Vector3(L.pos.x + toA.x * 0.36, low + hf * (high - low), L.pos.z + toA.z * 0.36);
        const r = 0.05 + sz * 0.2;
        const th = (c - i) * Math.PI * 2;
        const circ = centre.add(right.scale(Math.sin(th) * r)).add(up.scale(Math.cos(th) * r));
        A.reach(1, Vector3.Lerp(chest.add(fwd.scale(0.16)), circ, k), 0.35);
        A.shape(1, "fist");
        reachLean(k * 0.8);
        A.look(Vector3.Lerp(lmid, circ, 0.4));
        A.face({ smile: 0.25 * k, lidL: 0.1, lidR: 0.1 });
        this.ghanta(A, dt, ringing);
        fx.camphor(working ? P.tipOf("aarti") : null);
        fx.warmth = Math.max(fx.warmth, 0.6 + 0.5 * k);
        // the temple bell and the damaru with it; the radiant form rises
        this.bellT -= dt;
        this.drumT -= dt;
        if (ringing && this.bellT <= 0) {
          pa.bell(0.18);
          this.bellT = 1.6;
        }
        if (ringing && this.drumT <= 0) {
          pa.damaru(6, 0.12);
          this.drumT = 2.2;
        }
        this.glow = Math.max(this.glow, hump(u, 0.12, 1, 0.25));
        break;
      }
      case "pradakshina": {
        // atma-pradakshina: turning round on the asana, to the right, with folded hands
        A.namaste(1);
        if (arjunActs) {
          d.player.yaw = SEAT_YAW + Math.PI * 2 * smooth(span(u, 0.08, 0.92));
          d.player.syncModel();
        }
        break;
      }
      case "pushpanjali": {
        if (!P.isHeld("flowers") && u < 0.66) P.take("flowers", am, 1);
        const raise = hump(u, 0.04, 0.62, 0.15);
        const throwK = hump(u, 0.55, 0.78, 0.08);
        const brow = A.point("forehead").add(fwd.scale(0.18));
        const at = Vector3.Lerp(Vector3.Lerp(chest.add(fwd.scale(0.14)), brow, raise), over(0.3, L.top - FLOOR + 0.25), throwK);
        A.reach(1, at.add(right.scale(0.035)), 0.3);
        A.reach(0, at.add(right.scale(-0.035)), 0.3);
        A.shape(1, "cup");
        A.shape(0, "cup");
        reachLean(throwK);
        A.look(ltop);
        if (u > 0.66 && this.once("throw")) {
          const hand = P.tipOf("flowers");
          P.put("flowers", true);
          const v = ltop.subtract(hand).scale(1.4).add(new Vector3(0, 1.0, 0));
          fx.drop("flower", hand, 7, v, 0.12);
          fx.drop("marigold", hand, 5, v, 0.14);
          pa.ghanti(0.1);
        }
        if (u > 0.8) A.namaste(1);
        break;
      }
      case "kshama": {
        A.namaste(1);
        const bow = hump(u, 0.15, 0.9, 0.2);
        A.lean(0.45 * bow);
        A.set({ hd: 0.1 + 0.35 * bow });
        A.face({ lidL: 0.9 * bow, lidR: 0.9 * bow });
        break;
      }
      case "blessing": {
        // Pandit-ji's aashirvad: a kumkum tilak with his thumb, the kalava tied on Arjun's right wrist,
        // prasad into his palm, then his hand on Arjun's head while Arjun bows
        const pr = this.pandit;
        const ar = this.arjun;
        const pm = pr.model;
        const head = ar.point("forehead");
        const ay = ar.model.root.rotation.y;
        const afwd = new Vector3(Math.sin(ay), 0, Math.cos(ay));
        const aright = new Vector3(Math.cos(ay), 0, -Math.sin(ay));
        const toPr = pm.root.position.subtract(ar.model.root.position);
        toPr.y = 0;
        toPr.normalize();
        // Pandit-ji shifts across on his knees to sit close beside Arjun, turned to him (and stays there to the end)
        if (!this.solo) {
          const scoot = smooth(span(u, 0, 0.07));
          const to = SEAT.subtract(PANDIT);
          to.y = 0;
          const at = PANDIT.add(to.scale(0.42 * scoot)).add(new Vector3(0, 0.03, 0));
          const face = Math.atan2(SEAT.x - at.x, SEAT.z - at.z);
          this.d.priest().place(at, PANDIT_YAW + (face - PANDIT_YAW) * scoot);
        }
        const tilakK = hump(u, 0.03, 0.27, 0.07);
        const kalavaK = hump(u, 0.28, 0.56, 0.06);
        const prasadK = hump(u, 0.56, 0.78, 0.05);
        const headK = hump(u, 0.78, 1, 0.08);
        // Arjun: hands joined, leaning a little toward Pandit-ji for the tilak, eyes lowered
        ar.look(Vector3.Lerp(pr.point("head"), head.add(afwd.scale(1)).add(up.scale(-0.4)), headK));
        ar.face({ lidL: 0.35 + 0.5 * Math.max(tilakK, headK), lidR: 0.35 + 0.5 * Math.max(tilakK, headK), smile: 0.15 + 0.15 * prasadK });
        if (kalavaK > 0.02) {
          // the right hand held out, wrist toward Pandit-ji; the left hand at the heart
          const wristAt = ar.point("chest").add(afwd.scale(0.24)).add(toPr.scale(0.16)).add(up.scale(-0.12));
          ar.reach(1, Vector3.Lerp(ar.point("chest").add(afwd.scale(0.15)), wristAt, kalavaK), 0.3);
          ar.shape(1, "relax", { wt: 0.2 });
          ar.reach(0, ar.point("chest").add(afwd.scale(0.12)).add(aright.scale(-0.03)), 0.25);
          ar.shape(0, "open", { wt: -0.5 });
        } else if (prasadK > 0.02) {
          // cupped right hand (the left under it) to receive prasad, then touched to the forehead
          const lift = smooth(span(u, 0.7, 0.76));
          const cupAt = ar.point("chest").add(afwd.scale(0.22)).add(toPr.scale(0.08)).add(up.scale(-0.1));
          const at = Vector3.Lerp(Vector3.Lerp(ar.point("chest").add(afwd.scale(0.15)), cupAt, prasadK), head.add(afwd.scale(0.08)), lift);
          ar.reach(1, at, 0.3);
          ar.reach(0, at.add(up.scale(-0.04)).add(aright.scale(-0.04)), 0.3);
          ar.shape(1, "cup");
          ar.shape(0, "cup");
        } else {
          ar.namaste(1);
        }
        ar.lean(0.12 * tilakK + 0.28 * headK);
        // and turns a little toward Pandit-ji for the tilak
        if (tilakK > 0.02) ar.set({ tw: 0.25 * tilakK });
        ar.set({ hd: 0.1 * tilakK + 0.32 * headK });
        // Pandit-ji's hands
        if (tilakK > 0.02) {
          pr.reach(1, Vector3.Lerp(pr.point("chest").add(new Vector3(0, -0.08, 0)), head.add(toPr.scale(0.05)), tilakK), 0.3);
          pr.shape(1, "pinch", { wt: 0.2, t: 0.1 });
          pr.lean(0.5 * tilakK);
          pr.look(head);
          if (u > 0.15 && this.once("tilak")) this.wearTilak();
        } else if (kalavaK > 0.02) {
          // both hands at Arjun's wrist, winding the thread round three times
          const wrist = this.wristOf(ar);
          const wind = Math.sin(span(u, 0.31, 0.53) * Math.PI * 6);
          pr.reach(1, wrist.add(new Vector3(0, 0.03 + wind * 0.015, 0)).add(toPr.scale(0.04)), 0.3);
          pr.reach(0, wrist.add(new Vector3(0, -0.03 - wind * 0.015, 0)).add(toPr.scale(0.04)), 0.3);
          pr.shape(1, "pinch");
          pr.shape(0, "pinch");
          pr.lean(0.15 * kalavaK);
          pr.look(wrist);
          if (u > 0.44 && this.once("kalava")) this.wearKalava();
        } else if (prasadK > 0.02) {
          const give = span(u, 0.58, 0.68);
          if (u < 0.68 && !P.isHeld("prasad")) P.take("prasad", pm, 1);
          const into = ar.point("chest").add(afwd.scale(0.22)).add(toPr.scale(0.08)).add(up.scale(-0.04));
          pr.reach(1, Vector3.Lerp(pr.point("chest").add(new Vector3(0, -0.06, 0)), into, smooth(give) * prasadK), 0.3);
          pr.shape(1, "pinch");
          pr.look(into);
          if (u > 0.68 && this.once("prasad")) {
            P.put("prasad");
            P.take("prasad", ar.model, 1);
          }
          if (u > 0.76 && this.once("prasadEaten")) P.put("prasad", true);
        } else if (headK > 0.02) {
          pr.reach(1, ar.point("head").add(new Vector3(0, 0.15, 0)), 0.3);
          pr.shape(1, "open", { wt: -0.6, wf: 0.25 });
          pr.lean(0.35 * headK);
          pr.look(ar.point("head"));
          if (headK > 0.8 && this.once("happy")) d.player.model.express("happy", 3);
        } else {
          pr.namaste(1);
          pr.look(ar.point("head"));
        }
        break;
      }
      default:
        A.namaste(1);
    }
    void dt;
  }

  /** Pandit-ji while Arjun offers: an open right hand that keeps time with the mantra, eyes on the linga or Arjun. */
  private chanting(R: PujaRig) {
    const m = R.model;
    const yaw = m.root.rotation.y;
    const fwd = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const beat = this.speaking ? Math.sin(this.t * 4.2) * 0.025 : 0;
    R.reach(1, R.point("chest").add(fwd.scale(0.2)).add(right.scale(0.1)).add(new Vector3(0, -0.1 + beat, 0)), 0.3);
    R.shape(1, "open", { wt: 1.1 });
    const lookArjun = this.phase === "show" || this.phase === "wait";
    R.look(lookArjun ? this.arjun.point("head") : LINGA.pos.add(new Vector3(0, 0.62, 0)), 0.9);
    if (this.speaking) R.set({ hd: 0.05 + Math.sin(this.t * 2.1) * 0.04 });
  }

  /** The ghanti in the left hand, rung by the wrist. */
  private ghanta(R: PujaRig, dt: number, ringing: boolean) {
    const P = this.built!.props;
    const m = R.model;
    const yaw = m.root.rotation.y;
    const fwd = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    if (!P.isHeld("ghanta")) P.take("ghanta", m, 0);
    R.reach(0, R.point("chest").add(fwd.scale(0.2)).add(right.scale(-0.27)).add(new Vector3(0, 0.02, 0)), 0.3);
    // the handle upright in a thumb-up fist, the bell hanging below; rung by the forearm's quick turn
    const ring = ringing ? Math.sin(this.t * 17) : 0;
    R.shape(0, "bell", { wt: LOTA_WT + ring * 0.3, t: 0.9 });
    P.tilt.set("ghanta", { pitch: 0, roll: ring * 0.3, yaw: 0 });
    // (kept upright on the whole: the quick ringing turn is the forearm's, and the wrist lets it be)
    if (P.isHeld("ghanta")) R.steady(0, P.upOf("ghanta"), Vector3.Up().rotateByQuaternionToRef(Quaternion.RotationYawPitchRoll(yaw, 0, ring * 0.3), new Vector3()), dt);
    if (!ringing) return;
    this.ghT -= dt;
    if (this.ghT <= 0) {
      this.built!.pa.ghanti(0.06);
      this.ghT = 0.24 + Math.random() * 0.04;
    }
  }

  /** Take a thing from the thali, carry it to `to` and let it go at `at` (0..1), then the hand comes back. */
  private offerFrom(R: PujaRig, id: HandProp, to: Vector3, u: number, at: number, onGive: (hand: Vector3) => void, shape: "pinch" | "flat" = "pinch", vanish = true) {
    const P = this.built!.props;
    const m = R.model;
    const yaw = m.root.rotation.y;
    const fwd = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const k = hump(u, 0.08, at + 0.25, 0.15);
    if (u > 0.04 && u < at && !P.isHeld(id)) P.take(id, m, 1);
    R.reach(1, Vector3.Lerp(R.point("chest").add(fwd.scale(0.15)).add(new Vector3(0, -0.06, 0)), to, k), 0.3);
    R.shape(1, shape);
    R.lean(0.05 + 0.32 * k);
    if (u > at && this.once(`give:${id}`)) {
      const hand = P.tipOf(id);
      if (vanish) P.put(id, true);
      onGive(hand);
    }
  }

  /**
   * Pour from a vessel held in the right hand (the lota, or a katori of panchamrit): lift it over the
   * linga, tilt, pour, set it straight and bring it back. While you let go of E in a "hold" step the
   * vessel comes upright and stops pouring, so nothing pours on by itself.
   */
  private pourFrom(R: PujaRig, id: HandProp, over: Vector3, u: number, col: Color3, thick: number, flow: number, last = false, dt = 1 / 60) {
    const b = this.built!;
    const P = b.props;
    const m = R.model;
    const yaw = m.root.rotation.y;
    const fwd = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    if (!P.isHeld(id)) P.take(id, m, 1);
    const lota = id === "lota";
    const k = hump(u, 0.02, 0.98, 0.14);
    const tilt = hump(u, 0.18, 0.88, 0.16) * this.holdK;
    R.reach(1, Vector3.Lerp(R.point("chest").add(fwd.scale(0.16)).add(new Vector3(0, -0.06, 0)), over, k), 0.35);
    // (the lota's fist starts turned thumb-up, as a lota is held by its neck; the wrist does the rest, see below)
    R.shape(1, lota ? "fist" : "pinch", lota ? { wt: LOTA_WT, c: LOTA_C, t: 0.9 } : { wt: LOTA_WT, t: 0.9 });
    R.lean(0.05 + 0.34 * k);
    R.look(new Vector3(LINGA.pos.x, LINGA.top, LINGA.pos.z));
    // toward the linga: the tilt is about the axis across the line from the hand to the linga
    const hand = P.node(id).position;
    const to = LINGA.pos.subtract(hand);
    to.y = 0;
    const turn = Math.atan2(to.x, to.z) - yaw;
    // a katori is shallow: it pours at a smaller tilt than the lota
    P.tilt.set(id, { pitch: tilt * (lota ? 1.75 : 1.25), roll: 0, yaw: turn });
    {
      // the lota (in the fist) and a katori (by its rim) are held fast: the wrist keeps it upright, then tips it
      // toward the linga to pour
      const want = Vector3.Up().rotateByQuaternionToRef(Quaternion.RotationYawPitchRoll(yaw + turn, tilt * (lota ? 1.75 : 1.25), 0), new Vector3());
      R.steady(1, P.upOf(id), want, dt);
    }
    const rate = this.phase === "do" ? smooth((tilt - 0.45) / 0.4) * flow : 0;
    const lip = P.tipOf(id);
    const dir = P.upOf(id).scale(0.3).add(lip.subtract(hand).normalize()).normalize();
    b.fx.pour(lip, dir, rate, col, thick);
    b.pa.setPour(last ? 0 : rate, thick > 0.012);
  }

  // ------------------------------------------------------------------ what Arjun keeps: the tilak and the kalava
  private tilak: Mesh | null = null;
  private kalava: Mesh | null = null;

  /** Arjun's right wrist now (world): just above the hand, where a kalava is tied. */
  private wristOf(R: PujaRig): Vector3 {
    const m = R.model;
    const el = m.rig().elR;
    el.computeWorldMatrix(true);
    const palm = m.rig().palmR;
    const s = m.height / 1.72;
    return Vector3.TransformCoordinates(palm.position.add(new Vector3(0, 0.07 * s + 0.02, -0.01)), el.getWorldMatrix());
  }

  /** The kumkum tilak Pandit-ji puts on Arjun's forehead: it stays on after the puja. */
  private wearTilak() {
    const m = this.d.player.model;
    const hs = m.height / 1.72;
    if (!this.tilak) {
      const mt = new StandardMaterial("pujaTilakMat", m.root.getScene());
      mt.diffuseColor = Color3.FromHexString("#c8161d");
      mt.emissiveColor = mt.diffuseColor.scale(0.35);
      mt.specularColor = Color3.Black();
      this.tilak = MeshBuilder.CreateCapsule("pujaTilak", { radius: 0.0042, height: 0.03, tessellation: 8, capSubdivisions: 3 }, m.root.getScene());
      this.tilak.scaling.z = 0.5;
      this.tilak.material = mt;
      this.tilak.isPickable = false;
      // a few grains of akshat stuck on it
      const grain = MeshBuilder.CreateSphere("pujaTilakAkshat", { diameter: 0.004, segments: 4 }, m.root.getScene());
      grain.material = this.built!.kit.mat("#fffaf0", { emissive: 0.3 });
      grain.parent = this.tilak;
      grain.position.set(0, -0.004, 0.004);
      grain.scaling.set(1, 1.7, 1.6);
    }
    this.tilak.parent = m.rig().head;
    this.tilak.position.set(0, TILAK_UP * hs, TILAK_OUT * hs);
    this.tilak.rotation.set(-0.12, 0, 0);
    this.tilak.renderingGroupId = this.layered ? LAYER_PUJA : 0;
    this.tilak.setEnabled(true);
  }

  /** The red-and-yellow kalava (raksha sutra) on Arjun's right wrist: it stays on after the puja. */
  private wearKalava() {
    const m = this.d.player.model;
    const s = m.height / 1.72;
    const scene = m.root.getScene();
    if (!this.kalava) {
      const red = new StandardMaterial("pujaKalavaMat", scene);
      red.diffuseColor = Color3.FromHexString("#d01c1f");
      red.emissiveColor = red.diffuseColor.scale(0.3);
      red.specularColor = Color3.Black();
      this.kalava = MeshBuilder.CreateTorus("pujaKalava", { diameter: KALAVA_D, thickness: 0.009, tessellation: 18 }, scene);
      this.kalava.material = red;
      this.kalava.isPickable = false;
      const y = MeshBuilder.CreateTorus("pujaKalavaY", { diameter: KALAVA_D + 0.002, thickness: 0.004, tessellation: 18 }, scene);
      y.material = this.built!.kit.mat("#f4c20d", { emissive: 0.35 });
      y.parent = this.kalava;
      y.position.y = 0.006;
    }
    const palm = m.rig().palmR;
    this.kalava.parent = m.rig().elR;
    this.kalava.position.copyFrom(palm.position.add(new Vector3(0, 0.07 * s + KALAVA_UP, -0.008)));
    this.kalava.renderingGroupId = this.layered ? LAYER_PUJA : 0;
    this.kalava.setEnabled(true);
  }

  private lotaColour(c: Color3) {
    const w = this.built!.props.node("lota").getChildMeshes().find((x) => x.name === "lotaWater");
    const mt = w?.material as StandardMaterial | undefined;
    if (mt) {
      mt.diffuseColor = c;
      mt.emissiveColor = c.scale(0.3);
    }
  }

  private flicker(flames: Mesh[]) {
    const now = performance.now() * 0.001;
    for (let i = 0; i < flames.length; i++) {
      const f = flames[i];
      const k = 0.86 + Math.sin(now * (11 + i) + i * 1.7) * 0.07 + Math.random() * 0.06;
      f.scaling.set(0.94 + (1 - k) * 0.5, k * 1.08, 1);
    }
  }

  // ------------------------------------------------------------------ the camera
  private shotFor(s: PujaStep): Shot {
    switch (s.action) {
      case "sankalpa":
        // from in front, so the water, rice and flower in his palm are seen
        return "flame";
      case "settle":
      case "shankh":
      case "kshama":
      case "blessing":
      case "pranayama":
        return "faces";
      case "abhishek":
      case "water":
      case "tilak":
      case "cloth":
      case "janeu":
      case "bilva":
        return "linga";
      case "dhyana":
      case "aarti":
      case "pushpanjali":
      case "pradakshina":
        return "lok";
      case "invite":
      case "dhoop":
      case "deepa":
        return "wide";
      default:
        return "over";
    }
  }

  private camera(dt: number) {
    const L = LINGA.pos;
    const t = this.t;
    const inp = this.d.input;
    // your hands on the camera: C (or the eye button) steps through the views; drag (or the mouse
    // while it is captured) turns round what the view looks at; the wheel or a pinch zooms
    if (inp.pressed("view")) {
      this.view = (this.view + 1) % VIEWS.length;
      this.orbit = { yaw: 0, pitch: 0, zoom: 1 };
      this.d.hud.toast(tr(VIEWS[this.view].name), false);
    }
    const mx = inp.mouseDX;
    const my = inp.mouseDY;
    if (mx || my || inp.wheel || inp.zoom) {
      this.touchedAt = t;
      this.orbit.yaw += mx * 0.0028;
      this.orbit.pitch = Math.max(-0.9, Math.min(0.9, this.orbit.pitch + my * 0.0024));
      this.orbit.zoom = Math.max(0.45, Math.min(2.2, this.orbit.zoom * Math.pow(1.12, inp.wheel) + inp.zoom * 0.35));
    }
    const fixed = VIEWS[this.view].shot;
    // following the puja: when the director cuts to a new shot and you have left the camera alone for
    // a while, your turn eases back so the new shot is seen as it was meant
    const director: Shot = this.step?.action === "aarti" && this.u < 0.4 ? "flame" : this.shot;
    if (fixed === "auto" && director !== this.autoShot) this.autoShot = director;
    if (fixed === "auto" && t - this.touchedAt > 7) {
      const e = Math.min(1, dt * 0.8);
      this.orbit.yaw -= this.orbit.yaw * e;
      this.orbit.pitch -= this.orbit.pitch * e;
      this.orbit.zoom += (1 - this.orbit.zoom) * e;
    }
    const drift = new Vector3(Math.sin(t * 0.11) * 0.08, Math.sin(t * 0.07) * 0.04, Math.cos(t * 0.09) * 0.06);
    let pos: Vector3;
    let target: Vector3;
    const shot: Shot = this.finishing > 0 && fixed === "auto" ? "faces" : fixed === "auto" ? director : fixed;
    switch (shot) {
      case "linga":
        pos = L.add(new Vector3(-0.95, 1.2, -1.15));
        target = L.add(new Vector3(0.1, 0.7, -0.1));
        break;
      case "faces":
        pos = L.add(new Vector3(-0.85, 1.35, 0.15));
        target = SEAT.add(new Vector3(0.42, 0.45, 0.1));
        break;
      case "flame":
        // low beside the linga, looking back at Arjun through the lamp's circles
        pos = L.add(new Vector3(-0.72, 0.88, 0.02));
        target = SEAT.add(new Vector3(0.1, 0.5, 0.36));
        break;
      case "wide":
        pos = SEAT.add(new Vector3(0.95, 1.55, -1.45));
        target = L.add(new Vector3(-0.12, 0.6, -0.05));
        break;
      case "murti":
        // from beside Arjun, up at Mahadev's face over the Shivling
        pos = SEAT.add(new Vector3(-0.55, 1.25, -0.6));
        target = MURTI.add(new Vector3(0, 1.75, 0));
        break;
      case "lok": {
        // low behind them, looking up past the murti: the realm and the radiant form fill the sky
        const k = smooth(this.lokK);
        pos = SEAT.add(new Vector3(-1.05, 1.3, -2.55));
        target = Vector3.Lerp(L.add(new Vector3(0, 0.75, 0)), new Vector3(0, FLOOR + 2.1, L.z + 8), k);
        break;
      }
      default:
        pos = SEAT.add(new Vector3(0.5, 1.42, -0.95));
        target = L.add(new Vector3(-0.08, 0.5, -0.2));
    }
    pos.addInPlace(drift);
    // your turn and zoom, round the shot's own target
    const o = this.orbit;
    if (o.yaw || o.pitch || o.zoom !== 1) {
      const off = pos.subtract(target);
      const r = off.length() * o.zoom;
      const yaw = Math.atan2(off.x, off.z) + o.yaw;
      const pitch = Math.max(-0.2, Math.min(1.4, Math.asin(Math.max(-1, Math.min(1, off.y / off.length()))) + o.pitch));
      pos = target.add(new Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).scale(r));
    }
    // stay inside the garbhagriha (its walls are drawn until Kailash covers them)
    if (!(this.layered && this.lok?.covers)) {
      pos.x = Math.max(-3.3, Math.min(3.3, pos.x));
      pos.z = Math.max(14.4, Math.min(22.6, pos.z));
    }
    pos.y = Math.max(FLOOR + 0.25, Math.min(FLOOR + 3.4, pos.y));
    const quick = t - this.touchedAt < 0.6;
    const k = Math.min(1, dt * (quick ? 9 : 1.2));
    Vector3.LerpToRef(this.camPos, pos, k, this.camPos);
    Vector3.LerpToRef(this.camTarget, target, k, this.camTarget);
    this.d.cam.override = { pos: this.camPos.clone(), target: this.camTarget.clone() };
  }

  // ------------------------------------------------------------------ the end
  private finish() {
    this.finishing = 4.5;
    this.completed = true;
    this.idx = this.steps.length - 1;
    const ui = this.ui!;
    ui.head.text = tr("The puja is complete");
    ui.mantra.text = "ॐ नमः शिवाय";
    ui.lat.text = "Om Namah Shivaya";
    ui.meaning.text = tr("I bow to Shiva, the auspicious one.");
    ui.why.text = "";
    ui.prompt.text = "";
    this.built!.pa.bell(0.28);
    this.d.hud.showBanner("ॐ नमः शिवाय", 3.5);
  }

  private async farewell() {
    const d = this.d;
    if (this.custom) {
      if (this.custom.farewell.length) await d.hud.dialogue(this.custom.farewell);
      this.end();
      d.save();
      return;
    }
    // a blessing once a day (doing it again is still a puja, without the reward)
    const key = "ratnapur.pujaDay";
    const now = new Date();
    const today = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
    let first = true;
    try {
      first = localStorage.getItem(key) !== today;
      if (first) localStorage.setItem(key, today);
    } catch {
      /* private mode: no memory, still a puja */
    }
    const full = this.length === "shodash";
    await d.hud.dialogue([
      {
        speaker: "Pandit-ji",
        text: full
          ? "Shabash, beta. Sixteen offerings, each with your whole heart. This is how a guest is served: Mahadev came, and we served him."
          : "Shabash, beta. Even five offerings, made with love, reach Mahadev.",
      },
      { speaker: "Pandit-ji", text: "Take prasad, and take Bholenath with you when you go out of this door. The puja goes on in how you treat people." },
    ]);
    if (first) d.deed(full ? "puja_shodash" : "puja_panch");
    else d.hud.toast(`✦ ${tr("Mahadev's blessing is with you")}`, true);
    this.end();
    d.save();
  }

  // ------------------------------------------------------------------ the mantra panel
  /** The mantra panel's top edge in CSS pixels while it is up (the phone buttons keep above it). */
  panelTop(): number | null {
    const r = this.ui?.root;
    if (!this.active || !r?.isVisible) return null;
    const cv = this.d.hud.ui.getScene()?.getEngine().getRenderingCanvas();
    const m = r._currentMeasure;
    if (!cv || !cv.clientWidth || !m.height) return null;
    return m.top / (cv.width / cv.clientWidth);
  }

  private showPanel(s: PujaStep) {
    const ui = this.ui!;
    const n = this.custom ? `${tr(this.custom.title)}  ·  ` : s.n ? `${devNumber(s.n)} / ${devNumber(16)}  ·  ` : "";
    ui.head.text = `${n}${s.dev}  ·  ${tr(s.name)}`;
    ui.mantra.text = s.mantra;
    ui.mantra.fontSize = s.mantra.length > 150 ? 16 : s.mantra.length > 70 ? 18 : 21;
    ui.lat.text = s.lat;
    ui.meaning.text = tr(s.meaning);
    ui.why.text = this.mode === "watch" || this.guided ? tr(s.why) : "";
    ui.prompt.text = "";
    ui.root.alpha = 0.25;
  }

  private buildDots() {
    const ui = this.ui!;
    ui.dotRow.clearControls();
    ui.dots = [];
    for (let i = 0; i < this.steps.length; i++) {
      const e = new Ellipse();
      e.width = e.height = this.steps[i].n ? "11px" : "7px";
      e.thickness = 1;
      e.color = "rgba(255,217,138,0.8)";
      e.background = "rgba(255,255,255,0.08)";
      const holder = new StackPanel();
      holder.width = "15px";
      holder.addControl(e);
      ui.dotRow.addControl(holder);
      ui.dots.push(e);
    }
  }

  private markDot(i: number) {
    const e = this.ui?.dots[i];
    if (e) e.background = "#ffcf5a";
  }

  private buildUi() {
    const hud = this.d.hud;
    const root = new Rectangle("pujaPanel");
    root.width = "640px";
    root.adaptHeightToChildren = true;
    root.cornerRadius = 14;
    root.thickness = 1;
    root.color = "rgba(255,207,90,0.55)";
    root.background = "rgba(28,12,4,0.62)";
    root.verticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
    root.top = "-102px";
    root.isPointerBlocker = false;
    root.isVisible = false;
    hud.ui.addControl(root);
    const col = new StackPanel("pujaCol");
    col.paddingTop = "5px";
    col.paddingBottom = "6px";
    col.paddingLeft = "18px";
    col.paddingRight = "18px";
    root.addControl(col);
    const text = (size: number, color: string, h: number, italic = false) => {
      const t = new TextBlock();
      t.fontFamily = FONT;
      t.fontSize = size;
      t.color = color;
      t.textWrapping = true;
      t.width = "604px";
      t.resizeToFit = true;
      t.height = `${h}px`;
      t.fontStyle = italic ? "italic" : "";
      t.shadowColor = "black";
      t.shadowBlur = 4;
      col.addControl(t);
      return t;
    };
    const dotRow = new StackPanel("pujaDots");
    dotRow.isVertical = false;
    dotRow.height = "13px";
    col.addControl(dotRow);
    const head = text(14, "#ffcf5a", 20);
    const mantra = text(21, "#fff3d6", 30);
    const lat = text(13, "#f3dcb0", 18, true);
    const meaning = text(13, "#f7e6c4", 18);
    const why = text(12, "rgba(243,220,176,0.75)", 16);
    const prompt = text(15, "#ff9f2e", 20);
    const hint = text(10, "rgba(243,220,176,0.5)", 14);
    hint.text = hud.touch
      ? tr("Drag to look round, pinch to zoom, the eye button changes the view · hold Get up to leave")
      : tr("Hold S to get up · C changes the view · drag the mouse to look round, the wheel zooms");
    return { root, head, mantra, lat, meaning, why, prompt, dots: [] as Ellipse[], dotRow };
  }
}

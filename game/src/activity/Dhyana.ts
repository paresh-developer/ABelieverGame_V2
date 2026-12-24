import { Color3, MeshBuilder, PointLight, Scene, StandardMaterial, Vector3 } from "@babylonjs/core";
import { Control, Ellipse, StackPanel, TextBlock } from "@babylonjs/gui";
import type { AudioSynth } from "../audio/AudioSynth";
import { tr } from "../i18n/lang";
import type { Input } from "../input/Input";
import type { KarmaSystem } from "../karma/KarmaSystem";
import type { PlayerController } from "../player/PlayerController";
import type { ThirdPersonCamera } from "../player/ThirdPersonCamera";
import type { Hud } from "../ui/Hud";
import { POI } from "../world/layout";

/** One breath: in, hold, out, rest (seconds). Slow enough to calm, short enough for a child. */
const IN = 4;
const HOLD = 1.2;
const OUT = 4.5;
const REST = 0.8;
const CYCLE = IN + HOLD + OUT + REST;
const BREATHS = 6;
/** Seconds of settling in before the first breath. */
const SETTLE = 3;
/** Average distance between your ring and the guide that still counts as a calm breath. */
const CALM = 0.15;

const ease = (x: number) => 0.5 - Math.cos(Math.PI * Math.max(0, Math.min(1, x))) / 2;

export interface DhyanaDeps {
  scene: Scene;
  hud: Hud;
  audio: AudioSynth;
  input: Input;
  karma: KarmaSystem;
  player: PlayerController;
  cam: ThirdPersonCamera;
  now: () => number;
  /** Cutscene look on/off (letterbox, soft background). */
  cinematic: (on: boolean) => void;
  /** A calm breath raised SH by `sh` (already applied to karma). */
  onCalmBreath: (sh: number) => void;
}

/**
 * The dhyana asana under the peepal: sit, and breathe in time with a glowing circle.
 * Hold E (or Space) while the circle grows, let go while it shrinks. Every calm breath
 * rings a soft bell and raises Spiritual Health by one. Moving stands Arjun up.
 */
export class Dhyana {
  active = false;
  private t = 0;
  private sessionStart = 0;
  private cycle = -1;
  private mine = 0;
  private prog = 0;
  private err = 0;
  private errT = 0;
  private calm = 0;
  private lastPhase = "";
  private finishing = 0;
  private lastEnd = -999;
  private ui: { root: StackPanel; guide: Ellipse; ring: Ellipse; label: TextBlock; hint: TextBlock; dots: Ellipse[] };
  private flame: { light: PointLight; mesh: ReturnType<typeof MeshBuilder.CreateSphere> };

  /** sitting on the asana (the walk onto it and the sitting down are over) */
  private sat = false;

  constructor(private d: DhyanaDeps) {
    this.flame = this.buildAsana(d.scene);
    this.ui = this.buildUi();
  }

  get pos() {
    return POI.dhyana;
  }

  /** Sit down on the asana and begin. */
  start() {
    const d = this.d;
    if (this.active) return;
    if (d.now() - this.lastEnd < 45) {
      d.hud.toast(tr("Your mind is still calm. Sit again a little later."), true);
      return;
    }
    this.active = true;
    this.t = -SETTLE;
    this.cycle = -1;
    this.calm = 0;
    this.mine = 0;
    this.prog = 0;
    this.finishing = 0;
    this.sessionStart = d.now();
    d.player.enabled = false;
    // he steps onto the asana, turns and sits down; the breathing begins once he is sitting
    this.sat = false;
    void d.player.sitOnFloor(POI.dhyana.add(new Vector3(0, 0.02, 0)), POI.dhyanaYaw).then((ok) => {
      if (!ok && this.active) this.end();
    });
    d.audio.startDhyana();
    d.cinematic(true);
    for (const dot of this.ui.dots) dot.background = "rgba(255,255,255,0.12)";
    this.ui.root.isVisible = true;
    this.ui.root.alpha = 0;
    this.ui.label.text = tr("Sit comfortably. Let your eyes close softly…");
    this.ui.hint.text = tr("Hold E or Space while the circle grows. Let go as it shrinks.");
  }

  /** Stand up (moving, a story event, or the sitting is complete). */
  end() {
    const d = this.d;
    if (!this.active) return;
    this.active = false;
    this.ui.root.isVisible = false;
    d.player.model.breath = -1;
    // up off the asana the way he sat down
    d.player.standUp();
    d.player.enabled = true;
    d.cam.override = null;
    d.audio.stopDhyana();
    d.cinematic(false);
    this.lastEnd = d.now();
  }

  update(dt: number) {
    this.flicker();
    if (!this.active) return;
    const d = this.d;
    const inp = d.input;
    const wantsUp = (["forward", "back", "left", "right"] as const).some((a) => inp.held(a));
    if (!this.sat) {
      // (still stepping onto the asana and sitting down: the session's time starts once he sits)
      if (d.hud.dialogueActive) return this.end();
      if (!d.player.onFloor || d.player.model.settling) return;
      this.sat = true;
      d.player.model.breath = 0;
    }
    if (d.hud.dialogueActive || (wantsUp && this.t > 0.5 - SETTLE)) return this.end();

    this.t += dt;
    const ui = this.ui;
    ui.root.alpha = Math.min(1, ui.root.alpha + dt * 1.2);
    this.camera(dt);

    if (this.finishing > 0) {
      this.finishing -= dt;
      ui.guide.alpha = Math.max(0, ui.guide.alpha - dt * 0.5);
      ui.ring.alpha = ui.guide.alpha;
      d.player.model.breath = Math.max(0, d.player.model.breath - dt * 0.3);
      if (this.finishing <= 0) this.end();
      return;
    }
    if (this.t < 0) {
      this.drawCircles(0.08 + Math.sin(this.t * 2) * 0.02, 0);
      return;
    }

    // the guide: in, hold, out, rest
    const cyc = Math.floor(this.t / CYCLE);
    const c = this.t - cyc * CYCLE;
    let g: number;
    let phase: string;
    if (c < IN) {
      g = ease(c / IN);
      phase = "Breathe in…";
    } else if (c < IN + HOLD) {
      g = 1;
      phase = "Hold…";
    } else if (c < IN + HOLD + OUT) {
      g = 1 - ease((c - IN - HOLD) / OUT);
      phase = "Breathe out…";
    } else {
      g = 0;
      phase = "Rest…";
    }
    if (cyc !== this.cycle) {
      if (this.cycle >= 0) this.scoreBreath();
      if (cyc >= BREATHS) {
        this.finish();
        return;
      }
      this.cycle = cyc;
      this.err = 0;
      this.errT = 0;
    }
    if (phase !== this.lastPhase) {
      this.lastPhase = phase;
      ui.label.text = tr(phase);
      if (phase === "Breathe in…") d.audio.breath(true, IN);
      if (phase === "Breathe out…") d.audio.breath(false, OUT);
    }

    // your breath: fills while you hold, empties when you let go, on the guide's own curve;
    // during the pause at the top it stays full whether or not the key is still held
    const holding = inp.held("interact") || inp.held("jump");
    const step = holding ? dt / IN : phase === "Hold…" ? 0 : -dt / OUT;
    this.prog = Math.max(0, Math.min(1, this.prog + step));
    this.mine = ease(this.prog);
    this.err += Math.max(0, Math.abs(g - this.mine) - 0.08) * dt; // a little slack: children are not metronomes
    this.errT += dt;
    d.player.model.breath = this.mine;
    this.drawCircles(g, this.mine);
  }

  private scoreBreath() {
    const avg = this.errT > 0 ? this.err / this.errT : 1;
    const d = this.d;
    if (avg <= CALM) {
      const dot = this.ui.dots[Math.min(this.calm, this.ui.dots.length - 1)];
      dot.background = "#ffcf5a";
      this.calm++;
      d.audio.bell(0.14);
      const before = d.karma.sh;
      d.karma.breathe(this.sessionStart, d.now());
      d.onCalmBreath(d.karma.sh - before);
      this.ui.hint.text = tr("A calm breath. Well done.");
    } else {
      this.ui.hint.text = tr("Gently follow the circle. There is no hurry.");
    }
  }

  private finish() {
    this.finishing = 4;
    this.ui.label.text = tr("Om Shanti, Shanti, Shanti.");
    this.ui.hint.text =
      this.calm >= BREATHS - 1 ? tr("Your mind is still and clear.") : tr("Your mind feels a little lighter.");
    this.d.audio.bell(0.2);
  }

  private camera(dt: number) {
    // a slow drift in front of Arjun, the peepal and temple in view
    const a = this.t * 0.04;
    const p = POI.dhyana;
    // Arjun sits on the left third of the frame, leaving the right side for the breathing circle
    const pos = new Vector3(p.x + 2.7 + Math.sin(a) * 0.15, p.y + 1.05 + Math.sin(a * 0.7) * 0.05, p.z - 0.35 + Math.cos(a) * 0.25);
    const target = new Vector3(p.x + 0.1, p.y + 0.6, p.z + 0.85);
    this.d.cam.override = { pos, target };
    void dt;
  }

  private drawCircles(g: number, mine: number) {
    const ui = this.ui;
    const size = (v: number) => `${Math.round(60 + v * 145)}px`;
    ui.guide.width = ui.guide.height = size(g);
    ui.guide.alpha = 0.35 + g * 0.45;
    ui.ring.width = ui.ring.height = size(mine);
    ui.ring.alpha = 0.95;
  }

  private flicker() {
    const f = this.flame;
    const k = 0.85 + Math.sin(performance.now() * 0.013) * 0.08 + Math.random() * 0.07;
    f.light.intensity = (this.active ? 2.2 : 0.6) * k;
    f.mesh.scaling.y = 1.4 * k;
  }

  private buildAsana(scene: Scene) {
    const p = POI.dhyana;
    const m = (hex: string, emissive = 0) => {
      const mt = new StandardMaterial("dhyanaMat", scene);
      mt.diffuseColor = Color3.FromHexString(hex);
      mt.specularColor = Color3.Black();
      if (emissive) mt.emissiveColor = Color3.FromHexString(hex).scale(emissive);
      return mt;
    };
    // kusha grass mat with a red cloth asana on top, its long side across Arjun's facing
    const mat = MeshBuilder.CreateBox("kushaMat", { width: 0.75, height: 0.02, depth: 0.95 }, scene);
    mat.position.set(p.x, p.y + 0.01, p.z);
    mat.material = m("#b8925a");
    const cloth = MeshBuilder.CreateBox("asanaCloth", { width: 0.58, height: 0.025, depth: 0.74 }, scene);
    cloth.position.set(p.x, p.y + 0.02, p.z);
    cloth.material = m("#9e2a22");
    const border = MeshBuilder.CreateBox("asanaBorder", { width: 0.62, height: 0.022, depth: 0.78 }, scene);
    border.position.set(p.x, p.y + 0.017, p.z);
    border.material = m("#d4ac0d");
    // a clay diya in front, with a little flame and its own warm light
    const fwd = new Vector3(Math.sin(POI.dhyanaYaw), 0, Math.cos(POI.dhyanaYaw));
    const dp = p.add(fwd.scale(0.62)).add(new Vector3(0, 0, 0.28));
    const diya = MeshBuilder.CreateCylinder("dhyanaDiya", { diameterTop: 0.1, diameterBottom: 0.06, height: 0.035, tessellation: 12 }, scene);
    diya.position.set(dp.x, dp.y + 0.018, dp.z);
    diya.material = m("#9c5a2c");
    const flame = MeshBuilder.CreateSphere("dhyanaFlame", { diameter: 0.025, segments: 6 }, scene);
    flame.position.set(dp.x, dp.y + 0.06, dp.z);
    flame.scaling.y = 1.4;
    flame.material = m("#ffcf5a", 1.6);
    const light = new PointLight("dhyanaLight", new Vector3(dp.x + 0.1, dp.y + 0.45, dp.z), scene); // lights the face
    light.diffuse = Color3.FromHexString("#ffb84d");
    light.specular = Color3.Black();
    light.range = 2.6;
    light.intensity = 0.6;
    // a small brass lota beside it
    const lota = MeshBuilder.CreateSphere("lota", { diameter: 0.11, segments: 10 }, scene);
    lota.position.set(dp.x - 0.05, dp.y + 0.05, dp.z - 0.55);
    lota.material = m("#c9a227");
    return { light, mesh: flame };
  }

  private buildUi() {
    const hud = this.d.hud;
    const root = new StackPanel("dhyanaUi");
    root.width = "300px";
    root.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    root.verticalAlignment = Control.VERTICAL_ALIGNMENT_CENTER;
    root.paddingRight = "2%";
    root.isVisible = false;
    hud.ui.addControl(root);

    const stage = new Ellipse("dhyanaStage");
    stage.width = stage.height = "220px";
    stage.thickness = 2;
    stage.color = "rgba(255,230,170,0.25)";
    stage.background = "rgba(30,15,5,0.28)";
    root.addControl(stage);
    const guide = new Ellipse("dhyanaGuide");
    guide.thickness = 0;
    guide.background = "#ffd98a";
    stage.addControl(guide);
    const ring = new Ellipse("dhyanaRing");
    ring.thickness = 5;
    ring.color = "#ff8c1a";
    ring.shadowColor = "#ff8c1a";
    ring.shadowBlur = 12;
    stage.addControl(ring);
    const om = new TextBlock("dhyanaOm", "ॐ");
    om.fontSize = 34;
    om.color = "rgba(110,50,10,0.75)";
    om.fontFamily = '"Nirmala UI", "Segoe UI", sans-serif';
    stage.addControl(om);

    const label = new TextBlock("dhyanaLabel", "");
    label.height = "52px";
    label.fontSize = 26;
    label.color = "#ffe9b3";
    label.fontFamily = '"Nirmala UI", "Segoe UI", sans-serif';
    label.shadowColor = "black";
    label.shadowBlur = 6;
    root.addControl(label);

    const dotsRow = new StackPanel("dhyanaDots");
    dotsRow.isVertical = false;
    dotsRow.height = "26px";
    const dots: Ellipse[] = [];
    for (let i = 0; i < BREATHS; i++) {
      const e = new Ellipse();
      e.width = e.height = "16px";
      e.paddingLeft = e.paddingRight = "0px";
      e.thickness = 1;
      e.color = "#ffd98a";
      e.background = "rgba(255,255,255,0.12)";
      const holder = new StackPanel();
      holder.width = "28px";
      holder.addControl(e);
      dotsRow.addControl(holder);
      dots.push(e);
    }
    root.addControl(dotsRow);

    const hint = new TextBlock("dhyanaHint", "");
    hint.height = "60px";
    hint.fontSize = 16;
    hint.textWrapping = true;
    hint.color = "#f3dcb0";
    hint.fontFamily = '"Nirmala UI", "Segoe UI", sans-serif';
    hint.shadowColor = "black";
    hint.shadowBlur = 4;
    root.addControl(hint);
    const up = new TextBlock("dhyanaUp", tr("Move (W A S D) to stand up"));
    up.height = "26px";
    up.fontSize = 13;
    up.color = "rgba(243,220,176,0.7)";
    root.addControl(up);
    return { root, guide, ring, label, hint, dots };
  }
}

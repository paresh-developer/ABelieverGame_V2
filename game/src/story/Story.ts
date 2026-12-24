import { type AbstractMesh, Color3, Mesh, Quaternion, type Scene, Vector3 } from "@babylonjs/core";
import { Control, Rectangle, ScrollViewer, StackPanel, TextBlock } from "@babylonjs/gui";
import type { AudioSynth } from "../audio/AudioSynth";
import type { Atmosphere } from "../core/Atmosphere";
import { dist2D } from "../core/helpers";
import { tr } from "../i18n/lang";
import type { Input } from "../input/Input";
import type { Interactions } from "../interaction/Interactable";
import type { KarmaSystem } from "../karma/KarmaSystem";
import { STEP, type SandhyaAarti } from "../mission/sandhyaAarti";
import { Npc } from "../npc/Npc";
import type { Pedestrians } from "../npc/Pedestrians";
import type { PersonSpec } from "../npc/PersonModel";
import type { PlayerController } from "../player/PlayerController";
import type { ThirdPersonCamera } from "../player/ThirdPersonCamera";
import { panchang } from "../puja/Panchang";
import type { PujaScene } from "../puja/PujaScene";
import { DECK } from "../puja/place";
import { PujaRig } from "../puja/PujaRig";
import type { Hud } from "../ui/Hud";
import type { Laari } from "../world/Laari";
import { POI } from "../world/layout";
import { CHAPTER2, SCENES } from "./chapter2";
import { type ClockState, DayClock, clockText, skyDials, sunAt } from "./DayClock";
import { FONT, VertexKit, board } from "./HomeKit";
import { type DiaryEntry, QuestLog, type QuestEvent, type QuestState, type StepDef } from "./Quests";
import { HOME_BIT, SharmaHome } from "./SharmaHome";
import { Weather } from "./Weather";

/** What the story uses from the game. */
export interface StoryGame {
  scene: Scene;
  hud: Hud;
  audio: AudioSynth;
  input: Input;
  player: PlayerController;
  cam: ThirdPersonCamera;
  karma: KarmaSystem;
  interactions: Interactions;
  mission: SandhyaAarti;
  puja: PujaScene;
  peds: Pedestrians;
  laari: Laari;
  atmosphere: Atmosphere;
  river: { ripple(x: number, z: number, k: number): void };
  flags: Record<string, boolean | number>;
  money: number;
  time: number;
  deed(id: string): void;
  save(): void;
  setMarkers(points: Vector3[]): void;
  focus(): Vector3;
}

export interface StorySave {
  clock: ClockState;
  quests: QuestState;
  inside: boolean;
}

const SANCTUM_DOOR = new Vector3(0, DECK, 13.35);
/** The home's hichko and the bed's edge: their seat's top over the point Arjun sits at (PlayerController.sitAt). */
const HOME_SEAT = 0.53;
const GATE = new Vector3(0, 0, -13.2);
const WEAVER = new Vector3(24.6, 0, 23.2);
/** The queue for darshan: inside the gate, up the path to the steps. */
export const QUEUE = (i: number) => new Vector3(1.5, 0, -4.2 - i * 0.95);
/** Where the townsfolk stand for the aarti Arjun leads: either side of Nandi (whose stone is at x ±0.58, z 8.1–10.1), clear of the mandapa seats at x ±4.4. */
export const gatherSpot = (i: number) => new Vector3([-2.6, -1.3, 1.3, 2.6][i % 4], DECK, 9.6 - Math.floor(i / 4) * 1.1);

const person = (name: string, glb: string, female: boolean, extra: Partial<PersonSpec> = {}): PersonSpec => ({
  name,
  glb,
  female,
  skin: "#b07a55",
  top: female ? "#8e2f4f" : "#e8e0cf",
  lower: female ? "#8e2f4f" : "#e8e0cf",
  lowerStyle: female ? "saree" : "pants",
  hair: female ? "bun" : "short",
  hairColour: "#1a1512",
  ...extra,
});

/**
 * The story after Mission 1 (docs/story-plan.md, S1-S5 and Chapter 2): Ratnapur's days and
 * nights, the weather, Sharma Niwas with Mummy in it, the quest engine playing the chapters, the
 * Seva Diary (J), the phone that buzzes at the wrong moments, and the changes in the town that each
 * milestone leaves behind.
 */
export class Story {
  readonly clock = new DayClock();
  readonly quests = new QuestLog([CHAPTER2]);
  readonly home: SharmaHome;
  readonly weather: Weather;
  mummy: Npc;
  weaver: Npc;
  neighbour: Npc;
  queueBa!: Npc;
  private queuePeople: Npc[] = [];
  private seth: Npc | null = null;
  private own: Npc[] = [];
  private busy = false;
  private fade: Rectangle;
  private fadeText: TextBlock;
  private diary: Rectangle | null = null;
  private sky = { p: 0, night: 0 };
  private markerKey = "";
  private boardMesh: Mesh | null = null;
  private greetT = 20;
  private phoneT = 140;
  private phoneUntil = 0;
  private pappaPlace: "temple" | "home" | "door" = "temple";
  private homeLayer = false;
  private uiT = 0;
  private lastObjective = "";

  constructor(readonly g: StoryGame, low: boolean) {
    const s = g.scene;
    this.home = new SharmaHome(s, low);
    this.weather = new Weather(s, g.audio, low);
    const H = this.home;
    this.mummy = this.npc(person("Mummy", "lady_saree1", true, { extras: ["bindi", "pallu"], height: 1.58 }), H.mummyKitchen, -Math.PI / 2);
    this.weaver = this.npc(person("Ramji-bhai", "poor_elder", false, { extras: ["gamcha"], stoop: 0.05 }), WEAVER, Math.PI / 2);
    this.weaver.model.setPose("bench");
    this.neighbour = this.npc(person("Mrs. Desai (neighbour)", "lady_saree2", true, { extras: ["bindi", "glasses"], stoop: 0.04 }), new Vector3(26.4, 0, 21.4), -2.4);
    this.buildLoom();
    // full-screen fade for going in and out of doors and for sleep
    this.fade = new Rectangle("storyFade");
    this.fade.thickness = 0;
    this.fade.background = "black";
    this.fade.alpha = 0;
    this.fade.isPointerBlocker = false;
    this.fade.isVisible = false;
    g.hud.ui.addControl(this.fade);
    this.fadeText = new TextBlock("storyFadeText", "");
    this.fadeText.color = "#f6dca0";
    this.fadeText.fontFamily = FONT;
    this.fadeText.fontSize = 30;
    this.fade.addControl(this.fadeText);
    this.registerInteractions();
  }

  private npc(spec: PersonSpec, at: Vector3, yaw: number) {
    const n = new Npc(this.g.scene, spec, at.clone(), yaw);
    this.own.push(n);
    return n;
  }

  /** Pappa is the mission's priest: at home ill, at the temple, or watching from the sanctum door. */
  get pappa() {
    return this.g.mission.priest;
  }

  /** Is Pappa away from his place at the temple (so no puja with him, no worries to ask)? */
  get priestAway() {
    return this.pappaPlace !== "temple";
  }

  pappaAt(where: "temple" | "home" | "door") {
    this.pappaPlace = where;
    const p = this.pappa;
    p.target = null;
    p.model.talking = false;
    if (where === "home") {
      p.frozen = true;
      p.place(this.home.cot.add(new Vector3(-0.26, 0.06, 0)), this.home.cotSitYaw);
      p.model.setPose("bench");
    } else if (where === "door") {
      p.frozen = true;
      p.place(new Vector3(1.15, DECK, 12.85), 0);
      p.model.setPose("pranam");
    } else {
      p.frozen = false;
      p.model.setPose("none");
      p.place(POI.priest.clone(), Math.PI);
    }
  }

  // ------------------------------------------------------------------ the frame
  /** The story's clock runs once Mission 1 is over; before that the first evening's own clock. */
  get running() {
    return this.clock.running;
  }

  update(dt: number) {
    const g = this.g;
    const done = g.mission.step >= STEP.DONE;
    if (done && !this.clock.running) this.startDays();
    for (const n of this.own) n.update(dt);
    for (const n of this.queuePeople) n.update(dt);
    if (!this.clock.running) return;
    this.clock.tick(this.busy || g.puja.active ? dt * 0.25 : dt);
    const sun = sunAt(this.clock.hour);
    this.sky = skyDials(sun.elev);
    this.weather.update(dt, this.clock.day, this.clock.hour, g.cam.camera.position, this.home.inside, g.river);
    this.home.update(dt, this.clock.hour, Math.max(this.sky.night, this.sky.p * 0.8));
    if (this.home.inside) this.keepHomeLayer();

    this.uiT -= dt;
    if (this.uiT <= 0) {
      this.uiT = 0.5;
      g.hud.setClock(this.clock.label());
      const st = this.quests.step;
      if (st) {
        const o = this.objective(st);
        if (o !== this.lastObjective) {
          this.lastObjective = o;
          g.hud.setObjective(o, this.clock.label());
        }
      }
      this.refreshMarkers();
    }
    this.autoStep();
    this.townLife(dt);
    this.phone(dt);
    if (g.input.pressed("diary")) this.toggleDiary();
  }

  /** Sky dials for the game's sky (the day clock's sun, the weather's clouds). */
  skyState() {
    const sun = sunAt(this.clock.hour);
    return { p: this.sky.p, night: this.sky.night, sun, overcast: this.weather.overcast };
  }

  /** The first night: Mission 1 is done, the clock begins at 7:30 pm and Chapter 2 opens. */
  private startDays() {
    this.clock.running = true;
    if (!this.quests.state.chapter) {
      this.clock.day = 1;
      this.clock.setHour(19.5);
      this.apply(this.quests.begin("ch2"));
      this.pappaAt("home");
    } else this.refresh();
  }

  /** After the camera has moved: inside, keep it within the walls. */
  afterCamera() {
    if (!this.home.inside || this.g.cam.override) return;
    const cam = this.g.cam.camera;
    this.home.clampCamera(cam.position);
    cam.setTarget(this.g.player.model.root.position.add(new Vector3(0, 1.35, 0)));
  }

  // ------------------------------------------------------------------ quests
  private apply(events: QuestEvent[]) {
    for (const e of events) {
      if (e.kind === "chapter" && this.quests.step) this.card(`Chapter ${e.chapter.n}`, e.chapter.title, e.chapter.tagline);
      else if (e.kind === "chapter") this.card(`Chapter ${e.chapter.n} complete`, e.chapter.title, "Ratnapur will remember.");
      else if (e.kind === "milestone") {
        this.g.hud.showBanner(`✦ ${tr(e.milestone.title)}`, 4);
        this.g.hud.toast(`${tr("A page in the Seva Diary")} · [J]`, true);
        this.g.audio.chime(true);
        this.townChanges();
      }
    }
    this.refresh();
    this.g.save();
  }

  private refresh() {
    const st = this.quests.step;
    this.markerKey = "";
    const clock = this.clock.running ? this.clock.label() : "";
    this.lastObjective = st ? this.objective(st) : "";
    if (st) this.g.hud.setObjective(this.lastObjective, clock);
    else this.g.hud.setObjective(this.quests.finished("ch2") ? tr("Ratnapur is yours: daily seva, puja, the town (J: Seva Diary)") : "", clock);
    this.refreshMarkers();
  }

  private objective(st: StepDef) {
    const wait = st.fromHour !== undefined && !this.reached(st.fromHour);
    return wait ? `${tr(st.text)}  ·  ${tr("from")} ${clockText(st.fromHour! * 60)} (${tr("rest at home to pass the time")})` : tr(st.text);
  }

  /** Has the clock reached an hour today (an hour after midnight counts as before dawn)? */
  private reached(h: number) {
    const now = this.clock.hour;
    return now >= h && now < 23.5;
  }

  /** Where a step's place is now. */
  where(id: string | undefined): Vector3 | null {
    const H = this.home;
    switch (id) {
      case "mummy":
        return this.mummy.position;
      case "bed":
        return H.bed;
      case "kitchen":
        return H.cookSeat;
      case "pappa":
        return this.pappa.position;
      case "sanctum":
        return SANCTUM_DOOR;
      case "gate":
        return GATE;
      case "dadi":
        return this.g.mission.dadi.position;
      case "weaver":
        return this.weaver.position;
      case "sabzi":
        return this.g.laari.root.position;
      default:
        return null;
    }
  }

  private refreshMarkers() {
    const st = this.quests.step;
    const at = st ? this.where(st.at) : null;
    let p: Vector3 | null = at;
    // a place in the home, seen from the town: the beam stands at the front door
    if (at && this.home.contains(at) && !this.home.inside) p = this.home.door;
    if (at && !this.home.contains(at) && this.home.inside) p = this.home.exitAt;
    if (st?.fromHour !== undefined && !this.reached(st.fromHour)) p = null;
    const key = p ? `${p.x.toFixed(0)},${p.z.toFixed(0)}` : "";
    if (key === this.markerKey) return;
    this.markerKey = key;
    this.g.setMarkers(p ? [p] : []);
  }

  /** A step with no prompt plays as soon as Arjun is there. */
  private autoStep() {
    const st = this.quests.step;
    if (!st || st.prompt || this.busy || !this.g.player.enabled || this.g.hud.dialogueActive) return;
    if (st.fromHour !== undefined && !this.reached(st.fromHour)) return;
    const at = this.where(st.at);
    if (!at) return;
    const f = this.g.player.feet();
    if (dist2D(at, f) < (st.radius ?? 2) && Math.abs(at.y - f.y) < 2) void this.play(st);
  }

  private async play(st: StepDef) {
    const scene = st.scene ? SCENES[st.scene] : null;
    this.busy = true;
    let ok = true;
    try {
      if (scene) ok = await scene(this);
    } catch (e) {
      console.error(e);
      ok = false;
    } finally {
      this.busy = false;
      this.g.player.enabled = true;
    }
    if (ok && this.quests.step === st) {
      const p = panchang(new Date());
      this.apply(this.quests.advance(this.clock.day, `${p.month} ${p.paksha.toLowerCase()} ${p.tithiName}`));
    }
  }

  // ------------------------------------------------------------------ interactions
  private registerInteractions() {
    const g = this.g;
    const H = this.home;
    const far = new Vector3(0, -999, 0);
    // the current step's place
    g.interactions.add({
      id: "quest",
      pos: () => {
        const st = this.quests.step;
        if (!st?.prompt || this.busy || !this.clock.running) return far;
        if (st.fromHour !== undefined && !this.reached(st.fromHour)) return far;
        return this.where(st.at) ?? far;
      },
      radius: 1.8,
      maxDy: 1.2,
      priority: true,
      label: () => (this.quests.step?.prompt && !this.busy ? tr(this.quests.step.prompt) : null),
      act: () => {
        const st = this.quests.step;
        if (st && !this.busy) void this.play(st);
      },
    });
    g.interactions.add({
      id: "homeDoor",
      pos: () => (H.inside ? H.exitAt : H.door),
      radius: 1.5,
      label: () => (this.busy ? null : H.inside ? `[E] ${tr("Go out")}` : `[E] ${tr("Go in")} · Sharma Niwas`),
      act: () => void (H.inside ? this.leaveHome() : this.enterHome()),
    });
    g.interactions.add({
      id: "homeBed",
      pos: () => (H.inside ? H.bed : far),
      radius: 1.6,
      label: () => {
        if (this.busy || this.quests.step?.at === "bed") return null;
        const wait = this.waitingFor();
        if (wait !== null) return `[E] ${tr("Rest until")} ${clockText(wait * 60)}`;
        const h = this.clock.hour;
        return h >= 20 || h < 4.5 ? `[E] ${tr("Sleep till morning")}` : null;
      },
      act: () => {
        const wait = this.waitingFor();
        void this.sleepTo(wait ?? 6, wait !== null ? `${clockText(wait * 60)}` : `Day ${this.clock.day + (this.clock.hour >= 6 ? 1 : 0)} · 6:00 am`);
      },
    });
    g.interactions.add({
      id: "homeMandir",
      pos: () => (H.inside ? H.mandirSeat : far),
      radius: 1.3,
      label: () => (this.busy ? null : `[E] ${tr("Pray at the home mandir")}`),
      act: async () => {
        this.busy = true;
        await g.player.standingPranamTo(H.mandir, 3);
        this.busy = false;
        if (g.karma.canApply("ghar_mandir", g.time)) g.deed("ghar_mandir");
        else g.hud.toast(`✦ ${tr("Jai Shri Krishna. Jai Mahadev.")}`, true);
      },
    });
    g.interactions.add({
      id: "homeSwing",
      pos: () => (H.inside && !g.player.seated ? H.hichko.add(new Vector3(0, 0, 0.55)) : far),
      radius: 1.2,
      label: () => (this.busy ? null : `[E] ${tr("Sit on the hichko")}`),
      act: () => {
        const s = H.hichko;
        void g.player.sitAt(s.x, s.z, 0, s.y + 0.06, { top: HOME_SEAT });
        g.hud.toast(`${tr("The hichko creaks gently. Mummy hums in the kitchen.")}\n${tr("(move to stand up)")}`, true);
      },
    });
  }

  /** The hour the current step waits for, if it hasn't come yet. */
  private waitingFor(): number | null {
    const st = this.quests.step;
    if (st?.fromHour === undefined || this.reached(st.fromHour)) return null;
    return st.fromHour;
  }

  // ------------------------------------------------------------------ the home
  async enterHome() {
    const g = this.g;
    if (g.player.inVehicle || this.busy) return;
    await this.fadeTo(1, 0.35);
    this.home.inside = true;
    this.home.show(true);
    g.player.teleport(this.home.entry, 0);
    g.cam.yaw = 0;
    // a closer camera in the rooms
    g.cam.distance = 2.9;
    g.cam.maxDist = 3.6;
    g.cam.height = 1.35;
    this.homeLayer = false;
    this.keepHomeLayer();
    this.refreshMarkers();
    await this.fadeTo(0, 0.45);
    const p = this.pappaPlace === "home" && this.clock.hour > 5 && this.clock.hour < 22;
    if (p && Math.random() < 0.5) this.pappa.say("Khu-khu…", 1.5);
  }

  async leaveHome() {
    const g = this.g;
    await this.fadeTo(1, 0.35);
    this.home.inside = false;
    this.home.show(false);
    g.player.teleport(this.home.door.add(new Vector3(-0.5, 0.05, 0)), this.home.doorYaw);
    g.cam.yaw = this.home.doorYaw;
    g.cam.distance = 5;
    g.cam.maxDist = 9;
    g.cam.height = 1.55;
    g.cam.camera.layerMask = 0x0fffffff;
    const gui = g.hud.ui.layer;
    if (gui) gui.layerMask = 0x0fffffff;
    this.homeLayer = false;
    this.refreshMarkers();
    await this.fadeTo(0, 0.45);
  }

  /** Inside, the camera draws only the home and the people in it (and the HUD). */
  private keepHomeLayer() {
    const g = this.g;
    if (g.puja.active) return;
    g.cam.camera.layerMask = HOME_BIT;
    const gui = g.hud.ui.layer;
    if (gui) gui.layerMask = 0x0fffffff | HOME_BIT;
    // the people's meshes (bodies load late, shoes come and go): re-marked every frame is cheap
    const people: AbstractMesh[] = [...g.player.model.meshes(), ...this.mummy.model.meshes(), ...this.pappa.model.meshes()];
    for (const m of people) m.layerMask |= HOME_BIT;
    if (!this.homeLayer) {
      this.homeLayer = true;
      this.home.lightPeople(people as Mesh[]);
    }
  }

  /** Sleep (or rest) until an hour: the screen goes dark, the clock moves, the house wakes. */
  async sleepTo(hour: number, card: string) {
    const g = this.g;
    this.busy = true;
    g.player.enabled = false;
    if (g.player.seated) g.player.standUp();
    await this.fadeTo(1, 0.8);
    this.fadeText.text = card;
    this.clock.sleepUntil(hour);
    // he wakes sitting on the edge of his bed (moving stands him up)
    const b = this.home.bed;
    void g.player.sitAt(b.x + 0.22, b.z - 0.35, Math.PI / 2, b.y + 0.04, { top: HOME_SEAT, walk: false });
    g.cam.yaw = Math.PI / 2 + 0.5;
    g.save();
    await this.wait(1.6);
    this.fadeText.text = "";
    await this.fadeTo(0, 0.9);
    g.player.enabled = true;
    this.busy = false;
    this.refresh();
  }

  // ------------------------------------------------------------------ helpers for scenes
  say(lines: [string, string][], choices: { label: string; hint?: string }[] = []): Promise<number> {
    const g = this.g;
    g.player.enabled = false;
    return g.hud.dialogue(lines.map(([speaker, text]) => ({ speaker, text: tr(text) })), choices).then((c) => {
      g.player.enabled = true;
      return c;
    });
  }

  face(n: Npc, at: Vector3): Promise<void> {
    if (n.model.pose === "bench" || n.model.pose === "sit") return Promise.resolve();
    return Promise.race([n.turnTo(at), this.wait(0.8)]);
  }

  /** Arjun hands something over (the give pose for a moment). */
  give() {
    const m = this.g.player.model;
    m.setPose("give");
    setTimeout(() => m.pose === "give" && m.setPose("none"), 1400);
  }

  wait(s: number) {
    return new Promise<void>((r) => setTimeout(r, s * 1000));
  }

  private walk(n: Npc, to: Vector3, timeout = 12): Promise<void> {
    return new Promise((done) => {
      let over = false;
      const end = () => {
        if (over) return;
        over = true;
        done();
      };
      n.frozen = false;
      n.walkTo(to, end);
      setTimeout(end, timeout * 1000);
    });
  }

  private async fadeTo(a: number, s: number) {
    this.fade.isVisible = true;
    const from = this.fade.alpha;
    const t0 = performance.now();
    await new Promise<void>((done) => {
      const step = () => {
        const u = Math.min(1, (performance.now() - t0) / (s * 1000));
        this.fade.alpha = from + (a - from) * u;
        if (u < 1) requestAnimationFrame(step);
        else done();
      };
      step();
    });
    if (a === 0) this.fade.isVisible = false;
  }

  /** A chapter card in the middle of the screen. */
  private card(kicker: string, title: string, line: string) {
    const r = new Rectangle("chapterCard");
    r.width = "560px";
    r.height = "150px";
    r.thickness = 1;
    r.color = "rgba(255,207,90,0.6)";
    r.background = "rgba(24,10,4,0.78)";
    r.cornerRadius = 14;
    r.top = "-120px";
    r.isPointerBlocker = false;
    const col = new StackPanel();
    r.addControl(col);
    const t = (s: string, size: number, c: string, h: number, bold = false) => {
      const tb = new TextBlock();
      tb.text = s;
      tb.fontFamily = FONT;
      tb.fontSize = size;
      tb.color = c;
      tb.height = `${h}px`;
      tb.fontWeight = bold ? "bold" : "normal";
      col.addControl(tb);
    };
    t(tr(kicker).toUpperCase(), 14, "#ffcf5a", 30);
    t(tr(title), 34, "#fff3d6", 48, true);
    t(tr(line), 16, "#f3dcb0", 30);
    this.g.hud.ui.addControl(r);
    let life = 6;
    r.alpha = 0;
    const obs = this.g.scene.onBeforeRenderObservable.add(() => {
      const dt = this.g.scene.getEngine().getDeltaTime() / 1000;
      life -= dt;
      r.alpha = Math.min(1, (6 - life) * 1.5, life);
      if (life <= 0) {
        this.g.scene.onBeforeRenderObservable.remove(obs);
        r.dispose();
      }
    });
  }

  // ------------------------------------------------------------------ the queue (milestone 3)
  async queueScene(): Promise<Npc> {
    const g = this.g;
    if (!this.queuePeople.length) {
      const specs: [string, string, boolean, Partial<PersonSpec>][] = [
        ["Ba", "dadi", true, { stoop: 0.08, extras: ["pallu"] }],
        ["Devotee", "shop_kurta", false, {}],
        ["Devotee", "lady_salwar1", true, {}],
        ["Devotee", "school_boy", false, { height: 1.35 }],
        ["Devotee", "biz_tie", false, {}],
      ];
      specs.forEach(([name, glb, f, x], i) => {
        const n = new Npc(g.scene, person(name, glb, f, x), QUEUE(i), 0);
        n.walkSpeed = 1.0;
        this.queuePeople.push(n);
      });
      this.queueBa = this.queuePeople[0];
    }
    this.queuePeople.forEach((n, i) => {
      n.model.root.setEnabled(true);
      n.frozen = true;
      n.place(QUEUE(i), 0);
      n.model.setPose(i === 0 ? "pranam" : "none");
    });
    if (!this.seth) {
      this.seth = new Npc(g.scene, person("Kothari Sheth", "biz_bundi", false, { belly: 0.7, extras: ["glasses"] }), new Vector3(-1.5, 0, -24), 0);
      this.seth.walkSpeed = 1.5;
    }
    const seth = this.seth;
    seth.model.root.setEnabled(true);
    seth.place(new Vector3(-1.5, 0, -24), 0);
    this.queuePeople.push(seth);
    const f = g.player.feet();
    await this.walk(seth, new Vector3(f.x - 0.4, 0, f.z - 1.2), 10);
    return seth;
  }

  async sethJoinsQueue() {
    await this.walk(this.seth!, QUEUE(5), 8);
    this.seth!.face(QUEUE(0).add(new Vector3(0, 0, 5)));
  }

  async sethGoesFirst() {
    await this.walk(this.seth!, QUEUE(-1), 8);
    this.seth!.face(SANCTUM_DOOR);
  }

  async sethLeaves() {
    await this.walk(this.seth!, new Vector3(-2, 0, -30), 8);
    this.seth!.model.root.setEnabled(false);
  }

  /** The queue goes in for darshan and away (after the board is up). */
  private queueGoesIn() {
    for (const n of this.queuePeople) {
      if (!n.model.root.isEnabled()) continue;
      n.model.setPose("none");
      void this.walk(n, new Vector3(n.position.x * 0.3, 0, 2.5), 14).then(() => n.model.root.setEnabled(false));
    }
  }

  async hangBoard() {
    const g = this.g;
    g.player.model.setPose("give");
    for (let i = 0; i < 4; i++) setTimeout(() => g.audio.clap(0.25), 300 + i * 320);
    await this.wait(1.6);
    g.player.model.setPose("none");
    this.buildBoard();
    this.queueGoesIn();
  }

  private buildBoard() {
    if (this.boardMesh) return;
    const s = this.g.scene;
    const k = new VertexKit(s, Vector3.Zero());
    // in front of the compound wall right of the gate, facing the street
    k.box(0.08, 1.7, 0.08, 6.75, 0, -15.05, "#5d4037");
    k.box(0.08, 1.7, 0.08, 8.05, 0, -15.05, "#5d4037");
    k.build("darshanPosts");
    const b = board(s, "darshanBoard", 1.5, 0.95, (ctx, W, H) => {
      ctx.fillStyle = "#fff8e6";
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = "#c0392b";
      ctx.lineWidth = 14;
      ctx.strokeRect(10, 10, W - 20, H - 20);
      ctx.fillStyle = "#c0392b";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = `bold ${Math.round(H * 0.17)}px ${FONT}`;
      ctx.fillText("સૌ માટે દર્શન", W / 2, H * 0.2);
      ctx.fillStyle = "#7b3f00";
      ctx.font = `bold ${Math.round(H * 0.14)}px ${FONT}`;
      ctx.fillText("सबके लिए दर्शन", W / 2, H * 0.4);
      ctx.fillStyle = "#3b2a1a";
      ctx.font = `bold ${Math.round(H * 0.15)}px ${FONT}`;
      ctx.fillText("Darshan for all", W / 2, H * 0.6);
      ctx.font = `${Math.round(H * 0.085)}px ${FONT}`;
      ctx.fillText("No VIP. No passes. One line, for everyone.", W / 2, H * 0.8);
    }, 384);
    b.position.set(7.4, 1.25, -15.1);
    this.boardMesh = b;
  }

  // ------------------------------------------------------------------ cooking (milestone 4)
  /**
   * Sukhdi with Mummy, sitting at the sagdi: ghee melts, then the flour is roasted (hold E and
   * stir: the colour deepens to gold), off the flame, the jaggery stirred in, and it is set.
   */
  async cookSukhdi() {
    const g = this.g;
    const H = this.home;
    const m = g.player.model;
    g.player.enabled = false;
    // Mummy settles on her patlo while he comes to his, turns to the sagdi and sits down
    void this.mummy.sitDown(H.mummyKitchen.add(new Vector3(0, 0.06, 0)), -Math.PI / 2 - 0.5);
    if (!(await g.player.sitOnFloor(H.cookSeat.add(new Vector3(0, 0.06, 0)), 0))) {
      g.player.enabled = true;
      return;
    }
    const rig = new PujaRig(m);
    // low at Arjun's left, looking across the kadai to Mummy on her patlo
    const camPos = H.stove.add(new Vector3(-1.05, 1.0, -0.95));
    g.cam.override = { pos: camPos, target: H.stove.add(new Vector3(0.4, 0.32, -0.4)) };
    H.ladle.isVisible = true;
    for (const c of H.ladle.getChildMeshes()) c.isVisible = true;
    H.setKadai(0, "#f2c94c");
    const stages: { line: [string, string][]; hex0: string; hex1: string; amount: number; prompt: string }[] = [
      { line: [["Mummy", "First the ghee: a big spoon, two. In my mother's house in Bhavnagar we never measured: you watch it melt and you know."]], hex0: "#f6dd8a", hex1: "#f2c94c", amount: 0.35, prompt: "Hold E to stir the ghee as it melts" },
      { line: [["Mummy", "Now the flour. Keep stirring: don't stop, or it burns. When it smells nutty and turns the colour of a temple bell, it's ready."]], hex0: "#efe2be", hex1: "#c8913f", amount: 0.75, prompt: "Hold E and keep stirring: roast the flour gold" },
      { line: [["Mummy", "Off the flame. Now the gol, grated. If you put jaggery on the flame it turns hard as stone: off the flame, always."]], hex0: "#c8913f", hex1: "#9a5a22", amount: 0.85, prompt: "Hold E to stir in the jaggery" },
    ];
    let t = 0;
    for (const st of stages) {
      await this.say(st.line);
      g.player.enabled = false;
      let u = 0;
      g.hud.setPrompt(`[E] ${tr(st.prompt)}`);
      await new Promise<void>((done) => {
        const obs = g.scene.onBeforeRenderObservable.add(() => {
          const dt = Math.min(0.05, g.scene.getEngine().getDeltaTime() / 1000);
          const held = g.input.held("interact");
          if (held) u = Math.min(1, u + dt / 4.5);
          t += dt * (held ? 1 : 0.15);
          const a = t * 5.2;
          const k = H.kadai.position;
          const stir = k.add(new Vector3(Math.cos(a) * 0.08, 0.03, Math.sin(a) * 0.07));
          rig.begin();
          // the right hand turns the ladle round the kadai; the left steadies the kadai's rim
          rig.reach(1, stir.add(new Vector3(-0.04, 0.24, -0.08)), 0.25);
          rig.shape(1, "fist");
          rig.reach(0, k.add(new Vector3(-0.2, 0.1, -0.05)), 0.2);
          rig.shape(0, "open");
          rig.look(k);
          rig.commit();
          // the ladle runs from Arjun's fist down to the bowl turning in the kadai
          const grip = m.skin?.grip(1)?.pos ?? stir.add(new Vector3(-0.04, 0.24, -0.08));
          const dir = grip.subtract(stir).normalize();
          H.ladle.rotationQuaternion ??= new Quaternion();
          Quaternion.FromUnitVectorsToRef(Vector3.Up(), dir, H.ladle.rotationQuaternion);
          H.ladle.position.copyFrom(stir).addInPlace(dir.scale(0.21));
          const c = Color3.Lerp(Color3.FromHexString(st.hex0), Color3.FromHexString(st.hex1), u);
          H.setKadai(st.amount, c.toHexString());
          if (held && Math.random() < dt * 3) g.audio.pour(0.15);
          g.hud.setPrompt(u < 1 ? `[E] ${tr(st.prompt)}  ${Math.round(u * 100)}%` : null);
          if (u >= 1) {
            g.scene.onBeforeRenderObservable.remove(obs);
            done();
          }
        });
      });
    }
    g.hud.setPrompt(null);
    rig.release();
    H.ladle.isVisible = false;
    for (const c of H.ladle.getChildMeshes()) c.isVisible = false;
    await this.say([
      ["Mummy", "Shabash! Now pour it in the thali, press it flat, and cut it while it's warm. Diamonds, the way Pappa likes."],
      ["Arjun", "It smells like every festival at once."],
      ["Mummy", "That's what ghee and gol are for, beta. Bhavnagar ni sukhdi."],
    ]);
    H.setKadai(0, "#9a5a22");
    g.cam.override = null;
    // both get up off their patlos the way they sat down
    g.player.standUp();
    this.mummy.model.setPose("none");
  }

  /** The townsfolk gather in the mandap for the aarti Arjun leads, and go after. */
  gatherTown(on: boolean) {
    const ppl = this.queuePeople.filter((n) => n !== this.seth);
    if (!ppl.length) return;
    ppl.forEach((n, i) => {
      if (on) {
        n.model.root.setEnabled(true);
        n.frozen = true;
        n.place(gatherSpot(i), 0);
        n.model.setPose("pranam");
      } else {
        n.model.setPose("none");
        n.model.root.setEnabled(false);
      }
    });
  }

  // ------------------------------------------------------------------ the town's changes
  private townChanges() {
    if (this.quests.has("darshan_for_all")) this.buildBoard();
  }

  private townLife(dt: number) {
    const g = this.g;
    if (!this.quests.has("arjun_maharaj") || this.home.inside) return;
    this.greetT -= dt;
    if (this.greetT > 0) return;
    this.greetT = 18 + Math.random() * 20;
    const w = g.peds.nearest(g.player.feet(), 7);
    if (!w || g.hud.dialogueActive) return;
    const lines = ["Jai Mahadev, Arjun Maharaj!", "Pranam, Maharaj!", "Arjun Maharaj, when is the next aarti?", "Maharaj, my son failed maths: a puja for that also?"];
    w.npc.say(lines[Math.floor(Math.random() * lines.length)], 2.6);
  }

  private buildLoom() {
    const k = new VertexKit(this.g.scene, WEAVER);
    // a pit loom: two posts, the beams, a fan of warp threads, and a half-woven shawl
    for (const z of [-0.65, 0.65]) k.box(0.08, 1.3, 0.08, 0.75, 0, z, "#6d4c41");
    k.box(0.08, 0.08, 1.4, 0.75, 1.25, 0, "#6d4c41");
    k.box(0.08, 0.08, 1.4, 0.45, 0.55, 0, "#6d4c41");
    k.box(0.08, 0.08, 1.4, 1.35, 0.55, 0, "#6d4c41");
    for (let i = 0; i < 14; i++) k.box(0.9, 0.006, 0.01, 0.9, 0.58, -0.6 + i * 0.092, i % 3 ? "#f5f0e1" : "#c0392b");
    k.box(0.45, 0.012, 1.2, 0.65, 0.585, 0, "#8e2f2f");
    k.box(0.4, 0.45, 0.9, 0, 0, 0, "#7a4e2a"); // his plank seat
    // a tin shade on four poles
    for (const [x, z] of [[-0.5, -1], [-0.5, 1], [1.7, -1], [1.7, 1]]) k.box(0.06, 2.3, 0.06, x, 0, z, "#7f8c8d");
    k.box(2.5, 0.04, 2.3, 0.6, 2.3, 0, "#95a5a6");
    k.build("loom");
    this.weaver.place(WEAVER.add(new Vector3(0.05, 0, 0)), Math.PI / 2);
  }

  // ------------------------------------------------------------------ the phone (S4)
  /**
   * Arjun's phone buzzes now and then. [Y] looks at it. In the mandir, or in the middle of
   * something, that costs a little; letting it wait at the mandir earns a little. Elsewhere it's
   * only the phone: a reel, a meme, ten minutes gone.
   */
  private phone(dt: number) {
    const g = this.g;
    if (this.phoneUntil > 0) {
      this.phoneUntil -= dt;
      if (g.input.pressed("phone")) {
        this.phoneUntil = 0;
        const inMandir = dist2D(g.player.feet(), new Vector3(0, 0, 14)) < 13 && g.player.feet().y > 0.6;
        if (inMandir || g.puja.active) g.deed("phone_temple");
        else {
          const lines = [
            "📱 A reel of a cat playing the tabla. You watch it four times.",
            "📱 The college group: 47 messages about a party. You mute it.",
            "📱 \"Forward this to 10 people or…\" You don't.",
            "📱 Mummy: \"Bring curd on the way home.\"",
          ];
          g.hud.toast(lines[Math.floor(Math.random() * lines.length)], true);
          this.clock.min += 8;
        }
      } else if (this.phoneUntil <= 0) {
        const inMandir = dist2D(g.player.feet(), new Vector3(0, 0, 14)) < 18;
        if (inMandir && g.karma.canApply("phone_ignore", g.time)) g.deed("phone_ignore");
      }
      return;
    }
    if (this.busy || g.hud.dialogueActive || g.puja.active || this.home.inside) return;
    this.phoneT -= dt;
    if (this.phoneT > 0) return;
    this.phoneT = 150 + Math.random() * 150;
    const who = ["Rohan", "the college group", "Priya", "Insta", "Cricket score"][Math.floor(Math.random() * 5)];
    this.phoneUntil = 7;
    g.audio.chime(false);
    g.hud.toast(`📳 ${who}  ·  [Y] ${tr("look")}   (${tr("or let it wait")})`, true);
  }

  // ------------------------------------------------------------------ the Seva Diary
  get diaryOpen() {
    return !!this.diary;
  }

  toggleDiary() {
    if (this.diary) return this.closeDiary();
    const g = this.g;
    const r = new Rectangle("diary");
    r.width = "720px";
    r.height = "560px";
    r.thickness = 2;
    r.color = "#8a5a2e";
    r.background = "rgba(250,240,215,0.97)";
    r.cornerRadius = 10;
    const col = new StackPanel();
    col.paddingTop = "16px";
    r.addControl(col);
    const t = (s: string, size: number, c: string, h: number, bold = false, italic = false) => {
      const tb = new TextBlock();
      tb.text = s;
      tb.fontFamily = FONT;
      tb.fontSize = size;
      tb.color = c;
      tb.height = `${h}px`;
      tb.fontWeight = bold ? "bold" : "normal";
      tb.fontStyle = italic ? "italic" : "";
      tb.textWrapping = true;
      return tb;
    };
    col.addControl(t("સેવા ડાયરી · Seva Diary", 30, "#7b3f00", 42, true));
    const pr = this.quests.progress();
    const ch = this.quests.chapter;
    col.addControl(t(ch ? `Chapter ${ch.n}: ${tr(ch.title)}  ·  ${pr.done} / ${pr.of}` : tr("Arjun's year at home"), 16, "#5a3418", 26));
    col.addControl(t(`${this.clock.label()}   ·   [J] ${tr("close")}`, 13, "#6b4a2a", 22));
    const sv = new ScrollViewer();
    sv.width = "680px";
    sv.height = "440px";
    sv.thickness = 0;
    sv.barColor = "#c8963e";
    const list = new StackPanel();
    list.width = "650px";
    const pages: DiaryEntry[] = [...this.quests.state.diary].reverse();
    if (!pages.length) list.addControl(t(tr("No pages yet. Every milestone of seva writes one."), 16, "#8a6a4a", 40, false, true));
    for (const e of pages) {
      const head = t(`Day ${e.day}  ·  ${e.tithi}  ·  ${tr(e.title)}`, 17, "#7b3f00", 30, true);
      head.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
      list.addControl(head);
      const body = t(tr(e.text), 15, "#3b2a1a", 0, false, true);
      body.resizeToFit = true;
      body.width = "640px";
      body.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
      body.paddingBottom = "14px";
      list.addControl(body);
    }
    sv.addControl(list);
    col.addControl(sv);
    g.hud.ui.addControl(r);
    this.diary = r;
  }

  closeDiary() {
    this.diary?.dispose();
    this.diary = null;
  }

  // ------------------------------------------------------------------ save
  save(): StorySave {
    return { clock: this.clock.save(), quests: this.quests.save(), inside: this.home.inside };
  }

  load(s: StorySave | undefined) {
    if (!s) return;
    this.clock.load(s.clock);
    this.quests.load(s.quests);
    this.townChanges();
    // Pappa: ill at home from the first night until his fever breaks (milestone 5's first step)
    const q = this.quests.state;
    const ill = q.chapter === "ch2" && this.quests.active && (q.milestone < 4 || (q.milestone === 4 && q.step === 0));
    this.pappaAt(ill ? "home" : "temple");
    if (s.inside) {
      this.home.inside = true;
      this.home.show(true);
      this.g.cam.distance = 2.9;
      this.g.cam.maxDist = 3.6;
      this.g.cam.height = 1.35;
    }
  }
}

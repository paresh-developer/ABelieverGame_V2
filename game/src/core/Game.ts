import { BodyContact } from "../npc/BodyContact";
import {
  Color3,
  ColorCurves,
  Engine,
  HavokPlugin,
  Mesh,
  MeshBuilder,
  PhysicsEngineV2,
  PhysicsRaycastResult,
  PointLight,
  Scene,
  StandardMaterial,
  Vector3,
} from "@babylonjs/core";
import { Dhyana } from "../activity/Dhyana";
import { PujaScene } from "../puja/PujaScene";
import { Story } from "../story/Story";
import { TempleLife } from "../activity/TempleLife";
import { AudioSynth } from "../audio/AudioSynth";
import { Voice, voiceProfile } from "../audio/Voice";
import { HEAR_RANGE, distanceGain, subtitleAlpha, type Vec3, type VoiceSource } from "../audio/SpatialVoice";
import type { PersonModel } from "../npc/PersonModel";
import { musicEnabled, nightEnabled, setNightEnabled, tr } from "../i18n/lang";
import { Npc } from "../npc/Npc";
import { StreetSense } from "../npc/StreetSense";
import { Input } from "../input/Input";
import { Interactions } from "../interaction/Interactable";
import { KarmaSystem, type DharmaConfig } from "../karma/KarmaSystem";
import rules from "../karma/dharmaRules.json";
import { AARTI_AT, SandhyaAarti, STEP } from "../mission/sandhyaAarti";
import { type Walker, Pedestrians } from "../npc/Pedestrians";
import { type Role, talkFor } from "../npc/Folk";
import { PlayerController } from "../player/PlayerController";
import { ThirdPersonCamera } from "../player/ThirdPersonCamera";
import { SaveSystem } from "../save/SaveSystem";
import { Hud } from "../ui/Hud";
import { Minimap } from "../ui/Minimap";
import { Car, type CarHit } from "../vehicle/Car";
import { Traffic } from "../vehicle/Traffic";
import { Boarding } from "../vehicle/Boarding";
import { setCharacterTextures } from "../npc/SkinnedBody";
import { Cow } from "../npc/Cow";
import { BENCHES, buildDistrict, type District } from "../world/District";
import { Landscape, SEA_Y, sandY, shoreX } from "../world/Landscape";
import { Coast } from "../world/coast/Coast";
import { Dhvaja, Wind, WindDust } from "../world/Wind";
import { River } from "../world/River";
import { POI, TEMPLE, inRect } from "../world/layout";
import { Atmosphere } from "./Atmosphere";
import { Quality, detectQuality, savedChoice } from "./Quality";
import { Laari } from "../world/Laari";
import { ShopLife } from "../world/ShopLife";
import { buyAt, counterSpot } from "../world/shopBuy";
import { SHOPS } from "../world/bazaar";
import { buildLevel } from "./Quality";
import { StreetLife } from "../world/StreetLife";
import { Animals } from "../npc/Animals";
import type { EngineSource } from "../audio/VehicleAudio";
import { TouchControls } from "../ui/TouchControls";
import { GROUP, dist2D, mat, setSignResolution } from "./helpers";
import type { GameCtx } from "./types";
import { CharacterLight } from "./CharacterLight";

type State = "start" | "play" | "paused" | "ledger" | "dead" | "end";


export class Game implements GameCtx {
  scene: Scene;
  input: Input;
  hud: Hud;
  voice = new Voice();
  river!: River;
  landscape!: Landscape;
  /** the beach, the jetty, the boats on the sea and the people on the sand */
  coast!: Coast;
  private dhvaja: Dhvaja | null = null;
  private dust!: WindDust;
  inWater = false;
  private waterT = 0;
  karma: KarmaSystem;
  audio = new AudioSynth();
  player!: PlayerController;
  car!: Car;
  cam!: ThirdPersonCamera;
  district!: District;
  interactions = new Interactions();
  atmosphere!: Atmosphere;
  /** the soft fill on the people that comes up as the daylight goes */
  charLight!: CharacterLight;
  traffic!: Traffic;
  boarding!: Boarding;
  peds!: Pedestrians;
  dhyana!: Dhyana;
  puja!: PujaScene;
  story!: Story;
  temple!: TempleLife;
  quality!: Quality;
  street!: StreetLife;
  laari!: Laari;
  /** Ratnapur Bazaar: the shops' keepers, customers, shutters and lights. */
  shops!: ShopLife;
  animals!: Animals;
  /** Where every other body is now (people, animals, the car): room checks such as the dandavat's. */
  bodiesAround: () => Vector3[] = () => [];
  private litterCarried = 0;
  touch: TouchControls | null = null;
  mission!: SandhyaAarti;
  time = 0;
  money = 200;
  health = 100;
  flags: Record<string, boolean | number> = {};
  private state: State = "start";
  /** What the game is showing (the admin page says when it is not playing). */
  get mode(): State {
    return this.state;
  }
  private minimap!: Minimap;
  private markers: Mesh[] = [];
  /** each marker's place, its beam and ring, and how far it is shown now (0 gone .. 1) */
  private markerSpots: { p: Vector3; meshes: Mesh[]; mat: StandardMaterial; k: number }[] = [];
  private aura!: Mesh;
  private auraLight!: PointLight;
  private curves = new ColorCurves();
  private atmoTimer = 0;
  /** Night blend 0..1, easing toward the Night setting. */
  private nightMix = nightEnabled() ? 1 : 0;
  private saveTimer = 0;
  private restarting = false;
  private wasBlessed = false;
  private wasLow = false;

  constructor(private engine: Engine, private canvas: HTMLCanvasElement, physics: HavokPlugin) {
    this.scene = new Scene(engine);
    this.scene.enablePhysics(new Vector3(0, -9.81, 0), physics);
    // hands and elbows stop at walls, stalls and cars (BodyContact's rays)
    BodyContact.engine = this.scene.getPhysicsEngine() as PhysicsEngineV2;
    this.scene.onDisposeObservable.addOnce(() => (BodyContact.engine = null));
    this.input = new Input(canvas);
    this.hud = new Hud(this.scene);
    // phones and tablets get the on-screen controls at once; a touchscreen laptop gets them the first time it is touched
    const useTouch = () => {
      if (this.touch) return;
      this.touch = new TouchControls(this.input, canvas, {
        prana: () => this.player?.pranaUnlocked ?? false,
        choices: () => this.hud.choiceCount,
        choiceAnchor: () => this.hud.dialogueAnchor(),
        pujaTop: () => this.puja?.panelTop() ?? null,
      });
      this.hud.touch = true;
      // a tap on the "[E] Talk to Pandit-ji" prompt is a press of its key
      this.hud.onPromptTap = (key) => {
        const code = /^\d$/.test(key) ? `Digit${key}` : `Key${key.toUpperCase()}`;
        this.input.virtualDown(code);
        this.input.virtualUp(code);
      };
      this.minimap?.setTouchLayout(true);
    };
    if (TouchControls.wanted()) useTouch();
    else window.addEventListener("touchstart", useTouch, { once: true, passive: true });
    this.karma = new KarmaSystem(rules as DharmaConfig);
    this.build();
  }

  private physics() {
    return this.scene.getPhysicsEngine() as PhysicsEngineV2;
  }

  // ------------------------------------------------------------------ build

  private build() {
    const scene = this.scene;
    this.atmosphere = new Atmosphere(scene);
    this.charLight = new CharacterLight(scene);
    const choice = savedChoice();
    const lowGfx = (choice === "auto" ? detectQuality(this.engine) : choice) === "low";
    // voices are panned with HRTF on a desktop, the lighter equal-power panning on low graphics and phones
    const panning = lowGfx || TouchControls.wanted() ? "equalpower" : "HRTF";
    this.voice.setPanning(panning);
    this.audio.setPanning(panning);
    setSignResolution(lowGfx ? 0.5 : 1);
    Cow.lowDetail = lowGfx;
    setCharacterTextures(lowGfx);
    this.district = buildDistrict(scene, lowGfx);
    this.street = new StreetLife(scene, lowGfx);
    // the sabzi-wala's laari goes door to door down the homes' lane, on the paving in front of the
    // doors (between the garden's edge at x 26.8 and the house fronts at 29), never on the lawns
    this.laari = new Laari(scene, lowGfx, { x: 27.95, z0: -42, z1: 38, doors: [-36, -19, -2, 15, 32] });
    // his calls carry down the lane: loud beside the cart, fainter as Arjun walks off, unheard past 30 m (his
    // talk with the customers, past 16 m); placed at his head, so they are heard from his side of the lane
    this.laari.call = (text, _at, loud) => {
      if (this.hud.dialogueActive || this.state !== "play") return;
      this.voice.speak(text, voiceProfile("Sabzi-wala", false), () => {}, false, 1, { at: mouthOf(this.laari.vendor), range: loud ? 30 : 16 });
    };
    this.district.shadowCasters.push(...this.street.casters);
    this.animals = new Animals(scene, this.audio, lowGfx, () => this.scene.activeCamera?.position ?? Vector3.Zero());
    this.river = new River(scene);
    this.landscape = new Landscape(scene, lowGfx);
    this.coast = new Coast(scene, lowGfx, this.landscape);
    const flag = scene.getMeshByName("dhvaja") as Mesh | null;
    if (flag) this.dhvaja = new Dhvaja(scene, flag);
    this.dust = new WindDust(scene, lowGfx);

    this.cam = new ThirdPersonCamera(scene, this.input);
    this.player = new PlayerController(scene, this.input, this.cam, POI.spawn, POI.spawnYaw);
    // idle antics: left alone, Arjun hums, meditates, warms up...
    this.player.model.onAntic = (cue) => {
      if (cue === "hum") this.audio.hum(11);
      else if (cue === "hum-end") this.audio.stopHum();
      else if (cue === "clap") this.audio.clap(0.12);
      else if (cue === "om") this.audio.startDhyana();
      else if (cue === "om-end") this.audio.stopDhyana();
    };
    this.player.onHardLanding = (impact) => this.hurt((impact - 9) * 6, "fall");

    this.car = new Car(scene, this.input, POI.car, POI.carYaw);
    this.car.onHit = (h) => this.onCarHit(h);
    this.car.onHorn = () => this.onHorn();

    this.traffic = new Traffic(scene, lowGfx);
    this.traffic.honk = (p) => {
      // heard from the car that honks: its own volume close by, fading over 45 m, panned
      this.audio.at(p.clone(), 45).horn(0.18, 0.3, 0.9 + Math.random() * 0.2);
    };
    this.peds = new Pedestrians(scene, lowGfx);
    this.peds.playerAim = () => this.player.benchAim;
    // people getting on and off the S.T. bus, the auto and the car at their stops
    this.boarding = new Boarding(scene, this.traffic, this.peds, lowGfx);
    // what people on foot keep clear of: Arjun's car (parked or driven) and the traffic
    // (yaw: the way each one is moving, so a car reversing at someone is seen coming too)
    StreetSense.vehicles = () => [
      { pos: this.car.position, yaw: this.car.yaw + (this.car.speed < 0 ? Math.PI : 0), halfL: 1.9, halfW: 0.88, speed: Math.abs(this.car.speed) },
      ...this.traffic.cars.map((c) => ({ pos: c.collider.position, yaw: c.yaw + (c.speed < 0 ? Math.PI : 0), halfL: c.model.length / 2, halfW: c.model.width / 2, speed: Math.abs(c.speed) })),
    ];
    // ...and everyone on foot leaps out of the way of one coming at them
    Npc.vehicles = StreetSense.vehicles;

    this.mission = new SandhyaAarti(this);
    this.mission.spawn();
    // the bazaar: the mission's chaiwala, flower-seller and dairyman keep their shops when the mission doesn't need them
    this.shops = new ShopLife(scene, lowGfx, lowGfx ? "low" : buildLevel(this.engine), {
      chai: this.mission.chaiwala,
      flowers: this.mission.flowerSeller,
      dairy: this.mission.dairyman,
    });
    this.shops.missionHas = (id) => this.mission.keeperBusy(id);
    this.shops.setArjun(this.player.model);
    this.temple = new TempleLife(this, this.mission, lowGfx);
    this.hookVoices();
    this.registerGhat();
    this.registerChabutro();
    this.registerDhyana();
    this.registerPuja();
    this.registerSwachhta();
    this.registerTalk();
    this.registerSabzi();
    this.registerShops();
    this.registerBenches();
    this.story = new Story(this, lowGfx);
    this.bodiesAround = () => [
      ...this.peds.onFoot().map((n) => n.position),
      ...this.boarding.npcs().map((n) => n.position),
      ...this.mission.npcs().map((n) => n.position),
      ...this.temple.npcs().map((n) => n.position),
      ...this.coast.npcs().map((n) => n.position),
      ...this.animals.obstacles(),
      this.car.position,
    ];
    this.traffic.obstacles = () => {
      const o: Vector3[] = [this.car.position];
      if (!this.player.inVehicle) o.push(this.player.feet());
      // (not those riding: the bus would stop for its own passengers)
      for (const n of this.peds.onFoot()) o.push(n.position);
      o.push(...this.boarding.onFoot());
      o.push(...this.mission.trafficObstacles());
      o.push(...this.animals.obstacles());
      return o;
    };

    // shadows + post-processing, by quality level (phones: only people and vehicles cast shadows)
    const dynamicCasters = () =>
      [
        ...this.player.model.meshes(),
        ...this.car.model.root.getChildMeshes(),
        ...this.traffic.meshes(),
        ...this.peds.npcs().flatMap((n) => n.model.meshes()),
        ...this.boarding.npcs().flatMap((n) => n.model.meshes()),
        ...this.mission.npcs().flatMap((n) => n.model.meshes()),
        ...this.temple.npcs().flatMap((n) => n.model.meshes()),
        ...this.animals.meshes(),
        ...this.laari.casters(),
        ...this.coast.npcs().flatMap((n) => n.model.meshes()),
        ...this.shops.casters(),
      ] as Mesh[];
    this.quality = new Quality(this.engine, scene, this.cam.camera, this.atmosphere, this.atmosphere.sunDisc, dynamicCasters, () => [...this.district.shadowCasters] as Mesh[]);
    const QL: Record<string, string> = { auto: "Auto", low: "Low", medium: "Medium", high: "High" };
    this.hud.graphics = {
      label: () => (this.quality.choice === "auto" ? `Auto (${QL[this.quality.level]})` : QL[this.quality.choice]),
      cycle: () => {
        const order = ["auto", "low", "medium", "high"] as const;
        this.quality.set(order[(order.indexOf(this.quality.choice) + 1) % order.length]);
      },
    };

    // spiritual aura (visible when blessed)
    this.aura = MeshBuilder.CreateTorus("aura", { diameter: 1.3, thickness: 0.06, tessellation: 32 }, scene);
    this.aura.material = mat(scene, "#ffd54f", { emissive: 1, alpha: 0.75 });
    this.aura.isVisible = false;
    this.auraLight = new PointLight("auraLight", Vector3.Zero(), scene);
    this.auraLight.diffuse = new Color3(1, 0.8, 0.4);
    this.auraLight.range = 4;
    this.auraLight.intensity = 0;

    // image processing: SH drives saturation + vignette
    const ip = scene.imageProcessingConfiguration;
    ip.colorCurvesEnabled = true;
    ip.colorCurves = this.curves;
    ip.vignetteEnabled = true;
    ip.vignetteColor.set(0.1, 0.05, 0.02, 1);
    ip.vignetteWeight = 1.2;
    ip.contrast = 1.08;
    ip.exposure = 1.05;
    ip.toneMappingEnabled = true;

    this.minimap = new Minimap(this.hud.ui, !!this.touch);
    scene.activeCamera = this.cam.camera;
    scene.skipPointerMovePicking = true;

    scene.onBeforeRenderObservable.add(() => this.tick());
    // Esc while the mouse is captured releases the lock without a keydown: treat that as pause.
    // Leaving the window (another tab or app, the admin page) also releases it: that is not a pause,
    // the game just keeps going. Look a moment later, once the browser has said where the focus went.
    let lockedSince = 0;
    document.addEventListener("pointerlockchange", () => {
      if (this.input.locked) {
        lockedSince = performance.now();
        return;
      }
      const heldLongEnough = lockedSince > 0 && performance.now() - lockedSince > 400;
      lockedSince = 0;
      if (!heldLongEnough) return;
      setTimeout(() => {
        const left = document.hidden || !document.hasFocus();
        if (!left && !this.input.locked && this.state === "play" && !this.hud.dialogueActive) this.pause();
      }, 150);
    });
    this.showStart();
  }

  setMarkers(points: Vector3[]) {
    this.minimap.setMarkers(points);
    for (const m of this.markers) m.dispose();
    for (const s of this.markerSpots) s.mat.dispose();
    this.markers = [];
    this.markerSpots = [];
    for (const p of points) {
      // saffron light beam (the 2020 prototype used mission lights too)
      const beam = MeshBuilder.CreateCylinder("beam", { diameter: 1.4, height: 60, tessellation: 12 }, this.scene);
      beam.position.set(p.x, 30, p.z);
      const m = new StandardMaterial("beamMat", this.scene);
      m.emissiveColor = new Color3(1, 0.62, 0.15);
      m.disableLighting = true;
      m.alpha = 0.4;
      m.fogEnabled = false;
      beam.material = m;
      beam.isPickable = false;
      this.markers.push(beam);
      // glowing ring on the ground, visible even under roofs
      const ring = MeshBuilder.CreateTorus("markerRing", { diameter: 2.2, thickness: 0.12, tessellation: 32 }, this.scene);
      ring.position.set(p.x, p.y + 0.08, p.z);
      ring.material = m;
      this.markers.push(ring);
      this.markerSpots.push({ p: p.clone(), meshes: [beam, ring], mat: m, k: 1 });
    }
  }

  /**
   * The beam and ring lead Arjun to the place; once he is there they fade out (the conversation and its gestures are
   * seen without a column of light through them), and they stay away while anyone is talking or a scene plays.
   * Walked away again with the task still open, they come back.
   */
  private markerTick(dt: number) {
    if (!this.markerSpots.length) return;
    const f = this.player.feet();
    const busy = this.hud.dialogueActive || !!this.cam.override || this.puja.active;
    for (const s of this.markerSpots) {
      const d = Math.hypot(f.x - s.p.x, f.z - s.p.z);
      const want = busy || d < 6 ? 0 : d > 9 ? 1 : (d - 6) / 3;
      s.k += (want - s.k) * Math.min(1, dt * (want < s.k ? 4 : 1.5));
      s.mat.alpha = 0.4 * s.k;
      const on = s.k > 0.02;
      for (const m of s.meshes) if (m.isEnabled() !== on) m.setEnabled(on);
    }
  }

  // ------------------------------------------------------------------ state

  private showStart() {
    this.state = "start";
    this.physics().setTimeStep(0);
    this.input.allowPointerLock = false;
    this.cam.override = { pos: new Vector3(-26, 16, -42), target: new Vector3(0, 8, 12) };
    this.hud.setObjective("");
    const has = SaveSystem.has();
    this.hud.showStart(
      has,
      () => {
        SaveSystem.clear();
        this.newGame();
      },
      () => this.continueGame(),
    );
  }

  private enterPlay() {
    this.hud.closeOverlay();
    this.audio.start();
    // the recorded voices join the game's audio graph: from now on they are placed and panned
    const raw = this.audio.raw();
    if (raw) this.voice.attach(raw.ctx);
    this.cam.override = null;
    this.state = "play";
    this.physics().setTimeStep(1 / 60);
    this.input.allowPointerLock = true;
    this.canvas.focus();
    this.canvas.requestPointerLock?.()?.catch?.(() => undefined);
  }

  private newGame() {
    this.karma.reset();
    this.flags = {};
    this.money = 200;
    this.health = 100;
    this.time = 0;
    this.player.teleport(POI.spawn, POI.spawnYaw);
    this.cam.yaw = POI.spawnYaw;
    this.mission.begin(STEP.MEET);
    this.enterPlay();
    this.hud.showBanner("Ratnapur · golden hour", 3);
  }

  private continueGame() {
    const d = SaveSystem.load();
    if (!d) return this.newGame();
    this.karma.load(d.karma);
    this.flags = d.flags ?? {};
    this.money = d.money;
    this.health = d.health;
    this.time = d.clock ?? 0;
    this.player.teleport(new Vector3(d.player.x, d.player.y, d.player.z), d.player.yaw);
    this.cam.yaw = d.player.yaw;
    if (this.flags.blessed) this.player.pranaUnlocked = true;
    // a finished mission stays finished (free roam); one under way picks up before the aarti
    const step = d.missionStep >= STEP.DONE ? STEP.DONE : Math.min(d.missionStep, STEP.RETURN);
    this.mission.begin(step);
    this.story.load(d.story as Parameters<Story["load"]>[0]);
    this.atmoTimer = 0;
    this.atmosphere.set(Math.min(1, this.time / AARTI_AT), this.nightMix);
    this.wasBlessed = this.karma.blessed;
    this.wasLow = this.karma.low;
    this.enterPlay();
    this.hud.showBanner("Welcome back", 2);
  }

  private pause() {
    if (this.state !== "play") return;
    this.state = "paused";
    this.physics().setTimeStep(0);
    this.input.allowPointerLock = false;
    this.input.releasePointer();
    this.hud.showPause(
      () => this.enterPlay(),
      () => this.restart(),
    );
  }

  private toggleLedger() {
    if (this.state === "play") {
      this.state = "ledger";
      this.physics().setTimeStep(0);
      this.input.allowPointerLock = false;
      this.input.releasePointer();
      const s = this.karma.state;
      this.hud.showLedger(s.ledger, s.punya, s.paap, s.sh, undefined, () => {
        if (this.state === "ledger") this.enterPlay();
      });
    } else if (this.state === "ledger") {
      this.enterPlay();
    }
  }

  /**
   * The mission is complete: a banner at the top and Pandit-ji's word, then the game goes on.
   * Arjun stays free in Ratnapur (it used to end on the ledger screen with him stuck at the rail);
   * the ledger is on Tab, and a new journey from the pause menu.
   */
  finish() {
    const blessed = this.karma.blessed;
    const priestWordEn = blessed
      ? "Pandit-ji places his hand on your head: “Shiva walks with you, beta.”"
      : this.karma.low
        ? "Pandit-ji looks at you quietly: “Come back tomorrow, beta. The flame waits.”"
        : "Pandit-ji smiles: “Good. Keep walking towards the light.”";
    this.hud.showBanner(tr("Mission complete: Sandhya Aarti Seva"), 5);
    this.hud.toast(`${tr(this.karma.verdict().title)}
${tr(priestWordEn)}`, blessed || !this.karma.low);
    this.audio.chime(true);
    this.save();
  }

  /** Wipe the save and reload; nothing may save again on the way out (a late autosave used to
   * bring back finished encounters, e.g. the cow, after "Restart mission"). */
  private restart() {
    this.restarting = true;
    SaveSystem.clear();
    location.reload();
  }

  save() {
    if (this.restarting) return;
    if (this.state !== "play" && this.state !== "ledger" && this.state !== "paused") return;
    const p = this.player.inVehicle ? this.car.exitPoint() : this.player.feet();
    SaveSystem.save({
      karma: this.karma.state,
      money: this.money,
      health: this.health,
      missionStep: this.mission.step,
      flags: this.flags,
      player: { x: p.x, y: this.story?.home.inside ? p.y + 0.05 : Math.max(p.y, 0.05), z: p.z, yaw: this.player.yaw },
      clock: this.time,
      story: this.story?.save(),
    });
  }

  // ------------------------------------------------------------------ gameplay hooks

  deed(ruleId: string) {
    const e = this.karma.apply(ruleId, this.time);
    if (!e) return;
    const good = e.punya > 0;
    this.hud.toast(`${good ? "✦" : "✕"} ${e.sh >= 0 ? "+" : ""}${e.sh} Spiritual Health\n${e.label}`, good);
    this.audio.chime(good);
    // it shows on his face (a big kindness a grin, running someone down shock), and on the faces of those who saw
    const shock = ruleId === "hit_person" || ruleId === "hit_animal" || ruleId === "hit_dog";
    this.player.model.express(good ? (e.sh >= 8 ? "grin" : "happy") : shock ? "surprised" : "sad", 2.5);
    this.witnesses(good, e.sh);
    if (this.karma.blessed && !this.wasBlessed && !this.player.pranaUnlocked) {
      this.hud.toast("Your spirit glows. Seek Aashirvad from Pandit-ji or Sadhu Baba.", true);
    }
    if (this.karma.low && !this.wasLow) this.hud.showBanner("Your mind feels clouded…", 3);
    this.wasBlessed = this.karma.blessed;
    this.wasLow = this.karma.low;
    this.save();
  }

  /** People near by react to a deed: a smile (a warm one for a big kindness), or a cross or doubtful look. */
  private witnesses(good: boolean, sh: number) {
    const at = this.player.capsule.position;
    let n = 0;
    for (const w of this.peds.walkers) {
      const npc = w.npc;
      if (n >= 3 || npc.fallenTimer > 0 || !npc.model.root.isEnabled()) continue;
      const dx = npc.position.x - at.x, dz = npc.position.z - at.z;
      if (dx * dx + dz * dz > 81) continue;
      n++;
      const kind = good ? (sh >= 10 && n === 1 ? "love" : "happy") : n % 2 ? "angry" : "skeptical";
      // (a beat later than the deed: they notice it)
      setTimeout(() => npc.model.express(kind, 2.5), 250 + n * 200);
    }
  }

  /** The background score: quiet under play, softer under dialogue and in menus, silent for the
   *  aarti and meditation (their own music) and as a blaring auto radio comes near. */
  private scoreTick(radio: number) {
    const score = this.audio.score;
    if (!score) return;
    let v = musicEnabled() && !this.audio.sacredMusic ? 1 : 0;
    if (this.state !== "play") v *= 0.6;
    if (this.hud.dialogueActive) v *= 0.45;
    v *= Math.max(0, 1 - radio * 2.5);
    score.set(v);
  }

  /** The auto's FM radio: loud close by, gone at 35 m; panned to where it is from the camera. */
  /** Sky, night blend and lamps (also runs in the menus, so the Night toggle shows at once). */
  private skyTick(dt: number) {
    // after the first evening the day clock runs the sky (the sun's real path, the weather)
    if (this.story?.running) {
      this.atmoTimer -= dt;
      if (this.atmoTimer <= 0) {
        this.atmoTimer = 0.5;
        const k = this.story.skyState();
        this.nightMix = k.night;
        this.atmosphere.set(k.p, k.night, k.sun, k.overcast);
        this.charLight.setSky(k.p, k.night, k.overcast);
        const dark = Atmosphere.dark;
        for (const l of this.district.lamps) l.intensity = 0.6 + dark * 1.4;
        this.district.streetLights.setLevel(dark * dark * (3 - 2 * dark));
      }
      this.district.streetLights.update(this.focus());
      return;
    }
    const target = nightEnabled() ? 1 : 0;
    const p = Math.min(1, this.time / AARTI_AT);
    this.atmoTimer -= dt;
    const fading = this.nightMix !== target;
    if (fading) this.nightMix = target > this.nightMix ? Math.min(1, this.nightMix + dt / 2.5) : Math.max(0, this.nightMix - dt / 2.5);
    if (fading || this.atmoTimer <= 0) {
      this.atmoTimer = 1;
      this.atmosphere.set(p, this.nightMix);
      this.charLight.setSky(p, this.nightMix);
      for (const l of this.district.lamps) l.intensity = 0.6 + Math.max(p, this.nightMix) * 1.4;
      // street lamps: on at night, and coming on through the aarti dusk
      const dusk = Math.min(1, Math.max(0, (p - 0.7) / 0.3));
      this.district.streetLights.setLevel(Math.max(this.nightMix, dusk * dusk * (3 - 2 * dusk)));
    }
    this.district.streetLights.update(this.focus());
  }

  private radioTick() {
    const radio = this.audio.radio;
    if (!radio) return;
    const near = this.traffic.nearestRadio(this.focus());
    this.scoreTick(near ? Math.max(0, 1 - near.d / 35) ** 2 : 0);
    if (!near) return radio.set(0, 0);
    radio.tune(near.car.station, near.car.kind === "auto" ? "auto" : "car");
    // an auto's radio blares; a car stereo behind glass carries less far
    const level = Math.max(0, 1 - near.d / (near.car.kind === "auto" ? 35 : 22)) ** 2;
    const cam = this.scene.activeCamera;
    let pan = 0;
    if (cam && level > 0) {
      const to = near.car.model.root.position.subtract(cam.position);
      const right = Vector3.Cross(Vector3.Up(), cam.getForwardRay().direction).normalize();
      pan = Vector3.Dot(to.normalize(), right) * 0.8;
    }
    radio.set(level, pan);
  }

  focus() {
    return this.player.inVehicle ? this.car.position.subtract(new Vector3(0, 0.6, 0)) : this.player.feet();
  }

  driving() {
    return this.player.inVehicle;
  }

  private onHorn() {
    this.audio.at(this.car.position.clone(), 45).horn(0.3);
    if (inRect(this.car.position, TEMPLE.compound, 14)) this.deed("honk_temple");
  }

  /** Dialogue lines and nearby speech bubbles are spoken aloud, and the speaker's mouth moves. */
  private hookVoices() {
    const models = () => [this.player.model, this.laari.vendor, ...this.shops.npcs().map((n) => n.model), ...this.mission.npcs().map((n) => n.model), ...this.temple.npcs().map((n) => n.model), ...this.peds.npcs().map((n) => n.model)];
    this.hud.onLine = (speaker, text) => {
      for (const m of models()) m.talking = false;
      if (!speaker) {
        this.voice.stop();
        return;
      }
      // street talk is labelled by role ("Ben", "Kaka", "Ba"): the speaker is whoever Arjun is talking to
      // (matching the label against names would find "Business3" for "Ba")
      // Arjun's family: "Pappa" is Pandit-ji (on the phone only his voice), "Mummy" is Sundariben
      const ALIAS: Record<string, string> = { Pappa: "Pandit-ji", "Pappa (phone)": "Pandit-ji" };
      const who = ALIAS[speaker] ?? speaker;
      const phone = speaker === "Pappa (phone)";
      const story = this.story ? [this.story.mummy.model, this.story.weaver.model, this.story.neighbour.model] : [];
      const m = phone ? undefined : this.peds.talking?.npc.model ?? [...models(), ...story].find((x) => x.spec.name === who || x.spec.name.startsWith(who));
      if (m) m.talking = true;
      // whoever speaks turns to face Arjun first
      const npc = this.mission.npcs().find((n) => n.model === m);
      if (npc && npc.model.pose === "none" && dist2D(npc.position, this.focus()) < 6) void npc.turnTo(this.focus());
      // Arjun's own conversation: heard from where the other person stands, but never too faint to follow
      // (his own lines, and a phone call, have no place: centred)
      const src: VoiceSource = { own: true, at: m && who !== "Arjun" && m !== this.player.model ? mouthOf(m) : undefined };
      this.voice.speak(text, voiceProfile(who, m?.spec.female ?? speaker === "Mummy"), () => {
        if (m) m.talking = false;
      }, true, phone ? 0.8 : 1, src);
    };
    // speech bubbles, the katha, the havan's mantras, street talk, shopkeepers calling out: heard from the
    // speaker's head, louder near, fading away (too far to be heard, not spoken at all)
    Npc.onSay = (npc, text) => {
      // (nor during Arjun's own puja: the havan's chant from outside began between Pandit-ji's mantras and was cut off
      // by the next one mid-word; the bubbles still show)
      if (this.hud.dialogueActive || this.state !== "play" || this.puja.active) return;
      this.voice.speak(text, voiceProfile(npc.name, npc.model.spec.female), () => {}, false, 1, { at: mouthOf(npc.model) });
    };
    // a passing line's bubble is shown while the voice can be heard and fades with it
    Npc.hearing = (p) => subtitleAlpha(distanceGain(Math.hypot(p.x - this.ears.x, p.y + 1.5 - this.ears.y, p.z - this.ears.z), HEAR_RANGE));
  }

  /** Where Arjun hears from: his head (or, driving, the car's cabin). */
  private ears: Vec3 = { x: 0, y: 0, z: 0 };

  /** Every frame: the ears of the voices and of the world's sounds follow the camera; distance is measured from Arjun. */
  private voiceTick() {
    const cam = this.scene.activeCamera;
    if (!cam || !this.player) return;
    const f = this.focus();
    this.ears = { x: f.x, y: f.y + (this.player.inVehicle ? 1.6 : 1.55), z: f.z };
    const pose = { position: cam.globalPosition, forward: cam.getDirection(Vector3.Forward()), up: cam.getDirection(Vector3.Up()) };
    this.voice.update(pose, this.ears);
    this.audio.update(pose, this.ears);
  }

  // ------------------------------------------------------------------ river

  /** Wading slows Arjun; feet and wheels throw splashes and ripples; the stream is heard when near. */
  private updateWater(dt: number) {
    const driving = this.player.inVehicle;
    const feet = driving ? this.car.position : this.player.feet();
    // in the sea: the bed is under the waterline (wading in the surf)
    // (not up on the jetty's deck, over the water)
    const seaDepth = feet.y < SEA_Y + 0.6 ? SEA_Y - sandY(feet.x, feet.z) : 0;
    const edge = seaDepth > 0.02 ? -seaDepth : this.river.edgeDistance(feet);
    this.inWater = !driving && edge < 0;
    this.player.speedScale = this.inWater ? 0.62 : 1;
    this.waterT -= dt;
    if (edge < 0 && this.waterT <= 0) {
      const sp = driving ? Math.abs(this.car.speed) : this.player.speed;
      if (sp > 0.3) {
        this.waterT = driving ? 0.12 : 0.36;
        this.river.ripple(feet.x, feet.z, 1);
        this.river.splashAt(feet, driving ? 40 : 12, driving ? 1.7 : 0.7);
        this.audio.splash(driving ? 1.2 : 0.55);
      } else {
        this.waterT = 1.4;
        this.river.ripple(feet.x, feet.z, 0.4);
      }
    }
    const f = this.focus();
    const near = this.river.edgeDistance(f);
    // heard as you come near: full at the bank, gone 15 m away; and from the water's side
    this.audio.setRiverLevel(Math.pow(Math.max(0, 1 - Math.max(0, near) / 15), 2), this.riverPoint(f));
    // the breeze (all around) and the surf (from the shore's side)
    const surf = this.landscape.surfNear(f);
    this.audio.setWind(Wind.gust, driving ? 0.25 : 0.55 + 0.45 * surf);
    this.audio.setSea(Math.pow(surf, 1.4) * (driving ? 0.5 : 1), this.landscape.wavePhase, { x: shoreX(f.z), y: SEA_Y, z: f.z });
    this.dust.update(f, driving);
  }

  /** The nearest point of the river's water to p (where the stream is heard from). */
  private riverPoint(p: Vector3): Vec3 {
    const n = this.river.nearest(p);
    const sm = n.sample;
    const off = Math.max(-sm.w, Math.min(sm.w, n.off));
    return { x: sm.p.x + sm.n.x * off, y: sm.p.y, z: sm.p.z + sm.n.z * off };
  }

  /** The nearest vehicle in the traffic to p (where the town's hum is heard from), or null. */
  private nearestTraffic(p: Vector3): Vec3 | null {
    let best: Vec3 | null = null;
    let bd = Infinity;
    for (const c of this.traffic.cars) {
      const q = c.model.root.position;
      const d = dist2D(q, p);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
    return best;
  }

  /** Sit on any bench in town: watch the evening go by. Move to get up. */
  private registerBenches() {
    let near: (typeof BENCHES)[number] | null = null;
    const far = new Vector3(0, -999, 0);
    const SIT_LINES = [
      "The bells of the mandir ring out across the courtyard.",
      "A breeze off the sea stirs the peepal leaves.",
      "People come and go: a pranam, a few words, a smile.",
      "For a moment, nothing needs doing.",
    ];
    this.interactions.add({
      id: "bench",
      pos: () => {
        near = null;
        if (this.player.seated || this.player.inVehicle) return far;
        const f = this.player.feet();
        let bd = 1.5;
        for (const b of BENCHES) {
          const d = Math.hypot(b.x - f.x, b.z - f.z);
          if (d < bd) {
            bd = d;
            near = b;
          }
        }
        return near ? new Vector3(near.x, near.y, near.z) : far;
      },
      radius: 1.5,
      label: () => (near && this.benchPlace(near) ? "[E] Sit on the bench" : null),
      act: () => {
        const b = near;
        const at = b && this.benchPlace(b);
        if (!b || !at) return;
        void this.player.sitAt(at.x, at.z, b.rotY + Math.PI, b.y);
        this.hud.toast(tr(SIT_LINES[Math.floor(Math.random() * SIT_LINES.length)]) + "\n" + tr("(move to stand up)"), true);
      },
    });
  }

  /** Where on a bench Arjun sits: of its middle and its two ends, the free one (nobody sitting or standing within
   *  half a metre of it) nearest him; null when it is full. (He was always put in its middle, onto whoever sat there.) */
  private benchPlace(b: (typeof BENCHES)[number]) {
    const yaw = b.rotY + Math.PI;
    const f = this.player.feet();
    let best: Vector3 | null = null, bd = Infinity;
    for (const o of [0, -0.6, 0.6]) {
      const p = new Vector3(b.x + Math.cos(yaw) * o, b.y, b.z - Math.sin(yaw) * o);
      if (Npc.all.some((n) => !n.model.root.isDisposed() && n.model.root.isEnabled() && Math.abs(n.position.y - p.y) < 1 && dist2D(n.position, p) < 0.5)) continue;
      // (nor one somebody is on the way to)
      if (this.peds.benchTaken(p)) continue;
      const d = dist2D(f, p);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  /** Stop anyone on the street and talk: everyone has something to say, by who they are. */
  private registerTalk() {
    let who: Walker | null = null;
    const far = new Vector3(0, -999, 0);
    const NAMES: Record<Role, [string, string]> = {
      kid: ["Schoolboy", "Schoolgirl"],
      business: ["Businessman", "Businesswoman"],
      labourer: ["Labourer", "Labourer"],
      poor: ["Baba", "Amma"],
      tourist: ["Traveller", "Traveller"],
      elder: ["Kaka", "Ba"],
      towns: ["Bhai", "Ben"],
      shopkeeper: ["Kaka", "Ben"],
      villager: ["Kaka", "Ba"],
    };
    const PROMPT: Record<Role, string> = {
      kid: "[E] Talk to the schoolchildren",
      business: "[E] Talk to the businessman",
      labourer: "[E] Talk to the labourer",
      poor: "[E] Talk to Baba",
      tourist: "[E] Talk to the travellers",
      elder: "[E] Talk to the elder",
      towns: "[E] Talk",
      shopkeeper: "[E] Talk to the shopkeeper",
      villager: "[E] Talk to Kaka",
    };
    this.interactions.add({
      id: "talk",
      pos: () => {
        who = this.player.inVehicle || this.hud.dialogueActive ? null : this.peds.nearest(this.player.feet(), 2.1);
        return who ? who.npc.position : far;
      },
      radius: 2.1,
      label: () => (who ? PROMPT[who.role] : null),
      act: async () => {
        const w = who;
        if (!w) return;
        const npc = w.npc;
        this.peds.talking = w;
        npc.target = null;
        void npc.turnTo(this.player.feet());
        const d = npc.position.subtract(this.player.feet());
        this.player.yaw = Math.atan2(d.x, d.z);
        this.player.enabled = false;
        // (sitting, on a bench or the ground, they talk from where they sit: the talking pose stood a passer-by
        // resting on a bench straight up off it)
        const sits = w.seated || ["bench", "sit", "squat"].includes(npc.model.pose);
        if (!sits) npc.model.setPose("talk");
        const speaker = NAMES[w.role][w.female ? 1 : 0];
        const t = talkFor(w.role, w.female, w.flavour);
        try {
          const pick = await this.hud.dialogue(
            t.lines.map((text) => ({ speaker, text })),
            t.options.map((o) => ({ label: o.label, hint: o.hint })),
          );
          const o = t.options[pick] ?? t.options[t.options.length - 1];
          if (o.cost) {
            if (this.money < o.cost) {
              this.hud.toast(`Not enough money (need ₹${o.cost})`, false);
              return;
            }
            this.money -= o.cost;
          }
          if (o.deed === "elder_feet") {
            this.player.model.setPose("pranam");
            setTimeout(() => this.player.model.pose === "pranam" && this.player.model.setPose("none"), 1800);
          } else if (o.cost) {
            this.player.model.setPose("give");
            setTimeout(() => this.player.model.pose === "give" && this.player.model.setPose("none"), 1400);
          }
          if (o.reply !== "…") await this.hud.dialogue([{ speaker, text: o.reply }]);
          if (o.deed && this.karma.canApply(o.deed, this.time)) this.deed(o.deed);
        } finally {
          this.player.enabled = true;
          this.peds.talking = null;
          if (!sits && npc.model.pose === "talk") npc.model.setPose("none");
          if (w.seated) npc.model.setPose(w.rest ?? "sit");
          npc.pauseT = 0.6;
        }
      },
    });
  }

  /** The bazaar's clock hour: the story's day clock once it runs; through Mission 1, golden hour darkening to the
   *  aarti's dusk (the tube lights come on as the street lamps do). */
  private bazaarHour() {
    if (this.story?.clock.running) return this.story.clock.hour;
    return 17.4 + 1.5 * Math.min(1, this.time / AARTI_AT);
  }

  /** Every shop's counter: [E] to buy what it sells (the mission's garland, ghee and chai have their own prompts,
   *  which win while they are wanted). */
  private registerShops() {
    for (const d of SHOPS) {
      if (!this.shops.brain.shop(d.id)) continue;
      this.interactions.add({
        id: `shop_${d.id}`,
        pos: () => counterSpot(d.id),
        radius: 1.5,
        label: () => (this.player.inVehicle || this.hud.dialogueActive || !this.shops.brain.canEngage(d.id) ? null : `[E] ${tr("Buy at")} ${d.title[0]}`),
        act: () => void buyAt(this, this.shops, d.id).then(() => this.save()),
      });
    }
  }

  /** The sabzi-wala's laari: step up to it ([E]) to ask the price or buy the day's sabzi for Mummy. */
  private registerSabzi() {
    const L = this.laari;
    this.interactions.add({
      id: "sabzi",
      pos: () => L.counter(),
      radius: 1.9,
      label: () => (this.player.inVehicle || this.hud.dialogueActive || !L.lane.canEngage() ? null : `[E] ${tr("Buy sabzi for Mummy")}`),
      act: async () => {
        const lane = L.lane;
        if (!lane.canEngage()) return;
        lane.engage();
        this.player.enabled = false;
        const v = L.vendor.root.position;
        const feet = this.player.feet();
        this.player.yaw = Math.atan2(v.x - feet.x, v.z - feet.z);
        const tomato = lane.vegHere() === "tomato";
        const name = tomato ? "tamatar" : "pyaaz";
        const price = tomato ? 40 : 30;
        const speaker = "Sabzi-wala";
        try {
          const pick = await this.hud.dialogue(
            [{ speaker, text: `Arre Arjun bhai! Kem cho? Aaj ${name} ekdum taaza hain. ${price} rupaye kilo.` }],
            [
              { label: `Ek kilo ${name}, Mummy ke liye`, hint: `₹${price}` },
              { label: "Ek kilo, aur chhutta rakh lo, bhaiya", hint: `₹${price + 10}` },
              { label: `${price - 15} mein do, warna nahi lena`, hint: `₹${price - 15}` },
              { label: "Kuch nahi, bas dekh raha tha" },
            ],
          );
          const cost = [price, price + 10, price - 15][pick];
          if (cost === undefined) {
            await this.hud.dialogue([{ speaker, text: "Koi baat nahi." }]);
            return;
          }
          if (this.money < cost) {
            this.hud.toast(tr(`Not enough money (need ₹${cost})`), false);
            return;
          }
          this.money -= cost;
          this.player.model.setPose("give");
          setTimeout(() => this.player.model.pose === "give" && this.player.model.setPose("none"), 1400);
          L.serveArjun();
          const reply = [
            "Ye lo, poora ek kilo. Dhaniya-mirchi free! Sundari-ben ko Jai Shri Krishna kehna.",
            "Arre bhai… Bhagwan bhala kare! Ye lo, upar se thoda aur.",
            "Bhai, mandi mein hi isse zyada ka hai… chalo, le jao. Aaj ghaata hi sahi.",
          ][pick];
          await this.hud.dialogue([{ speaker, text: reply }]);
          this.hud.toast(`✓ ${tr("Sabzi for Mummy's kitchen")}`, true);
          const deed = pick === 1 ? "sabzi_change" : pick === 2 ? "sabzi_haggle" : null;
          if (deed && this.karma.canApply(deed, this.time)) this.deed(deed);
          else this.save();
        } finally {
          this.player.enabled = true;
          lane.release();
        }
      },
    });
  }

  /** Swachhta seva: pick up litter (up to five pieces) and put it in a dustbin. */
  private registerSwachhta() {
    const MAX = 5;
    let near: ReturnType<StreetLife["nearestLitter"]> = null;
    this.interactions.add({
      id: "litter",
      pos: () => {
        near = this.player.inVehicle ? null : this.street.nearestLitter(this.player.feet());
        return near ? near.p : new Vector3(0, -99, 0);
      },
      radius: 1.3,
      label: () => (near && this.litterCarried < MAX ? "[E] Pick up the litter" : null),
      act: () => {
        if (!near) return;
        this.street.pickUp(near);
        this.litterCarried++;
        this.audio.at(this.player.feet()).plop();
        this.hud.toast(`${tr("Picked up litter")} (${this.litterCarried}/${MAX}) · ${tr("find a dustbin")}`, true);
      },
    });
    this.interactions.add({
      id: "dustbin",
      pos: () => this.street.nearestBin(this.player.feet()),
      radius: 1.6,
      label: () => (this.litterCarried > 0 ? `[E] ${tr("Put it in the dustbin")} (${this.litterCarried})` : null),
      act: () => {
        const n = this.litterCarried;
        this.litterCarried = 0;
        this.audio.at(this.street.nearestBin(this.player.feet())).plop();
        // the deed counts once a minute (no farming); every bin trip still says thanks
        if (this.karma.canApply("swachhta", this.time)) this.deed("swachhta");
        else this.hud.toast(`✦ ${tr("Swachhta seva")} · ${n}`, true);
      },
    });
  }

  private registerDhyana() {
    this.dhyana = new Dhyana({
      scene: this.scene,
      hud: this.hud,
      audio: this.audio,
      input: this.input,
      karma: this.karma,
      player: this.player,
      cam: this.cam,
      now: () => this.time,
      cinematic: (on) => {
        this.hud.letterbox(on);
        this.quality.setCinematic(on, 2800);
      },
      onCalmBreath: (sh) => {
        this.hud.toast(`✦ ${sh > 0 ? `+${sh} Spiritual Health · ` : ""}${tr("A calm breath")}`, true);
        this.save();
      },
    });
    this.interactions.add({
      id: "dhyana",
      pos: () => this.dhyana.pos,
      radius: 1.9,
      maxDy: 1.0,
      label: () => (this.dhyana.active ? null : "[E] Sit for dhyana (meditation)"),
      act: () => this.dhyana.start(),
    });
  }

  /** The puja of Ratneshwar Mahadev with Pandit-ji, asked for at the sanctum's door. */
  private registerPuja() {
    this.puja = new PujaScene({
      hud: this.hud,
      audio: this.audio,
      voice: this.voice,
      input: this.input,
      player: this.player,
      cam: this.cam,
      priest: () => this.mission.priest,
      low: () => this.quality.level === "low",
      blocked: () =>
        this.mission.step === STEP.AARTI
          ? "The sandhya aarti is going on. Join it first."
          : this.player.inVehicle || this.dhyana.active
            ? "Not now."
            : this.story.priestAway
              ? "Pandit-ji is not at his place today."
            : !this.flags.shoesOff
              ? "Pandit-ji: \"Shoes off first, beta. Leave them at the stand.\""
              : null,
      cinematic: (on) => {
        this.hud.letterbox(on);
        this.quality.setCinematic(on, 1600);
      },
      deed: (id) => this.deed(id),
      save: () => this.save(),
    });
    this.interactions.add({
      id: "puja",
      pos: () => this.puja.pos,
      radius: 1.7,
      maxDy: 1.0,
      label: () => (this.mission.step === STEP.AARTI || this.story?.priestAway ? null : this.puja.label),
      act: () => void this.puja.start(),
    });
  }

  /** The plaza chabutro: ₹5 buys a handful of jowar; scatter it and the pigeons come down to eat. */
  private registerChabutro() {
    const c = POI.chabutro;
    Npc.obstacles.push({ p: new Vector3(c.x, 0, c.z), r: 1.15 });
    const birds = this.animals.birds;
    this.interactions.add({
      id: "chabutro",
      pos: () => c,
      radius: 2.6,
      label: () => (birds.feeding ? null : `[E] ${tr("Feed the pigeons")} (₹5)`),
      act: () => {
        if (this.money < 5) return this.hud.toast(tr("Not enough money (need ₹5)"), false);
        this.money -= 5;
        // the grain goes on the paving at the foot of the plinth, a little to one side of Arjun
        // (about 1.1-1.6 m from him wherever he stands), so he can watch them eat
        const feet = this.player.feet();
        const out = Math.atan2(feet.x - c.x, feet.z - c.z) + 0.7;
        const at = new Vector3(c.x + Math.sin(out) * 1.7, 0, c.z + Math.cos(out) * 1.7);
        this.player.yaw = Math.atan2(at.x - feet.x, at.z - feet.z);
        this.player.model.setPose("give");
        this.audio.at(at).pour(0.5);
        setTimeout(() => birds.feed(at), 350);
        setTimeout(() => {
          this.player.model.setPose("none");
          this.audio.at(at, 22).flutter(0.12);
          this.hud.toast(tr("The pigeons flutter down to the grain!"), true);
          if (this.karma.canApply("bird_feed", this.time)) this.deed("bird_feed");
          else this.save();
        }, 1300);
      },
    });
  }

  private registerGhat() {
    const r = this.river;
    this.interactions.add({
      id: "ghat",
      pos: () => r.ghatPoint,
      radius: 2.2,
      maxDy: 0.9,
      label: () => "[E] Sit at the ghat",
      act: async () => {
        this.player.enabled = false;
        const c = await this.hud.dialogue(
          [{ speaker: "Arjun", text: "The Ratna stream runs cool and clear past the ghat." }],
          [{ label: "Offer jal (arghya) to Surya Dev" }, { label: "Float a diya on the river", hint: "₹10" }, { label: "Feed the fish", hint: "₹5" }],
        );
        this.player.enabled = true;
        const toWater = r.ghatWater.subtract(this.player.feet());
        this.player.yaw = Math.atan2(toWater.x, toWater.z);
        if (c === 0) {
          this.player.model.setPose("give");
          const fwd = new Vector3(Math.sin(this.player.yaw), 0, Math.cos(this.player.yaw));
          const hands = this.player.feet().add(fwd.scale(0.45)).add(new Vector3(0, 1.25, 0));
          setTimeout(() => {
            r.pour(hands, fwd.scale(1.3).add(new Vector3(0, 0.6, 0)), 1.6);
            this.audio.at(r.ghatWater).pour(1.6);
          }, 400);
          setTimeout(() => {
            this.player.model.setPose("none");
            r.ripple(r.ghatWater.x, r.ghatWater.z, 1);
            this.hud.toast(tr("Har Har Gange!"), true);
            this.deed("jal_arpan");
          }, 2200);
        } else if (c === 1) {
          if (this.money < 10) return this.hud.toast("Not enough money (need ₹10)", false);
          this.money -= 10;
          r.floatDiya();
          this.audio.at(r.ghatWater).plop();
          this.hud.toast(tr("Your diya drifts away on the current…"), true);
          this.deed("deep_daan");
        } else if (c === 2) {
          if (this.money < 5) return this.hud.toast("Not enough money (need ₹5)", false);
          this.money -= 5;
          r.feedFish(r.ghatWater);
          for (let i = 0; i < 6; i++) setTimeout(() => {
            r.ripple(r.ghatWater.x + (Math.random() - 0.5), r.ghatWater.z + (Math.random() - 0.5) * 1.5, 0.7);
            this.audio.at(r.ghatWater).plop();
          }, 300 + i * 260);
          this.hud.toast(tr("The fish come racing to the ghat!"), true);
          this.deed("fish_feed");
        }
      },
    });
  }

  private onCarHit(h: CarHit) {
    if (!this.car.driven) return;
    if (h.kind === "prop" && h.mesh && !h.mesh.metadata.broken) {
      h.mesh.metadata.broken = true;
      this.audio.at(h.mesh.getAbsolutePosition().clone(), 35).potBreak();
      this.deed("hit_prop");
      const m = h.mesh;
      setTimeout(() => {
        m.physicsBody?.dispose();
        m.dispose();
      }, 150);
    } else if (h.kind === "person" && h.mesh) {
      const who = h.mesh.metadata.npc as { name: string; knockDown(push?: Vector3, by?: () => Vector3): void; say(t: string, s?: number): void; fallenTimer: number };
      if (who.fallenTimer > 0) return;
      if (h.speed < 4.2) {
        // a nudge at walking pace (pulling away with a dog by the wheel): a warning, not a sin
        if (who.name !== "Street dog" && who.name !== "Gau mata") who.say("Arre! Dhyaan se!", 2);
        return;
      }
      // thrown with the car (a ragdoll fall for people; the animals have their own)
      // (people get up and come to have it out with Arjun, at the car or wherever he has got out)
      // (in the car: at the driver's door, so they come round to his window rather than into the bonnet)
      who.knockDown(this.car.body.getLinearVelocity().scale(0.8), () =>
        this.player.inVehicle ? this.car.position.add(new Vector3(-Math.cos(this.car.yaw), 0, Math.sin(this.car.yaw)).scale(0.9)) : this.player.feet(),
      );
      who.say("Aaah! Dekh ke chala!", 2.5);
      this.audio.at(this.car.position.clone(), 45).crash();
      this.deed(who.name === "Gau mata" ? "hit_animal" : who.name === "Street dog" ? "hit_dog" : "hit_person");
    } else if (h.speed > 7) {
      this.audio.at(this.car.position.clone(), 45).crash();
      this.hurt((h.speed - 7) * 5, "crash");
    }
  }

  private hurt(amount: number, _why: string) {
    if (amount <= 0 || this.state !== "play") return;
    this.player.model.express("pain", 2);
    this.health = Math.max(0, this.health - amount);
    if (this.health > 0) return;
    if (this.karma.sh >= 50) {
      this.health = 30;
      this.hud.showBanner("Your prana held you together", 3);
      return;
    }
    this.state = "dead";
    this.input.allowPointerLock = false;
    this.input.releasePointer();
    this.hud.showDeath("Ratnapur Civil Hospital patched you up. The fee was ₹50.\n(With higher Spiritual Health, your prana protects you.)", () => {
      this.money = Math.max(0, this.money - 50);
      this.health = 100;
      if (this.player.inVehicle) this.exitCar(true);
      this.player.teleport(POI.spawn, POI.spawnYaw);
      this.enterPlay();
    });
  }

  private animalCars: { p: Vector3; speed: number }[] = [];
  private animalTick(dt: number) {
    const cars = this.animalCars;
    cars.length = 0;
    for (const c of this.traffic.cars) cars.push({ p: c.model.root.position, speed: c.speed });
    cars.push({ p: this.car.model.root.position, speed: Math.abs(this.car.speed) });
    const still = this.player.inVehicle ? 99 : this.player.speed;
    this.animals.update(dt, this.player.inVehicle ? new Vector3(0, -99, 0) : this.player.feet(), still, this.scene.activeCamera!.position, cars);
  }

  private engineSources: EngineSource[] = [];
  /** each vehicle's door as last heard (a change is heard from the vehicle: the bus's air door, a car's thunk) */
  private doorWas = new Map<object, boolean>();
  /** the putt-putt of the nearest boat with a motor (one at a time), and where it is */
  private motor: { set(load: number): void; stop(): void } | null = null;
  private motorAt: Vec3 = { x: 0, y: 0, z: 0 };
  /** Engines you can hear: traffic always runs; our car only while someone drives it. */
  private engineSounds(dt: number) {
    const va = this.audio.vehicles;
    if (!va) return;
    const src = this.engineSources;
    src.length = 0;
    for (const c of this.traffic.cars) {
      // a door opening or shutting, heard from the vehicle's side (an auto has none to shut)
      const was = this.doorWas.get(c);
      if (was !== undefined && was !== c.doorOpen) {
        const p = c.model.root.position;
        if (c.kind === "bus" || c.kind === "van") this.audio.at({ x: p.x, y: p.y + 1, z: p.z }, 30).busDoor();
        else if (c.kind === "car") this.audio.at({ x: p.x, y: p.y + 0.8, z: p.z }, 25).carDoor();
      }
      this.doorWas.set(c, c.doorOpen);
      // (two-wheelers sound like the small engines, the van like a car)
      const kind = c.kind === "van" ? "car" : c.kind === "bike" || c.kind === "scooter" ? "auto" : c.kind;
      src.push({ key: c, kind, pos: c.model.root.position, speed: c.speed, load: c.speed < c.maxSpeed - 0.3 && c.speed > 0.2 ? 0.6 : 0.15 });
    }
    if (this.car.driven) src.push({ key: this.car, kind: "car", pos: this.car.model.root.position, speed: this.car.speed, load: Math.abs(this.car.throttle), own: true });
    // distance from Arjun (or the car), like every sound in the world; the camera's right for the pan
    va.update(dt, new Vector3(this.ears.x, this.ears.y, this.ears.z), this.cam.right(), src);
    this.boatMotorTick();
    va.setSkid(this.car.driven && this.car.braking && Math.abs(this.car.speed) > 5 ? Math.min(1, Math.abs(this.car.speed) / 12) : 0);
  }

  /** The nearest fishing boat or launch is heard (its motor idling at anchor, louder under way); quiet past 70 m. */
  private boatMotorTick() {
    const e = this.ears;
    let best: { x: number; y: number; z: number; speed: number } | null = null;
    let bd = 70 * 70;
    for (const b of this.coast.boats.sim.boats) {
      if (b.kind !== "fishing" && b.kind !== "ferry") continue;
      const d = (b.x - e.x) ** 2 + (b.z - e.z) ** 2;
      if (d < bd) (bd = d), (best = b);
    }
    if (!best) {
      this.motor?.set(0);
      return;
    }
    this.motorAt = { x: best.x, y: best.y + 0.6, z: best.z };
    if (!this.motor) this.motor = this.audio.boatMotor(() => this.motorAt);
    this.motor?.set(Math.min(1, Math.abs(best.speed) / 3));
  }

  private enterCar() {
    this.audio.vehicles?.door();
    setTimeout(() => this.audio.vehicles?.crank(), 350);
    this.player.setInVehicle(true);
    this.player.body.setGravityFactor(0);
    this.car.driven = true;
    this.cam.distance = 7.5;
    this.cam.maxDist = 12;
    this.cam.height = 1.8;
    this.hud.toast("Driving · [F] get out · [H] horn", true);
  }

  private exitRay = new PhysicsRaycastResult();
  /**
   * Where Arjun stands getting out: beside the driver's door, else the other door, else behind the car; on the ground
   * found under that spot (a ray down), clear of any wall between him and the car, and not in the sea. A fixed 0.6 m
   * under the car's middle put his feet into the beach's slope beside the car, and he fell through the sand.
   */
  private exitSpot(): Vector3 {
    const engine = this.physics();
    const c = this.car.chassis.position;
    const yaw = this.car.yaw;
    const left = new Vector3(-Math.cos(yaw), 0, Math.sin(yaw));
    const back = new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const r = this.exitRay;
    // (parked in the surf every spot is wet: then the shallowest one he can reach, on the sea bed it found)
    let wet: Vector3 | null = null;
    for (const off of [left.scale(1.7), left.scale(-1.7), back.scale(3.2), left.scale(2.6), left.scale(-2.6)]) {
      const at = c.add(off);
      // nothing solid between the seat and the spot (a wall, a stall, a tree)
      engine.raycastToRef(new Vector3(c.x, c.y + 0.5, c.z), new Vector3(at.x, c.y + 0.5, at.z), r, { collideWith: GROUP.STATIC | GROUP.PROP | GROUP.TRAFFIC });
      if (r.hasHit) continue;
      // the ground under it
      engine.raycastToRef(new Vector3(at.x, c.y + 2.5, at.z), new Vector3(at.x, c.y - 4, at.z), r, { collideWith: GROUP.STATIC });
      if (!r.hasHit) continue;
      const y = r.hitPointWorld.y;
      if (y > c.y + 1.2) continue; // up on something tall
      if (y < SEA_Y + 0.05) {
        // in the water
        if (!wet || y > wet.y) wet = new Vector3(at.x, y, at.z);
        continue;
      }
      return new Vector3(at.x, y + 0.03, at.z);
    }
    if (wet) return wet.addInPlaceFromFloats(0, 0.03, 0);
    const p = this.car.exitPoint();
    return new Vector3(p.x, Math.max(p.y, c.y - 0.3), p.z);
  }

  private exitCar(force = false) {
    if (!force && Math.abs(this.car.speed) > 3) {
      this.hud.toast("Slow down first", false);
      return;
    }
    this.car.driven = false;
    this.audio.vehicles?.door();
    this.player.body.setGravityFactor(1);
    this.player.setInVehicle(false);
    this.player.teleport(this.exitSpot(), this.car.yaw);
    this.cam.distance = 5;
    this.cam.maxDist = 9;
    this.cam.height = 1.55;
  }

  // ------------------------------------------------------------------ frame

  private tick() {
    const dt = Math.min(0.05, this.engine.getDeltaTime() / 1000);
    const input = this.input;
    this.hud.update(dt);
    this.voiceTick();
    const sun = this.atmosphere.sun;
    this.river.update(dt, this.scene.activeCamera!.position, sun.direction.scale(-1), sun.diffuse, this.atmosphere.skyTop, this.atmosphere.skyHorizon);
    Wind.update(dt);
    this.dhvaja?.update(Wind.t);
    this.landscape.update(dt, this.scene.activeCamera!.position, this.focus(), sun.direction.scale(-1), sun.diffuse, this.atmosphere.skyTop, this.atmosphere.skyHorizon);
    this.coast.update(dt, this.scene.activeCamera!.position, this.focus(), this.state === "play" && !this.player.inVehicle ? this.player.feet() : null);

    this.markerTick(dt);
    this.touch?.setMode(this.state !== "play" ? "hidden" : this.hud.dialogueActive ? "talk" : this.puja.active ? "puja" : this.player.inVehicle ? "car" : "foot");
    if (this.state === "start") {
      const t = performance.now() / 1000;
      this.cam.override = { pos: new Vector3(Math.sin(t * 0.05) * 62, 30, Math.cos(t * 0.05) * 62), target: new Vector3(0, 9, 10) };
      this.cam.update(dt, this.player.feet(), null);
      this.minimapFollow();
      input.endFrame();
      return;
    }
    // close the ledger with Tab or Esc; this frame's key press is used up here, or the play code
    // below would read the same Tab and open the ledger again at once (it used to look stuck)
    if (this.state === "ledger" && (input.pressed("ledger") || input.pressed("pause"))) {
      this.toggleLedger();
      input.endFrame();
      return;
    }
    if (this.state !== "play") {
      this.cam.update(dt, this.focus(), null);
      input.endFrame();
      return;
    }

    this.time += dt;

    // dialogue owns E / 1 / 2 while open
    if (this.hud.dialogueActive) {
      const c = input.pressed("choice1") ? 0 : input.pressed("choice2") ? 1 : input.pressed("choice3") ? 2 : input.pressed("choice4") ? 3 : -1;
      this.hud.dialogueInput(input.pressed("advance"), c);
    } else {
      if (input.pressed("pause")) {
        if (this.story.diaryOpen) this.story.closeDiary();
        else this.pause();
        input.endFrame();
        return;
      }
      if (input.pressed("ledger")) {
        this.toggleLedger();
        input.endFrame();
        return;
      }
      if (this.flags.forceExit && this.player.inVehicle) {
        this.flags.forceExit = false;
        this.exitCar(true);
      }
      // meditation only when asked for (M); moving ends it
      if (this.player.enabled && !this.player.inVehicle && !this.player.seated && !this.hud.dialogueActive) {
        if (input.pressed("meditate")) this.player.model.doAntic("meditate");
      }
      if (input.pressed("night") && this.story.running) {
        this.hud.toast("The days go round by themselves now: sleep at home to pass the night", true);
      } else if (input.pressed("night")) {
        setNightEnabled(!nightEnabled());
        this.hud.syncNight();
        this.hud.toast(nightEnabled() ? "☾ Night" : "☀ Day", true);
      }
      if (input.pressed("vehicle") && this.player.enabled) {
        if (this.player.inVehicle) this.exitCar();
        else if (dist2D(this.player.feet(), this.car.position) < 3.4) this.enterCar();
      }
    }

    // player / car
    if (this.player.inVehicle) {
      this.car.update(dt);
      const cp = this.car.position;
      this.player.capsule.position.set(cp.x, cp.y + 0.4, cp.z);
      this.player.body.disablePreStep = false;
      this.player.body.setLinearVelocity(Vector3.Zero());
      this.scene.onAfterPhysicsObservable.addOnce(() => (this.player.body.disablePreStep = true));
      this.player.syncModel();
    } else {
      this.car.update(dt);
      this.player.update(dt);
      if (this.player.grounded && !this.inWater) this.audio.footsteps(dt, this.player.speed);
    }

    this.updateWater(dt);

    // interactions (on foot)
    const it = !this.player.inVehicle && !this.hud.dialogueActive && this.player.enabled ? this.interactions.update(this.player.feet()) : null;
    let prompt = it?.label() ?? null;
    if (!it && !this.player.inVehicle && dist2D(this.player.feet(), this.car.position) < 3.4) prompt = "[F] Drive the car";
    this.hud.setPrompt(this.hud.dialogueActive ? null : prompt);
    if (it && input.pressed("interact") && !this.hud.dialogueActive) it.act();
    this.dhyana.update(dt);
    this.puja.update(dt);
    this.story.update(dt);

    // world
    this.traffic.dark = Atmosphere.dark;
    this.traffic.focus = this.focus();
    this.traffic.update(dt);
    this.boarding.update(dt, this.focus());
    const mood = this.karma.blessed ? "greet" : this.karma.low ? "avoid" : "normal";
    this.peds.update(dt, this.focus(), mood);
    Npc.player = this.focus();
    this.mission.update(dt);
    this.temple.update(dt);
    this.skyTick(dt);
    if (this.state !== "play") {
      input.endFrame();
      return;
    }

    // camera follows car heading when driving
    this.cam.update(dt, this.player.inVehicle ? this.car.position.subtract(new Vector3(0, 0.7, 0)) : this.player.position, this.player.inVehicle ? this.car.yaw : null);
    this.story.afterCamera();
    this.minimapFollow();
    this.spiritualVisuals(dt);

    const flicker = 0.85 + Math.random() * 0.3;
    for (const d of this.district.diyas) d.scaling.y = 1.5 * flicker;
    // abhishek: a drop falls from the jaladhara onto the Shiva lingam, from the mangla aarti until noon only;
    // after midday the kalash is emptied and taken down (and Mission 1's first evening is at dusk)
    const drop = this.district.jalDrop;
    if (drop) {
      const h = this.story?.clock.running ? this.story.clock.hour : 19;
      const dripping = h >= 5 && h < 12;
      drop.isVisible = dripping;
      if (dripping) {
        drop.position.y -= dt * 2.6;
        if (drop.position.y < 0.97) drop.position.y = 2.6;
      }
    }

    this.audio.setTrafficLevel(Math.max(0, 1 - this.traffic.nearestDistance(this.focus()) / 40), this.nearestTraffic(this.focus()));
    this.radioTick();
    this.engineSounds(dt);
    this.street.update(dt, this.focus());
    this.laari.update(dt, this.focus());
    this.shops.update(dt, this.bazaarHour(), this.focus(), this.nightMix);
    this.animalTick(dt);

    this.hud.setStats(this.health, this.karma.sh, this.money, this.player.pranaUnlocked ? this.player.stamina : null, this.karma.blessed, this.karma.low);

    this.saveTimer -= dt;
    if (this.saveTimer <= 0) {
      this.saveTimer = 20;
      this.save();
    }
    input.endFrame();
  }

  private minimapFollow() {
    const f = this.focus();
    this.minimap.update(f, this.player.inVehicle ? this.car.yaw : this.player.yaw);
    this.atmosphere.follow(f);
    this.charLight.update();
  }

  private spiritualVisuals(dt: number) {
    const sh = this.karma.sh;
    const blessed = this.karma.blessed;
    const low = this.karma.low;
    // saturation: grey when low, rich when blessed
    const targetSat = low ? -70 + sh * 2 : blessed ? 25 : (sh - 40) * 0.5;
    this.curves.globalSaturation += (targetSat - this.curves.globalSaturation) * Math.min(1, dt * 2);
    const ip = this.scene.imageProcessingConfiguration;
    const targetVig = low ? 4 : blessed ? 0.9 : 1.6;
    ip.vignetteWeight += (targetVig - ip.vignetteWeight) * Math.min(1, dt * 2);
    ip.vignetteColor.set(low ? 0.05 : 0.25, low ? 0.05 : 0.12, low ? 0.08 : 0.02, 1);

    const showAura = blessed && !this.player.inVehicle;
    this.aura.isVisible = showAura;
    if (showAura) {
      const p = this.player.position;
      const t = performance.now() / 1000;
      this.aura.position.set(p.x, p.y + 0.05 + (this.player.pranaActive ? 0.9 : 0), p.z);
      this.aura.scaling.setAll(1 + Math.sin(t * 3) * 0.06 + (this.player.pranaActive ? 0.3 : 0));
      this.auraLight.position.set(p.x, p.y + 1.2, p.z);
    }
    this.auraLight.intensity += ((showAura ? 0.7 : 0) - this.auraLight.intensity) * Math.min(1, dt * 3);
  }
}

/** A person's mouth, read live (where a line they say is heard from). */
function mouthOf(m: PersonModel): () => Vec3 {
  return () => {
    const r = m.root.getAbsolutePosition();
    return { x: r.x, y: r.y + m.height * 0.93, z: r.z };
  };
}

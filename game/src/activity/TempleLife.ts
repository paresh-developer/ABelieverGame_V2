import { Mesh, MeshBuilder, PointLight, Color3, StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import { box, collider, cyl, dist2D, rng, sign, sphere } from "../core/helpers";
import type { GameCtx } from "../core/types";
import { tr } from "../i18n/lang";
import { Npc } from "../npc/Npc";
import { randomTownsperson, type PersonSpec } from "../npc/PersonModel";
import { STEP, type SandhyaAarti } from "../mission/sandhyaAarti";
import { POI, TEMPLE } from "../world/layout";
import { FLOOR } from "../puja/place";
import { AHUTI_TO, HavanHands } from "./HavanHands";

/** The havan kund under its mandap, in the east courtyard (centre of the kund, on the paving). */
const HAVAN = new Vector3(14, 0.04, 15);
/** The katha shamiana in the west courtyard: the vyas-peeth's front edge and the durrie's middle. */
const PEETH = new Vector3(-18, 0.04, 23);
const DURRIE = new Vector3(-14, 0.06, 23);
/** Mats round the kund: their top, where people sit. */
const MAT_Y = HAVAN.y + 0.14;

/** The katha's stories, told a line at a time from the vyas-peeth (each line stays up ~7 s). */
const STORIES: string[][] = [
  [
    "Listen, bhakto. Long ago, Arjun went to the Himalaya to pray to Mahadev.",
    "Day and night he stood in tapasya, living on leaves, then on air alone.",
    "One day a wild boar charged at him, and Arjun loosed an arrow.",
    "At the same moment a forest hunter's arrow struck the boar too.",
    "'My kill,' said Arjun. 'Mine,' smiled the hunter. And they fought.",
    "Every arrow of Arjun's vanished. His bow was taken. Even his strength failed.",
    "Then Arjun made a small Shivling of clay and offered it a garland.",
    "And the garland appeared round the hunter's neck!",
    "The hunter was Mahadev himself, come to test Arjun's pride.",
    "Pride fell away, only devotion was left, and Shiva blessed him.",
    "So, bhakto: strength is His gift. Bow your head, and He lifts it.",
  ],
  [
    "Today's katha: the boy Markandeya, who was given only sixteen years.",
    "His parents wept, but the boy said: I will worship Mahadev.",
    "On his sixteenth birthday Yamaraj came with his noose.",
    "Markandeya held the Shivling tight and would not let go.",
    "The noose fell round the Shivling too, and Mahadev burst out of it!",
    "Shiva stopped Death himself. 'This child is mine,' he said.",
    "And Markandeya stayed sixteen for ever, singing Shiva's name.",
    "That is why we chant the Mahamrityunjaya mantra for the sick and the fearful.",
    "Hold on to Him, bhakto, and fear has no hold on you.",
  ],
];
const LINE_S = 7.5;

/** What the havan's acharya chants, an ahuti at each Svaha. */
const MANTRAS = ["Om Agnaye Svaha!", "Om Namah Shivaya Svaha!", "Om Prajapataye Svaha!", "Om Tryambakam Yajamahe… Svaha!"];
/** When each ahuti's "Svaha" falls, seconds from the start of its turn (the hands begin 2.2 s before it: HavanHands) */
const SVAHA = [2.4, 2.6, 2.6, 3.2];
/** Where "Svaha" falls in each mantra as the acharya says it (s; his recordings, voiceCast "acharya"): he begins the
 *  mantra this much before the ahuti, so that the word and the offering into the fire come together. */
const SVAHA_SAID = [1.22, 1.52, 1.46, 2.1];

/** Townsfolk who come to Pandit-ji with a trouble, and what he tells them (a third item: only
 *  a woman ("f") asks this one). */
const TROUBLES: [string, string, string?][] = [
  ["Pandit-ji, my son has gone to the city and does not call.", "Call him yourself, behen. Love does not wait for its turn.", "f"],
  ["Pandit-ji, my shop has been slow for months.", "Keep honest weights and a kind word. Customers come back to both."],
  ["My daughter's marriage keeps getting delayed.", "Every knot opens in its time. Offer water to Mahadev on Mondays, and trust."],
  ["I cannot sleep, Pandit-ji. Worry eats my nights.", "Before sleep, hand your worries to Mahadev by name. He is awake; you need not be."],
  ["My brother and I quarrel over our father's land.", "Land stays here; a brother goes with you. Give a little, and keep the brother."],
];

/** Arjun's own questions for Pandit-ji. */
const ASK: { q: string; a: string[] }[] = [
  { q: "My exams frighten me.", a: ["Beta, study as your seva, and leave the result at Mahadev's feet.", "The Gita says your right is to the work, never to its fruit. Work fully; worry is not work."] },
  { q: "I get angry with my family.", a: ["Anger is a fire that burns the one who holds it first.", "When it rises, take three slow breaths and say Om Namah Shivaya. Then speak."] },
  { q: "I worry about money and a job.", a: ["Earn honestly, spend wisely, give a little. Lakshmi stays where there is honesty.", "And do not measure your road against others'. Mahadev gives each one his own."] },
  { q: "Someone I loved has passed away.", a: ["The soul is never born and never dies, beta. Only the clothes change.", "Remember them with love and do good in their name. That is the best shraddha."] },
  { q: "Only your blessing and prasad, Pandit-ji.", a: ["Aayushman bhava, beta."] },
];

/** A seated person in one of the temple scenes. */
interface Sitter {
  npc: Npc;
  at: Vector3;
  yaw: number;
}

/**
 * Life in the mandir between the mission's moments:
 * - a havan kund under a mandap, lit at times, where an acharya and a couple offer ahutis
 *   (Arjun can sit and offer one);
 * - the Shiv Mahapuran katha, now and then, read from the vyas-peeth to townsfolk on a durrie
 *   (Arjun can sit and listen to the end);
 * - townsfolk who come to Pandit-ji with a trouble, hear his word, and take prasad;
 * - after the mission, Arjun can ask Pandit-ji about his own worries, and Pandit-ji brings him
 *   a flower and bilva leaf from Mahadev's feet.
 * Nobody is about during the aarti (they are all at the aarti).
 */
export class TempleLife {
  private acharya: Sitter;
  private yajman: Sitter[] = [];
  private vachak: Sitter;
  private listeners: Sitter[] = [];
  private devotees: Npc[] = [];
  private flames: Mesh[] = [];
  private fireLight: PointLight | null = null;
  private smoke: Mesh[] = [];
  private timers: { t: number; done: () => void }[] = [];
  private havanOn = false;
  private kathaOn = false;
  private flare = 0;
  /** the ahutis' hands (the acharya's sruva, the samagri in mrigi mudra) */
  private hands!: HavanHands;
  /** seconds since the acharya began the mantra he is on, and when its Svaha falls */
  private hvT = 99;
  private svaha = SVAHA[0];
  /** the mantra of this ahuti, and whether the acharya has begun saying it */
  private mantra = 0;
  private said = true;
  private flared = false;
  /** the ghee bowl before the acharya, the samagri bowls of the yajman couple and of the east mat (Arjun's) */
  private gheeBowl = new Vector3();
  private samagriBowls: Vector3[] = [];
  private eastBowl = new Vector3();
  private chantT = 3;
  private chantI = 0;
  private story = 0;
  private line = -1;
  private lineT = 0;
  private heard = 0;
  private listening = false;
  private offering = false;
  private consultT = 20;
  private consulting = false;
  private fetching = false;
  private lastAsk = -999;
  private kathaToldT = -999;

  constructor(private g: GameCtx, private m: SandhyaAarti, private low: boolean) {
    const s = g.scene;
    this.buildHavan();
    this.buildKatha();
    const R = rng(4410);
    let n = 900;
    const person = (female: boolean, old: boolean, name: string): PersonSpec => {
      let spec = randomTownsperson(R, n++);
      for (let tries = 0; tries < 40 && (!!spec.female !== female || (spec.stoop ?? 0) > 0 !== old); tries++) spec = randomTownsperson(R, n++);
      spec.name = name;
      spec.glb = female ? (old ? "lady_saree2" : "lady_saree1") : old ? "biz_bundi" : n % 2 ? "shop_kurta" : "young_man";
      return spec;
    };
    const sitter = (spec: PersonSpec, at: Vector3, yaw: number): Sitter => {
      const npc = new Npc(s, spec, at, yaw);
      npc.model.setPose("sit", true);
      return { npc, at, yaw };
    };
    // the havan: the acharya on the west mat facing the fire, the yajman couple on the south mats
    this.acharya = sitter(person(false, true, "Acharya-ji"), new Vector3(HAVAN.x - 1.15, MAT_Y, HAVAN.z), Math.PI / 2);
    if (!low) {
      this.yajman.push(sitter(person(false, false, "Yajman"), new Vector3(HAVAN.x - 0.35, MAT_Y, HAVAN.z - 1.15), 0));
      this.yajman.push(sitter(person(true, false, "Yajman-ben"), new Vector3(HAVAN.x + 0.35, MAT_Y, HAVAN.z - 1.15), 0));
    }
    // the katha: Shastri-ji on the vyas-peeth, the listeners in rows on the durrie facing him
    this.vachak = sitter(person(false, true, "Shastri-ji"), new Vector3(PEETH.x - 0.05, PEETH.y + 0.42, PEETH.z), Math.PI / 2);
    const seats: [number, number][] = [[-15.9, 22.1], [-15.9, 23.9], [-14.6, 21.4], [-14.6, 23.0], [-14.6, 24.6], [-13.3, 22.2]];
    const count = low ? 2 : 6;
    for (let i = 0; i < count; i++) {
      const [x, z] = seats[i];
      this.listeners.push(sitter(person(i % 2 === 1, i === 2 || i === 5, `Listener${i}`), new Vector3(x, DURRIE.y + 0.02, z), -Math.PI / 2));
    }
    // townsfolk with a question for Pandit-ji: they wait out of sight until it's their turn
    for (let i = 0; i < (low ? 1 : 2); i++) {
      const npc = new Npc(s, person(i === 0, i === 1, i === 0 ? "Bhakt-ben" : "Bhakt-bhai"), this.gate(), 0);
      npc.walkSpeed = 1.1;
      npc.model.root.setEnabled(false);
      this.devotees.push(npc);
    }
    this.hands = new HavanHands(s, new Vector3(HAVAN.x, HAVAN.y + 0.1, HAVAN.z), low);
    this.showHavan(false);
    this.showKatha(false);
    this.register();
  }

  /** Everyone this module owns (for shadows and voices). */
  npcs(): Npc[] {
    return [this.acharya.npc, ...this.yajman.map((y) => y.npc), this.vachak.npc, ...this.listeners.map((l) => l.npc), ...this.devotees];
  }

  private gate() {
    return new Vector3(1.2, 0.05, TEMPLE.compound.z0 + 1.5);
  }

  // ------------------------------------------------------------------ building

  private buildHavan() {
    const s = this.g.scene;
    const { x, y, z } = HAVAN;
    // the vedi: a raised square of brick, plastered and drawn with rangoli at the corners
    box(s, "#c9a27a", 3.0, 0.1, 3.0, x, y, z);
    // (solid: walked onto, not through: feet went into its bricks)
    collider(s, 3.0, 0.1, 3.0, x, y, z);
    for (const [dx, dz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) sphere(s, "#e74c3c", 0.18, x + dx, y + 0.1, z + dz, 4).scaling.y = 0.1;
    // the kund: a stepped brick pit, three tiers narrowing towards the fire
    const top = y + 0.1;
    for (let i = 0; i < 3; i++) {
      // the outer ring stands highest, each ring inside it a step lower: steps down into the fire
      const w = 1.0 - i * 0.16;
      const h = 0.1 * (3 - i);
      const t = 0.08;
      const col = i % 2 ? "#8a3b22" : "#6e2f1c";
      box(s, col, w, h, t, x, top, z - w / 2 + t / 2);
      box(s, col, w, h, t, x, top, z + w / 2 - t / 2);
      box(s, col, t, h, w, x - w / 2 + t / 2, top, z);
      box(s, col, t, h, w, x + w / 2 - t / 2, top, z);
    }
    box(s, "#3b3632", 0.56, 0.04, 0.56, x, top, z); // ash bed
    for (let i = 0; i < 3; i++) {
      const log = cyl(s, "#5b3a1f", 0.07, 0.07, 0.5, x, top + 0.06, z);
      log.rotation.z = Math.PI / 2;
      log.rotation.y = (i * Math.PI) / 3;
      log.position.y = top + 0.06 + i * 0.035;
    }
    collider(s, 1.0, 0.4, 1.0, x, y, z);
    // the fire: a few soft cones, and a light (not on phones)
    const fm = new StandardMaterial("havanFire", s);
    fm.emissiveColor = new Color3(1, 0.72, 0.25);
    fm.diffuseColor = Color3.Black();
    fm.disableLighting = true;
    fm.alpha = 0.85;
    for (let i = 0; i < 4; i++) {
      const f = MeshBuilder.CreateCylinder("havanFlame", { diameterTop: 0, diameterBottom: 0.26 - i * 0.04, height: 0.75, tessellation: 6 }, s);
      f.material = fm;
      f.position.set(x + Math.sin(i * 2.1) * 0.08, top + 0.28, z + Math.cos(i * 2.1) * 0.08);
      f.isPickable = false;
      this.flames.push(f);
    }
    const sm = new StandardMaterial("havanSmoke", s);
    sm.emissiveColor = new Color3(0.55, 0.53, 0.5);
    sm.diffuseColor = Color3.Black();
    sm.disableLighting = true;
    sm.alpha = 0.18;
    for (let i = 0; i < (this.low ? 2 : 5); i++) {
      const p = MeshBuilder.CreateSphere("havanSmoke", { diameter: 0.35, segments: 4 }, s);
      p.material = sm;
      p.isPickable = false;
      p.metadata = { t: i / 5 };
      this.smoke.push(p);
    }
    if (!this.low) {
      this.fireLight = new PointLight("havanLight", new Vector3(x, top + 0.7, z), s);
      this.fireLight.diffuse = new Color3(1, 0.55, 0.2);
      this.fireLight.range = 6;
      this.fireLight.intensity = 0;
    }
    // the mandap: four painted poles, a saffron canopy, marigold strings along its edges
    for (const [dx, dz] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]]) {
      cyl(s, "#b03a2e", 0.1, 0.12, 2.6, x + dx, y + 0.1, z + dz, 8);
      collider(s, 0.14, 2.6, 0.14, x + dx, y, z + dz);
    }
    box(s, "#e67e22", 3.2, 0.08, 3.2, x, y + 2.7, z);
    cyl(s, "#d35400", 0, 3.2, 0.7, x, y + 2.78, z, 4).rotation.y = Math.PI / 4;
    for (let i = 0; i <= 8; i++) {
      const u = -1.4 + (i / 8) * 2.8;
      const sag = Math.sin((i / 8) * Math.PI) * 0.18;
      for (const [px, pz] of [[u, -1.45], [u, 1.45], [-1.45, u], [1.45, u]]) sphere(s, i % 2 ? "#f39c12" : "#f1c40f", 0.12, x + px, y + 2.62 - sag, z + pz, 4);
    }
    // kusha mats on four sides, a brass lota and a plate of samagri by the acharya
    for (const [dx, dz] of [[-1.15, 0], [1.15, 0], [-0.35, -1.15], [0.35, -1.15]]) box(s, "#a9a04f", 0.6, 0.03, 0.6, x + dx, y + 0.1, z + dz);
    cyl(s, "#c9a227", 0.1, 0.14, 0.16, x - 0.75, y + 0.1, z + 0.35, 10);
    cyl(s, "#c9a227", 0.3, 0.3, 0.03, x - 0.75, y + 0.1, z - 0.35, 14);
    sphere(s, "#6e4b2a", 0.22, x - 0.75, y + 0.14, z - 0.35, 5).scaling.y = 0.3;
    // the bowls the ahutis are taken from: ghee before the acharya (his sruva dips into it), samagri before each of
    // the yajman couple and by the east mat, at the right hand of whoever sits there
    const bowl = (bx: number, bz: number, fill: string) => {
      cyl(s, "#c9a227", 0.15, 0.1, 0.055, bx, y + 0.1, bz, 12);
      sphere(s, fill, 0.13, bx, y + 0.15, bz, 6).scaling.y = 0.22;
      return new Vector3(bx, y + 0.1 + 0.05, bz);
    };
    // (at his right hand, he faces +x and his right is -z; out at 0.45 m, its sruva's handle comes to the hand before
    // him: at 0.35 m the hand took it up from under the shoulder, the upper arm swung back 145 degrees)
    this.gheeBowl = bowl(x - 0.7, z - 0.12, "#f2c14e");
    this.samagriBowls = [bowl(x - 0.24, z - 0.8, "#6b4423"), bowl(x + 0.46, z - 0.8, "#6b4423")];
    this.eastBowl = bowl(x + 0.8, z + 0.14, "#6b4423");
    sign(s, ["यज्ञशाला", "Yagnashala · Havan"], 1.6, 0.5, new Vector3(x, y + 2.35, z - 1.43), 0, "#a04000");
  }

  private buildKatha() {
    const s = this.g.scene;
    const { x, y, z } = PEETH;
    // the vyas-peeth: a raised wooden seat with a red cushion and a book on its stand
    box(s, "#7e5109", 1.3, 0.38, 1.3, x - 0.5, y, z);
    box(s, "#922b21", 1.0, 0.06, 1.0, x - 0.5, y + 0.38, z);
    box(s, "#6e2c00", 0.5, 0.7, 1.3, x - 1.05, y + 0.38, z); // back rest
    collider(s, 1.3, 0.44, 1.3, x - 0.5, y, z);
    const stand = box(s, "#7e5109", 0.4, 0.04, 0.32, x + 0.42, y + 0.6, z);
    stand.rotation.z = 0.35;
    box(s, "#7e5109", 0.06, 0.38, 0.06, x + 0.42, y + 0.22, z);
    box(s, "#c0392b", 0.3, 0.05, 0.26, x + 0.42, y + 0.65, z).rotation.z = 0.35; // the pothi in red cloth
    // the shamiana over the durrie, the banner behind the peeth
    for (const [px, pz] of [[-19.4, 19.2], [-19.4, 26.8], [-10.8, 19.2], [-10.8, 26.8]]) {
      cyl(s, "#f5f5f5", 0.1, 0.1, 3.1, px, y, pz, 6);
      collider(s, 0.12, 3.1, 0.12, px, y, pz);
    }
    box(s, "#c0392b", 8.8, 0.06, 7.8, -15.1, y + 3.1, 23);
    for (let i = 0; i < 5; i++) box(s, "#f4d03f", 8.82, 0.065, 0.5, -15.1, y + 3.1, 19.6 + i * 1.7);
    box(s, "#7b241c", 6.0, 0.02, 6.4, DURRIE.x, DURRIE.y, DURRIE.z);
    for (let i = 0; i < 4; i++) box(s, "#d4ac0d", 6.0, 0.024, 0.08, DURRIE.x, DURRIE.y, DURRIE.z - 2.6 + i * 1.73);
    sign(s, ["श्री शिव महापुराण कथा", "Shri Shiv Mahapuran Katha"], 3.6, 1.0, new Vector3(-19.3, y + 2.2, z), -Math.PI / 2, "#a04000");
    // a board at the gate with the day's programme
    const gz = TEMPLE.compound.z0 + 1.2;
    box(s, "#5d4037", 0.08, 1.2, 0.08, -9.3, 0, gz);
    box(s, "#5d4037", 0.08, 1.2, 0.08, -7.7, 0, gz);
    sign(s, ["Today at the mandir", "Shiv Katha · Havan · Pandit-ji's darshan"], 1.8, 0.8, new Vector3(-8.5, 1.55, gz - 0.06), 0, "#1e3d59");
  }

  // ------------------------------------------------------------------ showing

  private showHavan(on: boolean) {
    this.havanOn = on;
    for (const f of this.flames) f.setEnabled(on);
    for (const p of this.smoke) p.setEnabled(on);
    if (this.fireLight) this.fireLight.setEnabled(on);
    for (const y of this.yajman) y.npc.model.root.setEnabled(on);
    // the acharya takes up his sruva, the couple their samagri (a breath apart); out, the hands rest again
    if (on) {
      this.hands.add(this.acharya.npc.model, "ghee", this.gheeBowl);
      this.yajman.forEach((y, i) => this.hands.add(y.npc.model, "samagri", this.samagriBowls[i], 0.06 + i * 0.14));
      this.hvT = 99;
    } else this.hands.clear();
  }

  private showKatha(on: boolean) {
    this.kathaOn = on;
    for (const l of this.listeners) l.npc.model.root.setEnabled(on);
    this.vachak.npc.model.root.setEnabled(on);
    this.line = -1;
    this.lineT = 2;
    if (!on && this.listening) {
      this.listening = false;
      this.g.hud.toast(tr("The katha is over for now. It will begin again later."), true);
    }
  }

  // ------------------------------------------------------------------ interactions

  private register() {
    const g = this.g;
    const far = new Vector3(0, -999, 0);
    g.interactions.add({
      id: "havan",
      // (from the east side only: the walk to the mat never crosses the fire or the acharya)
      pos: () => (this.havanOn && !g.player.seated ? new Vector3(HAVAN.x + 1.9, MAT_Y, HAVAN.z) : far),
      radius: 1.6,
      label: () => (this.havanOn && !this.offering ? "[E] Sit at the havan and offer an ahuti" : null),
      act: () => void this.offerAhuti(),
    });
    g.interactions.add({
      id: "katha",
      pos: () => (this.kathaOn && !g.player.seated ? new Vector3(-12.6, DURRIE.y, 23.2) : far),
      radius: 2.8,
      label: () => (this.kathaOn ? "[E] Sit on the durrie and listen to the katha" : null),
      act: async () => {
        // he walks onto the durrie, turns to the vyas-peeth and sits down among the listeners
        if (!(await g.player.sitOnFloor(new Vector3(-12.6, DURRIE.y + 0.02, 23.2), -Math.PI / 2))) return;
        this.listening = true;
        this.heard = 0;
        g.hud.toast(tr("You sit with the others and listen.") + "\n" + tr("(move to stand up)"), true);
      },
    });
    g.interactions.add({
      id: "askPriest",
      pos: () => this.m.priest.position,
      radius: 2.6,
      label: () => (this.m.step === STEP.DONE && this.priestAtHome() && !this.consulting && !this.fetching ? "[E] Ask Pandit-ji about a worry" : null),
      act: () => void this.askPriest(),
    });
  }

  private async offerAhuti() {
    const g = this.g;
    this.offering = true;
    // he steps onto the vedi, onto the east mat facing the fire, and sits down
    if (!(await g.player.sitOnFloor(new Vector3(HAVAN.x + 1.15, MAT_Y, HAVAN.z), -Math.PI / 2))) return void (this.offering = false);
    await this.sleep(0.4);
    if (!g.player.seated || !this.havanOn) return void (this.offering = false);
    // he offers with them at every Svaha while he sits there (HavanHands): the acharya begins the next mantra as soon
    // as the ahuti on hand is over
    this.hands.add(g.player.model, "samagri", this.eastBowl, 0.1);
    const busy = Math.max(0, this.svaha + 0.25 + AHUTI_TO - this.hvT);
    this.chantT = Math.min(this.chantT, busy + 0.3);
    await this.sleep(this.chantT + SVAHA[this.chantI % MANTRAS.length] + 0.5);
    if (g.player.seated && this.hands.has(g.player.model)) {
      g.hud.toast(tr("Svaha! Your ahuti of ghee and samagri goes into the fire."), true);
      g.deed("havan_ahuti");
    }
    this.offering = false;
  }

  /** Pandit-ji is at his place by the door and the story does not need him. */
  private priestAtHome() {
    const p = this.m.priest;
    return this.m.step !== STEP.AARTI && dist2D(p.position, POI.priest) < 0.7 && !p.moving && p.model.pose === "none";
  }

  private async askPriest() {
    const g = this.g;
    const p = this.m.priest;
    if (g.time - this.lastAsk < 50) {
      p.face(g.focus());
      await g.hud.dialogue([{ speaker: "Pandit-ji", text: "Go and live what you heard first, beta. Then come again." }]);
      return;
    }
    this.fetching = true;
    p.face(g.focus());
    const pick = await g.hud.dialogue([{ speaker: "Pandit-ji", text: "Bolo beta, what weighs on your heart?" }], ASK.map((a) => ({ label: a.q })));
    const a = ASK[Math.max(0, Math.min(ASK.length - 1, pick))];
    await g.hud.dialogue([{ speaker: "Arjun", text: a.q }, ...a.a.map((t) => ({ speaker: "Pandit-ji", text: t }))]);
    if (pick < ASK.length - 1) g.deed("ask_guidance");
    this.lastAsk = g.time;
    await g.hud.dialogue([{ speaker: "Pandit-ji", text: "Wait here, beta. I will bring Mahadev's prasad." }]);
    // in through the door to the murti, a bilva leaf and a flower from Mahadev's feet, and back
    const h = TEMPLE.platform.h;
    const flower = this.prasadProp();
    await this.walk(p, [new Vector3(0.7, h, 12.6), new Vector3(0.5, h + 0.05, 14.3), new Vector3(0.45, FLOOR, 15.4), new Vector3(0.3, FLOOR, 19.4)]);
    p.face(new Vector3(0, FLOOR, 22));
    p.model.setPose("pranam");
    await this.sleep(1.6);
    p.model.setPose("give");
    await this.sleep(0.8);
    p.model.putOnPalm(flower);
    flower.setEnabled(true);
    // carried back on the open palm (with the hand hanging, its fingers curled into the flower)
    const me = g.player.feet();
    await this.walk(p, [new Vector3(0.45, FLOOR, 15.4), new Vector3(0.5, h + 0.05, 14.3), new Vector3(0.7, h, 12.6)]);
    // to Arjun, wherever he waits (a step short of him)
    const now = g.player.feet();
    const to = now.subtract(p.position);
    to.y = 0;
    const meet = now.subtract(to.normalize().scale(0.85));
    meet.y = Math.max(now.y, 0);
    if (dist2D(now, me) < 6) await this.walk(p, [meet]);
    p.face(g.player.feet());
    g.player.yaw = Math.atan2(p.position.x - now.x, p.position.z - now.z);
    p.model.setPose("give");
    await this.sleep(0.9);
    // received on the open right palm (in a pranam it sat between the pressed hands)
    g.player.model.setPose("give");
    await this.sleep(0.5);
    g.player.model.putOnPalm(flower);
    await this.sleep(1.1);
    flower.dispose(false, true);
    g.player.model.setPose("none");
    p.model.setPose("bless");
    g.hud.toast(tr("Mahadev's prasad: a bilva leaf, a marigold and a peda. Jai Bholenath!"), true);
    g.deed("prasad_receive");
    g.audio.chime(true);
    await this.sleep(1.8);
    p.model.setPose("none");
    await this.walk(p, [POI.priest.clone()]);
    p.yaw = Math.PI;
    this.fetching = false;
  }

  /** A marigold and a three-lobed bilva leaf, small in the palm. */
  private prasadProp() {
    const s = this.g.scene;
    const root = new TransformNode("prasad", s);
    sphere(s, "#f39c12", 0.06, 0, 0.02, 0, 5, root);
    for (let i = 0; i < 3; i++) {
      const leaf = sphere(s, "#2e7d32", 0.07, Math.sin(i * 1.2 - 1.2) * 0.04, 0, Math.cos(i * 1.2 - 1.2) * 0.04 - 0.02, 4, root);
      leaf.scaling.set(0.55, 0.15, 1);
      leaf.rotation.y = i * 1.2 - 1.2;
    }
    root.setEnabled(false);
    return root;
  }

  // ------------------------------------------------------------------ townsfolk with a trouble

  private async consult() {
    const p = this.m.priest;
    const d = this.devotees[Math.floor(Math.random() * this.devotees.length)];
    const fits = TROUBLES.filter((t) => !t[2] || (t[2] === "f") === !!d.model.spec.female);
    const [ask, word] = fits[Math.floor(Math.random() * fits.length)];
    const h = TEMPLE.platform.h;
    const ok = () => this.m.step !== STEP.AARTI && !this.fetching;
    this.consulting = true;
    d.place(this.gate(), 0);
    d.model.root.setEnabled(true);
    d.model.setPose("none");
    const front = POI.priest.add(new Vector3(0, 0, -0.95));
    await this.walk(d, [new Vector3(1.3, 0.05, 0.4), new Vector3(1.6, h, 4.6), front]);
    if (ok() && this.priestAtHome()) {
      d.face(p.position);
      p.face(d.position);
      d.model.setPose("pranam");
      await this.sleep(1.5);
      d.model.setPose("none");
      d.say(ask, 4.5);
      await this.sleep(5);
      if (ok()) {
        p.say(word, 5.5);
        await this.sleep(6);
      }
      if (ok()) {
        p.model.setPose("give");
        await this.sleep(1.1);
        d.model.setPose("pranam");
        p.model.setPose("bless");
        await this.sleep(1.6);
        p.model.setPose("none");
        d.model.setPose("none");
        d.say("Jai Mahadev. Thank you, Pandit-ji.", 2.5);
        await this.sleep(1.2);
      }
      p.yaw = Math.PI;
    }
    await this.walk(d, [new Vector3(1.6, h, 4.6), new Vector3(1.3, 0.05, 0.4), this.gate()]);
    d.model.root.setEnabled(false);
    this.consulting = false;
    this.consultT = 25 + Math.random() * 35;
  }

  // ------------------------------------------------------------------ helpers

  private sleep(s: number) {
    return new Promise<void>((done) => this.timers.push({ t: s, done }));
  }

  private walk(n: Npc, pts: Vector3[]) {
    return new Promise<void>((done) => {
      const next = (i: number) => (i >= pts.length ? done() : n.walkTo(pts[i], () => next(i + 1)));
      next(0);
    });
  }

  // ------------------------------------------------------------------ every frame

  update(dt: number) {
    const g = this.g;
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i];
      t.t -= dt;
      if (t.t <= 0) {
        this.timers.splice(i, 1);
        t.done();
      }
    }
    const me = g.focus();
    const near = dist2D(me, new Vector3(0, 0, 10)) < (this.low ? 55 : 75);
    const aarti = this.m.step === STEP.AARTI;
    // the programme: the havan burns about 3½ minutes in every 5, the katha 4½ in every 7
    const havan = !aarti && g.time % 300 < 210;
    // (a story being told is finished before the katha closes for the time being)
    const katha = !aarti && ((g.time + 120) % 420 < 280 || (this.kathaOn && this.line >= 0));
    if (havan !== this.havanOn) this.showHavan(havan);
    if (katha !== this.kathaOn) {
      this.showKatha(katha);
      if (katha && near && g.time - this.kathaToldT > 60) {
        this.kathaToldT = g.time;
        g.hud.toast(tr("The Shiv Mahapuran katha is beginning in the mandir courtyard."), true);
      }
    }
    const acharyaOn = !aarti;
    if (this.acharya.npc.model.root.isEnabled() !== (acharyaOn && near)) this.acharya.npc.model.root.setEnabled(acharyaOn && near);

    for (const n of this.npcs()) {
      if (!near || !n.model.root.isEnabled()) continue;
      n.update(dt);
    }
    if (!near) return;

    if (this.havanOn) this.tickHavan(dt);
    if (this.kathaOn) this.tickKatha(dt);
    if (this.listening && !g.player.seated) this.listening = false;

    if (!this.consulting && !this.fetching && !aarti) {
      this.consultT -= dt;
      if (this.consultT <= 0 && this.priestAtHome() && !g.hud.dialogueActive && dist2D(me, this.m.priest.position) > 3.2) void this.consult();
    }
  }

  private tickHavan(dt: number) {
    const t = performance.now() / 1000;
    this.flare = Math.max(0, this.flare - dt);
    const boost = 1 + this.flare * 0.8;
    this.flames.forEach((f, i) => {
      const k = 0.75 + 0.25 * Math.sin(t * (9 + i * 2.3) + i) + 0.12 * Math.sin(t * 23 + i * 4);
      f.scaling.set(1 + this.flare * 0.3, k * boost, 1 + this.flare * 0.3);
      f.position.y = HAVAN.y + 0.14 + 0.37 * k * boost;
    });
    if (this.fireLight) this.fireLight.intensity = (1.1 + 0.35 * Math.sin(t * 13) + 0.2 * Math.sin(t * 31)) * boost;
    for (const p of this.smoke) {
      const m = p.metadata as { t: number };
      m.t = (m.t + dt / 4.5) % 1;
      p.position.set(HAVAN.x + Math.sin(t * 0.7 + m.t * 6) * 0.15 * m.t, HAVAN.y + 0.7 + m.t * 2.2, HAVAN.z + m.t * 0.4);
      p.scaling.setAll(0.6 + m.t * 2.2);
      p.visibility = 1 - m.t;
    }
    // every few seconds the acharya chants, and at its "Svaha" each offers into the fire (HavanHands): the ghee from
    // his sruva, the samagri from the couple's fingers, and Arjun's if he sits on the east mat
    this.chantT -= dt;
    this.hvT += dt;
    if (this.chantT <= 0) {
      this.chantT = 6.5;
      this.hvT = 0;
      this.flared = false;
      const i = this.chantI++ % MANTRAS.length;
      this.svaha = SVAHA[i];
      this.mantra = i;
      this.said = false;
    }
    if (!this.said && this.hvT >= this.svaha - SVAHA_SAID[this.mantra]) {
      this.said = true;
      this.acharya.npc.say(MANTRAS[this.mantra], 3.5);
    }
    const g = this.g;
    if (this.hands.has(g.player.model) && !g.player.seated) this.hands.remove(g.player.model);
    // (the fire answers the first offering of each Svaha: one flare and one hiss, not one per hand)
    if (this.hands.update(this.hvT - this.svaha, dt) && !this.flared) {
      this.flared = true;
      this.flare = Math.max(this.flare, 1);
      g.audio.at(HAVAN).pour(0.3);
    }
  }

  private tickKatha(dt: number) {
    const g = this.g;
    const story = STORIES[this.story % STORIES.length];
    this.lineT -= dt;
    if (this.lineT > 0) return;
    this.line++;
    if (this.line < story.length) {
      this.vachak.npc.say(story[this.line], LINE_S - 0.5);
      this.vachak.npc.model.setPose(this.line % 3 === 2 ? "talk" : "sit");
      this.lineT = LINE_S;
      if (this.listening) this.heard++;
      return;
    }
    if (this.line === story.length) {
      // the end: everyone calls out, then a pause before the next story
      this.vachak.npc.model.setPose("sit");
      this.vachak.npc.say("Bolo Shiv Shankar Bhagwan ki… Jai!", 3);
      setTimeout(() => {
        for (const l of this.listeners) l.npc.model.setPose("pranam");
        this.listeners[0]?.npc.say("Har Har Mahadev!", 2);
        setTimeout(() => this.listeners.forEach((l) => l.npc.model.setPose("sit")), 2500);
      }, 1800);
      if (this.listening && this.heard >= story.length - 2) {
        g.deed("katha_shravan");
        g.hud.toast(tr("The katha stays with you: Mahadev's story, in your own heart."), true);
      }
      this.heard = 0;
      this.lineT = 20;
      return;
    }
    this.story++;
    this.line = -1;
    this.lineT = 1;
  }
}

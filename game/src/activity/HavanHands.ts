import { Color3, Mesh, MeshBuilder, Quaternion, StandardMaterial, TransformNode, Vector3, type Scene } from "@babylonjs/core";
import { PujaRig } from "../puja/PujaRig";
import { smooth, span } from "../puja/PujaKit";
import type { PersonModel } from "../npc/PersonModel";

/**
 * How long before its Svaha an ahuti sets off (to the bowl), and how long after it the hand is back at rest. A mantra's
 * Svaha falls at least this long after it begins (TempleLife's SVAHA), so each ahuti starts from rest.
 */
export const AHUTI_FROM = -2.2;
export const AHUTI_TO = 2.4;
/** How far up the sruva's handle the fist holds it (m from the cup). */
const GRIP = 0.29;

/** One person offering at the havan. */
interface Offerer {
  rig: PujaRig;
  model: PersonModel;
  /** ghee from the sruva (the acharya), or a pinch of samagri in mrigi mudra */
  kind: "ghee" | "samagri";
  /** the bowl the offering is taken from (world) */
  bowl: Vector3;
  /** seconds after the Svaha this one lets go (a couple offer together, a breath apart) */
  lag: number;
  /** where the palm rested as this ahuti began (it returns there before the pose takes the arm back) */
  rest: Vector3 | null;
  /** this ahuti's samagri has been let go into the fire / its ghee poured */
  done: boolean;
  /** the last frame's T: an ahuti begins only from its start (someone sitting down mid-way waits for the next) */
  lastT: number;
  /** from the thumb and index's pinch to the palm (world, eased): the palm is aimed so the pinch is in the samagri */
  pinchOff: Vector3;
  /** each body's ahuti reaches the same fire at its own size */
  hs: number;
}

const UP = Vector3.UpReadOnly;

/**
 * The havan's ahutis, by hand (the user: "work on havan pujari animations ... finger and hand movements"). At each
 * "Svaha" the acharya pours ghee into the fire from his sruva, dipped first in the ghee bowl before him, his left hand
 * resting on his knee; the yajman couple, and Arjun when he sits on the east mat, take a pinch of samagri from their
 * bowls in mrigi mudra (the thumb on the middle and ring fingers, the index and little finger out) and carry it,
 * palm up, out over the fire, the fingers opening as the mantra ends. Each sitter's arm through a PujaRig (the
 * puja's solver: right for every body's own arm lengths); between ahutis the arms are the sitting pose's own.
 */
export class HavanHands {
  private offerers: Offerer[] = [];
  /** the acharya's sruva: a wooden handle with a small cup at its end (+y from the cup up the handle) */
  readonly sruva: TransformNode;
  private sruvaHeld: Offerer | null = null;
  private bits: { m: Mesh; v: Vector3; life: number }[] = [];
  private bitMat: StandardMaterial[];
  private hb = new Quaternion();
  private pn = new Vector3();
  private fd = new Vector3();

  constructor(scene: Scene, private fire: Vector3, low: boolean) {
    const wood = new StandardMaterial("sruvaWood", scene);
    wood.diffuseColor = Color3.FromHexString("#8a5a2b");
    wood.specularColor = new Color3(0.08, 0.06, 0.04);
    this.sruva = new TransformNode("sruva", scene);
    this.sruva.rotationQuaternion = new Quaternion();
    const handle = MeshBuilder.CreateCylinder("sruvaHandle", { diameterTop: 0.014, diameterBottom: 0.018, height: 0.4, tessellation: 6 }, scene);
    handle.position.y = 0.2;
    handle.material = wood;
    handle.parent = this.sruva;
    const cup = MeshBuilder.CreateSphere("sruvaCup", { diameter: 0.055, segments: 5 }, scene);
    cup.scaling.set(1, 0.55, 1.15);
    cup.material = wood;
    cup.parent = this.sruva;
    for (const m of [handle, cup]) m.isPickable = false;
    this.sruva.setEnabled(false);
    // a few drops of ghee and grains of samagri, falling into the fire (none on phones)
    const ghee = new StandardMaterial("gheeDrop", scene);
    ghee.diffuseColor = Color3.FromHexString("#f4c542");
    ghee.emissiveColor = new Color3(0.45, 0.33, 0.08);
    const sam = new StandardMaterial("samagriBit", scene);
    sam.diffuseColor = Color3.FromHexString("#5b3b1e");
    this.bitMat = [ghee, sam];
    if (!low) {
      for (let i = 0; i < 12; i++) {
        const m = MeshBuilder.CreateSphere("havanBit", { diameter: 0.016, segments: 3 }, scene);
        m.isPickable = false;
        m.setEnabled(false);
        this.bits.push({ m, v: new Vector3(), life: 0 });
      }
    }
  }

  /** Someone sits down to offer (the acharya with his sruva; samagri for anyone else). */
  add(model: PersonModel, kind: "ghee" | "samagri", bowl: Vector3, lag = 0) {
    if (this.offerers.some((o) => o.model === model)) return;
    const o: Offerer = { rig: new PujaRig(model), model, kind, bowl, lag, rest: null, done: false, lastT: NaN, pinchOff: new Vector3(0, 0.045, 0), hs: model.height / 1.72 };
    this.offerers.push(o);
    if (kind === "ghee") this.sruvaHeld = o;
  }

  /** They get up (or the havan is over for now): the arm is the pose's again. */
  remove(model: PersonModel) {
    const i = this.offerers.findIndex((o) => o.model === model);
    if (i < 0) return;
    const o = this.offerers[i];
    o.rig.release();
    if (this.sruvaHeld === o) {
      this.sruvaHeld = null;
      this.sruva.setEnabled(false);
    }
    this.offerers.splice(i, 1);
  }

  has(model: PersonModel) {
    return this.offerers.some((o) => o.model === model);
  }

  /** Everyone stops (the havan is put out, or nobody is near to see it). */
  clear() {
    for (const o of [...this.offerers]) this.remove(o.model);
    for (const b of this.bits) (b.life = 0), b.m.setEnabled(false);
  }

  /**
   * One frame: `t` seconds from this mantra's Svaha (negative before it). Returns true on the frame an offering goes
   * into the fire (the fire flares).
   */
  update(t: number, dt: number): boolean {
    let flared = false;
    // (solved every frame, phones too: a frame skipped stepped the arm's wishes twice as far the next, and the solve is
    // a few sums for three or four arms)
    for (const o of this.offerers) {
      if (!o.model.root.isEnabled()) continue;
      const T = t - o.lag;
      if (o.kind === "ghee") flared = this.ghee(o, T) || flared;
      else flared = this.samagri(o, T, dt) || flared;
      o.lastT = T;
    }
    this.fall(dt);
    return flared;
  }

  /** where this sitter is and faces: forward, right, toward the fire (all level) */
  private frameOf(o: Offerer) {
    const m = o.model;
    const yaw = m.root.rotation.y;
    const fwd = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const right = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const at = m.root.position;
    const toFire = new Vector3(this.fire.x - at.x, 0, this.fire.z - at.z);
    const dist = toFire.length();
    toFire.scaleInPlace(1 / (dist || 1));
    return { at, fwd, right, toFire, dist };
  }

  private palmOf(o: Offerer) {
    const r = o.model.rig();
    r.palmR.computeWorldMatrix(true);
    return r.palmR.getAbsolutePosition().clone();
  }

  /**
   * A pinch of samagri: down to the bowl (the fingers into it), up in mrigi mudra, out over the fire palm up, the
   * fingers opening at the Svaha, back to the knee. T: seconds from this offerer's Svaha.
   */
  private samagri(o: Offerer, T: number, dt: number): boolean {
    // (unhurried, as a pujari offers: to the bowl 0.6 s, the pinch 0.35 s, up to the chest 0.65 s and out over the
    // fire 0.65 s, the arcs overlapping; let go at the Svaha; back to the knee in 1.1 s. At first the arm swung out in
    // 0.3 s and its joints trailed the solver by up to 1.5 rad)
    const active = T > AHUTI_FROM && T < AHUTI_TO && (o.rest !== null || o.lastT <= AHUTI_FROM);
    if (!active) {
      if (o.rest) {
        o.rest = null;
        o.done = false;
        o.rig.begin();
        o.rig.commit();
      }
      return false;
    }
    if (!o.rest) {
      o.rest = this.palmOf(o);
      o.done = false;
    }
    const F = this.frameOf(o);
    const hs = o.hs;
    const toBowl = smooth(span(T, -2.2, -1.6));
    const inBowl = span(T, -1.6, -1.25);
    const lift = smooth(span(T, -1.25, -0.6));
    const out = smooth(span(T, -0.72, -0.04));
    const back = smooth(span(T, 0.35, 1.45));
    // the pinch down into the samagri heaped in the bowl (the palm aimed off it by where the pinch is in the hand: aimed
    // with the palm, the fingertips stopped 6-8 cm over it)
    const pk = o.model.skin?.pinch(1);
    if (pk && toBowl > 0.3) {
      const off = this.palmOf(o).subtract(pk.pos);
      o.pinchOff.addInPlace(off.subtractInPlace(o.pinchOff).scaleInPlace(Math.min(1, dt * 8)));
    }
    const bowl = o.bowl.add(new Vector3(0, 0.012 + 0.02 * Math.sin(inBowl * Math.PI), 0)).addInPlace(o.pinchOff);
    // carried up before the chest, the palm turned up (the samagri on the fingers, the thumb holding it)
    // (before the right shoulder, not the middle: a hand carried across the body points its fingers to the left)
    const ready = F.at.add(F.toFire.scale(0.38 * hs)).addInPlace(F.right.scale(0.16 * hs)).addInPlace(new Vector3(0, 0.48 * hs, 0));
    // over the kund's inner tier, a hand's height above its rim (the flames lick up through the middle)
    // (drawn within the arm's reach before the path eases out to it and back: see PujaRig.inReach)
    const over = o.rig.inReach(1, F.at.add(F.toFire.scale(Math.min(F.dist - 0.36, 0.76 * hs))).addInPlace(F.right.scale(0.1 * hs)).addInPlace(new Vector3(0, 0.46, 0)));
    let p = Vector3.Lerp(o.rest, bowl, toBowl);
    p = Vector3.Lerp(p, ready, lift);
    p = Vector3.Lerp(p, over, out);
    p = Vector3.Lerp(p, o.rest, back);
    const R = o.rig;
    R.begin();
    R.reach(1, p, 0.32, true);
    // the fingers: in the bowl a pinch, carried in mrigi mudra, opened at the Svaha, then loose again
    if (T < -1.2) R.shape(1, toBowl > 0.6 ? "pinch" : "relax");
    else if (T < 0.0) R.shape(1, "mrigi");
    else if (T < 0.5) R.shape(1, "open", { wt: 1.4 }); // (the palm still up as the fingers open: it slides off them)
    else R.shape(1, "relax");
    // carried and offered palm up, the fingers toward the fire, however the arm is turned: the wrist learns it each
    // frame (the shapes' own twist left the palm 110-145 degrees from up and the fingers pointing left, across the
    // body). Letting go, the fingertips dip to the fire.
    if (T > -1.2 && T < 0.5) {
      const B = o.model.skin?.handBasis(1, this.hb);
      if (B) {
        const dip = smooth(span(T, -0.1, 0.25)) * 0.35;
        const palmWant = UP.add(F.toFire.scale(0.2 + dip)).normalize();
        const fingWant = F.toFire.add(new Vector3(0, -0.15 - dip, 0)).normalize();
        // (both cannot be had at the arm's length: the forearm's twist runs out. The palm counts for more, the fingers
        // follow as far as the wrist lets them: palm up to its side, as a pinch of samagri is carried)
        R.steady(1, Vector3.Forward().rotateByQuaternionToRef(B, this.pn).scaleInPlace(-1), palmWant, dt, Vector3.Up().rotateByQuaternionToRef(B, this.fd).scaleInPlace(0.55), fingWant);
      }
    }
    // leaning to the bowl and out to the fire, upright between (kneeling, the shoulders ride higher over the heels:
    // a deeper bow from the hips down to the bowl, which a cross-legged sitter has at his knee)
    const kneel = o.model.floorStyle() === "vajra";
    R.lean(0.05 + 0.36 * Math.max(toBowl * (1 - lift) * (kneel ? 1.9 : 0.7), out * (1 - back)));
    R.look(Vector3.Lerp(o.bowl, this.fire.add(new Vector3(0, 0.3, 0)), lift), 0.8);
    R.commit();
    let flared = false;
    if (!o.done && T >= 0) {
      o.done = true;
      flared = true;
      // the grains fall from between the fingers into the fire
      const hand = this.palmOf(o);
      for (let i = 0; i < 4; i++) this.drop(hand.add(F.toFire.scale(0.04)), F.toFire.scale(0.35 + i * 0.08).addInPlace(new Vector3((i - 1.5) * 0.04, 0.15, 0)), 1);
    }
    return flared;
  }

  /**
   * Ghee from the sruva: taken up from the ghee bowl, where it rests between ahutis (its cup in the ghee, the handle
   * leaning back toward him), dipped, lifted out, carried over the fire, tipped at the Svaha (the drops fall), laid back
   * in the bowl, and the hand back on the knee. T: seconds from the Svaha.
   * (At first he held it all the time, the cup on the mat before him: its handle ran through his crossed shin)
   */
  private ghee(o: Offerer, T: number): boolean {
    const F = this.frameOf(o);
    // the sruva at rest in the bowl: the cup in the ghee, the handle up over the bowl's rim, back toward him and out to
    // his right hand
    const restCup = o.bowl.add(new Vector3(0, 0.03, 0));
    const restDir = F.toFire.scale(-0.5).addInPlace(F.right.scale(0.3)).addInPlace(new Vector3(0, 0.8, 0)).normalize();
    const grip = restCup.add(restDir.scale(GRIP));
    const active = T > AHUTI_FROM && T < AHUTI_TO && (o.rest !== null || o.lastT <= AHUTI_FROM);
    if (!active) {
      if (o.rest) {
        o.rest = null;
        o.rig.begin();
        o.rig.commit();
      }
      if (T < AHUTI_FROM || T > AHUTI_TO) o.done = false;
      this.placeSruva(restCup, restDir);
      return false;
    }
    if (!o.rest) {
      o.rest = this.palmOf(o);
      o.done = false;
    }
    const grab = smooth(span(T, -2.2, -1.65));
    const hold = smooth(span(T, -1.65, -1.25));
    const dip = span(T, -1.6, -1.2);
    const lift = smooth(span(T, -1.2, -0.6));
    const out = smooth(span(T, -0.75, -0.05));
    const tip = Math.sin(span(T, -0.05, 0.45) * Math.PI);
    // (laid back unhurried: in 0.85 s the hand had swung back at 1.2 m/s, the shoulder through 2.5 rad in 0.6 s)
    const back = smooth(span(T, 0.5, 1.65));
    const lay = smooth(span(T, 1.35, 1.75));
    const letGo = smooth(span(T, 1.75, 2.35));
    const bowlDip = o.bowl.add(new Vector3(0, 0.03 - 0.025 * Math.sin(dip * Math.PI), 0));
    const above = o.bowl.add(new Vector3(0, 0.2, 0)).addInPlace(F.toFire.scale(0.12));
    // the cup over the fire's middle, a little short of it, above the flames' tips
    // (where the fist can hold it: the hand's point drawn within the arm's reach before the path eases out to it)
    const holdOut = F.toFire.scale(-0.82).addInPlace(new Vector3(0, 0.5, 0)).normalize().scaleInPlace(GRIP);
    const overCup = o.rig.inReach(1, F.at.add(F.toFire.scale(F.dist - 0.12)).addInPlace(new Vector3(0, 0.62 - tip * 0.05, 0)).addInPlace(holdOut)).subtractInPlace(holdOut);
    let cup = Vector3.Lerp(restCup, bowlDip, hold);
    cup = Vector3.Lerp(cup, above, lift);
    cup = Vector3.Lerp(cup, overCup, out);
    cup = Vector3.Lerp(cup, restCup, back);
    // held: the hand up the handle from the cup, back toward the body and up (the cup lower than the hand), a little
    // more up as it tips to pour; taken up and laid down, the handle turns from and to its lean in the bowl
    const holdDir = F.toFire.scale(-0.82).addInPlace(new Vector3(0, 0.5 + 0.12 * tip, 0)).normalize();
    const dir = Vector3.Lerp(restDir, holdDir, hold * (1 - lay)).normalize();
    const held = grab >= 1 && letGo <= 0;
    // the hand: to the handle, with it while it is held, then back to the knee
    const hand = held ? cup.add(dir.scale(GRIP)) : grab < 1 ? Vector3.Lerp(o.rest, grip, grab) : Vector3.Lerp(grip, o.rest, letGo);
    const R = o.rig;
    R.begin();
    R.reach(1, hand, 0.3, true);
    // the handle in the fist, the thumb along it (closing on it as the hand arrives, opening as it leaves)
    if (grab > 0.8 && letGo < 0.2) R.shape(1, "fist", { c: 0.82, t: 0.7, wt: 0.25 });
    else R.shape(1, "relax");
    R.lean(0.06 + 0.28 * Math.max(grab * (1 - lift) * 0.6, out * (1 - back), back * (1 - letGo) * 0.6));
    if (grab * (1 - letGo) > 0.01) R.look(Vector3.Lerp(o.bowl, this.fire.add(new Vector3(0, 0.3, 0)), lift * (1 - back)), 0.8 * Math.min(1, grab * 2) * (1 - letGo));
    R.commit();
    // the sruva hangs from the fist while held (where the hand really is: reaching out over the fire it falls a little
    // short, and a cup kept at the aim left the fist past the handle's end), else it lies in the bowl
    // (eased onto the fist just after it closes on the handle, and off it just before it lets go, so the sruva never
    // pops by the few cm the hand trails its aim)
    if (held) {
      const g = o.model.skin?.grip(1)?.pos ?? this.palmOf(o);
      const w = Math.min(smooth(span(T, -1.65, -1.4)), 1 - smooth(span(T, 1.5, 1.75)));
      cup = Vector3.Lerp(cup, g.subtract(dir.scale(GRIP)), w);
      this.placeSruva(cup, dir);
    } else this.placeSruva(restCup, restDir);
    let flared = false;
    if (!o.done && T >= 0.05) {
      o.done = true;
      flared = true;
      for (let i = 0; i < 3; i++) this.drop(cup.add(F.toFire.scale(0.025)), new Vector3(0, -0.1 - i * 0.12, 0).addInPlace(F.toFire.scale(0.06)), 0, i * 0.08);
    }
    return flared;
  }

  /** The sruva with its cup at `cup`, the handle along `dir` (unit). */
  private placeSruva(cup: Vector3, dir: Vector3) {
    Quaternion.FromUnitVectorsToRef(UP, dir, this.sruva.rotationQuaternion!);
    this.sruva.position.copyFrom(cup);
    this.sruva.setEnabled(true);
  }

  /** a drop of ghee (0) or a grain of samagri (1), falling into the fire */
  private drop(at: Vector3, v: Vector3, kind: 0 | 1, delay = 0) {
    const b = this.bits.find((x) => x.life <= 0);
    if (!b) return;
    b.m.material = this.bitMat[kind];
    b.m.position.copyFrom(at);
    b.v.copyFrom(v);
    b.life = 1.2 + delay;
    b.m.setEnabled(delay <= 0);
    b.m.metadata = { delay };
  }

  private fall(dt: number) {
    for (const b of this.bits) {
      if (b.life <= 0) continue;
      const md = b.m.metadata as { delay: number };
      if (md.delay > 0) {
        md.delay -= dt;
        b.life -= dt;
        if (md.delay <= 0) b.m.setEnabled(true);
        continue;
      }
      b.life -= dt;
      b.v.y -= 9.8 * dt;
      b.m.position.addInPlace(b.v.scale(dt));
      // gone into the fire (or onto the ash bed)
      if (b.life <= 0 || b.m.position.y < this.fire.y + 0.2) {
        b.life = 0;
        b.m.setEnabled(false);
      }
    }
  }
}

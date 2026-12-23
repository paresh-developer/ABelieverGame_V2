/**
 * The sabzi-wala's lane as a street, the brain of it (no meshes: Laari.ts dresses it; the tests drive it with stand-ins).
 *
 * He pushes his laari slowly down the homes' lane calling out what he has, and stops at the doors. People come out of
 * their houses: Ben with her steel basket, Kaka with his cloth bag, a child sent by Mummy. Someone calls "Sabziwale!"
 * and he stops where he is. At the cart one person is served at a time (the others pick over the tomatoes or wait their
 * turn): the price is asked, tomatoes are picked up and squeezed, there is a little bargaining, he weighs on his hand
 * taraazu, throws in dhaniya and mirchi free, is paid in notes, coins or by UPI at the QR card, pours it into their bag,
 * and they walk home. Some only ask and go. A cow from the garden comes for the greens and is shooed off gently, with a
 * leaf for her trouble. Arjun can step up too (Game: [E]).
 *
 * Everything happens on the west side of the cart (the lawn's edge): between the cart and the house fronts there is
 * only half a metre. People walk round the cart's ends, never through it, and the cart never moves while anyone is at
 * it or crossing its way. Far from Arjun nobody comes out (and anyone out goes in): only the cart creeps on.
 */

/** The lane (metres): the cart runs along x = X, the doors are at x 28.95, their steps at doorX. */
export const LANE = { X: 27.95, doorX: 28.62, z0: -42, z1: 38 };
/** The cart's footprint about its centre: half width, front, back of the bed, and the push handles behind. */
export const CART = { halfW: 0.5, front: 0.95, back: 0.95, handleW: 0.4, handles: 1.5, speed: 0.85 };
/** A person's radius (as Npc's capsule). */
export const BODY_R = 0.3;
/** The doors: z of each house's door (the house at z -2 is Sharma Niwas: Mummy is inside, nobody comes out of it). */
export const DOORS = [-36, -19, -2, 15, 32];

/** Where people stand, relative to the stopped cart (lateral x from the axis, `a` along it, + toward the front):
 *  A the counter beside the vendor, B browsing at the tomatoes, C waiting on the lawn's edge (behind A, clear of
 *  the bougainvillea by each house's path); W the walking line. */
export const SPOTS = { A: { x: -0.95, a: -0.45 }, B: { x: -0.95, a: 0.42 }, C: { x: -2.2, a: -0.6 } };
const WALK_X = -1.6;
/** The garden shrubs beside the lane (world/Greenery.ts: bougainvillea either side of each house's path, two in the
 *  south-east garden), crowns up to about a metre round: the waiting place keeps a body clear of them. */
export const SHRUBS: P[] = [
  ...[-2, 15, 32].flatMap((d) => [d - 1.7, d + 1.7]).filter((z) => z < 33).map((z) => ({ x: 25.0, z })),
  { x: 24.5, z: -17.4 },
  { x: 24.4, z: -38.4 },
];
const SHRUB_CLEAR = 1.3;
/** How far past the bed's front and the vendor's back people go round the cart. */
const FRONT_CLEAR = CART.front + BODY_R + 0.25;
const BACK_CLEAR = 1.55 + BODY_R + 0.32;
/** The vendor's place while serving: beside the handles on the customers' side, and while pushing: behind them. */
const VENDOR_SERVE = { x: -0.75, a: -1.3 };
const VENDOR_PUSH = { x: 0, a: -1.55 };
/** The doors' stops: the cart halts with the door just past its front, so whoever comes out steps clear of it. */
const STOP_OFFSET = 2.4;

export type Kind = "ben" | "kaka" | "kid";
export type Pay = "note" | "coin" | "upi";
export type Veg = "tomato" | "onion";
export type Gesture = "none" | "talk" | "hail" | "pick" | "squeeze" | "putback" | "holdOpen" | "payNote" | "payCoin" | "scan" | "namaste" | "wave";
export type VGesture = "push" | "none" | "call" | "talk" | "weigh" | "pour" | "greens" | "takeMoney" | "shoo" | "toss";
export type CState = "home" | "out" | "hail" | "walk" | "wait" | "browse" | "deal" | "toCounter" | "counter" | "leave" | "in";
type SpotName = keyof typeof SPOTS;

export interface P {
  x: number;
  z: number;
}

/** A customer's body, as the lane drives it (Laari: an Npc; tests: a stand-in walking in straight lines). */
export interface Body {
  readonly x: number;
  readonly z: number;
  walkTo(x: number, z: number): void;
  /** Reached the last walkTo, standing on the point itself (or never sent anywhere). */
  arrived(): boolean;
  appear(x: number, z: number, yaw: number): void;
  vanish(): void;
  face(x: number, z: number): void;
  say(text: string, secs: number): void;
  gesture(g: Gesture): void;
}
export interface VendorBody {
  /** `loud`: one of his calls down the lane (heard further off). */
  say(text: string, secs: number, loud?: boolean): void;
  gesture(g: VGesture): void;
}
export interface CowBody {
  readonly x: number;
  readonly z: number;
  goTo(x: number, z: number): void;
  arrived(): boolean;
  face(x: number, z: number): void;
  /** Head stretched to the cart's greens. */
  nibble(on: boolean): void;
  /** Eats the leaves he tossed down (seconds). */
  eat(secs: number): void;
  /** Wanders the garden by herself. */
  roam(on: boolean): void;
}
export interface Stage {
  /** A house door opens (someone steps out or goes in) and closes. */
  door(z: number, open: boolean): void;
}

/** One step of a scene at the cart: who says what, with which gesture, for how long. */
interface Step {
  by: "c" | "v";
  say?: string;
  g?: Gesture | VGesture;
  t: number;
  fn?: () => void;
}

export class Customer {
  state: CState = "home";
  /** seconds in the current state */
  t = 0;
  /** seconds before coming out again */
  cool = 0;
  spot: SpotName | null = null;
  path: P[] = [];
  /** the point being walked to now */
  goal: P | null = null;
  script: Step[] = [];
  stepT = 0;
  /** what happened, for the tests and for anyone curious: "out", "hail", "ask", "squeeze", "bargain", "weigh", ... */
  log: string[] = [];
  /** this visit */
  askOnly = false;
  pay: Pay = "note";
  veg: Veg = "tomato";
  bought = false;
  /** the money (or phone) is in the hand: the view shows it */
  paying: Pay | null = null;
  constructor(
    readonly kind: Kind,
    readonly body: Body,
    readonly home: number,
  ) {}
  get active() {
    return this.state !== "home";
  }
}

type CowState = "graze" | "come" | "close" | "nibble" | "shoo" | "eat" | "go";

const VEG = {
  tomato: { name: "tamatar", Name: "Tamatar", price: 40 },
  onion: { name: "pyaaz", Name: "Pyaaz", price: 30 },
};

/** What everyone says. {veg} {Veg} {price} {lo} {mid} {amt} {ch} {who} are filled in. */
export const LINES = {
  hail: {
    ben: ["Sabziwale! O sabziwale!", "Bhaiya! Ruko, ruko!", "Shaakwala! Ubha raho!"],
    kaka: ["Arre sabziwale! Ruko zara!", "O shaakwala! Ubho re!"],
    kid: ["Aaya mummy! …Bhaiya! Sabziwale bhaiya!", "Sabziwale bhaiya, ruko!"],
  },
  ack: ["Aaya, {who}!", "Haan, aaya aaya!", "Ruko {who}, aaya!"],
  ask: {
    ben: ["Bhaiya, {veg} kaise diye?", "{Veg} kya bhaav hai, bhaiya?", "Bhaiya, aaj {veg} kitne ka?"],
    kaka: ["Arre bhai, {veg} kya bhaav?", "{Veg} kitne ke, beta?"],
    kid: ["Bhaiya, mummy ne aadha kilo {veg} mangaye hain!", "Bhaiya, aadha kilo {veg} dena. Mummy ne bola hai."],
  },
  price: ["{price} rupaye kilo, {who}. Ekdum taaza!", "{price} ka kilo. Aaj subah hi mandi se laaya hoon.", "{price} rupaye, {who}. Dekh lo, kitne laal hain!"],
  kidOk: ["Haan beta, abhi deta hoon."],
  soft: ["Ye toh naram hai…", "Hmm, ye theek hai."],
  grumble: ["Sabzi kitni mehngi ho gayi hai!"],
  askOnly: {
    ben: ["{price}? Bahut mehenga hai. Rehne do, bhaiya.", "Achha… kal le lungi."],
    kaka: ["{price} rupaye? Hamare zamane mein toh dus ka kilo tha!", "Rehne do beta, ghar mein abhi hai."],
    kid: ["Achha bhaiya, mummy se poochh ke aata hoon."],
  },
  askOnlyReply: ["Koi baat nahi.", "Kal aana, {who}! Kal bhinda bhi laaunga."],
  bargain: {
    ben: ["{lo} mein do na, bhaiya. Roz aate hain!", "{lo} ka lagao, bhaiya."],
    kaka: ["Beta, {lo} lagao. Purana grahak hoon."],
    kid: [],
  },
  counter: ["Nahi {who}, mandi mein hi mehenga hai. Achha chalo, {mid} de do.", "{mid} final, {who}. Isse kam nahi."],
  accept: ["Theek hai, ek kilo tolo.", "Kya karein, chalta hai."],
  weigh: ["Ye lo, poora ek kilo. Dekh lo kaanta!", "Dekho, upar se thoda zyada hi hai."],
  weighKid: ["Aadha kilo, beta. Dekh, kaanta seedha."],
  askGreens: {
    ben: ["Dhaniya-mirchi daal dena, bhaiya!", "Thoda dhaniya bhi, haan?"],
    kaka: ["Mirchi daal dena, beta."],
    kid: [],
  },
  greens: ["Haan haan, dhaniya-mirchi free!", "Ye lo, mirchi-dhaniya mere taraf se."],
  greensKid: ["Ye le, mummy ke liye dhaniya free!"],
  payNote: ["Ye lo."],
  change: ["Ye lo, {ch} wapas."],
  upiAsk: ["Bhaiya, UPI chalega?"],
  upiOk: ["Haan {who}, scan kar lo. Card wahan laga hai."],
  upiDone: ["Aa gaya, {who}. ₹{amt}."],
  payCoin: ["Ye lo bhaiya, chhutte."],
  coinThanks: ["Shabash, beta!"],
  pour: ["Sambhal ke, {who}."],
  bye: {
    ben: ["Jai Shri Krishna!", "Chalo, aavjo!"],
    kaka: ["Ram Ram!", "Jai Shri Krishna!"],
    kid: ["Thank you bhaiya!"],
  },
  byeReply: ["Jai Shri Krishna! Kal phir aana.", "Aavjo, {who}!"],
  byeKid: ["Dhyaan se jaana, beta!"],
  cow: ["Arre, Gau mata! Chalo, chalo…", "Arre arre, sabzi nahi, maa!"],
  cowLeaf: ["Ye lo, patte khao. Ab jao."],
  side: ["Zara side dena, bhaiya!"],
};

const WHO: Record<Kind, string> = { ben: "ben", kaka: "kaka", kid: "beta" };

export interface LaneOpts {
  /** His calls down the lane (recorded: Laari's CALLS). */
  calls: string[];
  rng?: () => number;
  /** Homes of the customers. */
  homes?: Partial<Record<Kind, number>>;
}

export class SabziLane {
  /** the cart's centre along the lane, which way it faces (+1 north), pushing or stopped */
  z: number;
  dir: 1 | -1 = 1;
  moving = true;
  /** the vendor: where, which way he faces, and how far between his two places (0 pushing .. 1 serving) */
  vendorX = LANE.X;
  vendorZ = 0;
  vendorYaw = 0;
  serveK = 0;
  vendorG: VGesture = "push";
  customers: Customer[] = [];
  vendor: VendorBody | null = null;
  cow: CowBody | null = null;
  stage: Stage = { door: () => {} };
  /** Arjun at the cart ([E]): the vendor is his until released. */
  playerBusy = false;
  /** Arjun's feet (or car), set every frame. */
  player: P = { x: 1e4, z: 1e4 };
  /** Within reach of Arjun: people come out (beyond, only the cart creeps on). */
  near = false;
  cowState: CowState = "graze";
  /** everything worth testing, in order */
  readonly events: { t: number; who: string; what: string }[] = [];
  time = 0;

  private target = 0;
  private stopT = 0;
  private callT = 2;
  private callEnd = 0;
  private spawnT = 4;
  private hailT = -1;
  private sideCd = 0;
  private cowT = 0;
  private cowCool = 50;
  private lock: Customer | null = null;
  private queue: Customer[] = [];
  private R: () => number;
  private calls: string[];
  private homes: Record<Kind, number>;

  constructor(opts: LaneOpts) {
    this.R = opts.rng ?? Math.random;
    this.calls = opts.calls;
    this.homes = { ben: 15, kaka: -19, kid: 32, ...opts.homes };
    this.z = LANE.z0;
    this.pickNext();
    this.placeVendor();
  }

  /** Give the lane a customer's body (kind: who they are). */
  addCustomer(kind: Kind, body: Body) {
    const c = new Customer(kind, body, this.homes[kind]);
    c.cool = 3 + this.R() * 8 * this.customers.length;
    this.customers.push(c);
    return c;
  }

  // ------------------------------------------------------------------ geometry

  /** A point beside the cart: lateral x (world, + east) from the axis, `a` along it toward the front. */
  at(x: number, a: number): P {
    return { x: LANE.X + x, z: this.z + this.dir * a };
  }

  spot(name: SpotName): P {
    const s = SPOTS[name];
    if (name !== "C") return this.at(s.x, s.a);
    // the waiting place is on the lawn: wherever the cart stopped, a step along it clear of the shrubs
    for (const a of [s.a, s.a + 0.7, s.a - 0.7, s.a + 1.4, s.a - 1.4]) {
      const p = this.at(s.x, a);
      if (SHRUBS.every((h) => Math.hypot(p.x - h.x, p.z - h.z) >= SHRUB_CLEAR)) return p;
    }
    return this.at(s.x, s.a);
  }

  /** How far a point is from the cart's footprint (bed and handles); 0 inside. */
  footprintDist(p: P) {
    const lx = Math.abs(p.x - LANE.X);
    const a = (p.z - this.z) * this.dir;
    const rect = (hw: number, a0: number, a1: number) => {
      const dx = Math.max(0, lx - hw);
      const da = a < a0 ? a0 - a : a > a1 ? a - a1 : 0;
      return Math.hypot(dx, da);
    };
    return Math.min(rect(CART.halfW, -CART.back, CART.front), rect(CART.handleW, -CART.handles, -CART.back));
  }

  /** The tomatoes (or onions, when the cart faces south) on the customers' side, and the heap's middle. */
  heap(): P {
    return this.at(-0.25, 0.6);
  }

  vegHere(): Veg {
    return this.dir > 0 ? "tomato" : "onion";
  }

  /** The QR card, on the cart's corner by the counter. */
  qr(): P {
    return this.at(-0.45, -0.75);
  }

  /** The way from a door's step to a spot (round the cart's nearer end), and back. */
  arrivalPath(doorZ: number, spot: P): P[] {
    const a = (doorZ - this.z) * this.dir;
    const ahead = a > 0;
    const endA = ahead ? FRONT_CLEAR : -BACK_CLEAR;
    const pts: P[] = [];
    // the step is beside the cart (inside its length): first along the house fronts to the end
    if (Math.abs(a) < Math.abs(endA)) pts.push({ x: LANE.doorX, z: this.z + this.dir * endA });
    pts.push(this.at(WALK_X, endA));
    pts.push({ x: LANE.X + WALK_X, z: spot.z });
    pts.push(spot);
    return pts;
  }

  leavePath(spot: P, doorZ: number): P[] {
    const back = this.arrivalPath(doorZ, spot).reverse().slice(1); // (drops the spot itself)
    return [...back, { x: LANE.doorX, z: doorZ }];
  }

  /** The step of a door is clear of the cart (and of where it is going to be in the next few seconds). */
  private doorClear(doorZ: number) {
    const step = { x: LANE.doorX, z: doorZ };
    if (this.footprintDist(step) < 0.8) return false;
    const a = (doorZ - this.z) * this.dir;
    if (this.moving && a > 0 && a < 4.2) return false; // he would roll up to it before he heard the call
    return Math.abs(a) < 18; // within earshot
  }

  // ------------------------------------------------------------------ the cart

  private pickNext() {
    const dir = this.dir;
    const stops = DOORS.map((d) => d - dir * STOP_OFFSET).filter((s) => (s - this.z) * dir > 0.5 && s > LANE.z0 - 0.01 && s < LANE.z1 + 0.01);
    if (stops.length) this.target = dir > 0 ? Math.min(...stops) : Math.max(...stops);
    else {
      this.target = dir > 0 ? LANE.z1 : LANE.z0;
      if (Math.abs(this.target - this.z) < 0.5) {
        this.dir = -dir as 1 | -1;
        this.pickNext();
      }
    }
  }

  private placeVendor() {
    const k = this.serveK * this.serveK * (3 - 2 * this.serveK);
    // he lets go of the handles and steps back round their end (not through them)
    const x = VENDOR_PUSH.x + (VENDOR_SERVE.x - VENDOR_PUSH.x) * k;
    const a = VENDOR_PUSH.a + (VENDOR_SERVE.a - VENDOR_PUSH.a) * k - 0.45 * Math.sin(Math.PI * k);
    const p = this.at(x, a);
    this.vendorX = p.x;
    this.vendorZ = p.z;
  }

  /** Someone has hold of the cart: it does not move while anyone is coming, at it, or crossing its way. */
  private held() {
    if (this.playerBusy || (this.cowState !== "graze" && this.cowState !== "go")) return true;
    for (const c of this.customers) {
      if (c.state === "home") continue;
      // just out of the door, calling: a rolling cart stops for the call itself (hailT), a standing one waits
      if (c.state === "out" || c.state === "hail") {
        if (!this.moving) return true;
        continue;
      }
      if (c.state !== "leave" && c.state !== "in") return true;
      // walking home: hold on until they are clear of the bed and of the way ahead, and so is the rest of their way
      // (a cart that rolled on as they went would park itself across their door)
      if (this.inWay(c.body, 3.5)) return true;
      if (c.state === "leave" && this.routeInWay(c, 3.5)) return true;
    }
    return false;
  }

  /** Any of the way still to walk (from where they are, through each point to the door) crosses the cart's way. */
  private routeInWay(c: Customer, ahead: number) {
    const pts: P[] = [{ x: c.body.x, z: c.body.z }, ...(c.goal ? [c.goal] : []), ...c.path];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.3));
      for (let k = 0; k <= n; k++) if (this.inWay({ x: a.x + ((b.x - a.x) * k) / n, z: a.z + ((b.z - a.z) * k) / n }, ahead)) return true;
    }
    return false;
  }

  /** In the cart's way: beside it or up to `ahead` metres in front, within a body of its sides. */
  private inWay(p: P, ahead: number) {
    const a = (p.z - this.z) * this.dir;
    return Math.abs(p.x - LANE.X) < CART.halfW + BODY_R + 0.15 && a > -BACK_CLEAR && a < CART.front + BODY_R + ahead;
  }

  private stopHere(why: string, secs: number) {
    if (this.moving) this.event("cart", `stop:${why}`);
    this.moving = false;
    this.stopT = Math.max(this.stopT, secs);
  }

  private stepCart(dt: number) {
    if (this.sideCd > 0) this.sideCd -= dt;
    if (this.moving) {
      if (this.hailT >= 0) {
        this.hailT -= dt;
        if (this.hailT < 0) this.stopHere("hail", 4);
      }
      if (this.moving && this.held()) this.stopHere("held", 3);
      if (!this.moving) return 0;
      // Arjun standing in the way: wait, and ask him to step aside
      if (this.inWay(this.player, 1.6)) {
        if (this.sideCd <= 0 && this.near) {
          this.sideCd = 9;
          this.vendor?.say(this.pick(LINES.side), 2.2);
        }
        return 0;
      }
      const step = Math.min(Math.abs(this.target - this.z), CART.speed * dt);
      this.z += Math.sign(this.target - this.z) * step;
      if (Math.abs(this.target - this.z) < 0.02) {
        this.z = this.target;
        if (this.target === LANE.z0 || this.target === LANE.z1) {
          // end of the lane: turn the cart round
          this.dir = -this.dir as 1 | -1;
          this.event("cart", "turn");
          this.pickNext();
        } else {
          this.stopHere("door", 9 + this.R() * 7);
          this.callT = Math.min(this.callT, 0.8);
        }
      }
      return step;
    }
    // stopped: step round to the customers' side, serve, and go on once nobody needs him
    this.stopT -= dt;
    const go = this.stopT <= 0 && !this.held();
    this.serveK = Math.max(0, Math.min(1, this.serveK + (go ? -dt / 0.8 : dt / 0.9)));
    if (go && this.serveK <= 0) {
      this.moving = true;
      this.event("cart", "go");
      this.pickNext();
    }
    return 0;
  }

  // ------------------------------------------------------------------ the customers

  private event(who: string, what: string) {
    this.events.push({ t: this.time, who, what });
  }

  private pick<T>(a: T[]): T {
    return a[Math.floor(this.R() * a.length) % a.length];
  }

  private fill(s: string, c: Customer | null, extra: Record<string, string | number> = {}) {
    const v = VEG[c?.veg ?? this.vegHere()];
    const price = v.price;
    const vals: Record<string, string | number> = {
      veg: v.name, Veg: v.Name, price, lo: price - 10, mid: price - 5, who: c ? WHO[c.kind] : "bhai", ...extra,
    };
    return s.replace(/\{(\w+)\}/g, (_, k) => String(vals[k] ?? ""));
  }

  private setState(c: Customer, s: CState) {
    c.state = s;
    c.t = 0;
    this.event(c.kind, s);
  }

  private walk(c: Customer, path: P[]) {
    c.path = path.slice();
    const p = c.path.shift()!;
    c.goal = p;
    c.body.walkTo(p.x, p.z);
  }

  /** Follows the path; true once at its end. */
  private walking(c: Customer) {
    if (!c.body.arrived()) return false;
    const p = c.path.shift();
    if (!p) {
      c.goal = null;
      return true;
    }
    c.goal = p;
    c.body.walkTo(p.x, p.z);
    return false;
  }

  private spotTaken(name: SpotName, except?: Customer) {
    return this.customers.some((o) => o !== except && o.active && o.spot === name);
  }

  private trySpawn(dt: number) {
    this.spawnT -= dt;
    if (this.spawnT > 0) return;
    this.spawnT = 2;
    if (!this.near || this.cowState !== "graze") return;
    const active = this.customers.filter((c) => c.active).length;
    if (active >= 3) return;
    const ready = this.customers.filter((c) => !c.active && c.cool <= 0 && this.doorClear(c.home));
    if (!ready.length) return;
    // the street is not a queue: the next one comes out after a while, sooner when the cart has just stopped
    if (this.R() > (active ? 0.25 : 0.55)) return;
    const c = this.pick(ready);
    this.spawnT = 6 + this.R() * 10;
    c.askOnly = c.kind === "kid" ? this.R() < 0.12 : this.R() < 0.3;
    c.pay = c.kind === "kid" ? "coin" : c.kind === "kaka" ? (this.R() < 0.2 ? "upi" : "note") : this.R() < 0.55 ? "upi" : "note";
    c.bought = false;
    c.paying = null;
    c.log = [];
    c.spot = null;
    const yaw = -Math.PI / 2; // facing west, out of the door
    c.body.appear(LANE.doorX, c.home, yaw);
    c.body.gesture("none");
    this.stage.door(c.home, true);
    c.log.push("out");
    this.setState(c, "out");
  }

  /** A spot for someone arriving: browsing at the tomatoes, else waiting their turn. */
  private freeSpot(c: Customer): SpotName | null {
    if (!this.spotTaken("B", c)) return "B";
    if (!this.spotTaken("C", c)) return "C";
    return null;
  }

  private stepCustomer(c: Customer, dt: number) {
    c.t += dt;
    const b = c.body;
    switch (c.state) {
      case "home":
        c.cool -= dt;
        return;
      case "out":
        if (c.t > 0.9 && c.t - dt <= 0.9) this.stage.door(c.home, false);
        if (c.t < 1.1) return;
        if (this.moving || Math.abs(c.home - this.z) > 7) {
          b.say(this.pick(LINES.hail[c.kind]), 2.6);
          b.gesture("hail");
          c.log.push("hail");
          if (this.moving) this.hailT = 0.7;
          this.setState(c, "hail");
        } else this.setState(c, "walk");
        return;
      case "hail":
        b.face(this.vendorX, this.vendorZ);
        if (c.t > 1.8 && b.arrived()) b.gesture("none");
        if (!this.moving && this.serveK > 0.3 && c.t > 1.6) {
          if (!c.log.includes("ack")) {
            this.vendor?.say(this.fill(this.pick(LINES.ack), c), 2);
            c.log.push("ack");
          }
          if (c.t > 2.4) this.setState(c, "walk");
        }
        return;
      case "walk": {
        if (this.moving) return; // (a cart that is still rolling: wait for it to stop)
        if (!c.spot) {
          const s = this.freeSpot(c);
          if (!s) return; // the cart is crowded: wait at the step
          c.spot = s;
          this.walk(c, this.arrivalPath(c.home, this.spot(s)));
        }
        if (!this.walking(c)) return;
        b.face(this.heap().x, this.heap().z);
        this.queue.push(c);
        this.setState(c, c.spot === "B" ? "browse" : "wait");
        return;
      }
      case "wait":
        b.face(this.vendorX, this.vendorZ);
        if (!this.spotTaken("B", c)) {
          c.spot = "B";
          this.walk(c, [this.spot("B")]);
          this.setState(c, "toCounter"); // (walking up to the tomatoes; see below)
          c.log.push("moveUp");
        }
        return;
      case "browse": {
        b.face(this.heap().x, this.heap().z);
        // picking over the tomatoes while someone else is served: the hands busy, nothing said
        // (a child just waits)
        const cyc = c.t % 6.5;
        if (c.kind !== "kid") b.gesture(cyc < 2 ? "pick" : cyc < 4 ? "squeeze" : cyc < 5 ? "putback" : "none");
        // served in turn among those at the tomatoes: one who came first but waits behind (C) for the
        // tomatoes to be free cannot be served from there, so she does not hold up the one at them
        if (!this.lock && !this.playerBusy && this.queue.find((q) => q.state === "browse") === c) {
          this.lock = c;
          this.queue = this.queue.filter((q) => q !== c);
          c.veg = this.vegHere();
          c.script = this.dealScript(c);
          c.stepT = -1;
          this.setState(c, "deal");
        }
        return;
      }
      case "deal":
        if (this.runScript(c, dt)) {
          if (c.askOnly) return this.goHome(c);
          c.spot = "A";
          this.walk(c, [this.spot("A")]);
          this.setState(c, "toCounter");
        }
        return;
      case "toCounter":
        if (!this.walking(c)) return;
        if (c.spot === "B") {
          // came up from waiting: now browsing
          this.setState(c, "browse");
          return;
        }
        b.face(this.vendorX, this.vendorZ);
        c.script = this.counterScript(c);
        c.stepT = -1;
        this.setState(c, "counter");
        return;
      case "counter":
        b.face(this.vendorX, this.vendorZ);
        if (this.runScript(c, dt)) this.goHome(c);
        return;
      case "leave":
        if (!this.walking(c)) return;
        b.face(LANE.doorX + 1, c.home);
        this.stage.door(c.home, true);
        this.setState(c, "in");
        return;
      case "in":
        if (c.t < 0.7) return;
        b.vanish();
        this.stage.door(c.home, false);
        c.cool = 25 + this.R() * 30;
        c.log.push("in");
        this.setState(c, "home");
        return;
    }
  }

  private goHome(c: Customer) {
    if (this.lock === c) this.lock = null;
    this.queue = this.queue.filter((q) => q !== c);
    const from = c.spot ? this.spot(c.spot) : { x: c.body.x, z: c.body.z };
    c.spot = null;
    c.paying = null;
    c.body.gesture("none");
    this.walk(c, this.leavePath(from, c.home));
    this.setState(c, "leave");
  }

  /** Runs one step after another; true when done. */
  private runScript(c: Customer, dt: number) {
    if (c.stepT < 0) {
      c.stepT = 0;
      this.startStep(c, c.script[0]);
    }
    const s = c.script[0];
    if (!s) return true;
    c.stepT += dt;
    if (c.stepT < s.t) return false;
    c.script.shift();
    c.stepT = 0;
    if (!c.script.length) {
      c.body.gesture("none");
      this.vendor?.gesture("none");
      this.vendorG = "none";
      return true;
    }
    this.startStep(c, c.script[0]);
    return false;
  }

  private startStep(c: Customer, s: Step) {
    if (s.by === "c") {
      if (s.say) c.body.say(s.say, Math.max(2, s.t + 0.4));
      if (s.g) c.body.gesture(s.g as Gesture);
    } else {
      if (s.say) this.vendor?.say(s.say, Math.max(2, s.t + 0.4));
      if (s.g) {
        this.vendorG = s.g as VGesture;
        this.vendor?.gesture(s.g as VGesture);
      }
    }
    s.fn?.();
  }

  private dealScript(c: Customer): Step[] {
    const f = (a: string[], extra?: Record<string, string | number>) => this.fill(this.pick(a), c, extra);
    const log = (w: string) => () => c.log.push(w);
    const S: Step[] = [];
    S.push({ by: "c", say: f(LINES.ask[c.kind]), g: "talk", t: 2.4, fn: log("ask") });
    if (c.kind === "kid" && !c.askOnly) {
      S.push({ by: "v", say: f(LINES.kidOk), g: "talk", t: 1.8 });
      return S;
    }
    S.push({ by: "v", say: f(LINES.price), g: "talk", t: 2.6, fn: log("price") });
    if (c.kind !== "kid") {
      // up goes a tomato, a gentle squeeze, a look: one goes back, one is kept
      S.push({ by: "c", g: "pick", t: 1.4, fn: log("pick") });
      S.push({ by: "c", g: "squeeze", say: LINES.soft[0], t: 1.8, fn: log("squeeze") });
      S.push({ by: "c", g: "putback", t: 0.9 });
      S.push({ by: "c", g: "pick", t: 1.2 });
      S.push({ by: "c", g: "squeeze", say: LINES.soft[1], t: 1.5 });
      S.push({ by: "c", g: "putback", t: 0.8 }); // (into his pan)
    }
    if (c.askOnly) {
      if (this.R() < 0.5 && c.kind !== "kid") S.push({ by: "c", say: LINES.grumble[0], g: "talk", t: 2.2 });
      S.push({ by: "c", say: f(LINES.askOnly[c.kind]), g: "talk", t: 2.6, fn: log("leaveAsked") });
      S.push({ by: "v", say: f(LINES.askOnlyReply), g: "talk", t: 1.8 });
      return S;
    }
    S.push({ by: "c", say: f(LINES.bargain[c.kind]), g: "talk", t: 2.4, fn: log("bargain") });
    S.push({ by: "v", say: f(LINES.counter), g: "talk", t: 2.8 });
    S.push({ by: "c", say: f(LINES.accept), g: "talk", t: 1.8 });
    return S;
  }

  private counterScript(c: Customer): Step[] {
    const f = (a: string[], extra?: Record<string, string | number>) => this.fill(this.pick(a), c, extra);
    const log = (w: string) => () => c.log.push(w);
    const kid = c.kind === "kid";
    const price = VEG[c.veg].price;
    const amt = kid ? price / 2 : price - 5;
    const S: Step[] = [];
    // on the hand taraazu: the pans swing and settle
    S.push({ by: "v", g: "weigh", say: f(kid ? LINES.weighKid : LINES.weigh), t: 3.2, fn: log("weigh") });
    if (!kid) S.push({ by: "c", say: f(LINES.askGreens[c.kind]), g: "talk", t: 1.8 });
    S.push({ by: "v", g: "greens", say: f(kid ? LINES.greensKid : LINES.greens), t: 2.0, fn: log("greens") });
    if (c.pay === "upi") {
      S.push({ by: "c", say: f(LINES.upiAsk), g: "talk", t: 1.6 });
      S.push({ by: "v", say: f(LINES.upiOk), g: "talk", t: 2.0 });
      S.push({ by: "c", g: "scan", t: 2.6, fn: () => {
        c.paying = "upi";
        c.log.push("payUpi");
        c.body.face(this.qr().x, this.qr().z);
      } });
      S.push({ by: "v", say: f(LINES.upiDone, { amt }), g: "none", t: 1.6, fn: () => (c.paying = null) });
    } else if (c.pay === "coin") {
      S.push({ by: "c", g: "payCoin", say: f(LINES.payCoin), t: 1.6, fn: () => {
        c.paying = "coin";
        c.log.push("payCoin");
      } });
      S.push({ by: "v", g: "takeMoney", say: f(LINES.coinThanks), t: 1.4, fn: () => (c.paying = null) });
    } else {
      S.push({ by: "c", g: "payNote", say: f(LINES.payNote), t: 1.5, fn: () => {
        c.paying = "note";
        c.log.push("payNote");
      } });
      S.push({ by: "v", g: "takeMoney", say: f(LINES.change, { ch: 50 - amt }), t: 1.8, fn: () => (c.paying = null) });
    }
    // into their bag (or basket), held open with both hands
    S.push({ by: "c", g: "holdOpen", t: 0.4 });
    S.push({ by: "v", g: "pour", say: f(LINES.pour), t: 2.0, fn: () => {
      c.bought = true;
      c.log.push("take");
    } });
    S.push({ by: "c", g: "namaste", say: f(LINES.bye[c.kind]), t: 1.6, fn: log("bye") });
    S.push({ by: "v", g: "talk", say: f(kid ? LINES.byeKid : LINES.byeReply), t: 1.6 });
    return S;
  }

  /** Far from Arjun: everyone out goes in (unseen), the cow back to her grass. */
  private sendAllHome() {
    for (const c of this.customers) {
      if (!c.active) continue;
      c.body.vanish();
      if (c.state === "out" || c.state === "in") this.stage.door(c.home, false);
      c.spot = null;
      c.paying = null;
      c.cool = 10;
      c.log.push("in");
      this.setState(c, "home");
    }
    this.queue = [];
    this.lock = null;
    if (this.cowState !== "graze") this.cowGraze();
  }

  // ------------------------------------------------------------------ the cow

  private cowGraze() {
    this.cowState = "graze";
    this.cowCool = 90 + this.R() * 80;
    this.cow?.nibble(false);
    this.cow?.roam(true);
    this.event("cow", "graze");
  }

  /** Where she stands to reach the greens: past the cart's front, her head over its end. */
  private cowSpot() {
    return this.at(-0.35, CART.front + 1.35);
  }

  private stepCow(dt: number) {
    const cow = this.cow;
    if (!cow) return;
    this.cowT += dt;
    const set = (s: CowState) => {
      this.cowState = s;
      this.cowT = 0;
      this.event("cow", s);
    };
    switch (this.cowState) {
      case "graze": {
        this.cowCool -= dt;
        if (this.cowCool > 0 || !this.near || this.moving || this.serveK < 1 || this.playerBusy) return;
        if (this.customers.some((c) => c.active)) return;
        const s = this.cowSpot();
        if (s.z < -11 || s.z > 32) return; // only from her garden (east lawn)
        cow.roam(false);
        const w = this.at(-2.3, CART.front + 1.35);
        cow.goTo(w.x, w.z);
        set("come");
        return;
      }
      case "come":
        if (!cow.arrived()) return;
        {
          const s = this.cowSpot();
          cow.goTo(s.x, s.z);
        }
        set("close");
        return;
      case "close":
        if (!cow.arrived()) return;
        cow.face(LANE.X, this.z + this.dir * 0.5);
        cow.nibble(true);
        set("nibble");
        return;
      case "nibble":
        if (this.cowT < 2.6) return;
        this.vendor?.say(this.pick(LINES.cow), 2.4);
        this.vendorG = "shoo";
        this.vendor?.gesture("shoo");
        cow.nibble(false);
        set("shoo");
        return;
      case "shoo":
        if (this.cowT < 2.4) return;
        // a gentle shoo, and the outer leaves of a cauliflower for her on the ground
        this.vendor?.say(LINES.cowLeaf[0], 2.2);
        this.vendorG = "toss";
        this.vendor?.gesture("toss");
        cow.eat(5);
        set("eat");
        return;
      case "eat":
        if (this.cowT < 1.4) return;
        if (this.vendorG === "toss") {
          this.vendorG = "none";
          this.vendor?.gesture("none");
        }
        if (this.cowT < 5.2) return;
        {
          const g = this.at(-3.6, CART.front + 3.5);
          cow.goTo(Math.min(g.x, 24.8), g.z);
        }
        set("go");
        return;
      case "go":
        if (!cow.arrived() && this.cowT < 25) return;
        this.cowGraze();
        return;
    }
  }

  // ------------------------------------------------------------------ Arjun

  /** Arjun steps up to the cart ([E]): he stops for him and is his until release(). */
  engage() {
    this.playerBusy = true;
    if (this.moving) this.stopHere("player", 3);
    this.event("player", "engage");
  }

  release() {
    this.playerBusy = false;
    this.stopT = Math.max(this.stopT, 3);
    this.event("player", "release");
  }

  /** Arjun can step up: the cart is in the lane and the vendor is not busy with a customer's scene. */
  canEngage() {
    return !this.playerBusy && !this.lock;
  }

  // ------------------------------------------------------------------ the frame

  /** One frame: returns how far the cart rolled (for the wheels). */
  update(dt: number) {
    this.time += dt;
    const d = Math.hypot(this.player.x - LANE.X, this.player.z - this.z);
    this.near = d < 45;
    if (d > 70 && (this.customers.some((c) => c.active) || this.cowState !== "graze")) this.sendAllHome();
    const rolled = this.stepCart(dt);
    if (this.moving) this.serveK = Math.max(0, this.serveK - dt / 0.5);
    this.placeVendor();
    for (const c of this.customers) this.stepCustomer(c, dt);
    this.trySpawn(dt);
    this.stepCow(dt);
    this.stepVendor(dt);
    return rolled;
  }

  /** Who he faces, what his hands do between scenes, and his calls. */
  private stepVendor(dt: number) {
    let look: P | null = null;
    if (this.cowState === "nibble" || this.cowState === "shoo" || this.cowState === "eat") look = this.cowSpot();
    else if (this.playerBusy) look = this.player;
    else if (this.lock) look = this.lock.body;
    else {
      const b = this.customers.find((c) => c.active && c.state !== "leave" && c.state !== "in");
      if (b) look = b.body;
    }
    if (this.moving || this.serveK < 0.5 || !look) this.vendorYaw = this.dir > 0 ? 0 : Math.PI;
    else this.vendorYaw = Math.atan2(look.x - this.vendorX, look.z - this.vendorZ);
    if (this.moving && this.vendorG !== "push") {
      this.vendorG = "push";
      this.vendor?.gesture("push");
    } else if (!this.moving && this.vendorG === "push") {
      this.vendorG = "none";
      this.vendor?.gesture("none");
    }
    // calling out what he has, while pushing and while waiting at a door with nobody to serve
    this.callT -= dt;
    if (this.callT <= 0) {
      this.callT = 7 + this.R() * 6;
      const free = !this.lock && !this.playerBusy && (this.cowState === "graze" || this.cowState === "go");
      if (free && this.near) {
        this.vendor?.say(this.pick(this.calls), 2.6, true);
        if (!this.moving) {
          this.vendorG = "call";
          this.vendor?.gesture("call");
          this.callEnd = 2.6;
        }
        this.event("vendor", "call");
      }
    }
    if (this.callEnd > 0) {
      this.callEnd -= dt;
      if (this.callEnd <= 0 && this.vendorG === "call") {
        this.vendorG = this.moving ? "push" : "none";
        this.vendor?.gesture(this.vendorG);
      }
    }
  }

}

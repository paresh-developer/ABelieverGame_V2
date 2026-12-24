/**
 * Ratnapur's bazaar as a street of shops, the brain of it (no meshes: ShopFronts.ts dresses the shops, Bazaar.ts puts
 * people in them; the tests drive this with stand-ins).
 *
 * Eight shops face each other across the market street: Bhagwati Tea Stall, Phool Bhandar (flowers and puja samagri),
 * Shree Ganesh Sweets, Jay Ambe Kirana on the west; Mahakal Pan House, Patel Medical, Gokul Dairy and Laxmi Textiles on
 * the east. Each is a small room built out from the ground floor up to its shutter line: steel shelves on the back wall,
 * the counter across the front with the keeper's flap at one end, sacks of grain at the other, a shrine on the side wall.
 *
 * Every keeper runs his day: comes down from the flats at opening time, unlocks and lifts the shutter, carries the crates
 * out, lights the agarbatti before Lakshmi-ji and touches the step; between customers he dusts, arranges, restocks from
 * the back, writes his register, rings his supplier; shuts for lunch with the shutter half down (except the chai, pan,
 * flowers and sweets); switches on the tube light at dusk; and at closing carries the crates in, pulls the shutter down,
 * locks it and goes home.
 *
 * People come down from the flats above the shops (the stair doors between them) to buy. One is served at a time; the
 * rest stand along the counter, browsing or waiting their turn. A deal goes: greet (by name for a regular), ask, a
 * substitute if it is finished, fetch (a scoop from the sack, a packet off the shelf, a jar, the fridge), weigh, pack,
 * "kuch aur?", total on the calculator, a little haggling, pay (a note, coins, UPI at the QR stand, or on the khata for a
 * regular), change counted from the galla (toffees for the last rupee or two), the parcel handed over on the palm, bye.
 *
 * Geometry is in each shop's own frame: `u` out from the building's face toward the street (the face at 0, the shutter
 * line at ROOM_D), `v` along the street (world z minus the shop's z). Customers keep to the counter line (SPOT_U) and two
 * walking lanes on the forecourt, one for each way along the street; the stair doors' corridors have a line out and a
 * line in. Nobody walks into a counter, a wall, the crates or anyone else: the tests play whole days and check it.
 */

export const BODY_R = 0.3;
/** The room: from the building's face (u 0) out to the shutter line. */
export const ROOM_D = 2.1;
/** The counter across the front (its street face at u1), and its top. */
export const COUNTER = { u0: 1.4, u1: 2.05, h: 0.95 };
/** The steel shelves on the back wall. */
export const SHELF_D = 0.45;
/** Where the keeper stands and walks behind the counter. */
export const STRIP_U = 0.92;
/** Customers stand at the counter here. */
export const SPOT_U = 2.5;
/** The forecourt's walking lanes: going north (+z) and going south. */
export const LANE_N = 3.7;
export const LANE_S = 4.45;
/** The keeper's line outside the counter (opening and closing only, when no customer is there). */
export const OUT_U = 2.95;
/** A wall's thickness (the room's side walls). */
export const WALL = 0.3;
/** Where the crates stand outside by day (front of the counter at the wall end), and their size. */
export const CRATE = { u0: 2.1, u1: 2.62, len: 0.66 };
/** The doorway's depth: someone stepping out appears here. */
const DOOR_U = 0.25;
/** The two lines through a stair door's corridor (out, in), either side of its middle. */
const DOOR_LINE = 0.4;

export type ShopKind = "chai" | "flowers" | "sweets" | "kirana" | "mobile" | "medical" | "dairy" | "hardware";
export type Held =
  | "none" | "scoop" | "packet" | "parcel" | "box" | "jar" | "tin" | "pouch" | "garland" | "cone" | "glass" | "kettle"
  | "note" | "coins" | "toffee" | "phone" | "cloth" | "agarbatti" | "crate" | "pen" | "leaf" | "strip" | "fold" | "tiffin";
/** How a thing is held: round its handle in the fist, on the upturned palm, between thumb and index, or in both hands. */
export type Hold = "fist" | "palm" | "pinch" | "both" | "none";
export const HOLD: Record<Held, Hold> = {
  none: "none", scoop: "fist", kettle: "fist", phone: "palm", agarbatti: "pinch", pen: "pinch", note: "pinch", toffee: "pinch",
  coins: "palm", packet: "palm", parcel: "palm", box: "palm", jar: "palm", tin: "palm", pouch: "palm", garland: "palm",
  cone: "palm", glass: "palm", cloth: "fist", leaf: "palm", strip: "pinch", fold: "palm", tiffin: "palm", crate: "both",
};

/** Where a thing is kept: the shelves, a sack on the floor, the glass counter, a jar on the counter, the fridge, the
 *  big milk can, the garland pole, the cloth racks. */
export type Place = "shelf" | "sack" | "counter" | "jar" | "fridge" | "can" | "pole" | "rack";

export interface ItemDef {
  id: string;
  /** what people call it (Gujarati/Hindi as said at a counter) */
  name: string;
  price: number;
  unit: string;
  at: Place;
  /** weighed on the scale */
  loose?: boolean;
  /** what goes over the counter */
  give: Held;
  /** how many there are to begin with, and in the back */
  stock: number;
  back: number;
  /** what the keeper offers when it is finished */
  sub?: string;
}

export interface ShopDef {
  id: ShopKind;
  title: [string, string, string?];
  /** the keeper's name, and the Blender body he or she wears */
  keeper: string;
  glb: string;
  female?: boolean;
  /** the shop's middle along the street (world z), which side (-1 west, +1 east), and its frontage */
  z: number;
  side: -1 | 1;
  w: number;
  /** painted wall, awning */
  col: string;
  awning: string;
  /** hours (clock hours): open, close, and lunch with the shutter half down */
  open: number;
  close: number;
  lunch?: [number, number];
  /** crates outside by day */
  crates: boolean;
  /** an electronic scale on the counter, a hand taraazu, or none */
  scale: "digital" | "taraazu" | "none";
  /** keeps a khata (credit) for regulars */
  khata: boolean;
  /** sits on a gadi between customers */
  gadi: boolean;
  /** a helper boy who runs deliveries */
  boy: boolean;
  items: ItemDef[];
  /** the mission's shops: its Npc is the mission's (Sandhya Aarti) */
  mission?: boolean;
}

const I = (id: string, name: string, price: number, unit: string, at: Place, give: Held, stock: number, back: number, o: Partial<ItemDef> = {}): ItemDef => ({
  id, name, price, unit, at, give, stock, back, ...o,
});

/** The chai stall's tub of water the glasses are rinsed in, and the stove (u, v from the serving point, h). */
export const TUB = { u: COUNTER.u0 + 0.22, dv: -0.5, h: COUNTER.h + 0.06 };
export const STOVE = { u: COUNTER.u0 + 0.25, dv: 0.3, h: COUNTER.h + 0.3 };
/** The flower stall's little lota of water, sprinkled on a garland before it is given (keeps it fresh). */
export const LOTA = { u: COUNTER.u0 + 0.12, dv: -0.22, h: COUNTER.h + 0.08 };

/** The eight shops of the market street (west at x -11..-13.1, east at 11..13.1; shop fronts from the building faces). */
export const SHOPS: ShopDef[] = [
  {
    id: "chai", title: ["Bhagwati Tea Stall", "ભગવતી ટી સ્ટોલ · ચા", "Cutting ₹10"], keeper: "Ramesh", glb: "ramesh", z: -61, side: -1, w: 7,
    col: "#f5e6c4", awning: "#c0392b", open: 6.0, close: 22.5, crates: false, scale: "none", khata: false, gadi: false, boy: false, mission: true,
    items: [I("chai", "cutting chai", 10, "glass", "counter", "glass", 99, 99)],
  },
  {
    id: "flowers", title: ["Phool Bhandar", "ફૂલ ભંડાર · पूजा सामग्री", "Haar · Phool · Agarbatti"], keeper: "Kamla-ben", glb: "kamla", female: true, z: -73, side: -1, w: 9,
    col: "#fde3a7", awning: "#e67e22", open: 6.0, close: 20.5, crates: false, scale: "taraazu", khata: false, gadi: false, boy: false, mission: true,
    items: [
      I("haar", "galgota no haar", 60, "haar", "pole", "garland", 14, 0),
      I("phool", "chhuta phool", 20, "pudi", "counter", "cone", 30, 0, { loose: true }),
      I("agarbatti", "agarbatti", 20, "packet", "shelf", "packet", 12, 20),
      I("kapoor", "kapoor", 15, "dabbi", "shelf", "packet", 10, 10),
      I("diya", "maati na diya", 10, "jodi", "shelf", "packet", 20, 30),
    ],
  },
  {
    id: "sweets", title: ["Shree Ganesh Sweets", "શ્રી ગણેશ મીઠાઈ · ફરસાણ", "Mohanthal · Penda · Fafda"], keeper: "Haridas-bhai", glb: "shop_kurta", z: -86, side: -1, w: 9,
    col: "#f9d5e5", awning: "#a93226", open: 8.5, close: 22.0, crates: false, scale: "digital", khata: false, gadi: false, boy: false,
    items: [
      I("mohanthal", "mohanthal", 110, "pav kilo", "counter", "box", 12, 6, { loose: true, sub: "penda" }),
      I("penda", "penda", 120, "pav kilo", "counter", "box", 10, 6, { loose: true }),
      I("jalebi", "jalebi", 60, "pav kilo", "counter", "parcel", 0, 0, { loose: true, sub: "fafda" }),
      I("fafda", "fafda", 50, "pav kilo", "counter", "parcel", 14, 8, { loose: true }),
    ],
  },
  {
    id: "kirana", title: ["Jay Ambe Kirana", "જય અંબે કરિયાણા · किराना", "General Stores"], keeper: "Kantilal-bhai", glb: "shop_halfshirt", z: -95, side: -1, w: 7,
    col: "#fcf3cf", awning: "#d35400", open: 8.0, close: 21.5, lunch: [13.5, 15.5], crates: true, scale: "digital", khata: true, gadi: false, boy: true,
    items: [
      I("toor", "tuver ni dal", 160, "kilo", "sack", "parcel", 0, 0, { loose: true, sub: "moong" }),
      I("moong", "mag ni dal", 130, "kilo", "sack", "parcel", 20, 10, { loose: true }),
      I("khand", "khand", 45, "kilo", "sack", "parcel", 25, 20, { loose: true }),
      I("chokha", "chokha", 70, "kilo", "sack", "parcel", 20, 20, { loose: true }),
      I("chapatti", "chai ni patti", 90, "pav kilo", "shelf", "packet", 3, 10, { sub: "chapatti" }),
      I("biscuit", "biscuit", 10, "packet", "shelf", "packet", 18, 24),
      I("sabu", "nahvano sabu", 40, "goti", "shelf", "packet", 9, 12),
      I("shampoo", "shampoo ni pudi", 2, "pudi", "shelf", "strip", 40, 60),
      I("gol", "desi gol", 60, "kilo", "jar", "parcel", 10, 6, { loose: true }),
    ],
  },
  {
    id: "mobile", title: ["Ratnapur Mobile Point", "રત્નપુર મોબાઇલ · मोबाइल", "Recharge · Repair · Cover"], keeper: "Raju", glb: "young_man", z: -64, side: 1, w: 8,
    col: "#d6eaf8", awning: "#2e86c1", open: 10.0, close: 22.0, crates: false, scale: "none", khata: false, gadi: false, boy: false,
    items: [
      I("recharge", "recharge", 199, "plan", "counter", "note", 99, 99),
      I("cable", "charging cable", 150, "nang", "shelf", "packet", 0, 0, { sub: "charger" }),
      I("charger", "charger", 250, "nang", "shelf", "box", 8, 10),
      I("cover", "mobile cover", 150, "nang", "shelf", "packet", 14, 20),
      I("earphone", "earphone", 120, "jodi", "shelf", "packet", 9, 10),
    ],
  },
  {
    id: "medical", title: ["Patel Medical", "પટેલ મેડિકલ · दवाइयाँ", "Chemist & Druggist"], keeper: "Patel-saheb", glb: "biz_tie", z: -74, side: 1, w: 8,
    col: "#d5f5e3", awning: "#27ae60", open: 8.5, close: 22.5, lunch: [14.0, 15.0], crates: false, scale: "none", khata: false, gadi: false, boy: false,
    items: [
      I("tav", "taav ni goli", 20, "patti", "shelf", "packet", 15, 20),
      I("ors", "ORS", 21, "packet", "shelf", "packet", 12, 12),
      I("balm", "balm", 35, "dabbi", "shelf", "packet", 0, 0, { sub: "tel" }),
      I("tel", "dard nu tel", 60, "botal", "shelf", "packet", 8, 6),
      I("patti", "paato", 25, "packet", "shelf", "packet", 10, 10),
    ],
  },
  {
    id: "dairy", title: ["Gokul Dairy", "ગોકુળ ડેરી · ઘી · દૂધ", "Dudh · Dahi · Ghee"], keeper: "Gopal-bhai", glb: "gopal", z: -85, side: 1, w: 9,
    col: "#e8f6f3", awning: "#2471a3", open: 6.0, close: 21.0, crates: true, scale: "digital", khata: true, gadi: false, boy: false, mission: true,
    items: [
      I("ghee", "desi ghee", 120, "pav kilo", "can", "tin", 12, 10, { loose: true }),
      I("dudh", "dudh ni theli", 33, "theli", "fridge", "pouch", 30, 40),
      I("dahi", "dahi", 40, "pav kilo", "fridge", "box", 12, 10),
      I("chaas", "chaas", 15, "theli", "fridge", "pouch", 20, 20),
      I("paneer", "paneer", 90, "pav kilo", "fridge", "parcel", 6, 4, { loose: true }),
    ],
  },
  {
    id: "hardware", title: ["Om Sai Hardware", "ૐ સાઈ હાર્ડવેર · हार्डवेयर", "Paint · Pipe · Tools"], keeper: "Shantilal-kaka", glb: "biz_bundi", z: -95, side: 1, w: 7,
    col: "#e5e8e8", awning: "#7d3c98", open: 9.5, close: 21.0, lunch: [13.0, 15.5], crates: true, scale: "digital", khata: true, gadi: true, boy: false,
    items: [
      I("screw", "screw", 120, "pav kilo", "jar", "parcel", 0, 0, { loose: true, sub: "kheela" }),
      I("kheela", "kheela", 80, "pav kilo", "jar", "parcel", 12, 10, { loose: true }),
      I("bulb", "LED bulb", 90, "nang", "shelf", "box", 12, 12),
      I("taalu", "taalu", 150, "nang", "shelf", "box", 6, 6),
      I("rang", "rang no dabbo", 260, "litre", "can", "tin", 6, 6),
      I("tape", "tape", 30, "nang", "shelf", "packet", 15, 15),
    ],
  },
];

/** The stair doors to the flats above the shops, in the gaps between them (side, z). */
export const DOORS: { side: -1 | 1; z: number }[] = [
  { side: -1, z: -66.5 },
  { side: -1, z: -79.5 },
  { side: 1, z: -69 },
  { side: 1, z: -79.25 },
  { side: 1, z: -90.5 },
];

export interface P {
  x: number;
  z: number;
}
/** A point in a shop's frame. */
export interface L {
  u: number;
  v: number;
}

// ---------------------------------------------------------------- geometry

/** Half the room's inside width. */
export const halfIn = (s: ShopDef) => s.w / 2 - WALL / 2;
/** The counter along the street: from the wall end (sacks, crates) to the keeper's flap. */
export function counterSpan(s: ShopDef): [number, number] {
  const hw = halfIn(s);
  return [-hw + WALL / 2, hw - 1.0];
}
/** The keeper's flap (the gap at the counter's end) along the street. */
export const flapV = (s: ShopDef) => halfIn(s) - 0.48;
/** Where the keeper serves (and the customer being served stands across from him). */
export function serveV(s: ShopDef): number {
  const [a, b] = counterSpan(s);
  return Math.max(a + 1.15, Math.min(b - 1.95, 0));
}
/** The sacks inside at the wall end: their middle along the street. */
export const sackV = (s: ShopDef) => -halfIn(s) + 0.55;
/** The keeper's strip: from beyond the sacks to the flap. */
export function stripSpan(s: ShopDef): [number, number] {
  return [-halfIn(s) + 1.32, flapV(s)];
}
/** Where the crates stand by day (outside), and by night (stacked inside at the flap end). */
export const crateOut = (s: ShopDef): L => ({ u: (CRATE.u0 + CRATE.u1) / 2, v: -halfIn(s) + CRATE.len / 2 + 0.05 });
/** (by night they stand on the sacks, inside at the wall end: y SACK_H up) */
export const crateIn = (s: ShopDef): L => ({ u: 0.8, v: -halfIn(s) + 0.42 });
export const SACK_H = 0.55;

export function toWorld(s: ShopDef, u: number, v: number): P {
  return { x: s.side * (11 - u), z: s.z + v };
}
export function toLocal(s: ShopDef, x: number, z: number): L {
  return { u: 11 - x * s.side, v: z - s.z };
}
/** The world yaw of facing toward +u (out to the street) in a shop. */
export const outYaw = (s: ShopDef) => (s.side < 0 ? Math.PI / 2 : -Math.PI / 2);

/** A rectangle in a shop's frame that nobody may stand in (a body's middle stays BODY_R clear of it). */
export interface Box {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  what: string;
}

/** Everything solid at a shop's front: its side walls (out to the shutter line), the counter, the crates by day,
 *  the sacks and shelves inside, the shutter when it is down. */
export function solids(s: ShopDef, opts: { crates?: "out" | "in"; shutter?: number } = {}): Box[] {
  const hw = halfIn(s);
  const [c0, c1] = counterSpan(s);
  const out: Box[] = [
    { u0: 0, u1: ROOM_D, v0: -s.w / 2, v1: -hw + WALL / 2, what: "wall" },
    { u0: 0, u1: ROOM_D, v0: hw - WALL / 2, v1: s.w / 2, what: "wall" },
    { u0: COUNTER.u0, u1: COUNTER.u1, v0: c0, v1: c1, what: "counter" },
    { u0: 0, u1: SHELF_D, v0: -hw, v1: hw, what: "shelves" },
    { u0: 0.5, u1: 1.3, v0: -hw, v1: -hw + 1.0, what: "sacks" },
  ];
  if (s.crates && (opts.crates ?? "out") === "out") {
    const at = crateOut(s);
    out.push({ u0: at.u - 0.26, u1: at.u + 0.26, v0: at.v - CRATE.len / 2, v1: at.v + CRATE.len / 2, what: "crates" });
  }
  // (half down at lunch, a child walks under it; down, it is a wall)
  if ((opts.shutter ?? 1) < 0.3) out.push({ u0: ROOM_D - 0.05, u1: ROOM_D + 0.05, v0: -s.w / 2, v1: s.w / 2, what: "shutter" });
  return out;
}

/** How far a point is outside a box (0 inside). */
export function boxDist(b: Box, p: L): number {
  const du = p.u < b.u0 ? b.u0 - p.u : p.u > b.u1 ? p.u - b.u1 : 0;
  const dv = p.v < b.v0 ? b.v0 - p.v : p.v > b.v1 ? p.v - b.v1 : 0;
  return Math.hypot(du, dv);
}

/** Customer spots along the counter: A the one served, B browsing (toward the wall end), Q1/Q2 waiting their turn. */
export type SpotName = "A" | "B" | "Q1" | "Q2";
export function spotL(s: ShopDef, n: SpotName): L {
  const a = serveV(s);
  const off = { A: 0, B: -0.85, Q1: 0.85, Q2: 1.7 }[n];
  return { u: SPOT_U, v: a + off };
}

// ---------------------------------------------------------------- people

export type Gesture = "none" | "talk" | "point" | "browse" | "payNote" | "payCoin" | "scan" | "take" | "namaste" | "wave" | "phoneEar" | "sip" | "giveBack";
export type CKind = "ben" | "kaka" | "bhai" | "kid";

/** A body the bazaar moves (customer, keeper, helper boy): an Npc in the game, a stand-in in the tests. */
export interface Body {
  readonly x: number;
  readonly z: number;
  walkTo(x: number, z: number): void;
  arrived(): boolean;
  appear(x: number, z: number, yaw: number): void;
  vanish(): void;
  face(x: number, z: number): void;
  say(text: string, secs: number): void;
}
export interface CustomerBody extends Body {
  gesture(g: Gesture): void;
}

/** What the keeper is doing: one step of a chain. The view turns each into the hands' work. */
export type ActKind =
  | "idle" | "walk" | "turn" | "greet" | "listen" | "reach" | "scoop" | "weigh" | "pack" | "total" | "write" | "handover"
  | "takeMoney" | "change" | "checkUpi" | "bye" | "dust" | "arrange" | "phone" | "call" | "restock" | "pick" | "put" | "carry"
  | "agarbatti" | "pranam" | "touchStep" | "unlock" | "lift" | "pull" | "lock" | "light" | "sit" | "eat" | "pour" | "fold"
  | "boil" | "leafFold" | "gone" | "sprinkle" | "takeGlass" | "rinse";
export interface Act {
  kind: ActKind;
  /** seconds (for a walk, the most it may take before it is called stuck) */
  t: number;
  /** walk here (shop frame) */
  to?: L;
  /** look at / reach for this point (shop frame; h above the ground) */
  at?: L & { h: number };
  /** in the hand from the start of this step, and at its end */
  hold?: Held;
  holdEnd?: Held;
  say?: string;
  /** done at the end of the step */
  fn?: () => void;
  /** for the log */
  tag?: string;
}

export interface Customer {
  id: number;
  kind: CKind;
  name: string;
  body: CustomerBody;
  door: number;
  /** shops where they are known by name */
  regular: ShopKind[];
  state: "home" | "out" | "walk" | "queue" | "served" | "leave" | "in";
  t: number;
  cool: number;
  shop: Shop | null;
  spot: SpotName | null;
  path: P[];
  goal: P | null;
  blockedT: number;
  /** this visit: the item wanted, how they pay, what happened */
  want: ItemDef | null;
  pay: "note" | "coin" | "upi" | "khata";
  got: string[];
  log: string[];
  gesture: Gesture;
  /** in the hand now: the money, the phone, the parcel */
  holding: Held;
  arrivedAt: number;
}

/** The lines. {who} {item} {price} {amt} {lo} {ch} {sub} {name} are filled in. */
export const LINES = {
  greetRegular: ["Aavo {name}! Kem cho?", "Padharo {name}, shu aapu?", "Arre {name}, aavo aavo! Ghare badha majama?"],
  greet: ["Bolo {who}, shu aapu?", "Aavo, shu joie?", "Haan {who}, bolo."],
  ask: {
    ben: ["Bhai, {unit} {item} aapjo.", "Ek {unit} {item} aapo ne.", "{item} chhe? Ek {unit} aapjo."],
    kaka: ["Ek {unit} {item}, bhai.", "{item} aapo, {unit}."],
    bhai: ["Bhai, {item} ek {unit}.", "Ek {unit} {item} dena."],
    kid: ["Kaka, mummy e {item} mangavi chhe!", "Ek {unit} {item}, mummy mate!"],
  },
  out: ["{item} to khatam thai gai, {who}. {sub} chalse? Ekdum taazi aavi chhe.", "{item} aaje nathi, kale aavse. {sub} aapu?"],
  subYes: ["Chalo, {sub} aapo.", "Haan, chalse."],
  subNo: ["Na, to kale aavish.", "Rehva do, kale joish."],
  subNoReply: ["Saru, kale savare aavi jase.", "Koi vandho nahi. Aavjo!"],
  weigh: ["Juo, poorun {unit}. Kanto juo!", "Thodu vadhare chhe, chalse?"],
  upsell: ["Biju kai? Aaje gol navo aavyo chhe.", "Kuch aur? Chai ni patti puri thai hoy to?", "Biju kai joie, {who}?"],
  upsellShop: {
    sweets: "Fafda pan garam chhe, lai jao!", flowers: "Agarbatti pan lai jao, mandir mate?", dairy: "Chaas pan thandi chhe, aapu?",
    medical: "ORS pan rakho, garmi chhe.", mobile: "Cover pan juo, navi design aavi chhe.", hardware: "Tape pan rakho, kaam aavse.", kirana: "", chai: "",
  } as Record<ShopKind, string>,
  upsellYes: ["Haan, aapo.", "Chalo, ae pan."],
  upsellNo: ["Na, bas.", "Bas, aatlu j."],
  total: ["{amt} thaya, {who}.", "Kul {amt} rupiya."],
  haggle: ["{amt}? {lo} karo ne, bhai.", "Roj aaviye chhiye, {lo} raakho."],
  haggleOk: ["Chalo, {lo}. Tamara mate.", "Saru, {lo} aapo."],
  haggleNo: ["Na {who}, bhaav fix chhe. Bahu ochhu kamaiye chhiye.", "Aa bhaav ma koi nahi aape, {who}."],
  upiAsk: ["UPI chalse?"],
  sprinkle: ["Thodu paani chhantu, taaza rahe.", "Joi lo, kevo taaza haar chhe!"],
  sipChat: ["Kadak chhe ne?", "Aaje garmi ochhi chhe.", "Ghare badha majama?"],
  upiOk: ["Haan, QR saame chhe. Scan karo."],
  upiDone: ["Aavi gaya, {amt}. Aabhar!"],
  khataAsk: ["Khata ma lakhi do, bhai."],
  khataOk: ["Lakhi didhu, {name}. Mahine aapi dejo."],
  change: ["Lo, {ch} paachha.", "{ch} paachha, gani lo."],
  toffee: ["Chhutta nathi, {who}. Be toffee lai lo!", "Ek rupiya ni toffee, chalse?"],
  bye: ["Aavjo!", "Jai Shri Krishna!", "Fari aavjo!"],
  byeC: ["Aavjo, bhai.", "Jai Shri Krishna!", "Thank you, kaka!"],
  busy: ["Ek minute, {who}, aavu chhu.", "Haan, tamaro varo aave chhe."],
  away: ["{keeper} kya gaya? …Chalo, pachhi aavish."],
  phone: [
    "Haan Shethji, kale savare be bori khand ane ek dal mokli dejo. …Haan, bill pachhi.",
    "Hello? Haan bhai, aa vakhte maal moddo kem? …Saru, kale pakku.",
    "Haan, order lakho: chai ni patti, sabu, biscuit… haan, savare.",
  ],
  call: ["Chhotu! O Chhotu! Aa thelo trija maale aapi aav.", "Chhotu, jaldi aav! Aa saman Sharda-ben na ghare."],
  boyOk: ["Aavyo, kaka!", "Haan kaka, jau chhu!"],
  open: ["Jai Ambe!", "Shree Ganeshay namah.", "Om Shree Lakshmi namah."],
  lunch: ["Jamva betho chhu, ardha kalak ma aavu."],
  side: ["Zara side aapjo, bhai."],
};

const WHO: Record<CKind, string> = { ben: "ben", kaka: "kaka", bhai: "bhai", kid: "beta" };

/** The keeper's day: shut, opening up, open, at lunch (shutter half down), closing up. */
export type Phase = "closed" | "opening" | "open" | "lunch" | "closing";

export class Shop {
  phase: Phase = "closed";
  /** the shutter: 0 down, 1 up (0.45 at lunch); the tube light 0 off .. 1 on (flickering as it comes on) */
  shutter = 0;
  light = 0;
  lightWant = false;
  /** agarbatti burning (seconds left) */
  agarbatti = 0;
  /** where the crates are */
  crates: "out" | "in" | "carried" = "in";
  /** the keeper: where (shop frame), facing (yaw, world), what he holds, and his chain of steps */
  ku = STRIP_U;
  kv = 0;
  kYaw = 0;
  present = false;
  held: Held = "none";
  act: Act = { kind: "gone", t: 1e9 };
  actT = 0;
  readonly chain: Act[] = [];
  /** the mission has him (at the aarti, or walking back): no service, no routine */
  away = false;
  /** the customer being served, and the queue in order of arrival */
  serving: Customer | "arjun" | null = null;
  readonly queue: Customer[] = [];
  /** stock on the shelf, and in the back */
  readonly stock = new Map<string, { on: number; back: number }>();
  /** the khata: names and what they owe */
  readonly khata = new Map<string, number>();
  /** money in the galla, and UPI received */
  galla = 2000;
  upi = 0;
  sold = 0;
  /** Arjun is being served here */
  arjun = false;
  /** what the keeper has put in Arjun's hand (the chai glass until it comes back) */
  arjunHas: Held = "none";
  readonly events: { t: number; what: string }[] = [];
  body: Body | null = null;
  boyBody: Body | null = null;
  boy: { state: "in" | "come" | "go" | "back"; t: number } = { state: "in", t: 0 };
  /** the boy is out (seen), and where he is heading */
  boyOut = false;
  boyGoal: P | null = null;
  /** seconds a walk has been held up by someone in the way */
  private blockedT = 0;

  constructor(
    readonly def: ShopDef,
    readonly bazaar: Bazaar,
  ) {
    for (const it of def.items) this.stock.set(it.id, { on: it.stock, back: it.back });
    this.kv = serveV(def);
    this.kYaw = outYaw(def);
  }

  get id() {
    return this.def.id;
  }

  /** Open for business: shutter up and the keeper at the counter (or at lunch, serving anyone who asks). */
  get serviceable() {
    return this.present && !this.away && (this.phase === "open" || this.phase === "lunch");
  }

  event(what: string) {
    this.events.push({ t: this.bazaar.time, what });
  }

  w(u: number, v: number) {
    return toWorld(this.def, u, v);
  }

  /** In stock (or a substitute that is): what the keeper will hand over for `want`. */
  available(id: string): ItemDef | null {
    const it = this.def.items.find((i) => i.id === id);
    if (!it) return null;
    const st = this.stock.get(id)!;
    if (st.on > 0) return it;
    return null;
  }

  /** Where an item is fetched from: the point the hand goes to, and where the keeper stands for it. */
  placeOf(it: ItemDef): { stand: L; at: L & { h: number } } {
    const s = this.def;
    const [s0, s1] = stripSpan(s);
    const k = s.items.indexOf(it);
    const along = s0 + ((s1 - s0) * ((k * 0.37 + 0.2) % 1));
    switch (it.at) {
      case "sack": {
        const v = sackV(s) + ((k % 3) - 1) * 0.28;
        return { stand: { u: STRIP_U, v: s0 }, at: { u: 0.9, v, h: 0.55 } };
      }
      case "counter":
        // inside the glass counter, or heaped on it: reached low across the keeper's own side
        return { stand: { u: STRIP_U, v: Math.max(s0, Math.min(s1, serveV(s) + 0.4)) }, at: { u: COUNTER.u0 + 0.18, v: serveV(s) + 0.4, h: 0.82 } };
      case "jar":
        return { stand: { u: STRIP_U, v: Math.max(s0, Math.min(s1, serveV(s) - 0.6)) }, at: { u: COUNTER.u0 + 0.25, v: serveV(s) - 0.7, h: COUNTER.h + 0.12 } };
      case "fridge":
        return { stand: { u: STRIP_U, v: s1 - 0.25 }, at: { u: 0.35, v: s1 - 0.05, h: 1.0 } };
      case "can":
        return { stand: { u: STRIP_U, v: s0 }, at: { u: 0.85, v: sackV(s), h: 0.75 } };
      case "pole":
        return { stand: { u: STRIP_U, v: Math.max(s0, Math.min(s1, serveV(s) + 0.9)) }, at: { u: 1.25, v: serveV(s) + 0.9, h: 1.65 } };
      case "rack":
      case "shelf":
      default:
        return { stand: { u: STRIP_U, v: along }, at: { u: SHELF_D - 0.1, v: along, h: 1.05 + ((k * 0.45) % 0.9) } };
    }
  }

  // ------------------------------------------------------------------ the keeper's chain

  /** Put steps on the end of the keeper's chain. */
  push(...acts: Act[]) {
    this.chain.push(...acts);
  }

  /** Nothing to do: no chain, standing (or sitting) at his place. */
  get idle() {
    return this.chain.length === 0 && (this.act.kind === "idle" || this.act.kind === "sit" || this.act.kind === "eat" || this.act.kind === "gone");
  }

  /** Steps that can be cut short for a customer or Arjun. */
  private get chore() {
    return ["idle", "sit", "dust", "arrange", "write", "restock", "phone", "eat"].includes(this.act.kind) && !this.chain.some((a) => a.tag === "deal");
  }

  /** Walk the keeper to a point in the shop (or outside on his line). */
  walk(to: L, tag?: string): Act {
    return { kind: "walk", t: 30, to, tag };
  }

  /** The way from where he is to a point, keeping to the strip and going round the counter's flap end. */
  route(from: L, to: L): L[] {
    const pts = this.rawRoute(from, to);
    // (no steps to where he already is)
    return pts.filter((p, i) => {
      const prev = i ? pts[i - 1] : from;
      return Math.hypot(p.u - prev.u, p.v - prev.v) > 0.02;
    });
  }

  private rawRoute(from: L, to: L): L[] {
    const s = this.def;
    const fv = flapV(s);
    const inside = (p: L) => p.u < COUNTER.u0;
    if (inside(from) === inside(to)) {
      if (inside(to)) return [{ u: STRIP_U, v: from.v }, { u: STRIP_U, v: to.v }, to];
      return [{ u: OUT_U, v: from.v }, { u: OUT_U, v: to.v }, to];
    }
    if (inside(from)) return [{ u: STRIP_U, v: from.v }, { u: STRIP_U, v: fv }, { u: OUT_U, v: fv }, { u: OUT_U, v: to.v }, to];
    return [{ u: OUT_U, v: from.v }, { u: OUT_U, v: fv }, { u: STRIP_U, v: fv }, { u: STRIP_U, v: to.v }, to];
  }

  walkRoute(to: L, tag?: string): Act[] {
    let from: L = { u: this.ku, v: this.kv };
    // (from the end of the chain as it stands: steps already queued move him)
    for (const a of this.chain) if (a.to) from = a.to;
    return this.route(from, to).map((p) => this.walk(p, tag));
  }

  private startAct(a: Act) {
    this.act = a;
    this.actT = 0;
    if (a.hold !== undefined) this.held = a.hold;
    if (a.say) this.body?.say(a.say, Math.min(4, Math.max(2, a.say.length / 14)));
    if (a.to && this.body) {
      const p = this.w(a.to.u, a.to.v);
      this.body.walkTo(p.x, p.z);
    }
    if (a.at && this.body && a.kind !== "walk") {
      const p = this.w(a.at.u, a.at.v);
      this.body.face(p.x, p.z);
    }
    this.event(`act:${a.kind}${a.tag ? ":" + a.tag : ""}`);
  }

  private endAct() {
    const a = this.act;
    if (a.holdEnd !== undefined) this.held = a.holdEnd;
    a.fn?.();
  }

  /** Someone is in the keeper's way outside the counter (customers, Arjun, the boy). */
  private keeperBlocked(): boolean {
    if (!this.act.to) return false;
    if (this.ku < COUNTER.u1 - 0.1) {
      // inside: only the boy can be in his way (at the flap)
      if (!this.boyOut || !this.boyBody) return false;
      const b = toLocal(this.def, this.boyBody.x, this.boyBody.z);
      const to = this.act.to;
      const dv = to.v - this.kv, du = to.u - this.ku;
      const d = Math.hypot(du, dv);
      if (d < 0.02) return false;
      const along = ((b.u - this.ku) * du + (b.v - this.kv) * dv) / d;
      const side = Math.abs((b.u - this.ku) * dv - (b.v - this.kv) * du) / d;
      return along > 0.05 && along < 1.0 && side < 0.68;
    }
    const me = this.w(this.ku, this.kv);
    const goal = this.w(this.act.to.u, this.act.to.v);
    return this.bazaar.blocked(me, goal, -2, this.body);
  }

  stepKeeper(dt: number) {
    if (this.away) return;
    this.actT += dt;
    if (this.body && this.present) {
      const l = toLocal(this.def, this.body.x, this.body.z);
      this.ku = l.u;
      this.kv = l.v;
    }
    const a = this.act;
    let done = false;
    if (a.kind === "walk") {
      if (this.keeperBlocked()) {
        this.blockedT += dt;
        if (this.body) this.body.walkTo(this.body.x, this.body.z);
        if (this.blockedT > 2.2 && this.blockedT - dt <= 2.2 && this.bazaar.nearPlayer) this.body?.say(this.bazaar.pick(LINES.side), 2);
      } else if (this.blockedT > 0 && a.to && this.body) {
        this.blockedT = 0;
        const p = this.w(a.to.u, a.to.v);
        this.body.walkTo(p.x, p.z);
      }
      done = this.body ? this.body.arrived() && this.blockedT === 0 : true;
      if (!this.body && a.to) {
        this.ku = a.to.u;
        this.kv = a.to.v;
      }
      if (this.actT > a.t) {
        this.event(`stuck:walk`);
        done = true;
      }
    } else if (a.kind === "idle" || a.kind === "sit" || a.kind === "gone" || (a.kind === "eat" && a.t > 1e8)) {
      done = this.chain.length > 0;
    } else done = this.actT >= a.t;
    if (!done) return;
    this.endAct();
    const next = this.chain.shift();
    if (next) this.startAct(next);
    else this.startAct(this.restAct());
  }

  /** What he does with nothing in hand: stands at the counter (sits on his gadi, for the cloth merchant). */
  private restAct(): Act {
    if (!this.present) return { kind: "gone", t: 1e9 };
    if (this.phase === "lunch" && this.def.lunch) return { kind: "eat", t: 1e9, hold: "tiffin" };
    return this.def.gadi ? { kind: "sit", t: 1e9, hold: "none" } : { kind: "idle", t: 1e9, hold: "none" };
  }

  /** Cut a chore short so a customer is not kept waiting (the view blends out of it). */
  interrupt() {
    if (!this.chore) return;
    // chores queued behind the current one go too; anything he holds is put down where he is
    for (let i = this.chain.length - 1; i >= 0; i--) if (this.chain[i].tag === "chore") this.chain.splice(i, 1);
    if (this.act.kind !== "idle" && this.act.kind !== "sit" && this.act.kind !== "eat") this.act.t = Math.min(this.act.t, this.actT + 0.35);
    else if (this.act.kind === "eat") {
      this.act.t = this.actT;
      this.chain.unshift({ kind: "put", t: 0.6, hold: "tiffin", holdEnd: "none", at: { u: 0.6, v: this.kv, h: 0.9 }, tag: "chore" });
    }
    if (this.held !== "none" && this.held !== "tiffin") this.chain.unshift({ kind: "put", t: 0.5, holdEnd: "none", at: { u: SHELF_D, v: this.kv, h: 1.0 }, tag: "chore" });
  }
}

export interface BazaarOpts {
  rng?: () => number;
  /** customers who come down from the flats */
  people?: { kind: CKind; name: string; door: number; regular: ShopKind[] }[];
  /** which shops are run here (all by default) */
  shops?: ShopKind[];
}

/** The customers of the bazaar: who lives above which shop, and where they are known. */
export const PEOPLE: { kind: CKind; name: string; door: number; regular: ShopKind[] }[] = [
  { kind: "ben", name: "Sharda-ben", door: 1, regular: ["kirana", "chai", "flowers"] },
  { kind: "kaka", name: "Ramanlal-kaka", door: 3, regular: ["medical", "hardware", "dairy"] },
  { kind: "bhai", name: "Nilesh-bhai", door: 2, regular: ["mobile", "sweets"] },
  { kind: "kid", name: "Pinky", door: 0, regular: ["flowers", "sweets"] },
  { kind: "ben", name: "Hansa-ben", door: 4, regular: ["hardware", "dairy", "medical"] },
  { kind: "kaka", name: "Jethalal-kaka", door: 1, regular: ["chai", "sweets", "kirana"] },
  { kind: "bhai", name: "Mukesh-bhai", door: 2, regular: ["medical", "mobile"] },
  { kind: "ben", name: "Kokila-ben", door: 0, regular: ["sweets", "flowers", "kirana"] },
  { kind: "kaka", name: "Harish-kaka", door: 0, regular: ["chai", "medical"] },
  { kind: "bhai", name: "Pravin-bhai", door: 4, regular: ["hardware", "mobile", "chai"] },
  { kind: "kid", name: "Raju", door: 2, regular: ["sweets", "kirana"] },
  { kind: "ben", name: "Bhavna-ben", door: 1, regular: ["dairy", "kirana", "flowers"] },
  { kind: "bhai", name: "Dinesh-bhai", door: 1, regular: ["chai", "dairy", "sweets"] },
  { kind: "ben", name: "Meena-ben", door: 4, regular: ["medical", "kirana", "dairy"] },
];

export class Bazaar {
  readonly shops: Shop[] = [];
  readonly customers: Customer[] = [];
  readonly events: { t: number; who: string; what: string }[] = [];
  time = 0;
  hour = 17.5;
  /** Arjun's feet, set each frame; within reach of him people come down to shop */
  player: P = { x: 1e4, z: 1e4 };
  nearPlayer = false;
  /** how many may be out shopping at once (the view lowers it on phones) */
  maxOut = 11;
  /** spoken aloud by the view (near Arjun) */
  private R: () => number;
  private spawnT = 3;

  constructor(opts: BazaarOpts = {}) {
    this.R = opts.rng ?? Math.random;
    const want = new Set(opts.shops ?? SHOPS.map((s) => s.id));
    for (const d of SHOPS) if (want.has(d.id)) this.shops.push(new Shop(d, this));
  }

  shop(id: ShopKind) {
    return this.shops.find((s) => s.id === id) ?? null;
  }

  pick<T>(a: T[]): T {
    return a[Math.floor(this.R() * a.length) % a.length];
  }

  rand() {
    return this.R();
  }

  event(who: string, what: string) {
    this.events.push({ t: this.time, who, what });
  }

  addCustomer(p: { kind: CKind; name: string; door: number; regular: ShopKind[] }, body: CustomerBody): Customer {
    const c: Customer = {
      id: this.customers.length, kind: p.kind, name: p.name, body, door: p.door, regular: p.regular, state: "home", t: 0,
      cool: 0.5 + this.R() * 2.2 * this.customers.length, shop: null, spot: null, path: [], goal: null, blockedT: 0, want: null,
      pay: "note", got: [], log: [], gesture: "none", holding: "none", arrivedAt: 0,
    };
    this.customers.push(c);
    return c;
  }

  fill(s: string, vals: Record<string, string | number>) {
    return s.replace(/\{(\w+)\}/g, (_, k) => String(vals[k] ?? ""));
  }

  // ------------------------------------------------------------------ the day

  /** The phase a shop should be in at this hour. */
  static phaseAt(d: ShopDef, h: number): "closed" | "open" | "lunch" {
    if (h < d.open || h >= d.close) return "closed";
    if (d.lunch && h >= d.lunch[0] && h < d.lunch[1]) return "lunch";
    return "open";
  }

  /** Set a shop straight to the state of its phase (on loading, or when the clock jumps). */
  snap(s: Shop) {
    const ph = Bazaar.phaseAt(s.def, this.hour);
    s.chain.length = 0;
    s.serving = null;
    s.phase = ph;
    s.shutter = ph === "closed" ? 0 : ph === "lunch" ? 0.45 : 1;
    s.crates = ph === "closed" ? "in" : "out";
    s.present = ph !== "closed";
    s.lightWant = this.dusk() && ph !== "closed";
    s.light = s.lightWant ? 1 : 0;
    s.held = "none";
    const at = s.w(STRIP_U, serveV(s.def));
    if (s.present) s.body?.appear(at.x, at.z, outYaw(s.def));
    else s.body?.vanish();
    s.ku = STRIP_U;
    s.kv = serveV(s.def);
    s.act = { kind: s.present ? (s.def.gadi ? "sit" : ph === "lunch" && s.def.lunch ? "eat" : "idle") : "gone", t: 1e9, hold: ph === "lunch" ? "tiffin" : "none" };
    s.held = s.act.hold ?? "none";
    s.actT = 0;
    s.event(`snap:${ph}`);
  }

  /** Tube-light time: a deep room under a slab is dim long before the street is, so from late afternoon. */
  dusk() {
    return this.hour >= 17.0 || this.hour < 6.9;
  }

  /** The nearest stair door to a shop. */
  doorFor(s: Shop): number {
    let best = 0;
    let bd = Infinity;
    DOORS.forEach((d, i) => {
      if (d.side !== s.def.side) return;
      const dd = Math.abs(d.z - s.def.z);
      if (dd < bd) (bd = dd), (best = i);
    });
    return best;
  }

  /** The keeper's way between his stair door and his shop's front: out of the doorway, along the lane that runs the
   *  right way, to his own front (`toV`). Reversed (`home`): from his front to the doorway's "in" line. */
  private doorWay(s: Shop, toV: number, home = false): Act[] {
    const d = s.def;
    const door = DOORS[this.doorFor(s)];
    const dl = toLocal(d, d.side * 11, door.z);
    const line = home ? dl.v + DOOR_LINE : dl.v - DOOR_LINE;
    const lane = (from: number, to: number) => (to > from ? LANE_N : LANE_S);
    if (!home) {
      const ln = lane(line, toV);
      return [s.walk({ u: ln, v: line }), s.walk({ u: ln, v: toV }), s.walk({ u: OUT_U, v: toV })];
    }
    const ln = lane(toV, line);
    return [s.walk({ u: ln, v: toV }), s.walk({ u: ln, v: line }), s.walk({ u: DOOR_U, v: line })];
  }

  /** The keeper comes down, opens up and sets out for the day. */
  private openUp(s: Shop) {
    const d = s.def;
    const door = DOORS[this.doorFor(s)];
    const dl = toLocal(d, d.side * 11, door.z);
    const fv = flapV(d);
    // two keepers share a stair: one at a time out of the doorway
    const dp = s.w(DOOR_U, dl.v - DOOR_LINE);
    if (this.movers().some((m) => Math.hypot(m.p.x - dp.x, m.p.z - dp.z) < 1.3)) return;
    s.phase = "opening";
    s.present = true;
    const start = s.w(DOOR_U, dl.v - DOOR_LINE);
    s.body?.appear(start.x, start.z, outYaw(d));
    s.ku = DOOR_U;
    s.kv = dl.v - DOOR_LINE;
    s.event("open:start");
    const mid = serveV(d);
    s.push(
      // out of the stair door, along the lane to his own front, to the shutter's middle
      ...this.doorWay(s, fv),
      s.walk({ u: OUT_U, v: mid }),
      { kind: "turn", t: 0.5, at: { u: ROOM_D, v: mid, h: 0.2 } },
      { kind: "unlock", t: 2.2, at: { u: ROOM_D, v: mid, h: 0.15 }, tag: "lock" },
      { kind: "lift", t: 2.4, at: { u: ROOM_D, v: mid, h: 0.3 }, fn: () => ((s.shutter = 1), s.event("shutter:up")) },
    );
    if (d.crates) {
      // the crates (stacked on the sacks for the night) out onto their patla in front of the counter, first thing
      const ci = crateIn(d);
      const co = crateOut(d);
      const [s0] = stripSpan(d);
      s.push(
        s.walk({ u: OUT_U, v: fv }),
        s.walk({ u: STRIP_U, v: fv }),
        s.walk({ u: STRIP_U, v: s0 }),
        { kind: "pick", t: 1.1, at: { u: ci.u, v: ci.v, h: SACK_H + 0.2 }, holdEnd: "crate", tag: "crate", fn: () => (s.crates = "carried") },
        s.walk({ u: STRIP_U, v: fv }),
        s.walk({ u: OUT_U, v: fv }),
        s.walk({ u: OUT_U, v: co.v }),
        { kind: "put", t: 1.1, at: { u: co.u, v: co.v, h: 0.3 }, holdEnd: "none", tag: "crate", fn: () => ((s.crates = "out"), s.event("crates:out")) },
        s.walk({ u: OUT_U, v: fv }),
      );
    } else s.push(s.walk({ u: OUT_U, v: fv }));
    // in at the flap, the agarbatti before the shrine on the side wall at the flap end, a pranam, the step touched
    const shrine = { u: 0.9, v: halfIn(d) - 0.05, h: 1.95 };
    s.push(
      s.walk({ u: STRIP_U, v: fv }),
      { kind: "touchStep", t: 2.0, at: { u: STRIP_U + 0.4, v: fv, h: 0.05 }, tag: "touch" },
      { kind: "agarbatti", t: 4.2, at: shrine, hold: "agarbatti", holdEnd: "none", say: this.pick(LINES.open), fn: () => ((s.agarbatti = 240), s.event("agarbatti")) },
      { kind: "pranam", t: 2.2, at: shrine },
      s.walk({ u: STRIP_U, v: mid }),
      { kind: "dust", t: 3.2, at: { u: COUNTER.u0 + 0.3, v: mid, h: COUNTER.h }, hold: "cloth", holdEnd: "none", tag: "dust" },
    );
    if (this.dusk()) s.push(...this.lightOn(s));
    s.push({ kind: "turn", t: 0.4, at: { u: SPOT_U, v: mid, h: 1.5 }, fn: () => ((s.phase = Bazaar.phaseAt(d, this.hour) === "lunch" ? "lunch" : "open"), s.event("open:done")) });
  }

  /** The tube light: the switchboard on the side wall by the flap, a click, the tube flickers and comes on. */
  private lightOn(s: Shop): Act[] {
    const d = s.def;
    return [
      ...s.walkRoute({ u: STRIP_U, v: flapV(d) - 0.1 }),
      { kind: "light", t: 1.3, at: { u: 0.7, v: halfIn(d) - 0.02, h: 1.45 }, fn: () => ((s.lightWant = true), s.event("light:on")) },
    ];
  }

  /** Last customer gone: crates in, light off, out, shutter down, locked, home. */
  private closeUp(s: Shop) {
    const d = s.def;
    const fv = flapV(d);
    const mid = serveV(d);
    s.phase = "closing";
    s.event("close:start");
    s.push(...s.walkRoute({ u: STRIP_U, v: flapV(d) - 0.1 }), { kind: "light", t: 1.0, at: { u: 0.7, v: halfIn(d) - 0.02, h: 1.45 }, fn: () => ((s.lightWant = false), s.event("light:off")) });
    s.push(s.walk({ u: STRIP_U, v: fv }), s.walk({ u: OUT_U, v: fv }));
    if (d.crates) {
      const ci = crateIn(d);
      const co = crateOut(d);
      const [s0] = stripSpan(d);
      s.push(
        s.walk({ u: OUT_U, v: co.v }),
        { kind: "pick", t: 1.1, at: { u: co.u, v: co.v, h: 0.3 }, holdEnd: "crate", tag: "crate", fn: () => (s.crates = "carried") },
        s.walk({ u: OUT_U, v: fv }),
        s.walk({ u: STRIP_U, v: fv }),
        s.walk({ u: STRIP_U, v: s0 }),
        { kind: "put", t: 1.1, at: { u: ci.u, v: ci.v, h: SACK_H + 0.2 }, holdEnd: "none", tag: "crate", fn: () => ((s.crates = "in"), s.event("crates:in")) },
        s.walk({ u: STRIP_U, v: fv }),
        s.walk({ u: OUT_U, v: fv }),
      );
    }
    s.push(
      s.walk({ u: OUT_U, v: mid }),
      { kind: "turn", t: 0.5, at: { u: ROOM_D, v: mid, h: 2.2 } },
      { kind: "pull", t: 2.6, at: { u: ROOM_D, v: mid, h: 2.4 }, fn: () => ((s.shutter = 0), s.event("shutter:down")) },
      { kind: "lock", t: 2.0, at: { u: ROOM_D, v: mid, h: 0.15 }, tag: "lock" },
      s.walk({ u: OUT_U, v: fv }),
      ...this.doorWay(s, fv, true),
      { kind: "turn", t: 0.2, fn: () => ((s.present = false), (s.phase = "closed"), s.body?.vanish(), s.event("close:done")) },
    );
  }

  private toLunch(s: Shop) {
    const d = s.def;
    const mid = serveV(d);
    s.event("lunch:start");
    s.phase = "lunch";
    s.push(
      ...s.walkRoute({ u: STRIP_U, v: mid }),
      { kind: "pull", t: 1.6, at: { u: ROOM_D - 0.2, v: mid, h: 2.4 }, fn: () => ((s.shutter = 0.45), s.event("shutter:half")) },
      { kind: "pick", t: 0.9, at: { u: 0.35, v: mid, h: 0.9 }, holdEnd: "tiffin", tag: "tiffin" },
    );
  }

  private fromLunch(s: Shop) {
    const d = s.def;
    const mid = serveV(d);
    s.event("lunch:end");
    s.push(
      { kind: "put", t: 0.9, at: { u: 0.35, v: mid, h: 0.9 }, holdEnd: "none", tag: "tiffin" },
      { kind: "lift", t: 1.6, at: { u: ROOM_D - 0.2, v: mid, h: 1.4 }, fn: () => ((s.shutter = 1), (s.phase = "open"), s.event("shutter:up")) },
    );
  }

  /** The shop's routine for this frame: opening, lunch, the light, closing; and chores when there is nothing else. */
  private routine(s: Shop) {
    if (s.away) return;
    const want = Bazaar.phaseAt(s.def, this.hour);
    const busy = s.chain.length > 0 || s.serving !== null || s.arjun;
    if (s.phase === "closed") {
      if (want !== "closed" && !busy) this.openUp(s);
      return;
    }
    if (s.phase === "opening" || s.phase === "closing") return;
    if (want === "closed") {
      // last customers first; nobody new is sent
      // (and the boy back from his errand)
      if (!busy && s.queue.length === 0 && s.idle && s.boy.state === "in") this.closeUp(s);
      return;
    }
    if (busy || !s.idle) return;
    if (want === "lunch" && s.phase === "open" && s.queue.length === 0) return this.toLunch(s);
    if (want === "open" && s.phase === "lunch") return this.fromLunch(s);
    if (this.dusk() && !s.lightWant && s.phase === "open") return void s.push(...this.lightOn(s), ...s.walkRoute({ u: STRIP_U, v: serveV(s.def) }));
    if (s.phase === "open" && s.queue.length === 0) this.chore(s);
  }

  private choreAt = new Map<Shop, number>();

  /** Something to do between customers (after a few seconds of standing at the counter). */
  private chore(s: Shop) {
    const at = this.choreAt.get(s);
    if (at === undefined) return void this.choreAt.set(s, this.time + 2 + this.R() * 4);
    if (this.time < at) return;
    this.choreAt.set(s, this.time + 2.5 + this.R() * 4);
    const d = s.def;
    const mid = serveV(d);
    // restock anything running low from the back first
    for (const it of d.items) {
      const st = s.stock.get(it.id)!;
      if (st.on <= 2 && st.back > 0 && it.at !== "counter") {
        const p = s.placeOf(it);
        const [, s1] = stripSpan(d);
        s.push(
          ...s.walkRoute({ u: STRIP_U, v: s1 - 0.1 }, "chore").map((a) => ({ ...a, tag: "chore" })),
          { kind: "pick", t: 1.0, at: { u: 0.5, v: halfIn(d) - 0.4, h: 0.4 }, holdEnd: "crate", tag: "chore" },
          ...s.route({ u: STRIP_U, v: s1 - 0.1 }, p.stand).map((q) => ({ ...s.walk(q), tag: "chore" })),
          { kind: "restock", t: 2.6, at: p.at, hold: "crate", holdEnd: "none", tag: "chore", fn: () => {
            const n = Math.min(st.back, Math.max(6, it.stock));
            st.back -= n;
            st.on += n;
            s.event(`restock:${it.id}`);
          } },
          ...s.route(p.stand, { u: STRIP_U, v: mid }).map((q) => ({ ...s.walk(q), tag: "chore" })),
        );
        return;
      }
    }
    const roll = this.R();
    const [s0, s1] = stripSpan(d);
    if (roll < 0.22) {
      s.push({ kind: "dust", t: 3.0 + this.R() * 2, at: { u: COUNTER.u0 + 0.3, v: mid, h: COUNTER.h }, hold: "cloth", holdEnd: "none", tag: "chore" });
    } else if (roll < 0.42) {
      const v = s0 + this.R() * (s1 - s0);
      s.push(
        ...s.route({ u: s.ku, v: s.kv }, { u: STRIP_U, v }).map((q) => ({ ...s.walk(q), tag: "chore" })),
        { kind: "arrange", t: 2.8, at: { u: SHELF_D - 0.08, v, h: 1.0 + this.R() * 0.7 }, tag: "chore" },
        ...s.route({ u: STRIP_U, v }, { u: STRIP_U, v: mid }).map((q) => ({ ...s.walk(q), tag: "chore" })),
      );
    } else if (roll < 0.58) {
      s.push({ kind: "write", t: 3.5, at: { u: COUNTER.u0 + 0.25, v: mid - 0.35, h: COUNTER.h }, hold: "pen", holdEnd: "none", tag: "chore" });
    } else if (roll < 0.7 && this.time - (this.phoneAt.get(s) ?? -999) > 90) {
      this.phoneAt.set(s, this.time);
      s.push({ kind: "phone", t: 6, hold: "phone", holdEnd: "none", say: this.pick(LINES.phone), tag: "chore", fn: () => {
        // the supplier will send what is finished: it arrives with the next morning's opening (or by the boy)
        for (const it of d.items) {
          const st = s.stock.get(it.id)!;
          if (st.on + st.back === 0) this.ordered.add(`${s.id}:${it.id}`);
        }
        s.event("phone:supplier");
      } });
    } else if (roll < 0.8 && d.boy && s.boy.state === "in" && Bazaar.phaseAt(d, this.hour + 0.75) === "open") {
      s.push({ kind: "call", t: 2.2, say: this.pick(LINES.call), tag: "chore", fn: () => this.sendBoy(s) });
    } else if (roll < 0.88 && d.items.some((i) => i.at === "counter" || i.at === "jar")) {
      s.push({ kind: "arrange", t: 2.2, at: { u: COUNTER.u0 + 0.2, v: mid + 0.3, h: COUNTER.h + 0.05 }, tag: "chore" });
    }
  }

  private phoneAt = new Map<Shop, number>();
  /** Items the suppliers will bring (shop:item). */
  readonly ordered = new Set<string>();

  /** The helper boy comes from the back, takes a bag to a stair door and comes back. */
  private sendBoy(s: Shop) {
    const d = s.def;
    const fv = flapV(d);
    const door = DOORS[this.doorFor(s)];
    const dl = toLocal(d, d.side * 11, door.z);
    const ln = (from: number, to: number) => (to > from ? LANE_N : LANE_S);
    s.boy = { state: "come", t: 0 };
    s.event("boy:called");
    s.boyBody?.say(this.pick(LINES.boyOk), 2);
    // (in at the stair door on its "in" line, out again later on its "out" line, as everyone)
    const inn = dl.v + DOOR_LINE;
    this.boyPath.set(s, [{ u: OUT_U, v: fv }, { u: ln(fv, inn), v: fv }, { u: ln(fv, inn), v: inn }, { u: DOOR_U, v: inn }]);
  }

  private stepBoy(s: Shop, dt: number) {
    const b = s.boy;
    if (b.state === "in") return;
    b.t += dt;
    const d = s.def;
    const body = s.boyBody;
    const fv = flapV(d);
    const door = DOORS[this.doorFor(s)];
    const dl = toLocal(d, d.side * 11, door.z);
    const ln = (from: number, to: number) => (to > from ? LANE_N : LANE_S);
    const path = this.boyPath.get(s) ?? [];
    /** along his path, holding back for anyone just ahead; true at its end */
    const follow = () => {
      if (!body) {
        if (b.t > 1.5 * (path.length + 1)) return (path.length = 0), true;
        return false;
      }
      if (s.boyGoal && this.blocked({ x: body.x, z: body.z }, s.boyGoal, -1, body)) {
        body.walkTo(body.x, body.z);
        this.boyHeld.set(s, true);
        return false;
      }
      if (this.boyHeld.get(s) && s.boyGoal) {
        this.boyHeld.set(s, false);
        body.walkTo(s.boyGoal.x, s.boyGoal.z);
        return false;
      }
      if (s.boyGoal && !body.arrived()) return false;
      const p = path.shift();
      if (!p) return (s.boyGoal = null), true;
      s.boyGoal = s.w(p.u, p.v);
      body.walkTo(s.boyGoal.x, s.boyGoal.z);
      return false;
    };
    /** the keeper is clear of the flap (the boy comes and goes that way, from the back) */
    const flapClear = () => Math.hypot(s.ku - STRIP_U, s.kv - fv) > 0.95;
    if (b.state === "come") {
      // out from the back at the flap (once the keeper is clear of it), takes the bag, and goes
      if (!s.boyOut) {
        if (!flapClear() || b.t < 0.8) return;
        const at = s.w(STRIP_U, fv);
        body?.appear(at.x, at.z, outYaw(d));
        s.boyOut = true;
        b.t = 0;
      } else if (b.t > 1.2) {
        b.state = "go";
        b.t = 0;
        s.event("boy:go");
      }
    } else if (b.state === "go") {
      if (follow()) {
        body?.vanish();
        s.boyOut = false;
        s.event("boy:delivered");
        b.state = "back";
        b.t = -25; // up the stairs, a word with Sharda-ben, and down again
      }
    } else if (b.state === "back" && b.t > 0) {
      if (!s.boyOut) {
        const outL = dl.v - DOOR_LINE;
        const at = s.w(DOOR_U, outL);
        // the doorway's way out must be clear
        if (this.movers().some((m) => Math.hypot(m.p.x - at.x, m.p.z - at.z) < 1.2)) return;
        body?.appear(at.x, at.z, -outYaw(d));
        s.boyOut = true;
        b.t = 0.01;
        this.boyPath.set(s, [{ u: ln(outL, fv), v: outL }, { u: ln(outL, fv), v: fv }, { u: OUT_U, v: fv }, { u: STRIP_U, v: fv }]);
        s.boyGoal = null;
      } else if (path.length === 1 && !flapClear() && (!body || body.arrived())) {
        // kaka is at the flap: wait outside it
        return;
      } else if (follow()) {
        body?.vanish();
        s.boyOut = false;
        b.state = "in";
        s.event("boy:back");
      }
    }
  }

  private boyHeld = new Map<Shop, boolean>();
  private boyPath = new Map<Shop, L[]>();

  // ------------------------------------------------------------------ deals

  /** Who to call the customer: by name if a regular here. */
  private whoOf(c: Customer, s: Shop) {
    return c.regular.includes(s.id) ? c.name : WHO[c.kind];
  }

  /** The whole deal for a customer at the counter, as the keeper's chain and the customer's lines. */
  private deal(s: Shop, c: Customer) {
    const d = s.def;
    const mid = serveV(d);
    const who = this.whoOf(c, s);
    const regular = c.regular.includes(s.id);
    const want = c.want!;
    const vals = (extra: Record<string, string | number> = {}) => ({ who, name: c.name, item: want.name, unit: want.unit, keeper: d.keeper, ...extra });
    const cs = (text: string, g: Gesture = "talk", secs = 2.2) => () => {
      c.body.say(text, secs);
      c.gesture = g;
      c.body.gesture(g);
    };
    const tag = "deal";
    const acts: Act[] = [];
    const at = { u: SPOT_U, v: mid, h: 1.45 };
    acts.push(...s.walkRoute({ u: STRIP_U, v: mid }, tag).map((a) => ({ ...a, tag })));
    acts.push({ kind: "greet", t: 1.6, at, say: this.fill(this.pick(regular ? LINES.greetRegular : LINES.greet), vals()), tag, fn: () => c.log.push("greet") });
    acts.push({ kind: "listen", t: 2.2, at, tag, fn: () => {
      cs(this.fill(this.pick(LINES.ask[c.kind]), vals()), "point")();
      c.log.push("ask");
    } });
    // finished? offer the substitute
    let item: ItemDef | null = s.available(want.id);
    if (!item) {
      const sub = want.sub ? s.def.items.find((i) => i.id === want.sub) ?? null : null;
      const subOk = sub && s.available(sub.id) && sub.id !== want.id;
      // (a child sent by Mummy for one thing doesn't take another)
      const yes = subOk && c.kind !== "kid" && this.R() < 0.6;
      acts.push({ kind: "greet", t: 2.6, at, tag, say: this.fill(this.pick(LINES.out), vals({ sub: sub?.name ?? "biju" })), fn: () => c.log.push("out") });
      if (yes) {
        item = sub;
        acts.push({ kind: "listen", t: 1.6, at, tag, fn: () => {
          cs(this.fill(this.pick(LINES.subYes), vals({ sub: sub!.name })))();
          c.log.push("sub");
        } });
      } else {
        acts.push({ kind: "listen", t: 1.6, at, tag, fn: cs(this.pick(LINES.subNo)) });
        acts.push({ kind: "bye", t: 1.6, at, tag, say: this.pick(LINES.subNoReply), fn: () => {
          c.log.push("noBuy");
          this.release(s, c);
        } });
        s.push(...acts);
        return;
      }
    }
    let amt = 0;
    const take = (it: ItemDef) => {
      const p = s.placeOf(it);
      const fetch: Act[] = [];
      fetch.push(...s.route({ u: STRIP_U, v: mid }, p.stand).map((q) => ({ ...s.walk(q), tag })));
      if (it.loose && (it.at === "sack" || it.at === "can")) {
        fetch.push({ kind: "scoop", t: 1.8, at: p.at, hold: "scoop", tag, fn: () => c.log.push("fetch") });
      } else if (it.give === "glass") {
        fetch.push({ kind: "pour", t: 2.4, at: { u: COUNTER.u0 + 0.2, v: mid + 0.3, h: COUNTER.h + 0.1 }, hold: "kettle", holdEnd: "glass", tag, fn: () => c.log.push("fetch") });
      } else if (it.give === "leaf") {
        fetch.push({ kind: "leafFold", t: 3.2, at: { u: COUNTER.u0 + 0.25, v: mid, h: COUNTER.h }, hold: "leaf", tag, fn: () => c.log.push("fetch") });
      } else {
        fetch.push({ kind: "reach", t: 1.4, at: p.at, holdEnd: it.loose ? "scoop" : it.give, tag, fn: () => c.log.push("fetch") });
      }
      fetch.push(...s.route(p.stand, { u: STRIP_U, v: mid }).map((q) => ({ ...s.walk(q), tag })));
      if (it.loose) {
        const scaleAt = { u: COUNTER.u0 + 0.3, v: mid - 0.35, h: COUNTER.h + 0.05 };
        if (d.scale !== "none") {
          fetch.push({ kind: "weigh", t: 2.6, at: scaleAt, hold: "scoop", holdEnd: "none", tag, say: this.fill(this.pick(LINES.weigh), vals({ unit: it.unit })), fn: () => c.log.push("weigh") });
        }
        fetch.push({ kind: "pack", t: 2.6, at: { u: COUNTER.u0 + 0.3, v: mid, h: COUNTER.h }, hold: "none", holdEnd: it.give, tag, fn: () => c.log.push("pack") });
      } else if (it.give === "fold") {
        fetch.push({ kind: "fold", t: 2.8, at: { u: COUNTER.u0 + 0.3, v: mid, h: COUNTER.h }, hold: "fold", holdEnd: "fold", tag, fn: () => c.log.push("pack") });
      } else if (it.give === "garland") {
        fetch.push(this.sprinkle(mid, tag, () => c.log.push("sprinkle")));
      } else if (it.give !== "glass" && it.give !== "leaf" && it.give !== "toffee" && it.give !== "note") {
        fetch.push({ kind: "pack", t: 1.8, at: { u: COUNTER.u0 + 0.3, v: mid, h: COUNTER.h }, holdEnd: it.give, tag, fn: () => c.log.push("pack") });
      }
      // handed over on the palm, the customer takes it
      fetch.push({ kind: "handover", t: 1.5, at: { u: SPOT_U - 0.25, v: mid, h: 1.05 }, holdEnd: "none", tag, fn: () => {
        c.holding = it.give;
        c.got.push(it.id);
        const st = s.stock.get(it.id)!;
        st.on = Math.max(0, st.on - 1);
        amt += it.price;
        c.log.push("take");
        cs("", "take", 0.1)();
      } });
      // a cutting chai is drunk at the stall: sipped while he boils the next lot, the glass handed back and rinsed
      if (it.give === "glass") {
        fetch.push({ kind: "listen", t: 0.6, at, tag, fn: cs("", "sip", 0.1) });
        fetch.push(...this.chaiBreak(mid, tag, () => {
          cs("Lo, bhai.", "giveBack", 1.4)();
        }, () => {
          c.holding = "none";
          c.gesture = "none";
          c.body.gesture("none");
          c.log.push("glassBack");
        }, () => c.log.push("rinse")));
      }
      return fetch;
    };
    acts.push(...take(item!));
    // kuch aur?
    const up = LINES.upsellShop[s.id];
    const extra = d.items.find((i) => i !== item && s.available(i.id) && (up ? up.toLowerCase().includes(i.name.split(" ")[0].toLowerCase()) : i.id === "gol" || i.id === "chapatti"));
    if (extra || d.items.length > 1) {
      acts.push({ kind: "greet", t: 1.8, at, tag, say: up || this.fill(this.pick(LINES.upsell), vals()), fn: () => c.log.push("upsell") });
      const yes = extra && this.R() < 0.4;
      acts.push({ kind: "listen", t: 1.4, at, tag, fn: cs(this.pick(yes ? LINES.upsellYes : LINES.upsellNo)) });
      if (yes) acts.push(...take(extra!).map((a) => ({ ...a, fn: a.fn ? (() => { a.fn!(); if (a.kind === "handover") c.log.push("upsellYes"); }) : undefined })));
    }
    // total on the calculator, a little haggling
    const haggle = c.kind !== "kid" && this.R() < 0.35;
    acts.push({ kind: "total", t: 2.0, at: { u: COUNTER.u0 + 0.25, v: mid + 0.35, h: COUNTER.h }, tag, fn: () => {
      s.body?.say(this.fill(this.pick(LINES.total), vals({ amt: `₹${amt}` })), 2.2);
      c.log.push("total");
      if (haggle) this.wait(0.9, () => cs(this.fill(this.pick(LINES.haggle), vals({ amt, lo: Math.max(1, Math.floor((amt * 0.95) / 5) * 5) })))());
    } });
    if (haggle) {
      acts.push({ kind: "listen", t: 2.4, at, tag });
      const roll = this.R() < 0.6;
      acts.push({ kind: "greet", t: 2.0, at, tag, fn: () => {
        // a little off a decent bill, for a regular more readily; never on a small one
        const ok = amt >= 40 && (roll || regular);
        const lo = Math.max(1, Math.floor((amt * 0.95) / 5) * 5);
        s.body?.say(this.fill(this.pick(ok ? LINES.haggleOk : LINES.haggleNo), vals({ lo: `₹${lo}` })), 2.4);
        if (ok) amt = lo;
        c.log.push(ok ? "haggleOk" : "haggleNo");
      } });
    }
    // payment
    const pay = c.pay;
    if (pay === "khata" && d.khata && regular) {
      acts.push({ kind: "listen", t: 1.4, at, tag, fn: cs(this.pick(LINES.khataAsk)) });
      acts.push({ kind: "write", t: 3.0, at: { u: COUNTER.u0 + 0.25, v: mid - 0.35, h: COUNTER.h }, hold: "pen", holdEnd: "none", tag, fn: () => {
        s.khata.set(c.name, (s.khata.get(c.name) ?? 0) + amt);
        s.body?.say(this.fill(this.pick(LINES.khataOk), vals()), 2.4);
        c.log.push("khata");
      } });
    } else if (pay === "upi") {
      acts.push({ kind: "listen", t: 1.2, at, tag, fn: () => {
        cs(this.pick(LINES.upiAsk), "scan")();
        c.holding = "phone";
      } });
      acts.push({ kind: "checkUpi", t: 3.4, at: { u: COUNTER.u0 + 0.3, v: mid + 0.6, h: COUNTER.h + 0.15 }, say: this.pick(LINES.upiOk), tag, fn: () => {
        s.upi += amt;
        s.body?.say(this.fill(this.pick(LINES.upiDone), vals({ amt: `₹${amt}` })), 2.2);
        c.holding = "none";
        c.log.push("upi");
      } });
    } else {
      // cash: a note (change from the galla, toffees for the last rupee or two) or the exact coins
      const note = pay === "note" ? [10, 20, 50, 100, 200, 500].find((n) => n >= amt) ?? 500 : amt;
      const ch = note - amt;
      acts.push({ kind: "listen", t: 1.0, at, tag, fn: () => {
        c.holding = pay === "note" ? "note" : "coins";
        cs("Lo.", pay === "note" ? "payNote" : "payCoin")();
      } });
      acts.push({ kind: "takeMoney", t: 1.4, at: { u: SPOT_U - 0.3, v: mid, h: 1.05 }, holdEnd: pay === "note" ? "note" : "coins", tag, fn: () => {
        c.holding = "none";
        s.galla += note;
        c.log.push(pay === "note" ? "note" : "coin");
      } });
      if (ch > 0) {
        const toffee = ch % 5 !== 0 && ch % 5 <= 2;
        acts.push({ kind: "change", t: 2.4, at: { u: COUNTER.u0 + 0.2, v: mid + 0.6, h: COUNTER.h - 0.1 }, hold: "none", holdEnd: toffee ? "toffee" : "coins", tag, say: toffee ? this.fill(this.pick(LINES.toffee), vals()) : this.fill(this.pick(LINES.change), vals({ ch: `₹${ch}` })), fn: () => {
          s.galla -= ch;
          c.log.push(toffee ? "toffee" : "change");
        } });
        acts.push({ kind: "handover", t: 1.3, at: { u: SPOT_U - 0.25, v: mid, h: 1.05 }, holdEnd: "none", tag, fn: () => c.log.push("gotChange") });
      } else acts.push({ kind: "put", t: 0.8, at: { u: COUNTER.u0 + 0.2, v: mid + 0.6, h: COUNTER.h - 0.1 }, holdEnd: "none", tag });
    }
    acts.push({ kind: "bye", t: 1.6, at, tag, say: this.pick(LINES.bye), fn: () => {
      cs(this.pick(LINES.byeC), c.kind === "kid" ? "wave" : "namaste")();
      c.log.push("bye");
      s.sold++;
      this.release(s, c);
    } });
    s.push(...acts);
  }

  private waits: { t: number; fn: () => void }[] = [];
  private wait(t: number, fn: () => void) {
    this.waits.push({ t, fn });
  }


  // ------------------------------------------------------------------ customers

  private setState(c: Customer, st: Customer["state"]) {
    c.state = st;
    c.t = 0;
    this.event(c.name, st);
  }

  private walkPath(c: Customer, path: P[]) {
    c.path = path.slice();
    const p = c.path.shift()!;
    c.goal = p;
    c.body.walkTo(p.x, p.z);
  }

  /** Follows the path; true at its end. Holds back for anyone just ahead (lanes have no overtaking). */
  private walking(c: Customer, dt: number) {
    const bl = c.goal ? this.blocker({ x: c.body.x, z: c.body.z }, c.goal, c.id, c.body) : null;
    if (bl && c.goal) {
      c.blockedT += dt;
      c.body.walkTo(c.body.x, c.body.z);
      // a stand-off at a corner with someone who goes first: step back half a pace out of their way, then go on
      if (bl.mutual && bl.first && c.blockedT > 0.8) {
        const dx = c.goal.x - c.body.x, dz = c.goal.z - c.body.z;
        const d = Math.hypot(dx, dz) || 1;
        c.path.unshift(c.goal);
        c.goal = { x: c.body.x - (dx / d) * 0.5, z: c.body.z - (dz / d) * 0.5 };
        c.blockedT = 0;
        c.body.walkTo(c.goal.x, c.goal.z);
        this.event(c.name, "giveWay");
        return false;
      }
      if (c.blockedT > 2.2 && c.blockedT - dt <= 2.2 && this.playerAhead(c)) c.body.say(this.pick(LINES.side), 2);
      return false;
    }
    if (c.blockedT > 0 && c.goal) {
      c.blockedT = 0;
      c.body.walkTo(c.goal.x, c.goal.z);
      return false;
    }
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

  private playerAhead(c: Customer) {
    return Math.hypot(this.player.x - c.body.x, this.player.z - c.body.z) < 1.3;
  }

  /** Everyone walking or standing on the forecourt, with where they are heading and who goes first in a stand-off
   *  (keepers, then their boys, then customers by number). */
  private movers(): { p: P; goal: P | null; prio: number; body: Body }[] {
    const out: { p: P; goal: P | null; prio: number; body: Body }[] = [];
    for (const c of this.customers) {
      if (c.state === "home" || c.state === "in") continue;
      out.push({ p: { x: c.body.x, z: c.body.z }, goal: c.goal, prio: c.id, body: c.body });
    }
    for (const s of this.shops) {
      // (the keeper counts once he is out of his room: in front of the counter, or along the street at a stair door)
      if (s.body && s.present && !s.away && (s.ku > COUNTER.u1 - 0.1 || Math.abs(s.kv) > halfIn(s.def))) {
        const to = s.act.kind === "walk" && s.act.to ? s.w(s.act.to.u, s.act.to.v) : null;
        out.push({ p: { x: s.body.x, z: s.body.z }, goal: to, prio: -2, body: s.body });
      }
      if (s.boyBody && s.boyOut) out.push({ p: { x: s.boyBody.x, z: s.boyBody.z }, goal: s.boyGoal, prio: -1, body: s.boyBody });
    }
    return out;
  }

  /**
   * Someone (or Arjun) is just ahead of a walker going from `me` to `goal`: within a body and a half ahead and a little
   * over a body to the side. `mutual`: they have this walker just ahead too (a stand-off at a corner), and `first`:
   * of the two, the other goes first (so this one gives way: Customer steps back).
   */
  blocker(me: P, goal: P, prio: number, selfBody: Body | null): { mutual: boolean; first: boolean } | null {
    const dx = goal.x - me.x;
    const dz = goal.z - me.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.02) return null;
    const fx = dx / d;
    const fz = dz / d;
    const aheadOf = (from: P, f: { x: number; z: number }, dist: number, p: P, reach: number) => {
      const rx = p.x - from.x;
      const rz = p.z - from.z;
      const along = rx * f.x + rz * f.z;
      const side = Math.abs(rx * f.z - rz * f.x);
      return along > 0.05 && along < Math.min(reach, dist + 2 * BODY_R + 0.05) && side < 0.68;
    };
    if (aheadOf(me, { x: fx, z: fz }, d, this.player, 1.1)) return { mutual: false, first: true };
    let hit: { mutual: boolean; first: boolean } | null = null;
    for (const o of this.movers()) {
      if (o.body === selfBody) continue;
      if (!aheadOf(me, { x: fx, z: fz }, d, o.p, 1.0)) continue;
      let mutual = false;
      if (o.goal) {
        const od = Math.hypot(o.goal.x - o.p.x, o.goal.z - o.p.z);
        mutual = od > 0.02 && aheadOf(o.p, { x: (o.goal.x - o.p.x) / od, z: (o.goal.z - o.p.z) / od }, od, me, 1.0);
      }
      const first = !mutual || o.prio < prio;
      if (!hit || (first && !hit.first)) hit = { mutual, first };
    }
    return hit;
  }

  blocked(me: P, goal: P, prio: number, selfBody: Body | null): boolean {
    return this.blocker(me, goal, prio, selfBody) !== null;
  }

  /** The way from a stair door to a shop's spot: out of the doorway on its "out" line, along the lane that runs the right
   *  way, in to the counter. Shops on the other side of the street are not visited (only across the road at the mouth). */
  private arrivePath(c: Customer, s: Shop, spot: SpotName): P[] {
    const d = s.def;
    const door = DOORS[c.door];
    const dl = toLocal(d, d.side * 11, door.z);
    const sp = spotL(d, spot);
    const north = sp.v > dl.v; // going +z
    const lane = north ? LANE_N : LANE_S;
    const out = dl.v - DOOR_LINE;
    return [s.w(lane, out), s.w(lane, sp.v), s.w(sp.u, sp.v)];
  }

  private leavePath(c: Customer, s: Shop): P[] {
    const d = s.def;
    const door = DOORS[c.door];
    const dl = toLocal(d, d.side * 11, door.z);
    const from = toLocal(d, c.body.x, c.body.z);
    const inn = dl.v + DOOR_LINE;
    const lane = inn > from.v ? LANE_N : LANE_S;
    return [s.w(lane, from.v), s.w(lane, inn), s.w(DOOR_U, inn)];
  }

  /** Spots free for a newcomer, in the order they are given. */
  private freeSpot(s: Shop, except?: Customer): SpotName | null {
    const taken = new Set(this.customers.filter((o) => o !== except && o.shop === s && o.spot && o.state !== "home" && o.state !== "in").map((o) => o.spot));
    for (const n of ["A", "Q1", "B", "Q2"] as SpotName[]) {
      if (taken.has(n)) continue;
      if (n === "A" && (s.serving || s.arjun || this.arjunAt(s, "A"))) continue;
      if (this.arjunAt(s, n)) continue;
      return n;
    }
    return null;
  }

  /** Arjun is standing on (or right by) one of a shop's spots. */
  arjunAt(s: Shop, n: SpotName) {
    const p = s.w(spotL(s.def, n).u, spotL(s.def, n).v);
    return Math.hypot(this.player.x - p.x, this.player.z - p.z) < 0.75;
  }

  private trySpawn(dt: number) {
    this.spawnT -= dt;
    if (this.spawnT > 0) return;
    this.spawnT = 0.8;
    if (!this.nearPlayer) return;
    const active = this.customers.filter((c) => c.state !== "home").length;
    if (active >= Math.min(this.maxOut, this.customers.length)) return;
    const ready = this.customers.filter((c) => c.state === "home" && c.cool <= 0);
    if (!ready.length || this.R() > 0.9) return;
    const c = this.pick(ready);
    // which shop: a regular's shop on this side, open and with room
    const door = DOORS[c.door];
    // (nobody comes at lunch, with the shutter half down)
    const pool = this.shops.filter((s) => s.def.side === door.side && s.serviceable && s.phase === "open" && Bazaar.phaseAt(s.def, this.hour + 0.5) === "open" && this.freeSpot(s) !== null);
    if (!pool.length) return;
    // a counter with nobody at it draws people first (a street of eight shops, not one queue)
    const busy = (s: Shop) => this.customers.filter((o) => o.shop === s && o.state !== "home" && o.state !== "in").length;
    const least = Math.min(...pool.map(busy));
    const quiet = pool.filter((s) => busy(s) === least);
    const fav = quiet.filter((s) => c.regular.includes(s.id));
    const s = fav.length && this.R() < 0.75 ? this.pick(fav) : this.R() < 0.8 ? this.pick(quiet) : this.pick(pool);
    // the doorway's way out must be clear
    const dp = { x: door.side * (11 - DOOR_U), z: door.z - DOOR_LINE };
    if (this.customers.some((o) => o !== c && o.state !== "home" && o.state !== "in" && Math.hypot(o.body.x - dp.x, o.body.z - dp.z) < 1.2)) return;
    // (and of the helper boy, who goes in and out at these doors too)
    if (this.shops.some((o) => o.boyBody && o.boy.state !== "in" && Math.hypot(o.boyBody.x - dp.x, o.boyBody.z - dp.z) < 1.6)) return;
    this.spawnT = 1.2 + this.R() * 2.5;
    c.shop = s;
    c.want = this.pick(s.def.items);
    c.pay = c.kind === "kid" ? "coin" : this.R() < 0.4 ? "upi" : c.regular.includes(s.id) && s.def.khata && this.R() < 0.35 ? "khata" : this.R() < 0.75 ? "note" : "coin";
    c.got = [];
    c.log = ["out"];
    c.holding = "none";
    c.gesture = "none";
    c.spot = this.freeSpot(s);
    c.body.appear(dp.x, dp.z, outYaw(s.def));
    c.body.gesture("none");
    this.setState(c, "out");
  }

  private leave(c: Customer) {
    if (!c.shop) return;
    c.gesture = "none";
    c.body.gesture("none");
    this.walkPath(c, this.leavePath(c, c.shop));
    c.spot = null;
    this.setState(c, "leave");
  }

  private stepCustomer(c: Customer, dt: number) {
    c.t += dt;
    const s = c.shop;
    switch (c.state) {
      case "home":
        c.cool -= dt;
        return;
      case "out":
        if (c.t < 0.8 || !s) return;
        if (!s.serviceable) {
          this.setState(c, "in");
          c.body.vanish();
          return;
        }
        // (the spot taken as they came out is kept; Arjun may have stepped onto it meanwhile)
        if (!c.spot || this.arjunAt(s, c.spot)) c.spot = this.freeSpot(s, c);
        if (!c.spot) {
          this.setState(c, "in");
          c.body.vanish();
          c.cool = 10;
          return;
        }
        this.walkPath(c, this.arrivePath(c, s, c.spot));
        this.setState(c, "walk");
        return;
      case "walk":
        if (!s) return;
        if (this.walking(c, dt)) {
          c.arrivedAt = this.time;
          if (!s.queue.includes(c)) s.queue.push(c);
          this.setState(c, "queue");
          c.log.push("arrive");
          if (s.away) {
            c.body.say(this.fill(this.pick(LINES.away), { keeper: s.def.keeper }), 2.4);
            s.queue.splice(s.queue.indexOf(c), 1);
            this.wait(2.4, () => this.leave(c));
            return;
          }
          if (c.spot !== "A" || s.serving) {
            c.gesture = c.spot === "B" ? "browse" : "none";
            c.body.gesture(c.gesture);
          }
        } else if (c.t > 40) {
          this.event(c.name, "stuck:walk");
          c.t = 0;
        }
        return;
      case "queue": {
        if (!s) return;
        const pt = s.w(SPOT_U, serveV(s.def));
        c.body.face(pt.x, pt.z);
        if (c.goal && !this.walking(c, dt)) return; // stepping along the counter to a better spot
        // at the counter's A: served as soon as the keeper is free
        if (c.spot === "A" && !s.serving && !s.arjun && s.serviceable) {
          s.serving = c;
          s.interrupt();
          c.gesture = "none";
          c.body.gesture("none");
          this.setState(c, "served");
          this.deal(s, c);
          return;
        }
        // the first come of those waiting steps along to A once it is free
        const waiting = s.queue.filter((o) => o.state === "queue" && o.spot !== "A");
        if (c.spot !== "A" && waiting[0] === c && s.serviceable) {
          const holder = this.customers.some((o) => o !== c && o.shop === s && o.spot === "A" && o.state !== "home" && o.state !== "in");
          if (!holder && !s.arjun && !this.arjunAt(s, "A")) {
            const a = spotL(s.def, "A");
            c.spot = "A";
            this.walkPath(c, [s.w(a.u, a.v)]);
            return;
          }
        }
        // keeper away, or the shop shut while waiting: go home
        if (s.away || (!s.serviceable && s.phase !== "opening")) {
          if (c.t > 2) {
            const i = s.queue.indexOf(c);
            if (i >= 0) s.queue.splice(i, 1);
            this.leave(c);
          }
          return;
        }
        // waited very long (Arjun taking his time): give up
        if (c.t > 150) {
          const i = s.queue.indexOf(c);
          if (i >= 0) s.queue.splice(i, 1);
          c.log.push("gaveUp");
          this.leave(c);
          return;
        }
        // move up from Q2 to Q1 when it frees
        if (c.spot === "Q2" && !this.customers.some((o) => o !== c && o.shop === s && o.spot === "Q1" && o.state !== "home" && o.state !== "in") && !this.arjunAt(s, "Q1")) {
          const q = spotL(s.def, "Q1");
          c.spot = "Q1";
          this.walkPath(c, [s.w(q.u, q.v)]);
        }
        // browsing: a look along the shelves, pointing now and then
        if (c.spot === "B" && Math.floor(c.t / 3) !== Math.floor((c.t - dt) / 3)) {
          c.gesture = c.gesture === "browse" ? "point" : "browse";
          c.body.gesture(c.gesture);
        }
        return;
      }
      case "served":
        if (!s) return;
        if (c.t > 120) {
          this.event(c.name, "stuck:deal");
          this.release(s, c);
        }
        return;
      case "leave":
        if (this.walking(c, dt)) {
          c.body.vanish();
          c.shop = null;
          c.cool = 12 + this.R() * 20;
          this.setState(c, "in");
          c.log.push("home");
        } else if (c.t > 60) {
          this.event(c.name, "stuck:leave");
          c.t = 0;
        }
        return;
      case "in":
        c.state = "home";
        return;
    }
  }

  // ------------------------------------------------------------------ Arjun

  /** Arjun may step up to a shop's counter now: open (or at lunch, the keeper serves anyway) and not mid-deal. */
  canEngage(id: ShopKind) {
    const s = this.shop(id);
    return !!s && s.serviceable && !s.arjun && !s.serving && s.phase !== "opening" && s.phase !== "closing";
  }

  engage(id: ShopKind) {
    const s = this.shop(id);
    if (!s || !this.canEngage(id)) return false;
    s.arjun = true;
    s.serving = "arjun";
    s.interrupt();
    const mid = serveV(s.def);
    s.push(...s.walkRoute({ u: STRIP_U, v: mid }, "deal").map((a) => ({ ...a, tag: "deal" })), { kind: "greet", t: 1.2, at: { u: SPOT_U, v: mid, h: 1.5 }, tag: "deal" });
    s.event("arjun:engage");
    return true;
  }

  /**
   * Serve Arjun one item: the keeper fetches, weighs, packs and hands it over. Resolves when the parcel is in his hand
   * (`handed`), after the total is said (`total`): the game asks him how he pays in between.
   */
  /** A garland from the rod: a few drops of water from the lota flicked over it, so it reaches the mandir fresh. */
  private sprinkle(mid: number, tag: string, fn?: () => void): Act {
    return { kind: "sprinkle", t: 2.2, at: { u: LOTA.u, v: mid + LOTA.dv, h: LOTA.h }, hold: "garland", holdEnd: "garland", tag, say: this.pick(LINES.sprinkle), fn };
  }

  /** While a cutting chai is drunk at the counter: he stirs the next lot on the stove and chats, takes the empty glass
   *  back across the counter and rinses it in the tub. `ask` is the drinker holding it out, `back` when it is his. */
  private chaiBreak(mid: number, tag: string, ask?: () => void, back?: () => void, rinsed?: () => void): Act[] {
    return [
      { kind: "boil", t: 6.5, at: { u: STOVE.u, v: mid + STOVE.dv, h: STOVE.h }, hold: "scoop", holdEnd: "none", tag, say: this.pick(LINES.sipChat), fn: ask },
      { kind: "takeGlass", t: 1.5, at: { u: SPOT_U - 0.3, v: mid, h: 1.1 }, hold: "none", holdEnd: "glass", tag, fn: back },
      { kind: "rinse", t: 1.8, at: { u: TUB.u, v: mid + TUB.dv, h: TUB.h }, hold: "glass", holdEnd: "none", tag, fn: rinsed },
    ];
  }

  serveArjun(id: ShopKind, itemId: string): { total: Promise<void>; handed: Promise<void> } {
    const s = this.shop(id)!;
    const d = s.def;
    const mid = serveV(d);
    const item = s.available(itemId) ?? d.items.find((i) => i.id === itemId)!;
    const tag = "deal";
    let totalDone!: () => void;
    let handDone!: () => void;
    const total = new Promise<void>((r) => (totalDone = r));
    const handed = new Promise<void>((r) => (handDone = r));
    const p = s.placeOf(item);
    const acts: Act[] = [];
    acts.push(...s.route({ u: STRIP_U, v: mid }, p.stand).map((q) => ({ ...s.walk(q), tag })));
    if (item.loose && (item.at === "sack" || item.at === "can")) acts.push({ kind: "scoop", t: 1.8, at: p.at, hold: "scoop", tag });
    else if (item.give === "glass") acts.push({ kind: "pour", t: 2.4, at: { u: COUNTER.u0 + 0.2, v: mid + 0.3, h: COUNTER.h + 0.1 }, hold: "kettle", holdEnd: "glass", tag });
    else if (item.give === "leaf") acts.push({ kind: "leafFold", t: 3.2, at: { u: COUNTER.u0 + 0.25, v: mid, h: COUNTER.h }, hold: "leaf", tag });
    else acts.push({ kind: "reach", t: 1.4, at: p.at, holdEnd: item.loose ? "scoop" : item.give, tag });
    acts.push(...s.route(p.stand, { u: STRIP_U, v: mid }).map((q) => ({ ...s.walk(q), tag })));
    if (item.loose) {
      if (d.scale !== "none") acts.push({ kind: "weigh", t: 2.4, at: { u: COUNTER.u0 + 0.3, v: mid - 0.35, h: COUNTER.h + 0.05 }, hold: "scoop", holdEnd: "none", tag });
      acts.push({ kind: "pack", t: 2.4, at: { u: COUNTER.u0 + 0.3, v: mid, h: COUNTER.h }, hold: "none", holdEnd: item.give, tag });
    } else if (item.give === "fold") acts.push({ kind: "fold", t: 2.6, at: { u: COUNTER.u0 + 0.3, v: mid, h: COUNTER.h }, hold: "fold", holdEnd: "fold", tag });
    else if (item.give === "garland") acts.push(this.sprinkle(mid, tag));
    else if (item.give !== "glass" && item.give !== "leaf" && item.give !== "note") acts.push({ kind: "pack", t: 1.8, at: { u: COUNTER.u0 + 0.3, v: mid, h: COUNTER.h }, holdEnd: item.give, tag });
    const give: Act = { kind: "handover", t: 1.5, at: { u: SPOT_U - 0.25, v: mid, h: 1.05 }, holdEnd: "none", tag, fn: () => {
      const st = s.stock.get(item.id)!;
      st.on = Math.max(0, st.on - 1);
      s.sold++;
      s.arjunHas = item.give;
      handDone();
    } };
    const totalAct: Act = { kind: "total", t: 1.6, at: { u: COUNTER.u0 + 0.25, v: mid + 0.35, h: COUNTER.h }, tag, fn: () => totalDone() };
    if (item.give === "glass") {
      // the chai first, drunk at the stall, the glass back; then what it comes to
      acts.push(give);
      acts.push(...this.chaiBreak(mid, tag, undefined, () => (s.arjunHas = "none")));
      acts.push(totalAct);
    } else acts.push(totalAct, give);
    s.push(...acts);
    s.event(`arjun:serve:${item.id}`);
    return { total, handed };
  }

  /** Arjun pays (or doesn't): money to the galla (and change with a toffee), UPI, or the khata. */
  /** Arjun pays: the note taken from his fingers and put in the galla, the QR payment checked on the keeper's phone,
   *  or the khata written. Resolves when that is done (at once if he walks off without paying). */
  arjunPays(id: ShopKind, how: "cash" | "upi" | "khata" | "none", amt: number): Promise<void> {
    const s = this.shop(id)!;
    const mid = serveV(s.def);
    const tag = "deal";
    let done!: () => void;
    const paid = new Promise<void>((r) => (done = r));
    if (how === "cash") {
      s.push({ kind: "takeMoney", t: 1.3, at: { u: SPOT_U - 0.3, v: mid, h: 1.05 }, holdEnd: "note", tag, fn: () => {
        s.galla += amt;
        done();
      } });
      s.push({ kind: "put", t: 0.8, at: { u: COUNTER.u0 + 0.2, v: mid + 0.6, h: COUNTER.h - 0.1 }, holdEnd: "none", tag });
    } else if (how === "upi") s.push({ kind: "checkUpi", t: 2.6, at: { u: COUNTER.u0 + 0.3, v: mid + 0.6, h: COUNTER.h + 0.15 }, tag, fn: () => {
      s.upi += amt;
      done();
    } });
    else if (how === "khata") s.push({ kind: "write", t: 2.4, at: { u: COUNTER.u0 + 0.25, v: mid - 0.35, h: COUNTER.h }, hold: "pen", holdEnd: "none", tag, fn: () => {
      s.khata.set("Arjun", (s.khata.get("Arjun") ?? 0) + amt);
      done();
    } });
    else done();
    s.event(`arjun:pay:${how}`);
    return paid;
  }

  /** Arjun clears what he owes on the khata. */
  clearKhata(id: ShopKind) {
    const s = this.shop(id)!;
    const owed = s.khata.get("Arjun") ?? 0;
    s.khata.delete("Arjun");
    s.galla += owed;
    return owed;
  }

  release(s: Shop, c: Customer): void;
  release(id: ShopKind): void;
  release(a: Shop | ShopKind, c?: Customer) {
    if (typeof a !== "string") return this.releaseCustomer(a, c!);
    const s = this.shop(a);
    if (!s) return;
    s.arjun = false;
    if (s.serving === "arjun") s.serving = null;
    const mid = serveV(s.def);
    s.push({ kind: "bye", t: 1.2, at: { u: SPOT_U, v: mid, h: 1.5 }, tag: "deal" });
    s.event("arjun:release");
  }

  private releaseCustomer(s: Shop, c: Customer) {
    if (s.serving === c) s.serving = null;
    const i = s.queue.indexOf(c);
    if (i >= 0) s.queue.splice(i, 1);
    this.wait(1.2, () => this.leave(c));
  }

  // ------------------------------------------------------------------ the mission's keepers

  /** The mission takes a keeper (to the aarti): whoever waits at his counter goes, nothing more is done there. */
  keeperAway(id: ShopKind) {
    const s = this.shop(id);
    if (!s || s.away) return;
    s.away = true;
    s.chain.length = 0;
    s.held = "none";
    s.act = { kind: "idle", t: 1e9 };
    s.actT = 0;
    s.arjun = false;
    const waiting = [...s.queue];
    if (s.serving && s.serving !== "arjun" && !waiting.includes(s.serving)) waiting.push(s.serving);
    s.serving = null;
    s.queue.length = 0;
    for (const c of waiting) {
      c.body.say(this.fill(this.pick(LINES.away), { keeper: s.def.keeper }), 2.4);
      this.wait(1.0, () => this.leave(c));
    }
    s.event("away");
  }

  /** He is back from the mission, out in front of his shop: in at the flap and on with his day (or straight to
   *  closing, if it is late). */
  keeperBack(id: ShopKind) {
    const s = this.shop(id);
    if (!s || !s.away) return;
    s.away = false;
    s.present = true;
    if (s.body) {
      const l = toLocal(s.def, s.body.x, s.body.z);
      s.ku = l.u;
      s.kv = l.v;
    }
    s.chain.length = 0;
    s.act = { kind: "idle", t: 1e9 };
    s.actT = 0;
    const ph = Bazaar.phaseAt(s.def, this.hour);
    s.phase = ph === "closed" ? "open" : ph;
    s.push(...s.walkRoute({ u: STRIP_U, v: serveV(s.def) }), { kind: "turn", t: 0.5, at: { u: SPOT_U, v: serveV(s.def), h: 1.5 } });
    s.event("back");
  }

  /** Where a keeper coming back along the street steps onto his own front (world), on the lane coming south. */
  frontOf(id: ShopKind): P {
    const s = this.shop(id)!;
    return s.w(LANE_S, flapV(s.def));
  }

  // ------------------------------------------------------------------ the frame

  private lastHour = -1;

  update(dt: number, hour: number) {
    this.time += dt;
    const jump = this.lastHour >= 0 && Math.abs(((hour - this.lastHour + 36) % 24) - 12) > 0.5;
    this.hour = hour;
    if (this.lastHour < 0 || jump) for (const s of this.shops) if (!s.away) this.snap(s);
    this.lastHour = hour;
    const near = Math.abs(this.player.x) < 40 && this.player.z < -40 && this.player.z > -115;
    if (near !== this.nearPlayer) {
      this.nearPlayer = near;
      if (!near) {
        // everyone goes in (nobody shops with nobody to see); the keepers carry on
        for (const c of this.customers) {
          if (c.state === "home") continue;
          if (c.shop) {
            if (c.shop.serving === c) c.shop.serving = null;
            const i = c.shop.queue.indexOf(c);
            if (i >= 0) c.shop.queue.splice(i, 1);
            const keep = c.shop.chain.filter((a) => a.tag !== "deal");
            c.shop.chain.length = 0;
            c.shop.chain.push(...keep);
          }
          c.body.vanish();
          c.state = "home";
          c.shop = null;
          c.cool = 5;
        }
      }
    }
    if (this.waits.length) {
      for (const w of this.waits) w.t -= dt;
      const due = this.waits.filter((w) => w.t <= 0);
      this.waits = this.waits.filter((w) => w.t > 0);
      for (const w of due) w.fn();
    }
    for (const s of this.shops) {
      this.routine(s);
      s.stepKeeper(dt);
      this.stepBoy(s, dt);
      if (s.agarbatti > 0) s.agarbatti -= dt;
      // the tube light: two or three flickers before it holds
      if (s.lightWant && s.light < 1) s.light = Math.min(1, s.light + dt / 1.4);
      if (!s.lightWant) s.light = 0;
    }
    this.trySpawn(dt);
    for (const c of this.customers) this.stepCustomer(c, dt);
  }

  /** The tube's brightness now (flickering while it comes on). */
  static tube(light: number, t: number) {
    if (light >= 1) return 1;
    if (light <= 0) return 0;
    return light > 0.85 ? 1 : Math.sin(t * 37) > 0.2 && light > 0.3 ? 1 : 0.08;
  }
}

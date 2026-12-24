import { Vector3 } from "@babylonjs/core";
import { TEMPLE } from "../world/layout";

/**
 * Where things are in the garbhagriha for the puja (world metres). The sanctum is built in
 * Temple.ts (walls z 14–23, inner floor ±3.6 m wide, three steps below the mandapa); Mahadev
 * sits at z 21.3 facing the door (−z), with the Shivling in front of him at z 19.75 (ShivaMurti.ts:
 * lingam 1.55 m ahead).
 */
/** Where people stand in the mandapa (on the jagati's deck). */
export const DECK = TEMPLE.platform.h + 0.05;
/** The garbhagriha's floor, a few steps down from the mandapa. */
export const FLOOR = DECK - TEMPLE.garbha.drop;
const MURTI_Z = 23 - 0.6 - 1.1;

export const LINGA = {
  pos: new Vector3(0, FLOOR, MURTI_Z - 1.55),
  /** Top of the linga (the rounded crown). */
  top: FLOOR + 0.93,
  /** Height of the linga's widest part above the yoni. */
  waist: FLOOR + 0.62,
  r: 0.16,
  /** The yoni (pitha) top and radius. */
  yoniTop: FLOOR + 0.42,
  yoniR: 0.475,
  /** The base drum under the yoni. */
  baseR: 0.4,
  /** The jaladhari spout's tip: abhishek water runs out here, on Mahadev's left (the somasutra side), which is
   *  Arjun's right as he faces him (+x). */
  spout: new Vector3(0.64, FLOOR + 0.37, MURTI_Z - 1.55),
};

/** Mahadev's seated murti (for the radiant form behind him). */
export const MURTI = new Vector3(0, FLOOR, MURTI_Z);

/** Arjun's asana: facing the linga (+z), close enough that a lean forward brings his hands over it. The point on
 *  the floor under his seat: he sits on a low stool there (STOOL), as high as the linga's pitha needs. */
export const SEAT = new Vector3(0, FLOOR, LINGA.pos.z - 0.88);
export const SEAT_YAW = 0;

/**
 * The low wooden stools (patla) Arjun and Pandit-ji sit on, cross-legged, a red asana on each: h its height, and
 * how far it reaches behind the seat and in front of it and to either side (m). They step up onto it from behind
 * (PersonModel.stool). Arjun's front edge is 2 cm short of the linga's base; Pandit-ji's stands 6 cm off his.
 */
export const STOOL = { h: 0.15, back: 0.16, front: 0.44, half: 0.28 };

/** Pandit-ji sits on his stool at Arjun's right, beside the linga, facing across to him: the linga is on his right,
 *  the thali on Arjun's other side of him within both their reach (his old seat by the spout was a metre from Arjun's
 *  brow: he had to shift 39 cm across the floor to bless him, which a stool can't, and his knee went into Arjun's legs). */
export const PANDIT = new Vector3(0.78, FLOOR, LINGA.pos.z - 0.56);
export const PANDIT_YAW = -Math.PI / 2;

/** The samagri chowki, a low table beside Arjun's right hip between his stool and Pandit-ji's: the thali on it, the
 *  lota, the aarti and the cloth behind (its middle, on its top; w across, d along). */
export const CHOWKI = { pos: new Vector3(0.53, FLOOR + 0.12, LINGA.pos.z - 1.215), w: 0.44, d: 0.57 };
/** The puja thali on the chowki (where the plate sits). */
export const THALI = new Vector3(0.49, CHOWKI.pos.y, LINGA.pos.z - 1.1);
/** The kalash on its stand by Arjun's left knee, where his right hand reaches over it (the stand's top). */
export const KALASH = new Vector3(-0.42, FLOOR + 0.12, LINGA.pos.z - 0.58);
/** The panchamrit tray on its stand behind the thali, its five bowls in a row away from Arjun (the stand's top). */
export const TRAY = new Vector3(0.88, FLOOR + 0.1, LINGA.pos.z - 1.19);
export const TRAY_YAW = Math.PI / 2;
/** A small Ganesha on a stand to the left of the linga. */
export const GANESHA = new Vector3(-1.32, FLOOR, LINGA.pos.z + 0.45);

/** The tops a flower or a grain can come to rest on round the seats (world, axis-aligned): the stools' asanas, the
 *  chowki, the kalash's and the tray's stands. (Pandit-ji's stool is turned a quarter, so it lines up too.) */
export const TOPS: { x0: number; x1: number; z0: number; z1: number; y: number }[] = [
  { x0: SEAT.x - STOOL.half, x1: SEAT.x + STOOL.half, z0: SEAT.z - STOOL.back, z1: SEAT.z + STOOL.front, y: FLOOR + STOOL.h + 0.014 },
  { x0: PANDIT.x - STOOL.front, x1: PANDIT.x + STOOL.back, z0: PANDIT.z - STOOL.half, z1: PANDIT.z + STOOL.half, y: FLOOR + STOOL.h + 0.014 },
  { x0: CHOWKI.pos.x - CHOWKI.w / 2, x1: CHOWKI.pos.x + CHOWKI.w / 2, z0: CHOWKI.pos.z - CHOWKI.d / 2, z1: CHOWKI.pos.z + CHOWKI.d / 2, y: CHOWKI.pos.y },
  { x0: KALASH.x - 0.125, x1: KALASH.x + 0.125, z0: KALASH.z - 0.125, z1: KALASH.z + 0.125, y: KALASH.y + 0.006 },
  { x0: TRAY.x - 0.08, x1: TRAY.x + 0.08, z0: TRAY.z - 0.28, z1: TRAY.z + 0.28, y: TRAY.y },
];

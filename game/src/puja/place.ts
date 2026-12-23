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

/** Arjun's asana: facing the linga (+z), close enough that a lean forward brings his hands over it. */
export const SEAT = new Vector3(0, FLOOR, LINGA.pos.z - 0.88);
export const SEAT_YAW = 0;

/** Pandit-ji sits at the linga's right side, turned across toward the linga and Arjun (as priests sit). */
export const PANDIT = new Vector3(0.84, FLOOR, LINGA.pos.z - 0.5);
export const PANDIT_YAW = Math.atan2(-1, 0.3);

/** The puja thali on the floor beside Arjun's right knee. */
export const THALI = new Vector3(0.48, FLOOR, LINGA.pos.z - 0.9);
/** The kalash in front of his left knee. */
export const KALASH = new Vector3(-0.58, FLOOR, LINGA.pos.z - 0.72);
/** A small Ganesha on a stand to the left of the linga. */
export const GANESHA = new Vector3(-1.32, FLOOR, LINGA.pos.z + 0.45);

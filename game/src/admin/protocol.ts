import type { AdminSettings } from "./settings";
import type { Antic, Expression } from "../npc/PersonModel";
import type { FacePose } from "../npc/SkinnedBody";
import type { Sfx } from "../audio/AudioSynth";

/**
 * The admin page (admin.html) and the game run in separate tabs of the same browser and talk over
 * one BroadcastChannel (local to this browser: nothing leaves the PC).
 *  admin → game: "state" (everything the panel shows), "night", "music" (play a track / skip),
 *                "reload", "ping", "bye" (panel closed)
 *  game → admin: "hello" (a game tab started), "here" (answer to ping: night, tracks, what plays)
 */
export const CHANNEL = "aBeliever.admin";

export interface PanelState {
  s: AdminSettings;
  /** Name from POSES. */
  pose: string;
  /** Camera angle round Arjun (radians from his front), or null for the game's own camera. */
  view: number | null;
  /** Whose hands the camera looks at (name from WHO). */
  who: string;
  /** Index into FOCUS. */
  focus: number;
  zoom: number;
  /** Hand sliders moved on the panel (only these shape the held pose). */
  touched: string[];
  /** Hold this face on the character the camera looks at (null: their own face). */
  face: Partial<FacePose> | null;
}

export type AdminMsg =
  | ({ type: "state" } & PanelState)
  | { type: "night"; on: boolean }
  | { type: "music"; play?: string; skip?: boolean }
  | { type: "sfx"; sample: Sfx }
  | { type: "express"; kind: Expression }
  | { type: "reload" }
  | { type: "ping" }
  | { type: "bye" }
  | { type: "hello" }
  | { type: "here"; night: boolean; tracks: string[]; playing: string | null; mode?: string };

/** Pose to hold while tuning (undefined: leave Arjun alone and just play). */
/** Poses only the admin page makes: holding Dadi's hand, walking and running on the spot. */
export type AdminPose = "holdHand" | "walk" | "run";
/** Speeds for the on-the-spot walk and run (m/s, as the player walks and runs). */
export const GAIT: Record<string, number> = { walk: 1.6, run: 4.5 };

export const POSES: [string, Antic | AdminPose | null | undefined][] = [
  ["Play normally", undefined],
  ["Standing", null],
  ["Walking", "walk"],
  ["Running", "run"],
  ["Holding Dadi's hand", "holdHand"],
  ["Arm circles", "armCircles"],
  ["Side bend", "sideBend"],
  ["Toe touch", "toeTouch"],
  ["Stretch", "stretch"],
  ["Twist", "twist"],
  ["Knee lift", "kneeLift"],
  ["Garba", "garba"],
];

/** Characters the close-up camera can look at. Arjun is the one who holds the poses; everyone's
 *  relaxed hand follows the hand sliders. */
export const WHO = ["Arjun", "Pandit-ji", "Dadi", "Sadhu", "Poor man", "Chaiwala"];

/** The sound effects on the admin page: kind, label, what it is. */
export const SFX: [Sfx, string][] = [
  ["birds", "Birds (the koel's call every 10-25 s)"],
  ["horns", "Traffic horns"],
  ["dogs", "Street dogs barking"],
  ["radio", "Auto-rickshaw radio"],
  ["town", "Town rumble"],
  ["water", "River, sea and wind"],
];

export const VIEWS: [string, number | null][] = [
  ["Front", 0],
  ["Back", Math.PI],
  ["Left", Math.PI / 2],
  ["Right", -Math.PI / 2],
  ["Game camera", null],
];

export const FOCUS: [string, RegExp][] = [
  ["Both hands", /(^|_)hand_[lr]$/],
  ["Left hand", /(^|_)hand_l$/],
  ["Right hand", /(^|_)hand_r$/],
];

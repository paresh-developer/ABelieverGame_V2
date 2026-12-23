import type { Antic, PersonModel, Pose } from "../npc/PersonModel";

/** Every animation the model studio plays (also driven, bone by bone, by tests/bones.test.ts). */
/** One animation the studio can play: how to start it, and (looping) when to start it again. */
export interface Anim {
  id: string;
  label: string;
  group: string;
  /** Walking / running on the spot at this speed (m/s). */
  speed?: number;
  start(m: PersonModel): void;
  /** True when a one-off has ended (so "Loop" plays it again). */
  ended?(m: PersonModel): boolean;
}

const pose = (id: Pose, label: string, group: string): Anim => ({
  id, label, group,
  start: (m) => m.setPose(id),
  ended: (m) => m.pose !== id,
});
const antic = (id: Antic, label: string): Anim => ({
  id, label, group: "Warm-ups and idle antics",
  start: (m) => {
    m.antics = true;
    m.doAntic(id);
  },
  ended: (m) => m.anticKind === null,
});

export const ANIMS: Anim[] = [
  { id: "stand", label: "Standing", group: "Stand and move", start: () => undefined },
  { id: "walk", label: "Walk", group: "Stand and move", speed: 1.6, start: () => undefined },
  { id: "run", label: "Run", group: "Stand and move", speed: 4.5, start: () => undefined },
  { id: "elderWalk", label: "Slow walk", group: "Stand and move", speed: 0.9, start: () => undefined },
  pose("pranam", "Pranam", "Prayer and greeting"),
  { id: "dandavat", label: "Dandavat (lie down)", group: "Prayer and greeting", start: (m) => void m.prostrate(), ended: (m) => m.pose !== "dandavat" },
  pose("bless", "Bless (aashirvad)", "Prayer and greeting"),
  pose("aarti", "Aarti", "Prayer and greeting"),
  pose("clap", "Clap (bhajan)", "Prayer and greeting"),
  pose("wave", "Wave", "Prayer and greeting"),
  pose("call", "Call out", "Prayer and greeting"),
  pose("talk", "Talk (hands)", "Everyday"),
  pose("give", "Give", "Everyday"),
  pose("push", "Push", "Everyday"),
  pose("leap", "Leap clear of a car", "Everyday"),
  { id: "shoesOff", label: "Take shoes off", group: "Everyday", start: (m) => void m.changeShoes(true), ended: (m) => m.pose !== "shoes" },
  { id: "shoesOn", label: "Put shoes on", group: "Everyday", start: (m) => void m.changeShoes(false), ended: (m) => m.pose !== "shoes" },
  pose("bench", "Sit on a bench", "Everyday"),
  pose("fallen", "Fallen", "Everyday"),
  { id: "sit", label: "Sit cross-legged", group: "Seated", start: (m) => m.setPose("sit") },
  { id: "sitSadhu", label: "Sadhu's habits (jap, dhyana...)", group: "Seated", start: (m) => ((m.sitIdle = "sadhu"), m.setPose("sit")) },
  { id: "sitPoor", label: "Poor man's habits (begging...)", group: "Seated", start: (m) => ((m.sitIdle = "poor"), m.setPose("sit")) },
  { id: "squat", label: "Ukdu (desi squat)", group: "Seated", start: (m) => m.setPose("squat") },
  { id: "squatSmoker", label: "Old villager's habits (bidi...)", group: "Seated", start: (m) => ((m.sitIdle = "smoker"), m.setPose("squat")) },
  { id: "holdR", label: "Holding a hand (right)", group: "Holding hands", start: (m) => (m.holdHand = 1) },
  { id: "holdL", label: "Holding a hand (left)", group: "Holding hands", start: (m) => (m.holdHand = -1) },
  { id: "holdWalk", label: "Walking someone across", group: "Holding hands", speed: 1.0, start: (m) => (m.holdHand = 1) },
  antic("armCircles", "Arm circles"),
  antic("sideBend", "Side bend"),
  antic("toeTouch", "Toe touch"),
  antic("stretch", "Stretch"),
  antic("twist", "Twist"),
  antic("neckRoll", "Neck roll"),
  antic("kneeLift", "Knee lift"),
  antic("garba", "Garba"),
  antic("hum", "Humming"),
  antic("meditate", "Meditate"),
];


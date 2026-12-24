/**
 * The puja as the contact tests play it: each hand-held thing's solid shape (from PujaProps.buildHandProps, the same
 * numbers), and PujaScene's own gesture code (perform()) run without its sound, panel and effects.
 */
import { Vector3 } from "@babylonjs/core";
import type { PersonModel } from "../src/npc/PersonModel";
import { BOWLS, type HandProp, type PujaProps } from "../src/puja/PujaProps";
import { PujaRig } from "../src/puja/PujaRig";
import { PujaScene } from "../src/puja/PujaScene";
import { type PujaStep, STEPS } from "../src/puja/PujaData";
import { PANDIT, PANDIT_YAW, SEAT, SEAT_YAW, STOOL } from "../src/puja/place";
import { type Sdf, box, cyl, ellipsoid, lathe, minus, union } from "./handProbe";

export const DT = 1 / 60;

export type Hold = "fist" | "pinch" | "palm" | "both";
/** Each hand-held thing's solid shape, from PujaProps.buildHandProps (the same numbers), and how it is held. */
/** A panchamrit katori (PujaProps): the brass bowl, open above its fill (at 2.6 cm; the rim is at 3.6 cm), so a
 *  thumb over the rim and on the inside of the wall is on it, not in it. */
const KATORI = minus(lathe([[0, 0], [0.028, 0.003], [0.044, 0.02], [0.047, 0.034], [0.05, 0.036]]), lathe([[0.041, 0.027], [0.0465, 0.036], [0.0465, 0.08]]));

export const SHAPES: Record<HandProp, { hold: Hold; shape: Sdf }> = {
  lota: { hold: "fist", shape: lathe([[0, -0.105], [0.035, -0.103], [0.062, -0.07], [0.066, -0.045], [0.05, -0.012], [0.032, 0.004], [0.03, 0.016], [0.04, 0.026]]) },
  spoon: { hold: "pinch", shape: union(box(0.008, 0.004, 0.11), ellipsoid(0.026, [0, -0.004, 0.06], [1, 0.4, 1.2])) },
  flower: { hold: "pinch", shape: ellipsoid(0.062, [0, 0.004, 0], [1, 0.3, 1]) },
  flowers: { hold: "both", shape: ellipsoid(0.15, [0, 0.012, 0], [1, 0.3, 1]) },
  bilva: { hold: "pinch", shape: union(...[-1, 0, 1].map((i) => ellipsoid(0.06, [Math.sin(i * 0.75) * 0.03, 0, Math.cos(i * 0.75) * 0.03], [0.5, 0.08, 1]))) },
  akshat: { hold: "pinch", shape: ellipsoid(0.016, [0, 0, 0], [1, 0.6, 1]) },
  dhoop: { hold: "fist", shape: cyl(0.22, 0.02, 0.02, [0, 0.08, 0]) },
  diya: {
    hold: "fist",
    shape: union(cyl(0.09, 0.022, 0.03), cyl(0.012, 0.075, 0.08, [0, -0.05, 0]), cyl(0.012, 0.054, 0.054, [0, 0.02, 0]),
      lathe([[0, 0], [0.025, 0.004], [0.058, 0.022], [0.062, 0.034]], [0, 0.045, 0])),
  },
  aarti: { hold: "fist", shape: union(box(0.016, 0.01, 0.12, [0, 0, -0.02]), cyl(0.01, 0.13, 0.12, [0, 0.005, 0.1])) },
  ghanta: {
    hold: "fist",
    shape: union(cyl(0.08, 0.016, 0.02), ellipsoid(0.03, [0, 0.05, 0], [1, 1.3, 1]), lathe([[0, 0], [0.012, 0], [0.03, -0.02], [0.042, -0.06], [0.048, -0.075], [0, -0.075]], [0, -0.035, 0])),
  },
  shankh: { hold: "both", shape: union(ellipsoid(0.16, [0, 0, 0], [0.55, 0.55, 1]), ellipsoid(0.05, [0, 0, 0.07], [0.7, 1, 0.3])) },
  cloth: { hold: "palm", shape: box(0.09, 0.013, 0.06) },
  janeu: { hold: "palm", shape: cyl(0.008, 0.054, 0.054) },
  naivedya: { hold: "both", shape: union(cyl(0.01, 0.17, 0.16), ellipsoid(0.08, [0.02, 0.02, 0], [1, 0.45, 1])) },
  paan: { hold: "palm", shape: union(box(0.07, 0.006, 0.09), ellipsoid(0.02, [0, 0.01, 0], [1, 0.8, 1])) },
  chandan: { hold: "palm", shape: ellipsoid(0.02, [0, 0, 0], [1.6, 0.4, 1]) },
  prasad: { hold: "pinch", shape: union(box(0.045, 0.004, 0.06), ellipsoid(0.034, [0, 0.008, 0], [1, 0.5, 1])) },
  ...(Object.fromEntries(BOWLS.map((b) => [b, { hold: "pinch", shape: KATORI }])) as Record<(typeof BOWLS)[number], { hold: Hold; shape: Sdf }>),
};

/** A do-nothing stand-in for the sound, the effects and the panel: any property, any call. */
export function noop(): any {
  const f: any = new Proxy(function () {}, { get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : f), apply: () => f, set: () => true });
  return f;
}


export interface Held {
  id: HandProp;
  side: 0 | 1;
  who: PersonModel;
  k: number;
}

/** Arjun and Pandit-ji seated as PujaScene.start seats them, and PujaScene's own gesture code (perform()) without its
 *  UI, sound and effects: `frame(s, u, dt)` plays one frame of step `s` at progress `u`. */
export function pujaStage(arjun: PersonModel, pandit: PersonModel, props: PujaProps) {
  const place = (m: PersonModel, p: Vector3, yaw: number) => {
    m.root.position.copyFrom(p.add(new Vector3(0, 0.03, 0)));
    m.root.rotation.y = yaw;
  };
  place(arjun, SEAT, SEAT_YAW);
  place(pandit, PANDIT, PANDIT_YAW);
  for (const m of [arjun, pandit]) {
    m.antics = false;
    // on their stools
    m.stool = { h: STOOL.h, back: STOOL.back };
    // already seated on their asanas (PujaScene walks them in and sits them down onto them before the puja begins; a
    // sit-down from standing here would put each seat behind the feet, 30 cm back)
    m.setPose("sit", true);
    for (let i = 0; i < 120; i++) m.update(DT, 0);
  }
  // PujaScene without its UI, sound and effects: the gesture code only
  const ps = Object.create(PujaScene.prototype) as any;
  const player = { model: arjun, yaw: SEAT_YAW, syncModel: () => (arjun.root.rotation.y = player.yaw) };
  Object.assign(ps, {
    d: { audio: noop(), voice: noop(), player, priest: () => ({ model: pandit, place: (p: Vector3, y: number) => place(pandit, p.subtract(new Vector3(0, 0.03, 0)), y) }) },
    built: { kit: props.kit, props, fx: noop(), pa: noop() },
    ui: { lat: { text: "" }, prompt: { text: "" } },
    arjun: new PujaRig(arjun), pandit: new PujaRig(pandit),
    custom: null, phase: "do", holdK: 1, fired: new Set<string>(), idx: 0, t: 0, lastSeg: -1, saidSeg: -1, lineOn: false, mode: "guided",
    speaking: false, dress: { cloth: false, janeu: false }, bellT: 0, drumT: 0, ghT: 0, glow: 0, layered: false,
  });
  return {
    ps,
    /** begin step number `idx` */
    enter(idx: number) {
      ps.idx = idx;
      ps.lastSeg = -1;
    },
    frame(s: PujaStep, u: number, dt = DT) {
      ps.t += dt;
      ps.arjun.begin();
      ps.pandit.begin();
      ps.perform(s, u, dt);
      ps.arjun.commit();
      ps.pandit.commit();
      arjun.update(dt, 0);
      pandit.update(dt, 0);
      props.update(dt);
    },
  };
}

/** Seat Arjun and Pandit-ji as PujaScene.start does, and play the given steps; `frame` is called after every frame
 *  with the step, its progress and what is held (gliding into the hand or settled). */
export function playPuja(arjun: PersonModel, pandit: PersonModel, props: PujaProps, frame: (s: PujaStep, u: number, i: number, held: Held[]) => void, only?: string[]) {
  const stage = pujaStage(arjun, pandit, props);
  const held = (props as any).held as Held[];
  STEPS.forEach((s, idx) => {
    if (only && !only.includes(s.id)) return;
    stage.enter(idx);
    const frames = Math.round(s.dur / DT);
    for (let i = 0; i <= frames; i++) {
      const u = i / frames;
      stage.frame(s, u, DT);
      frame(s, u, i, held);
    }
    props.putAll();
    for (let i = 0; i < 30; i++) props.update(DT);
  });
}

import { Vector3 } from "@babylonjs/core";
import type { Npc } from "../npc/Npc";
import { seatDropOf } from "../vehicle/Ride";
import { BENCH_BACK, BENCH_TOP } from "../world/layout";

/** Dadi's bench on the bazaar's footpath by the chai stall, where she rests after the crossing (District.bench, built on
 *  y = 0 and turned -90°: its backrest to the west, facing the street); out by the kerb, clear of the bazaar's walking
 *  lanes (bazaar.ts: u 3.4 .. 4.75 from the shop fronts at x -11). y: the footpath it stands on. */
export const DADI_BENCH = new Vector3(-5.75, 0.1, -58.6);

/**
 * Where she sits: 6 cm back from the bench's middle (toward the backrest), her feet on the footpath, facing the street;
 * and the spot in front of the bench she walks up to before turning round and sitting down.
 * (She used to sit 5 cm forward of the middle, her root on y = 0: measured on her body (tests/benchSit.test.ts), her
 * bottom was off the back of the seat, perched on its front, her back 14 cm off the backrest and her feet 7 cm down
 * into the footpath; and from where she walked to she was put on the seat in one frame, 70 cm.)
 */
export const DADI_SEAT = {
  pos: new Vector3(DADI_BENCH.x - 0.06, DADI_BENCH.y, DADI_BENCH.z),
  yaw: Math.PI / 2,
  approach: new Vector3(DADI_BENCH.x + 0.45, DADI_BENCH.y, DADI_BENCH.z),
};

/** The seat for a body on a town bench (PersonModel.seat): hips at its own height over the floor, sat full back. */
export function benchSeat(model: Npc["model"], benchY: number, floorY: number) {
  return { h: benchY + BENCH_TOP - floorY + seatDropOf(model), full: true };
}

/** Sitting on the bench, at once (a restored game, or the scene already past it). */
export function dadiSeated(npc: Npc) {
  npc.target = null;
  npc.place(DADI_SEAT.pos, DADI_SEAT.yaw);
  npc.model.seat = benchSeat(npc.model, 0, DADI_BENCH.y);
  npc.model.setPose("bench");
}

/** Walk up to the bench, turn round and sit down on it (her bottom eased back onto the seat as she lowers). */
export function dadiSitDown(npc: Npc, done: (() => void) | null) {
  const sit = () => {
    npc.model.seat = benchSeat(npc.model, 0, DADI_BENCH.y);
    npc.model.setPose("bench");
    npc.slideTo(DADI_SEAT.pos, 0.9, () => {
      npc.yaw = DADI_SEAT.yaw;
      done?.();
    });
  };
  const turn = () => npc.turn(DADI_SEAT.yaw, sit);
  const p = npc.position;
  if (Math.hypot(p.x - DADI_SEAT.approach.x, p.z - DADI_SEAT.approach.z) > 0.3) npc.walkTo(DADI_SEAT.approach, turn);
  else turn();
}

/** The backrest's face (world x) of Dadi's bench, for the tests. */
export const DADI_BACKREST_X = DADI_BENCH.x - BENCH_BACK;

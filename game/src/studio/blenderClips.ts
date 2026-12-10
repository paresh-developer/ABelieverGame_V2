import type { Studio } from "./Studio";

/**
 * Hand the studio's animations to Blender. Each recording is saved by the dev server (only
 * `npm run dev` has the endpoint, see vite.config.ts) to BelieverGame/blend/anims/recorded/<clip>.json;
 * scripts/assets/16_anims_to_blend.py turns it into blend/anims/<clip>.blend, keyed on the
 * character's own rig, ready to adjust.
 */

/** Which body each animation is recorded on (the rest: Arjun). */
export const CLIP_MODEL: Record<string, string> = {
  bless: "priest",
  aarti: "priest",
  elderWalk: "dadi",
  sitSadhu: "sadhu",
};

/** Held poses: in, held this long (s, as the game holds them), back to standing. */
const HOLD: Record<string, number> = { pranam: 1.8, give: 1.4, bless: 2.5, wave: 2.5, call: 2, push: 2 };
/** Poses that keep going until something else happens: recorded as one cycle. */
const LOOPS = new Set(["aarti", "clap", "talk", "bench", "fallen", "sit", "sitSadhu", "sitPoor", "holdR", "holdL", "holdWalk"]);

/** The Blender name: snake_case, loops end in _loop. */
export function clipName(id: string, loop: boolean) {
  const snake = id.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
  return loop ? `${snake}_loop` : snake;
}

/** Record the animation on the model loaded now and save it. Returns a line saying what was saved. */
export async function saveForBlender(studio: Studio, id: string): Promise<string> {
  const r = studio.recordClip(id, { hold: HOLD[id], loop: LOOPS.has(id) });
  const name = clipName(id, r.loop);
  const res = await fetch(`/__studio/save-clip?name=${name}`, { method: "POST", body: JSON.stringify({ ...r, clip: name }) });
  if (!res.ok) throw new Error(`save failed (${res.status}): run the game with npm run dev`);
  return `${name}: ${r.frames.length} frames, ${r.note}`;
}

/** Every animation, each on its own body (loads models as it goes). */
export async function saveAllForBlender(studio: Studio, log: (line: string) => void) {
  const { ANIMS } = await import("./Studio");
  for (const a of ANIMS) {
    const model = CLIP_MODEL[a.id] ?? "arjun";
    if (studio.def?.id !== model || !studio.model?.skin) {
      studio.load(model);
      for (let i = 0; i < 200 && !studio.model?.skin; i++) await new Promise((r) => setTimeout(r, 50));
    }
    try {
      log(await saveForBlender(studio, a.id));
    } catch (e) {
      log(`${a.id}: ${(e as Error).message}`);
    }
  }
}

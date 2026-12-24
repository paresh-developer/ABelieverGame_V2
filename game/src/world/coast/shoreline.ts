/**
 * Ratnapur Chowpatty's numbers, with no Babylon in them, so the boats' simulation (and its headless tests) and the
 * sea's shader read the same shore, the same sea bed and the same swell:
 * - the waterline wanders along a long gentle bay (shoreX);
 * - the sand rises to a low berm at the top of the beach and shelves off under the sea (sandY);
 * - long swells roll in from the open sea and grow as they feel the bottom (seaHeight; SEA_SWELL_GLSL is the same
 *   formula for the sea's vertex shader, so a boat bobs on the wave you see under it);
 * - the jetty (a stone ghat at the top of the beach, then a timber pier on piles out into the sea with a T head
 *   where the launch ties up) and the rocks of the groyne at the south end of the beach, where the waves burst.
 */

/** Where the town's ground stops and the sand begins (the east edge). */
export const BEACH_X0 = 100;
/** Mean sea level. */
export const SEA_Y = -0.28;

/** The waterline wanders: the shore is a long gentle bay, not a ruler line. */
export function shoreX(z: number) {
  return 124 + 5 * Math.sin(z * 0.021 + 0.7) + 2.5 * Math.sin(z * 0.057 + 2.1);
}

/** Height of the sand (and sea bed) at x,z: flat at the town, a gentle beach, then shelving off. */
export function sandY(x: number, z: number) {
  const s = shoreX(z);
  if (x <= BEACH_X0) return 0;
  if (x < s) {
    const u = (x - BEACH_X0) / (s - BEACH_X0);
    // a low berm at the top of the beach, then the long gentle slope down to the water
    return 0.02 + 0.22 * Math.exp(-Math.pow((u - 0.18) / 0.12, 2)) - (0.02 - SEA_Y) * u;
  }
  const d = x - s;
  return Math.max(-14, SEA_Y - 0.05 * d - 0.0004 * d * d);
}

/** Depth of still water over the bed at x,z (negative on the dry sand). */
export function depthAt(x: number, z: number) {
  return SEA_Y - sandY(x, z);
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Breaking-wave period (s): the run-up, the breakers' lines, the spray and the surf's sound share it. */
export const WAVE_PERIOD = 6.5;

/**
 * The swell's height above SEA_Y at x,z at time t (the sea's own clock, Landscape.time), with the breeze's gust 0..1.
 * Three trains: the long ground swell, the main swell rolling in to the beach, and a shorter cross sea; each crest is
 * a little peaked (a trochoid's sharp top and flat trough), growing over the shelf and gone at the waterline.
 */
export function seaHeight(x: number, z: number, t: number, gust = 0.4) {
  const d = x - shoreX(z);
  const grow = smoothstep(-2, 25, d) * (1 - smoothstep(120, 400, d) * 0.6);
  const peak = (s: number) => Math.pow(0.5 + 0.5 * s, 1.6) * 2 - 0.85;
  const s1 = peak(Math.sin(d * 0.21 + t * 1.15 + z * 0.012));
  const s2 = Math.sin(d * 0.37 - z * 0.05 + t * 1.7);
  const s3 = Math.sin(d * 0.083 + z * 0.021 + t * 0.62);
  const swell = (s1 * 0.15 + s2 * 0.05 + s3 * 0.1) * grow * (0.75 + gust * 0.5);
  // the run-up: water surges up the wet sand and drains back, once per breaking wave
  const surge = Math.sin((t * Math.PI * 2) / WAVE_PERIOD);
  const run = (0.07 + 0.06 * surge) * (1 - smoothstep(0, 30, d));
  return swell + run;
}

/** The same swell for the sea's vertex shader (GLSL; needs shoreX and `float time, gust`). */
export const SEA_SWELL_GLSL = `
float swellAt(vec2 p) {
  float d = p.x - shoreX(p.y);
  float grow = smoothstep(-2.0, 25.0, d) * (1.0 - smoothstep(120.0, 400.0, d) * 0.6);
  float s1 = pow(0.5 + 0.5 * sin(d * 0.21 + time * 1.15 + p.y * 0.012), 1.6) * 2.0 - 0.85;
  float s2 = sin(d * 0.37 - p.y * 0.05 + time * 1.7);
  float s3 = sin(d * 0.083 + p.y * 0.021 + time * 0.62);
  float swell = (s1 * 0.15 + s2 * 0.05 + s3 * 0.1) * grow * (0.75 + gust * 0.5);
  float surge = sin(time * 6.2831853 / ${WAVE_PERIOD.toFixed(1)});
  float run = (0.07 + 0.06 * surge) * (1.0 - smoothstep(0.0, 30.0, d));
  return swell + run;
}`;

/** shoreX for GLSL. */
export const SHORE_GLSL = `float shoreX(float z) { return 124.0 + 5.0 * sin(z * 0.021 + 0.7) + 2.5 * sin(z * 0.057 + 2.1); }`;

// ------------------------------------------------------------------ the jetty

/**
 * The jetty, along +x at z = JETTY.z: stone ghat steps up from the sand (x0..x1), the timber deck on piles out to the
 * head (x1..x2), and the T head (x2 - headL .. x2, headW wide) where the launch ties up on its north side.
 */
export const JETTY = {
  z: 34,
  /** foot of the ghat steps, on the sand */
  x0: 107.5,
  /** top of the steps: the deck starts */
  x1: 112.5,
  /** the end of the head */
  x2: 160,
  /** deck width (the walk) and the head's width and length */
  w: 3.2,
  headW: 9,
  headL: 8,
  /** deck height: high enough to walk under on the beach */
  deckY: 2.2,
  steps: 11,
};

/** The jetty's footprint as rectangles (walk + head), for keeping boats off it. */
export const JETTY_RECTS: { x0: number; x1: number; z0: number; z1: number }[] = [
  { x0: JETTY.x0, x1: JETTY.x2 - JETTY.headL, z0: JETTY.z - JETTY.w / 2, z1: JETTY.z + JETTY.w / 2 },
  { x0: JETTY.x2 - JETTY.headL, x1: JETTY.x2, z0: JETTY.z - JETTY.headW / 2, z1: JETTY.z + JETTY.headW / 2 },
];

/** Where the launch lies alongside: off the head's north face, bow towards the beach (it comes in from the sea along
 *  the face, and turns away again on leaving). */
export const FERRY_BERTH = { x: JETTY.x2 - JETTY.headL / 2 + 1, z: JETTY.z + JETTY.headW / 2 + 2.6, yaw: -Math.PI / 2 };

// ------------------------------------------------------------------ the groyne

/** The rocks of the groyne at the south end of the beach (x, z, radius): the waves burst on them in spray. */
export const ROCKS: [number, number, number][] = (() => {
  const out: [number, number, number][] = [];
  const z0 = -78;
  // a ragged line out from the top of the beach into the surf, the big ones at the sea end
  for (let i = 0; i < 11; i++) {
    const x = 118 + i * 2.1;
    const r = 0.9 + i * 0.12 + ((i * 37) % 5) * 0.12;
    out.push([x, z0 + Math.sin(i * 1.7) * 1.1, r]);
  }
  out.push([128.5, -75.6, 1.0], [133.4, -80.8, 1.3], [136.8, -75.9, 1.2], [140.2, -79.6, 1.5]);
  return out;
})();

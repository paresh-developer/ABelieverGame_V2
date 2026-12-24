/**
 * The Arabian Sea off Ratnapur, drawn in code (Landscape's sea mesh):
 * - the vertex shader raises the long swells (shoreline.ts's seaHeight, the same the boats ride) and takes the wave
 *   faces' slope for the light;
 * - the fragment shader: wind chop on top; clear turquoise over the sand deepening to the dark open sea, lit by the
 *   hour (the sky's fill and the sun, so it is milky blue at noon, rose and gold at dawn and sunset, inky at night);
 *   the sky and the sun's (or the moon's) glitter path reflected; the town's lamps glinting on it after dark;
 *   breakers rolling in lines of foam, the churned wash behind them, the lacy edge of the run-up; whitecaps when it
 *   gusts; foam bursting round the groyne's rocks and washing round the jetty's piles; and the boats' wakes (a white
 *   bow wave, the churned trail astern, the V of the wake's arms spreading behind).
 * NB (boats), NR (rocks), NL (lamps) and OCT (chop octaves) are #defines: phones get fewer of each.
 */
import { JETTY_RECTS, SEA_SWELL_GLSL, SHORE_GLSL, WAVE_PERIOD } from "./shoreline";

export const SEA_VERT = `
precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 viewProjection;
uniform float time;
uniform float gust;
varying vec3 vWorld;
varying vec3 vSwellN;
varying float vD;
varying float vCrest;
${SHORE_GLSL}
${SEA_SWELL_GLSL}
void main() {
  vec4 w = world * vec4(position, 1.0);
  float h = swellAt(w.xz);
  // the wave faces' slope, for the light (a short step: the swells are long)
  float e = 0.6;
  float hx = swellAt(w.xz + vec2(e, 0.0));
  float hz = swellAt(w.xz + vec2(0.0, e));
  vSwellN = normalize(vec3(-(hx - h) / e, 1.0, -(hz - h) / e));
  w.y += h;
  vWorld = w.xyz;
  vD = w.x - shoreX(w.z);
  vCrest = clamp(h * 4.0, -1.0, 1.0) * smoothstep(-2.0, 25.0, vD);
  gl_Position = viewProjection * w;
}`;

const jettyGlsl = JETTY_RECTS.map(
  (r) => `d = min(d, length(max(vec2(abs(p.x - ${((r.x0 + r.x1) / 2).toFixed(2)}) - ${((r.x1 - r.x0) / 2).toFixed(2)}, abs(p.y - ${((r.z0 + r.z1) / 2).toFixed(2)}) - ${((r.z1 - r.z0) / 2).toFixed(2)}), 0.0)));`,
).join("\n  ");

export const SEA_FRAG = `
precision highp float;
varying vec3 vWorld;
varying vec3 vSwellN;
varying float vD;
varying float vCrest;
uniform float time;
uniform float gust;
uniform vec3 cameraPos;
uniform vec3 sunDir;
uniform vec3 sunColor;
uniform float sunI;
uniform vec3 ambient;
uniform vec3 skyTop;
uniform vec3 skyHorizon;
uniform vec3 fogColor;
uniform float fogDensity;
uniform vec4 boatA[NB];
uniform vec4 boatB[NB];
uniform vec4 rocks[NR];
uniform vec4 lamps[NL];
${SHORE_GLSL}
float sandY(float x, float z) {
  float s = shoreX(z);
  if (x < s) {
    float u = (x - 100.0) / (s - 100.0);
    return 0.02 + 0.22 * exp(-pow((u - 0.18) / 0.12, 2.0)) - (0.02 + 0.28) * u;
  }
  float d = x - s;
  return max(-14.0, -0.28 - 0.05 * d - 0.0004 * d * d);
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < OCT; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}
// wind-driven chop: two layers moving with the breeze and across it
float chop(vec2 p) {
  vec2 wdir = vec2(-0.96, 0.28);
  float a = fbm(p * 0.45 + wdir * time * 0.55);
  float b = fbm(p * 1.1 - vec2(wdir.y, -wdir.x) * time * 0.4 + 7.3);
  return a * 0.65 + b * 0.35;
}
float jettyDist(vec2 p) {
  float d = 1e5;
  ${jettyGlsl}
  return d;
}

void main() {
  vec2 p = vWorld.xz;
  float dist = length(cameraPos - vWorld);
  float bed = sandY(vWorld.x, vWorld.z);
  float depth = vWorld.y - bed;
  if (depth < 0.0) discard;

  // detail fades with distance so the far sea doesn't shimmer
  float detail = (0.55 + gust * 0.6) / (1.0 + dist * 0.012);
  float e = 0.08 + dist * 0.004;
  float h = chop(p);
  float hx = chop(p + vec2(e, 0.0));
  float hz = chop(p + vec2(0.0, e));
  vec3 N = normalize(vec3(-(hx - h) / e * detail, 0.0, -(hz - h) / e * detail) + vSwellN);

  vec3 V = normalize(cameraPos - vWorld);
  float ndv = max(dot(N, V), 0.0);
  float fres = clamp(0.02 + 0.98 * pow(1.0 - ndv, 5.0), 0.0, 1.0);
  vec3 R = reflect(-V, N);
  R.y = abs(R.y);
  // the sky in the reflection: the horizon's glow low down, the zenith above, warm round the sun
  vec3 sky = mix(skyHorizon, skyTop, clamp(R.y * 1.6, 0.0, 1.0));
  float rs = max(dot(R, sunDir), 0.0);
  sky += sunColor * pow(rs, 6.0) * 0.25 * (1.0 - clamp(sunDir.y * 2.0, 0.0, 1.0));

  // the water itself, lit by the hour: turquoise over sand, deepening to blue-green and the dark open sea
  vec3 light = clamp(ambient * 0.95 + sunColor * sunI * 0.3, 0.0, 1.15);
  vec3 shallow = vec3(0.36, 0.58, 0.52);
  vec3 mid = vec3(0.10, 0.34, 0.38);
  vec3 deep = vec3(0.02, 0.12, 0.21);
  vec3 col = mix(shallow, mid, smoothstep(0.2, 2.5, depth));
  col = mix(col, deep, smoothstep(2.5, 10.0, depth));
  // light through the wave faces as they steepen
  col += vec3(0.05, 0.16, 0.14) * smoothstep(0.3, 1.0, vCrest) * smoothstep(60.0, 5.0, vD);
  // sand ripples and sunlight caustics seen through the shallows
  float c = noise(p * 1.8 + vec2(time * 0.3, -time * 0.2));
  col += pow(1.0 - abs(c * 2.0 - 1.0), 6.0) * 0.18 * (1.0 - smoothstep(0.1, 1.2, depth)) * sunI;
  col *= light;

  col = mix(col, sky, fres * 0.92);
  // the sun's (by night the moon's) glitter path: the hot core, the broad sheen, and sparkles on the chop
  float spark = step(0.86 - gust * 0.06, noise(p * 6.0 + vec2(time * 1.7, time * 1.1))) * (1.0 - smoothstep(20.0, 250.0, dist));
  col += sunColor * (pow(rs, 300.0) * 3.0 + pow(rs, 30.0) * 0.14 + pow(rs, 10.0) * spark * 1.2) * max(sunI, 0.25);

  // the lamps along the jetty and the boats' lanterns, glinting on the water after dark
  for (int i = 0; i < NL; i++) {
    vec4 L = lamps[i];
    if (L.w <= 0.0) continue;
    vec3 toL = normalize(L.xyz - vWorld);
    float g = max(dot(R, toL), 0.0);
    col += vec3(1.0, 0.75, 0.42) * L.w * (pow(g, 90.0) * 1.6 + pow(g, 14.0) * 0.12) * (1.0 - smoothstep(30.0, 140.0, length(L.xz - p)));
  }

  // breaking waves: lines of white water rolling in towards the beach
  float lace = noise(p * vec2(0.9, 0.35) + vec2(0.0, time * 0.3));
  // sets of breakers, not ruled lines: the spacing and timing wander along the shore
  float lines = fract(vD / 9.0 + time / ${WAVE_PERIOD.toFixed(1)} + noise(vec2(vWorld.z * 0.035, 3.0)) * 0.45);
  float breaker = smoothstep(0.80, 0.93, lines) * (1.0 - smoothstep(0.93, 1.0, lines));
  breaker *= smoothstep(30.0, 10.0, vD) * smoothstep(-1.0, 3.0, vD) * (0.35 + 0.65 * lace);
  // the churned water behind each breaker
  float wash = smoothstep(0.55, 0.93, lines) * smoothstep(22.0, 2.0, vD) * smoothstep(0.5, 0.8, lace) * 0.5;
  // the frothy edge of the run-up on the sand, bubbly
  float edge = (1.0 - smoothstep(0.0, 0.07, depth)) * (0.55 + 0.45 * noise(p * 3.0 + time));
  edge *= 0.6 + 0.4 * step(0.35, noise(p * 9.0 - time * 0.5));
  // scattered whitecaps further out when it gusts
  float caps = smoothstep(0.78, 0.9, h + gust * 0.08) * smoothstep(20.0, 60.0, vD) * gust * 0.6;
  float foam = breaker + wash + edge + caps;

  // the groyne: the swells burst white on the rocks and drain off them
  float burst = pow(max(0.0, sin(time * 6.2831853 / ${WAVE_PERIOD.toFixed(1)} + 1.2)), 3.0);
  for (int i = 0; i < NR; i++) {
    vec4 r = rocks[i];
    float d = length(p - r.xy) - r.z;
    float ring = 1.0 - smoothstep(0.0, 0.9 + burst * 1.6, d);
    foam += ring * (0.45 + 0.55 * burst) * (0.5 + 0.5 * noise(p * 2.5 + time * 0.8));
  }
  // round the jetty's piles and the head
  float jd = jettyDist(p);
  foam += (1.0 - smoothstep(0.0, 0.7, jd)) * (0.35 + 0.4 * noise(p * 3.0 + time)) * smoothstep(-1.0, 4.0, vD);

  // the boats' wakes
  for (int i = 0; i < NB; i++) {
    vec4 a = boatA[i];
    vec4 b = boatB[i];
    float k = b.x;
    if (k <= 0.0) continue;
    vec2 rel = p - a.xy;
    float u = dot(rel, a.zw);
    float v = dot(rel, vec2(a.w, -a.z));
    float hl = b.y, hb = b.z;
    // the bow wave and the white water along the hull
    float hullD = length(vec2(max(abs(u) - hl + hb, 0.0), v)) - hb;
    foam += (1.0 - smoothstep(0.0, 0.3 + k * 0.6, hullD)) * k * (0.3 + 0.7 * smoothstep(-hl, hl, u)) * (0.5 + 0.5 * lace);
    float s = -(u + hl * 0.85); // distance astern
    if (s > 0.0) {
      float fade = exp(-s * 0.05);
      float streak = noise(vec2(v * 2.2, s * 0.35 - time * 0.6));
      // the churned trail from the propeller (or the oars' puddles): streaky, widening and fading astern
      float trail = (1.0 - smoothstep(hb * 0.35, hb * 0.9 + s * 0.04, abs(v))) * exp(-s * 0.07);
      trail *= 0.35 + 0.65 * smoothstep(0.3, 0.7, streak);
      // the V of the arms (the Kelvin wake's 19.5 degrees), ridged and broken
      float arm = abs(abs(v) - (hb + s * 0.36));
      float arms = (1.0 - smoothstep(0.0, 0.22 + s * 0.018, arm)) * fade * (0.5 + 0.5 * sin(s * 1.3 - time * 2.5));
      arms *= 0.4 + 0.6 * smoothstep(0.25, 0.65, streak);
      foam += k * (trail * 0.9 + arms * 0.5);
      // the wake's ridges also catch the light
      col += sky * arms * k * 0.08;
    }
  }
  foam = clamp(foam, 0.0, 1.0);
  vec3 foamCol = vec3(0.93, 0.96, 0.95) * clamp(ambient * 1.05 + sunColor * sunI * 0.35, 0.0, 1.2);
  col = mix(col, foamCol, foam * 0.85);

  float alpha = clamp(smoothstep(0.0, 0.05, depth) * (0.45 + depth * 0.4) + fres * 0.4 + foam * 0.6, 0.0, 0.97);
  float fog = exp(-pow(fogDensity * 0.5 * dist, 2.0));
  col = mix(fogColor, col, clamp(fog, 0.0, 1.0));
  gl_FragColor = vec4(col, alpha);
}`;

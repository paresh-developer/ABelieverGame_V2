/**
 * The beach's sand, wet where the sea reaches (a plugin on the sand's StandardMaterial, so it keeps the game's
 * lights, shadows and fog):
 * - a dark band of wet sand where the waves run up, its top edge rising and falling with the run-up;
 * - a glassy film on the sand the water has just left, mirroring the sky, drying as the next wave comes;
 * - a lace of bubbles left behind along the edge of that film;
 * - the tide line high up the beach: a ragged strip of darker, damp sand where the last high water left its wrack;
 * - a little of the sky's light on the dry sand (with the sun low it went near black: the sky still lights it).
 */
import { type Material, MaterialPluginBase, type UniformBuffer } from "@babylonjs/core";
import { SEA_Y, SHORE_GLSL, WAVE_PERIOD } from "./shoreline";

export class WetSandPlugin extends MaterialPluginBase {
  time = 0;
  sky = [0.6, 0.7, 0.9];
  lift = [0, 0, 0];

  constructor(material: Material) {
    super(material, "WetSand", 200, { WETSAND: false });
    this._enable(true);
  }

  prepareDefines(defines: Record<string, unknown>) {
    defines["WETSAND"] = true;
  }

  getClassName() {
    return "WetSandPlugin";
  }

  getUniforms() {
    return {
      ubo: [
        { name: "wsTime", size: 1, type: "float" },
        { name: "wsSky", size: 3, type: "vec3" },
        { name: "wsLift", size: 3, type: "vec3" },
      ],
      fragment: `#ifdef WETSAND
uniform float wsTime;
uniform vec3 wsSky;
uniform vec3 wsLift;
#endif`,
    };
  }

  bindForSubMesh(ubo: UniformBuffer) {
    ubo.updateFloat("wsTime", this.time);
    ubo.updateFloat3("wsSky", this.sky[0], this.sky[1], this.sky[2]);
    ubo.updateFloat3("wsLift", this.lift[0], this.lift[1], this.lift[2]);
  }

  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    const sea = SEA_Y.toFixed(3);
    const per = WAVE_PERIOD.toFixed(1);
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `#ifdef WETSAND
${SHORE_GLSL}
float wsHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wsNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(wsHash(i), wsHash(i + vec2(1.0, 0.0)), u.x), mix(wsHash(i + vec2(0.0, 1.0)), wsHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
#endif`,
      CUSTOM_FRAGMENT_BEFORE_FOG: `#ifdef WETSAND
{
  vec2 wp = vPositionW.xz;
  float wy = vPositionW.y;
  float dd = wp.x - shoreX(wp.y);
  float ph = wsTime * 6.2831853 / ${per};
  // the run-up now (the sea's edge) and the film's edge, a beat behind it as the water drains
  float run = ${sea} + 0.07 + 0.06 * sin(ph);
  float film = ${sea} + 0.07 + 0.06 * sin(ph - 0.9) + 0.012;
  float ragged = (wsNoise(wp * vec2(0.18, 0.09)) - 0.5) * 0.02 + (wsNoise(wp * 0.9) - 0.5) * 0.004;
  // always-wet sand below the highest reach of the waves, damp a little above it
  float wet = smoothstep(${sea} + 0.17 + ragged, ${sea} + 0.11 + ragged, wy);
  float damp = smoothstep(${sea} + 0.26, ${sea} + 0.15, wy) * 0.35;
  // the tide line: a ragged dark strip well up the beach
  float tl = abs(dd + 11.5 + 1.8 * (wsNoise(vec2(wp.y * 0.08, 1.0)) - 0.5));
  float tide = (1.0 - smoothstep(0.15, 0.9, tl)) * (0.5 + 0.5 * wsNoise(wp * 1.7));
  vec3 base = color.rgb;
  color.rgb = mix(base, base * vec3(0.6, 0.6, 0.64), clamp(wet + damp, 0.0, 1.0));
  color.rgb *= 1.0 - tide * 0.22;
  // the glassy film the last wave left, mirroring the sky (and drying from the top)
  float gloss = smoothstep(film + 0.012 + ragged, film - 0.03 + ragged, wy) * smoothstep(run - 0.04, run + 0.01, wy);
  vec3 V = normalize(vEyePosition.xyz - vPositionW);
  float fres = 0.08 + 0.92 * pow(1.0 - clamp(V.y, 0.0, 1.0), 4.0);
  color.rgb = mix(color.rgb, wsSky, gloss * fres * 0.6);
  // the bubbles' lace along the film's edge
  float lace = (1.0 - smoothstep(0.0, 0.006, abs(wy - film - ragged))) * step(0.45, wsNoise(wp * 7.0 + wsTime * 0.2));
  color.rgb = mix(color.rgb, vec3(0.92, 0.94, 0.93) * (wsLift * 3.0 + 0.55), lace * 0.7);
  // the sky's light on the sand
  color.rgb += wsLift * (1.0 - wet * 0.6);
}
#endif`,
    };
  }
}

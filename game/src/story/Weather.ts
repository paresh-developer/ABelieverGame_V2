import { Color3, Constants, Effect, Mesh, type Scene, ShaderMaterial, Vector2, type Vector3, VertexData } from "@babylonjs/core";
import type { AudioSynth } from "../audio/AudioSynth";
import { Wind } from "../world/Wind";

/**
 * Weather over Ratnapur: most days clear, some with clouds, and now and then a passing shower
 * (a winter mawtha, or the monsoon): the sky greys, the breeze rises into a squall, rain streaks
 * fall round the camera and the stream and the sea ripple with drops. The rain is one mesh whose
 * streaks are moved in the vertex shader (one draw call, nothing on the CPU), and its sound is
 * filtered noise that fades in and out: rain, never a drone.
 *
 * Each day's weather is drawn from the day number, so a day keeps its weather after loading.
 */
export class Weather {
  /** 0 clear .. 1 a full grey sky. */
  overcast = 0;
  /** 0 dry .. 1 a steady shower. */
  rain = 0;
  private wantCloud = 0;
  private wantRain = 0;
  private mesh: Mesh;
  private mat: ShaderMaterial;
  private t = 0;
  private wind = new Vector2();
  private tint = new Color3(0.78, 0.82, 0.88);
  private sound: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  /** When the day's shower comes and goes (hours), or none. */
  private shower: { from: number; to: number } | null = null;
  private cloudy = 0;
  private day = -1;
  /** Set by the story for a scene (a shower on cue), or null for the day's own weather. */
  force: { cloud: number; rain: number } | null = null;

  constructor(scene: Scene, private audio: AudioSynth, low: boolean) {
    const N = low ? 450 : 1100;
    const BOX = 26;
    const pos: number[] = [], seed: number[] = [], idx: number[] = [];
    let s = 11;
    const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < N; i++) {
      const x = (R() - 0.5) * BOX, y = R() * 18, z = (R() - 0.5) * BOX;
      const r = R();
      const len = 0.45 + R() * 0.35;
      // a streak: two crossed quads (seen from any side without turning to the camera)
      for (const [ax, az] of [[0.012, 0], [0, 0.012]]) {
        const b = pos.length / 3;
        // every corner keeps the streak's base height; the shader adds the length to the tip,
        // so a streak wraps round the column as one piece (never stretched top to bottom)
        pos.push(x - ax, y, z - az, x + ax, y, z + az, x + ax, y, z + az, x - ax, y, z - az);
        for (let k = 0; k < 4; k++) seed.push(r, k < 2 ? 0 : 1, len);
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
      }
    }
    this.mesh = new Mesh("rain", scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.indices = idx;
    vd.applyToMesh(this.mesh);
    this.mesh.setVerticesData("seed", seed, false, 3);
    Effect.ShadersStore.rainVertexShader = `
      precision highp float;
      attribute vec3 position;
      attribute vec3 seed;
      uniform mat4 viewProjection;
      uniform vec3 camPos;
      uniform float time;
      uniform vec2 wind;
      varying float vTip;
      void main() {
        vec3 p = position;
        // fall: 9 m/s, each streak on its own phase, wrapped round an 18 m column round the camera
        float y = mod(p.y - time * (8.0 + seed.x * 3.0) - camPos.y + 9.0, 18.0) + camPos.y - 9.0 + seed.y * seed.z;
        // the box follows the camera in whole steps, so the streaks don't swim with it
        vec2 cell = floor(camPos.xz / 26.0 + 0.5) * 26.0;
        vec2 xz = p.xz + cell;
        xz += floor((camPos.xz - xz) / 26.0 + 0.5) * 26.0;
        // slanted by the wind: the top of a streak leans back into it
        xz += wind * (y - camPos.y) * 0.12 + wind * seed.y * 0.06;
        vTip = seed.y;
        gl_Position = viewProjection * vec4(xz.x, y, xz.y, 1.0);
      }`;
    Effect.ShadersStore.rainFragmentShader = `
      precision highp float;
      uniform float strength;
      uniform vec3 tint;
      varying float vTip;
      void main() {
        gl_FragColor = vec4(tint, strength * (0.06 + 0.22 * vTip));
      }`;
    this.mat = new ShaderMaterial("rainMat", scene, { vertex: "rain", fragment: "rain" }, {
      attributes: ["position", "seed"],
      uniforms: ["viewProjection", "camPos", "time", "wind", "strength", "tint"],
      needAlphaBlending: true,
    });
    this.mat.backFaceCulling = false;
    this.mat.alphaMode = Constants.ALPHA_COMBINE;
    this.mat.disableDepthWrite = true;
    this.mesh.material = this.mat;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.isPickable = false;
    this.mesh.setEnabled(false);
  }

  /** The weather of a day, the same every time that day is played. */
  private plan(day: number) {
    if (day === this.day) return;
    this.day = day;
    let s = day * 7919 + 17;
    const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    R();
    const roll = R();
    this.cloudy = roll < 0.45 ? 0 : roll < 0.75 ? 0.35 : 0.6;
    // a shower on about a third of the days (and always on the afternoon of Day 2, the bhog day)
    const showerDay = day === 2 || R() < 0.33;
    if (showerDay) {
      const from = day === 2 ? 13.6 : 10 + R() * 8;
      this.shower = { from, to: from + 0.45 + R() * 0.5 };
    } else this.shower = null;
  }

  update(dt: number, day: number, hour: number, camPos: Vector3, indoors: boolean, river?: { ripple(x: number, z: number, k: number): void }) {
    this.plan(day);
    this.t += dt;
    if (this.force) {
      this.wantCloud = this.force.cloud;
      this.wantRain = this.force.rain;
    } else {
      const sh = this.shower;
      // the shower: clouds gather for half an hour before and clear after
      let r = 0, c = this.cloudy;
      if (sh) {
        const pre = 0.5;
        if (hour > sh.from - pre && hour < sh.to + pre) c = Math.max(c, 0.85);
        if (hour > sh.from && hour < sh.to) r = 1;
      }
      this.wantCloud = c;
      this.wantRain = r;
    }
    // the sky changes slowly; the rain comes in over half a minute
    this.overcast += (this.wantCloud - this.overcast) * Math.min(1, dt * 0.08);
    this.rain += Math.sign(this.wantRain - this.rain) * Math.min(Math.abs(this.wantRain - this.rain), dt / 25);
    Wind.extra = this.rain * 0.3;

    const show = this.rain > 0.02 && !indoors;
    this.mesh.setEnabled(show);
    if (show) {
      this.mat.setVector3("camPos", camPos);
      this.mat.setFloat("time", this.t);
      this.wind.set(Wind.dirX * Wind.gust * 2.4, Wind.dirZ * Wind.gust * 2.4);
      this.mat.setVector2("wind", this.wind);
      this.mat.setFloat("strength", Math.min(1, this.rain * 1.2));
      this.mat.setColor3("tint", this.tint);
      // drops on the stream round Arjun
      if (river && Math.random() < this.rain * dt * 18) river.ripple(camPos.x + (Math.random() - 0.5) * 16, camPos.z + (Math.random() - 0.5) * 16, 0.35);
    }
    this.sounds(indoors);
  }

  private sounds(indoors: boolean) {
    const raw = this.audio.raw();
    if (!raw) return;
    const level = this.rain * (indoors ? 0.25 : 1) * 0.16;
    if (!this.sound && level > 0.002) {
      const { ctx, out, noise } = raw;
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 900;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 6500;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(hp).connect(lp).connect(gain).connect(out);
      src.start();
      this.sound = { src, gain };
    }
    if (this.sound) {
      const g = this.sound.gain;
      g.gain.setTargetAtTime(level, g.context.currentTime, 0.4);
      if (level <= 0.001 && g.gain.value < 0.002) {
        this.sound.src.stop();
        this.sound = null;
      }
    }
  }
}

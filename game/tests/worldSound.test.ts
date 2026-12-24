import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioSynth } from "../src/audio/AudioSynth";
import { distanceGain } from "../src/audio/SpatialVoice";
import { Area, ONE_SHOT_S, SOUND_RANGE, WorldSound } from "../src/audio/WorldSound";

// ---------------------------------------------------------------- a generic fake of Web Audio
// Every node is a Proxy: any AudioParam it is asked for (gain, frequency, positionX, …) appears on
// first use and records what was scheduled on it, so the real AudioSynth can run against it.

class FakeParam {
  value: number;
  target: number | null = null;
  /** the last value a ramp or setValueAtTime aimed at */
  ramp: number | null = null;
  constructor(v = 0) {
    this.value = v;
  }
  cancelScheduledValues() {
    this.target = null;
    return this;
  }
  setTargetAtTime(v: number) {
    this.target = v;
    return this;
  }
  setValueAtTime(v: number) {
    this.value = v;
    return this;
  }
  linearRampToValueAtTime(v: number) {
    this.ramp = Math.max(this.ramp ?? 0, v);
    return this;
  }
  exponentialRampToValueAtTime() {
    return this;
  }
  get settled() {
    return this.target ?? this.value;
  }
}

type Node = { kind: string; out: Node[]; [k: string]: unknown };

function node(kind: string): Node {
  const t: Node = {
    kind,
    out: [],
    connect(n: Node) {
      t.out.push(n);
      return n;
    },
    disconnect() {
      t.out.length = 0;
    },
    start() {},
    stop() {},
  } as unknown as Node;
  const PLAIN = new Set(["type", "buffer", "loop", "panningModel", "distanceModel", "rolloffFactor", "refDistance", "maxDistance", "curve", "oversample", "onended", "then"]);
  return new Proxy(t, {
    get(o, k: string) {
      if (k in o || typeof k !== "string" || PLAIN.has(k)) return o[k];
      o[k] = new FakeParam(k === "gain" ? 1 : 0);
      return o[k];
    },
  });
}

class FakeCtx {
  /** every node made, to follow the wiring */
  nodes: Node[] = [];
  currentTime = 0;
  sampleRate = 8000;
  state = "running";
  destination = node("destination");
  listener = node("listener");
  add(n: Node) {
    this.nodes.push(n);
    return n;
  }
  resume() {
    return Promise.resolve();
  }
  createBuffer(_c: number, n: number) {
    return { getChannelData: () => new Float32Array(n) };
  }
  createMediaElementSource() {
    return this.add(node("media"));
  }
  createGain() {
    return this.add(node("gain"));
  }
  createPanner() {
    return this.add(node("panner"));
  }
  createOscillator() {
    return this.add(node("osc"));
  }
  createBiquadFilter() {
    return this.add(node("biquad"));
  }
  createBufferSource() {
    return this.add(node("buffer"));
  }
  createStereoPanner() {
    return this.add(node("stereo"));
  }
  createDynamicsCompressor() {
    return this.add(node("comp"));
  }
  createWaveShaper() {
    return this.add(node("shaper"));
  }
  createConvolver() {
    return this.add(node("convolver"));
  }
  createDelay() {
    return this.add(node("delay"));
  }
}

class FakeAudio {
  src = "";
  volume = 1;
  loop = false;
  preload = "";
  crossOrigin: string | null = null;
  addEventListener() {}
  removeEventListener() {}
  play() {
    return Promise.resolve();
  }
  pause() {}
}

const pose = (x = 0, z = -4) => ({ position: { x, y: 2.5, z }, forward: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 1, z: 0 } });

// ---------------------------------------------------------------- the space itself

describe("a world sound with a place", () => {
  const make = () => {
    const ctx = new FakeCtx();
    const ws = new WorldSound(ctx as unknown as AudioContext, "HRTF");
    return { ctx, ws, dest: node("bus") as unknown as AudioNode };
  };

  it("plays at its own volume within 2 m, quieter further off, silent at its range", () => {
    const { ws, dest } = make();
    ws.update(pose(), { x: 0, y: 1.5, z: 0 });
    const near = ws.place({ x: 1.5, y: 1.5, z: 0 }, dest);
    expect(near.input.gain.value).toBe(1);
    const mid = ws.place({ x: 12, y: 1.5, z: 0 }, dest);
    expect(mid.input.gain.value).toBeCloseTo(distanceGain(12));
    const far = ws.place({ x: SOUND_RANGE + 1, y: 1.5, z: 0 }, dest);
    expect(far.input.gain.value).toBe(0);
    // a sound that carries further (a horn) is louder at the same distance
    const horn = ws.place({ x: 12, y: 1.5, z: 0 }, dest, { range: 45 });
    expect(horn.input.gain.value).toBeGreaterThan(mid.input.gain.value);
  });

  it("follows Arjun as he walks away and back (eased), and follows a moving source", () => {
    const { ws, dest } = make();
    const ears = { x: 0, y: 1.5, z: 0 };
    ws.update(pose(), ears);
    const dog = { x: 3, y: 0.5, z: 0 };
    const p = ws.place(dog, dest, { range: 35, seconds: 60 });
    let last = 2;
    for (let z = 0; z >= -40; z -= 2) {
      ears.z = z;
      ws.update(pose(0, z - 4), ears);
      const g = (p.input.gain as unknown as FakeParam).settled;
      expect(g).toBeLessThanOrEqual(last + 1e-9);
      last = g;
    }
    expect(last).toBe(0);
    ears.z = 0;
    ws.update(pose(), ears);
    expect((p.input.gain as unknown as FakeParam).settled).toBeCloseTo(distanceGain(Math.hypot(3, 1), 35));
    // the dog runs off to the left: its panner goes with it (Web Audio's z is Babylon's flipped)
    dog.x = -6;
    dog.z = 4;
    ws.update(pose(), ears);
    const pn = p.panner as unknown as Record<string, FakeParam>;
    expect([pn.positionX.value, pn.positionZ.value]).toEqual([-6, -4]);
  });

  it("pans by direction from the camera: a sound on the screen's right is to the ears' right", () => {
    const { ctx, ws, dest } = make();
    ws.update(pose(0, -4), { x: 0, y: 1.5, z: 0 });
    const p = ws.place({ x: 8, y: 1.5, z: 0 }, dest);
    const l = ctx.listener as unknown as Record<string, FakeParam>;
    const pn = p.panner as unknown as Record<string, FakeParam>;
    const f = [l.forwardX.value, l.forwardY.value, l.forwardZ.value];
    const u = [l.upX.value, l.upY.value, l.upZ.value];
    const right = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]];
    const v = [pn.positionX.value - l.positionX.value, pn.positionY.value - l.positionY.value, pn.positionZ.value - l.positionZ.value];
    expect(v[0] * right[0] + v[1] * right[1] + v[2] * right[2]).toBeGreaterThan(0);
    // the panner pans only: the distance is the gain's
    expect((p.panner as unknown as { rolloffFactor: number }).rolloffFactor).toBe(0);
    expect((p.panner as unknown as { panningModel: string }).panningModel).toBe("HRTF");
    ws.setPanning("equalpower");
    expect((p.panner as unknown as { panningModel: string }).panningModel).toBe("equalpower");
  });

  it("lets a one-shot go after its time, a long sound when it is stopped", () => {
    const { ctx, ws, dest } = make();
    ws.update(pose(), { x: 0, y: 1.5, z: 0 });
    ws.place({ x: 1, y: 1, z: 1 }, dest);
    const long = ws.place({ x: 1, y: 1, z: 1 }, dest, { seconds: Infinity });
    ctx.currentTime = ONE_SHOT_S + 0.1;
    ws.update(null, null);
    expect(ws.count).toBe(1);
    long.stop(1);
    ctx.currentTime += 1.1;
    ws.update(null, null);
    expect(ws.count).toBe(0);
  });
});

describe("an area sound (river, sea, traffic)", () => {
  it("surrounds Arjun close by and comes from its nearest point further off", () => {
    const ctx = new FakeCtx();
    const ws = new WorldSound(ctx as unknown as AudioContext);
    ws.update(pose(), { x: 0, y: 1.5, z: 0 });
    const a = ws.area(node("bus") as unknown as AudioNode);
    expect(Area.spreadAt(0.5)).toBe(0);
    expect(Area.spreadAt(10)).toBe(1);
    a.set({ x: 0.5, y: 0, z: 0 });
    expect(a.spread).toBe(0);
    a.set({ x: -12, y: 0, z: 0 });
    expect(a.spread).toBe(1);
    expect((a.panner as unknown as Record<string, FakeParam>).positionX.value).toBe(-12);
    a.set(null); // no place known: all around
    expect(a.spread).toBe(0);
  });
});

// ---------------------------------------------------------------- the real AudioSynth

describe("AudioSynth's world sounds", () => {
  let synth: AudioSynth;
  let ctx: FakeCtx;
  const g = globalThis as unknown as Record<string, unknown>;
  const keep = { AudioContext: g.AudioContext, Audio: g.Audio, window: g.window };

  beforeEach(() => {
    vi.useFakeTimers();
    g.AudioContext = class extends FakeCtx {
      constructor() {
        super();
        ctx = this;
      }
    };
    g.Audio = FakeAudio;
    g.window = globalThis; // the radio's timer
    synth = new AudioSynth();
    synth.start();
    synth.update(pose(), { x: 0, y: 1.5, z: 0 });
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    g.AudioContext = keep.AudioContext;
    g.Audio = keep.Audio;
    g.window = keep.window;
  });

  const space = () => synth.space!;
  const lastPlaced = () => (space() as unknown as { live: { input: Node & { gain: FakeParam }; panner: Node }[] }).live.at(-1)!;

  it("keeps the real volume at 2 m or nearer: a bell beside Arjun is as loud as it was made", () => {
    const before = space().count;
    synth.at({ x: 1, y: 1.5, z: 1 }).bell(0.5);
    expect(space().count).toBe(before + 1);
    const p = lastPlaced();
    expect(p.input.gain.value).toBe(1);
    // the bell's six partials still ramp to their own levels (0.5 × each: the loudest 0.5), into the placed input
    const partials = ctx.nodes.filter((n) => n.out.includes(p.input));
    expect(partials.length).toBe(6);
    expect(Math.max(...partials.map((n) => (n.gain as FakeParam).ramp ?? 0))).toBeCloseTo(0.5);
    expect(p.input.out[0]).toBe(p.panner);
    expect(p.panner.out[0]).toBe((synth as unknown as { master: Node }).master);
  });

  it("makes a horn down the road quieter by distance, into the horns' own bus", () => {
    synth.at({ x: 20, y: 1, z: 0 }, 45).horn(0.18);
    const p = lastPlaced();
    expect(p.input.gain.value).toBeCloseTo(distanceGain(Math.hypot(20, 0.5), 45));
    expect(p.panner.out[0]).toBe((synth as unknown as { bus: Record<string, Node> }).bus.horns);
  });

  it("does not make a sound already out of earshot", () => {
    const before = space().count;
    synth.at({ x: 60, y: 1, z: 0 }, 35).bark(0.22);
    expect(space().count).toBe(before);
  });

  it("places the aarti at the mandir: full volume beside Pandit-ji, fading as Arjun leaves, let go after it stops", () => {
    const priest = { x: 0, y: 1.6, z: 1.8 };
    const before = space().count;
    synth.startAarti(() => priest);
    expect(space().count).toBe(before + 1);
    const p = lastPlaced();
    expect(p.input.gain.value).toBe(1);
    const ears = { x: 0, y: 1.5, z: -18 };
    synth.update(pose(0, -22), ears);
    expect(p.input.gain.settled).toBeCloseTo(distanceGain(Math.hypot(0.1, 19.8), 40), 4);
    synth.stopAarti();
    ctx.currentTime += 5;
    synth.update(null, null);
    expect(space().count).toBe(before);
  });

  it("gives the river a direction while its level stays the game's", () => {
    synth.setRiverLevel(0.5, { x: -15, y: 0, z: 0 });
    const s = synth as unknown as { riverGain: Node & { gain: FakeParam }; riverArea: Area };
    expect(s.riverGain.gain.target).toBeCloseTo(0.15);
    expect(s.riverArea.spread).toBe(1);
    synth.setRiverLevel(1, { x: 0.5, y: 0, z: 0 });
    expect(s.riverArea.spread).toBe(0);
  });

  it("hears a bus's air door from the bus, quieter across the street, into the town's bus", () => {
    synth.at({ x: 12, y: 1, z: 0 }, 30).busDoor();
    const p = lastPlaced();
    expect(p.input.gain.value).toBeCloseTo(distanceGain(Math.hypot(12, 0.5), 30));
    expect(p.panner.out[0]).toBe((synth as unknown as { bus: Record<string, Node> }).bus.town);
    const before = space().count;
    synth.at({ x: 40, y: 1, z: 0 }, 25).carDoor(); // a car door across the square: not heard
    expect(space().count).toBe(before);
  });

  it("runs one boat motor that follows its boat across the water and is let go when stopped", () => {
    const boat = { x: 30, y: 0.6, z: 0 };
    const before = space().count;
    const m = synth.boatMotor(() => boat)!;
    expect(m).not.toBeNull();
    expect(space().count).toBe(before + 1);
    const p = lastPlaced();
    expect(p.panner.out[0]).toBe((synth as unknown as { bus: Record<string, Node> }).bus.water);
    m.set(1);
    synth.update(pose(), { x: 0, y: 1.5, z: 0 });
    const near = p.input.gain.settled!;
    expect(near).toBeCloseTo(distanceGain(Math.hypot(30, 0.9), 70), 4);
    boat.x = 60; // it heads out
    synth.update(pose(), { x: 0, y: 1.5, z: 0 });
    expect(p.input.gain.settled!).toBeLessThan(near);
    m.stop();
    ctx.currentTime += 5;
    synth.update(null, null);
    expect(space().count).toBe(before);
  });

  it("leaves Arjun's own sounds and the chimes unplaced", () => {
    const before = space().count;
    synth.chime(true);
    synth.footsteps(1, 2);
    synth.clap(0.12);
    synth.breath(true, 2);
    expect(space().count).toBe(before);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FADE_S, HEAR_FULL, HEAR_RANGE, OWN_MIN, START_MIN, VoiceSpace, distanceGain, lineGain, subtitleAlpha, toWebAudio, type Vec3 } from "../src/audio/SpatialVoice";
import { Voice, voiceKey, voiceProfile } from "../src/audio/Voice";
import { setVoiceEnabled } from "../src/i18n/lang";

// ---------------------------------------------------------------- a small fake of the Web Audio graph

class FakeParam {
  value: number;
  /** the last target set by setTargetAtTime, and its time constant */
  target: number | null = null;
  tau = 0;
  constructor(v = 0) {
    this.value = v;
  }
  cancelScheduledValues() {
    this.target = null;
  }
  setTargetAtTime(v: number, _t: number, tau: number) {
    this.target = v;
    this.tau = tau;
  }
  setValueAtTime(v: number) {
    this.value = v;
  }
  /** where the param ends up once its automation has run */
  get settled() {
    return this.target ?? this.value;
  }
}

class FakeNode {
  out: FakeNode[] = [];
  connect(n: FakeNode) {
    this.out.push(n);
    return n;
  }
}
class FakeGain extends FakeNode {
  gain = new FakeParam(1);
}
class FakePanner extends FakeNode {
  panningModel = "HRTF";
  distanceModel = "inverse";
  rolloffFactor = 1;
  refDistance = 1;
  maxDistance = 10000;
  positionX = new FakeParam();
  positionY = new FakeParam();
  positionZ = new FakeParam();
}
class FakeListener {
  positionX = new FakeParam();
  positionY = new FakeParam();
  positionZ = new FakeParam();
  forwardX = new FakeParam();
  forwardY = new FakeParam();
  forwardZ = new FakeParam(-1);
  upX = new FakeParam();
  upY = new FakeParam(1);
  upZ = new FakeParam();
}
class FakeCtx {
  currentTime = 0;
  listener = new FakeListener();
  destination = new FakeNode();
  sources: { el: unknown; node: FakeNode }[] = [];
  createGain() {
    return new FakeGain();
  }
  createPanner() {
    return new FakePanner();
  }
  createMediaElementSource(el: unknown) {
    const node = new FakeNode();
    this.sources.push({ el, node });
    return node;
  }
}

class FakeAudio {
  src = "";
  volume = 1;
  preload = "";
  currentTime = 0;
  paused = true;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  play() {
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
}


// ---------------------------------------------------------------- the curve

describe("voice loudness by distance", () => {
  it("is full close to the speaker and silent far away", () => {
    expect(distanceGain(0)).toBe(1);
    expect(distanceGain(HEAR_FULL)).toBe(1);
    expect(distanceGain(HEAR_RANGE)).toBe(0);
    expect(distanceGain(60)).toBe(0);
    expect(HEAR_FULL).toBeCloseTo(2);
    expect(HEAR_RANGE).toBeGreaterThanOrEqual(25);
    expect(HEAR_RANGE).toBeLessThanOrEqual(30);
  });

  it("falls smoothly and only ever falls", () => {
    let last = 1;
    for (let d = 0; d <= 32; d += 0.25) {
      const g = distanceGain(d);
      expect(g).toBeLessThanOrEqual(last + 1e-12);
      // no cliff: a quarter metre never changes it by more than 5 %
      expect(last - g).toBeLessThan(0.05);
      last = g;
    }
  });

  it("rolls off gently: still clearly heard at 6 m, about half at 10 m, faint by 20 m", () => {
    expect(distanceGain(6)).toBeGreaterThan(0.65);
    expect(distanceGain(10)).toBeGreaterThan(0.4);
    expect(distanceGain(10)).toBeLessThan(0.6);
    expect(distanceGain(20)).toBeLessThan(0.15);
    expect(distanceGain(20)).toBeGreaterThan(0.05);
  });

  it("can carry shorter (a vendor's talk with a customer)", () => {
    expect(distanceGain(16, 16)).toBe(0);
    expect(distanceGain(10, 16)).toBeLessThan(distanceGain(10));
  });

  it("keeps Arjun's own conversations audible however far", () => {
    const own = { own: true, at: () => ({ x: 0, y: 0, z: 0 }) };
    expect(lineGain(40, own)).toBeCloseTo(OWN_MIN);
    expect(lineGain(1, own)).toBe(1);
    expect(lineGain(40, { at: own.at })).toBe(0);
    // a line with no place (Arjun himself, a phone call) is heard at its own volume
    expect(lineGain(null, { own: true }, 0.8)).toBeCloseTo(0.8);
  });

  it("shows a passing line's bubble only while it can be heard", () => {
    expect(subtitleAlpha(distanceGain(5))).toBe(1);
    expect(subtitleAlpha(distanceGain(26))).toBe(0);
    const mid = subtitleAlpha(distanceGain(19));
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });
});

// ---------------------------------------------------------------- the listener

describe("the voices' ears", () => {
  it("follow the camera's position and facing (Babylon's z flipped into Web Audio's)", () => {
    const ctx = new FakeCtx();
    const space = new VoiceSpace(ctx as unknown as AudioContext, ctx.destination as unknown as AudioNode);
    space.setListener({ position: { x: 3, y: 1.7, z: -8 }, forward: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 1, z: 0 } });
    const l = ctx.listener;
    expect([l.positionX.value, l.positionY.value, l.positionZ.value]).toEqual([3, 1.7, 8]);
    expect([l.forwardX.value, l.forwardY.value, l.forwardZ.value]).toEqual([0, 0, -1]);
    expect([l.upX.value, l.upY.value, l.upZ.value]).toEqual([0, 1, 0]);
    // the camera turns to face +x: the ears turn with it
    space.setListener({ position: { x: 4, y: 1.7, z: -8 }, forward: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 } });
    expect([l.positionX.value, l.forwardX.value, l.forwardZ.value]).toEqual([4, 1, 0]);
  });

  it("hear a speaker on the camera's right on the right", () => {
    // Babylon: camera looking +z, the speaker at +x is on the right of the screen
    const f = toWebAudio({ x: 0, y: 0, z: 1 });
    const up = { x: 0, y: 1, z: 0 };
    const s = toWebAudio({ x: 5, y: 0, z: 0 });
    // Web Audio's right is forward × up
    const right = { x: f.y * up.z - f.z * up.y, y: f.z * up.x - f.x * up.z, z: f.x * up.y - f.y * up.x };
    expect(s.x * right.x + s.y * right.y + s.z * right.z).toBeGreaterThan(0);
  });

  it("route each player through a gain and a panner that pans only (distance is the gain's)", () => {
    const ctx = new FakeCtx();
    const space = new VoiceSpace(ctx as unknown as AudioContext, ctx.destination as unknown as AudioNode, "equalpower");
    const el = new FakeAudio() as unknown as HTMLMediaElement;
    const ch = space.channel(el);
    expect(space.channel(el)).toBe(ch); // one source node per element, ever
    expect(ctx.sources.length).toBe(1);
    const pn = ch.panner as unknown as FakePanner;
    expect(pn.panningModel).toBe("equalpower");
    expect(pn.rolloffFactor).toBe(0);
    space.setPanning("HRTF");
    expect(pn.panningModel).toBe("HRTF");
  });
});

// ---------------------------------------------------------------- whole lines

describe("lines in the world", () => {
  let ctx: FakeCtx;
  let audios: FakeAudio[];
  let voice: Voice;
  const listener = (p: Vec3) => ({ position: { x: p.x, y: p.y + 1, z: p.z - 4 }, forward: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 1, z: 0 } });
  const gainOf = (a: FakeAudio) => {
    // the channel whose source node is this element's
    const src = ctx.sources.find((s) => s.el === a)!.node;
    return (src.out[0] as FakeGain).gain;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    setVoiceEnabled(true);
    ctx = new FakeCtx();
    audios = [];
    voice = new Voice({
      audio: () => {
        const a = new FakeAudio();
        audios.push(a);
        return a as unknown as HTMLAudioElement;
      },
      recorded: () => true,
    });
    voice.attach(ctx as unknown as AudioContext, ctx.destination as unknown as AudioNode);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts a passing line at the loudness of its distance, and fades it as Arjun walks away (never cut off)", () => {
    const ears = { x: 0, y: 1.5, z: 0 };
    const speaker = { x: 6, y: 1.5, z: 0 };
    voice.update(listener(ears), ears);
    let ended = false;
    voice.speak("Garam garam chai!", voiceProfile("Ramesh Chaiwala"), () => (ended = true), false, 1, { at: () => speaker });
    const a = audios[0];
    expect(a.paused).toBe(false);
    expect(gainOf(a).value).toBeCloseTo(distanceGain(6));
    // Arjun walks away along -z, a metre a frame: the gain eases down every frame, to silence
    const seen: number[] = [];
    for (let z = 0; z >= -32; z -= 1) {
      ears.z = z;
      voice.update(listener(ears), ears);
      seen.push(gainOf(a).settled);
      expect(gainOf(a).tau).toBeGreaterThan(0); // eased, never set with a jump
    }
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeLessThanOrEqual(seen[i - 1] + 1e-9);
    expect(seen[0]).toBeGreaterThan(0.6);
    expect(seen[seen.length - 1]).toBe(0);
    // the line was not stopped: it plays on, silent, and ends on its own
    expect(ended).toBe(false);
    expect(a.paused).toBe(false);
    // and walking back, it is heard again
    ears.z = 0;
    voice.update(listener(ears), ears);
    expect(gainOf(a).settled).toBeCloseTo(distanceGain(6));
  });

  it("puts the voice at the speaker's head every frame", () => {
    const ears = { x: 0, y: 1.5, z: 0 };
    const speaker = { x: 6, y: 1.6, z: 2 };
    voice.update(listener(ears), ears);
    voice.speak("Jai Shri Krishna", voiceProfile("Gopal-bhai"), () => {}, false, 1, { at: () => speaker });
    const pn = gainOf(audios[0]) && (ctx.sources[0].node.out[0].out[0] as FakePanner);
    expect([pn.positionX.value, pn.positionY.value, pn.positionZ.value]).toEqual([6, 1.6, -2]);
    speaker.x = -3;
    voice.update(listener(ears), ears);
    expect(pn.positionX.value).toBe(-3);
  });

  it("keeps Arjun's own conversation above the minimum however far the speaker", () => {
    const ears = { x: 0, y: 1.5, z: 0 };
    voice.update(listener(ears), ears);
    voice.speak("Aavo beta.", voiceProfile("Pandit-ji"), () => {}, true, 1, { own: true, at: () => ({ x: 40, y: 1.6, z: 0 }) });
    expect(gainOf(audios[0]).value).toBeCloseTo(OWN_MIN);
    voice.update(listener(ears), ears);
    expect(gainOf(audios[0]).settled).toBeCloseTo(OWN_MIN);
    expect(voice.debug()?.own).toBe(true);
  });

  it("does not speak passing talk too far away to be heard, nor over Arjun's conversation", () => {
    const ears = { x: 0, y: 1.5, z: 0 };
    voice.update(listener(ears), ears);
    let ended = false;
    voice.speak("far off", voiceProfile("Kamla-ben", true), () => (ended = true), false, 1, { at: () => ({ x: 27, y: 1.5, z: 0 }) });
    expect(distanceGain(27)).toBeLessThan(START_MIN);
    expect(voice.debug()).toBeNull();
    vi.advanceTimersByTime(6000);
    expect(ended).toBe(true); // the mouth still stops
    voice.speak("Will you help?", voiceProfile("Dadi", true), () => {}, true, 1, { own: true, at: () => ({ x: 3, y: 1.5, z: 0 }) });
    voice.speak("Chai! Chai!", voiceProfile("Ramesh Chaiwala"), () => {}, false, 1, { at: () => ({ x: 1, y: 1.5, z: 0 }) });
    expect(voice.debug()?.text).toBe("Will you help?");
  });

  it("fades a line that is cut off instead of stopping it dead, while the next one starts", () => {
    const ears = { x: 0, y: 1.5, z: 0 };
    voice.update(listener(ears), ears);
    let firstEnded = false;
    voice.speak("first", voiceProfile("Mehta-bhai"), () => (firstEnded = true), true, 1, { own: true, at: () => ({ x: 2, y: 1.5, z: 0 }) });
    const a = audios[0];
    voice.speak("second", voiceProfile("Mehta-bhai"), () => {}, true, 1, { own: true, at: () => ({ x: 2, y: 1.5, z: 0 }) });
    const b = audios[1];
    expect(firstEnded).toBe(true); // its mouth stops now
    expect(a.paused).toBe(false); // ...but its sound is still fading out
    expect(gainOf(a).target).toBe(0);
    expect(gainOf(a).tau).toBeGreaterThan(0);
    expect(b.paused).toBe(false);
    expect(voice.debug()?.text).toBe("second");
    vi.advanceTimersByTime(FADE_S * 1000 + 1);
    expect(a.paused).toBe(true);
    expect(b.paused).toBe(false);
  });

  it("says a line recorded in pieces one piece after another, and a newer line cuts off the rest", () => {
    const ears = { x: 0, y: 1.5, z: 0 };
    voice.update(listener(ears), ears);
    const at = { own: true, at: () => ({ x: 1, y: 1.5, z: 0 }) };
    const pr = voiceProfile("Pandit-ji");
    let ended = 0;
    voice.speakParts(["one", "two", "three"], "one two three", pr, () => ended++, true, 1, at);
    const said = () => voice.debug()?.text;
    expect(said()).toBe("one");
    // each piece starts as the one before it ends, on the free player
    const playing = () => audios.find((a) => !a.paused && a.onended)!;
    playing().onended!();
    expect(said()).toBe("two");
    expect(ended).toBe(0);
    playing().onended!();
    expect(said()).toBe("three");
    playing().onended!();
    expect(ended).toBe(1);
    expect(voice.debug()).toBeNull();
    // cut off half-way: the rest is not said, and the line ends once
    voice.speakParts(["one", "two", "three"], "one two three", pr, () => ended++, true, 1, at);
    playing().onended!();
    expect(said()).toBe("two");
    voice.speak("Shabash", pr, () => {}, true, 1, at);
    expect(ended).toBe(2);
    expect(said()).toBe("Shabash");
    playing().onended!();
    expect(voice.debug()).toBeNull();
    expect(ended).toBe(2);
    // and stop() ends it too
    voice.speakParts(["one", "two"], "one two", pr, () => ended++, true, 1, at);
    voice.stop();
    expect(ended).toBe(3);
    expect(voice.debug()).toBeNull();
  });

  it("reads the whole line with the device's voice when a piece has no recording", () => {
    const v = new Voice({ audio: () => new FakeAudio() as unknown as HTMLAudioElement, recorded: (k) => k === voiceKey("pandit|one") });
    const pr = voiceProfile("Pandit-ji");
    expect(v.has("one", pr)).toBe(true);
    expect(v.has("two", pr)).toBe(false);
    expect(v.has("one", { ...pr, voice: undefined })).toBe(false);
    let ended = false;
    v.speakParts(["one", "two"], "one two", pr, () => (ended = true));
    // (the device's voice, or with none here, nothing: the reading-time estimate ends it)
    expect(v.debug()?.kind ?? "speech").toBe("speech");
    v.stop();
    vi.advanceTimersByTime(5001);
    expect(ended).toBe(true);
  });

  it("fades out when voices are turned off mid-line", () => {
    const ears = { x: 0, y: 1.5, z: 0 };
    voice.update(listener(ears), ears);
    voice.speak("Har Har Mahadev!", voiceProfile("Sadhu Baba"), () => {}, false, 1, { at: () => ({ x: 3, y: 1.5, z: 0 }) });
    const a = audios[0];
    setVoiceEnabled(false);
    voice.update(listener(ears), ears);
    expect(gainOf(a).target).toBe(0);
    vi.advanceTimersByTime(FADE_S * 1000 + 1);
    expect(a.paused).toBe(true);
    expect(voice.debug()).toBeNull();
    // and nothing new is spoken while they are off
    voice.speak("again", voiceProfile("Sadhu Baba"), () => {}, true, 1, { own: true });
    expect(voice.debug()).toBeNull();
    setVoiceEnabled(true);
  });

  it("before the game's audio starts, sets the element's own volume by distance", () => {
    const plain: FakeAudio[] = [];
    const v = new Voice({
      audio: () => {
        const a = new FakeAudio();
        plain.push(a);
        return a as unknown as HTMLAudioElement;
      },
      recorded: () => true,
    });
    const ears = { x: 0, y: 1.5, z: 0 };
    v.update(null, ears);
    const at = { x: 10, y: 1.5, z: 0 };
    v.speak("line", voiceProfile("Kamla-ben", true), () => {}, false, 1, { at: () => at });
    expect(plain[0].volume).toBeCloseTo(distanceGain(10));
    at.x = 20;
    v.update(null, ears);
    expect(plain[0].volume).toBeCloseTo(distanceGain(20));
  });
});

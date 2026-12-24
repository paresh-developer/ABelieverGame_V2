/**
 * Where a voice comes from. Every spoken line in town is placed at the speaker's head: it gets louder
 * as Arjun comes near and quieter as he walks away, and it sits to the left or right as the camera
 * turns. A recorded line is routed through Web Audio (a GainNode for the distance, a PannerNode for
 * the direction) while it plays; a line the device's own speech voice reads can only be given a
 * volume when it starts (the Web Speech API cannot be routed through Web Audio or panned).
 *
 * Distance is measured from Arjun's head (or the car he drives), not from the camera a few metres
 * behind him: "near the person" means near Arjun. Direction is heard from the camera, so what is on
 * the left of the screen is heard on the left.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Full volume within this many metres of the speaker. */
export const HEAR_FULL = 2;
/** Silent from this many metres on (unless a source sets its own range). */
export const HEAR_RANGE = 28;
/** Arjun's own conversations (the dialogue box, the puja) are never quieter than this: a line he
 *  has to answer is never missed. */
export const OWN_MIN = 0.55;
/** A passing line (chatter, a vendor's call, the katha) that would start quieter than this is not spoken. */
export const START_MIN = 0.05;
/** How quickly a voice's loudness follows its distance (s, time constant): smooth, never a jump. */
export const FOLLOW_S = 0.08;
/** A line that is cut off (by a nearer one, or by turning voices off) fades out over this long (s). */
export const FADE_S = 0.18;

const clamp01 = (v: number) => (v > 1 ? 1 : v > 0 ? v : 0);

/**
 * Loudness by distance (0..1): 1 within `full` metres, falling smoothly to 0 at `range` metres
 * ((1 − t)², a gentle rolloff: about ¾ at 6 m, ½ at 10 m, ¼ at 15 m, a whisper by 25 m).
 */
export function distanceGain(d: number, range = HEAR_RANGE, full = HEAR_FULL) {
  if (!(d > full)) return 1;
  if (d >= range) return 0;
  const t = (d - full) / (range - full);
  return (1 - t) * (1 - t);
}

/** Where and who: what the game tells the voice about a line besides its words. */
export interface VoiceSource {
  /** Where the speaker's mouth is now (world metres), read every frame while the line plays.
   *  Missing or null: the line has no place (Arjun himself, a phone call): it is heard at its base volume, centred. */
  at?: () => Vec3 | null | undefined;
  /** Arjun is in this conversation: never quieter than OWN_MIN. */
  own?: boolean;
  /** Silent from this distance (m); HEAR_RANGE by default. */
  range?: number;
}

/** The loudness of a line (0..1): its base volume, scaled by distance (d null: no place), floored for Arjun's own talk. */
export function lineGain(d: number | null, src: VoiceSource | undefined, base = 1) {
  if (d === null || !src) return clamp01(base);
  const g = distanceGain(d, src.range);
  return clamp01(base * (src.own ? Math.max(OWN_MIN, g) : g));
}

/** How visible a passing line's speech bubble is for a loudness: full while it is clearly heard, fading out as the voice does. */
export function subtitleAlpha(gain: number) {
  return clamp01((gain - 0.03) / 0.22);
}

export function distance(a: Vec3, b: Vec3) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** Babylon's left-handed axes to Web Audio's right-handed ones (z flipped: left stays left). */
export function toWebAudio(v: Vec3): Vec3 {
  return { x: v.x, y: v.y, z: 0 - v.z };
}

/** The camera, as the ears: where it is and which way it faces (Babylon axes). */
export interface ListenerPose {
  position: Vec3;
  forward: Vec3;
  up: Vec3;
}

/** One recorded-line player wired into the graph: element → gain (distance) → panner (direction) → the voices' bus. */
export interface VoiceChannel {
  el: HTMLMediaElement;
  gain: GainNode;
  panner: PannerNode;
}

function setParam(p: AudioParam | undefined, v: number) {
  if (p) p.value = v;
}

/** Put the context's ears where the camera is, facing where it faces (shared by the voices and the world's sounds). */
export function setListener(ctx: BaseAudioContext, pose: ListenerPose) {
  const l = ctx.listener;
  const p = toWebAudio(pose.position);
  const f = toWebAudio(pose.forward);
  const u = toWebAudio(pose.up);
  if (l.positionX) {
    setParam(l.positionX, p.x);
    setParam(l.positionY, p.y);
    setParam(l.positionZ, p.z);
    setParam(l.forwardX, f.x);
    setParam(l.forwardY, f.y);
    setParam(l.forwardZ, f.z);
    setParam(l.upX, u.x);
    setParam(l.upY, u.y);
    setParam(l.upZ, u.z);
  } else {
    // older Safari: the deprecated setters
    l.setPosition?.(p.x, p.y, p.z);
    l.setOrientation?.(f.x, f.y, f.z, u.x, u.y, u.z);
  }
}

/** Put a panner at a place (Babylon axes). */
export function placePanner(pn: PannerNode, at: Vec3) {
  const p = toWebAudio(at);
  if (pn.positionX) {
    setParam(pn.positionX, p.x);
    setParam(pn.positionY, p.y);
    setParam(pn.positionZ, p.z);
  } else pn.setPosition?.(p.x, p.y, p.z);
}

/** A panner that pans only: loudness by distance is a gain's (distanceGain), so it can be floored, shaped and logged. */
export function directionPanner(ctx: BaseAudioContext, model: PanningModelType) {
  const panner = ctx.createPanner();
  panner.panningModel = model;
  panner.distanceModel = "linear";
  panner.rolloffFactor = 0;
  panner.refDistance = 1;
  panner.maxDistance = 10000;
  return panner;
}

/** The voices' part of the Web Audio graph: the listener and one channel per player element. */
export class VoiceSpace {
  readonly bus: GainNode;
  private readonly channels: VoiceChannel[] = [];
  /** Where the ears were put last (Babylon axes): lines without a place are put just in front of them. */
  private pose: ListenerPose = { position: { x: 0, y: 0, z: 0 }, forward: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 1, z: 0 } };

  constructor(
    readonly ctx: BaseAudioContext,
    dest: AudioNode,
    private panning: PanningModelType = "HRTF",
  ) {
    this.bus = ctx.createGain();
    this.bus.gain.value = 1;
    this.bus.connect(dest);
  }

  /** HRTF on a desktop; equal-power (lighter) on low graphics and phones. */
  setPanning(m: PanningModelType) {
    this.panning = m;
    for (const c of this.channels) c.panner.panningModel = m;
  }

  /** The ears go where the camera is and face where it faces. */
  setListener(pose: ListenerPose) {
    this.pose = pose;
    setListener(this.ctx, pose);
  }

  /** Route a player element through a gain and a panner (once per element: the browser allows only one source node each). */
  channel(el: HTMLMediaElement): VoiceChannel {
    const have = this.channels.find((c) => c.el === el);
    if (have) return have;
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const panner = directionPanner(ctx, this.panning);
    const src = (ctx as AudioContext).createMediaElementSource(el);
    src.connect(gain).connect(panner).connect(this.bus);
    const ch = { el, gain, panner };
    this.channels.push(ch);
    return ch;
  }

  /** Put a channel's voice at a place (Babylon axes); null: one metre in front of the ears (centred). */
  place(ch: VoiceChannel, at: Vec3 | null) {
    const q = at ?? {
      x: this.pose.position.x + this.pose.forward.x,
      y: this.pose.position.y + this.pose.forward.y,
      z: this.pose.position.z + this.pose.forward.z,
    };
    placePanner(ch.panner, q);
  }

  /** Ease a channel's loudness toward a value (time constant `tau` s). */
  level(ch: VoiceChannel, v: number, tau = FOLLOW_S) {
    const g = ch.gain.gain;
    const t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(v, t, tau);
  }

  /** Set a channel's loudness at once (a new line starts at its right volume, not from silence or from the last one's). */
  snap(ch: VoiceChannel, v: number) {
    const g = ch.gain.gain;
    g.cancelScheduledValues(this.ctx.currentTime);
    g.value = v;
  }
}

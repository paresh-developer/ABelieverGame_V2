import { FOLLOW_S, HEAR_RANGE, directionPanner, distance, distanceGain, placePanner, setListener, type ListenerPose, type Vec3 } from "./SpatialVoice";

/**
 * Sounds with a place in the world: a temple bell, a horn down the road, a dog, a pot breaking, the
 * aarti at the mandir. Each is heard from where it is: at its own volume within 2 m (the "real volume"
 * rule: standing at the aarti it is as loud as it ever was), quieter as Arjun moves away, silent at
 * its range, and panned by direction (HRTF on a desktop, equal-power on low graphics and phones).
 * The same curve as the voices (distanceGain); distance is measured from Arjun's head (or the car), the
 * ears follow the camera.
 *
 * Two kinds:
 * - a placed sound (place()): everything connected to its input is heard from one spot (which may
 *   move: pass a function). One-shots release themselves after `seconds`; long ones (the aarti) are
 *   stopped by whoever started them.
 * - an area sound (area()): the river, the sea, the traffic's hum. Its level stays the game's (by
 *   nearness, as before); this only says which way it lies. Close to it, it surrounds Arjun (no
 *   direction); further off it comes from the nearest point.
 *
 * Not placed: what Arjun himself does (his footsteps, breath, humming), the UI and karma chimes, the
 * car radio and the score.
 */

/** Default range of a world sound (m): silent beyond. */
export const SOUND_RANGE = HEAR_RANGE;
/** A one-shot's place is kept this long (s) unless it says otherwise (a bell rings out in ~3.6 s). */
export const ONE_SHOT_S = 4;

export type Where = Vec3 | (() => Vec3);

export interface PlaceOptions {
  /** silent from this distance (m) */
  range?: number;
  /** released after this long (s); Infinity: until stop() */
  seconds?: number;
}

const read = (w: Where): Vec3 => (typeof w === "function" ? w() : w);

/** A sound with a place: connect it to `input`. */
export class Placed {
  readonly input: GainNode;
  readonly panner: PannerNode;
  /** loudness by distance now (0..1) */
  gain = 1;
  /** distance from Arjun now (m); null before the ears are known */
  d: number | null = null;
  /** the world's clock time (s) after which it is let go */
  until: number;
  private stopped = false;

  constructor(
    private readonly space: WorldSound,
    public where: Where,
    dest: AudioNode,
    readonly range: number,
    seconds: number,
  ) {
    const ctx = space.ctx;
    this.input = ctx.createGain();
    this.panner = directionPanner(ctx, space.panning);
    this.input.connect(this.panner).connect(dest);
    this.until = ctx.currentTime + seconds;
    this.measure();
    // a sound starts at its right volume (not eased up from silence)
    this.input.gain.value = this.gain;
    placePanner(this.panner, read(where));
  }

  measure() {
    const e = this.space.ears;
    this.d = e ? distance(read(this.where), e) : null;
    this.gain = this.d === null ? 1 : distanceGain(this.d, this.range);
  }

  /** Every frame: follow its spot and ease to the loudness of its distance. */
  update() {
    this.measure();
    placePanner(this.panner, read(this.where));
    const g = this.input.gain;
    const t = this.space.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(this.gain, t, FOLLOW_S);
  }

  /** Let it go (after `fade` s: whatever is still sounding has time to die away). */
  stop(fade = 0) {
    if (this.stopped) return;
    this.stopped = true;
    this.until = Math.min(this.until, this.space.ctx.currentTime + fade);
  }

  /** Disconnect (called by the space once its time is up). */
  release() {
    this.stopped = true;
    try {
      this.panner.disconnect();
    } catch {
      /* already */
    }
  }
}

/** An area sound's direction (river, sea, traffic): the game keeps setting its level; this adds which way it lies. */
export class Area {
  /** what the sound connects into */
  readonly input: GainNode;
  readonly panner: PannerNode;
  private readonly dry: GainNode;
  private readonly wet: GainNode;
  /** 0: all around Arjun … 1: from one direction */
  spread = 0;

  constructor(
    private readonly space: WorldSound,
    dest: AudioNode,
  ) {
    const ctx = space.ctx;
    this.input = ctx.createGain();
    this.dry = ctx.createGain();
    this.wet = ctx.createGain();
    this.panner = directionPanner(ctx, space.panning);
    this.input.connect(this.dry).connect(dest);
    this.input.connect(this.wet).connect(this.panner).connect(dest);
    this.dry.gain.value = 1;
    this.wet.gain.value = 0;
  }

  /** How directional an area sound is from its nearest point d metres away: surrounding within 1.5 m, from one side past 7.5 m. */
  static spreadAt(d: number) {
    return Math.max(0, Math.min(1, (d - 1.5) / 6));
  }

  /** Where its nearest point is now (null: everywhere, no direction). Equal-power crossfade between all-around and directional. */
  set(at: Vec3 | null) {
    const e = this.space.ears;
    this.spread = at && e ? Area.spreadAt(Math.hypot(at.x - e.x, at.z - e.z)) : 0;
    if (at) placePanner(this.panner, at);
    const t = this.space.ctx.currentTime;
    this.dry.gain.setTargetAtTime(Math.cos((this.spread * Math.PI) / 2), t, 0.2);
    this.wet.gain.setTargetAtTime(Math.sin((this.spread * Math.PI) / 2), t, 0.2);
  }
}

/** The world's sounds in space: the ears, and every placed sound now sounding. */
export class WorldSound {
  /** where Arjun hears from (his head, or the car's cabin) */
  ears: Vec3 | null = null;
  private readonly live: Placed[] = [];
  private readonly areas: Area[] = [];

  constructor(
    readonly ctx: BaseAudioContext,
    public panning: PanningModelType = "HRTF",
  ) {}

  setPanning(m: PanningModelType) {
    this.panning = m;
    for (const p of this.live) p.panner.panningModel = m;
    for (const a of this.areas) a.panner.panningModel = m;
  }

  /** How loud a sound at `at` with this range is heard now (1 before the ears are known). */
  gainAt(at: Vec3, range = SOUND_RANGE) {
    return this.ears ? distanceGain(distance(at, this.ears), range) : 1;
  }

  /** A sound with a place, into `dest` (its bus): connect what makes the sound to the result's input. */
  place(where: Where, dest: AudioNode, opts: PlaceOptions = {}) {
    const p = new Placed(this, where, dest, opts.range ?? SOUND_RANGE, opts.seconds ?? ONE_SHOT_S);
    this.live.push(p);
    return p;
  }

  area(dest: AudioNode) {
    const a = new Area(this, dest);
    this.areas.push(a);
    return a;
  }

  /** Every frame: the ears follow the camera (pose) and Arjun (ears); every placed sound follows. */
  update(pose: ListenerPose | null, ears: Vec3 | null) {
    if (ears) this.ears = ears;
    if (pose) setListener(this.ctx, pose);
    const now = this.ctx.currentTime;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i];
      if (now >= p.until) {
        p.release();
        this.live.splice(i, 1);
      } else p.update();
    }
  }

  /** How many placed sounds are sounding (for the logs). */
  get count() {
    return this.live.length;
  }

  /** The placed sounds now, for logs: distance and gain. */
  debug() {
    return this.live.map((p) => ({ d: p.d === null ? null : Math.round(p.d * 100) / 100, gain: Math.round(p.gain * 1000) / 1000, node: Math.round(p.input.gain.value * 1000) / 1000, range: p.range }));
  }
}

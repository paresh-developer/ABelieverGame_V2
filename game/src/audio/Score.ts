/**
 * The background score: the game's own music tracks (game/public/assets/music), played as a
 * shuffled playlist, one after another with a short fade between them.
 *
 * Tracks are streamed through an <audio> element into the Web Audio graph (MediaElementSource), so
 * a 6 MB MP3 is never decoded whole into memory: important on low-memory phones. The element is
 * paused while the score is silent (menus with music off, the aarti, meditation, a blaring radio),
 * and picks up where it left off.
 */

import { adminSettings } from "../admin/settings";

const TRACKS = ["abstract_ambient_beauty.mp3", "ocean.mp3", "vibes_of_nature.mp3", "inspirational.mp3"];

/** Loudness of the score at level 1 (it sits under the town, the voices and the bells). */
const VOLUME = 0.32;
/** Seconds of fade at the end of a track and the start of the next. */
const FADE = 2.5;

export class Score {
  private out: GainNode;
  private trackGain: GainNode;
  private audio: HTMLAudioElement;
  private level = 0;
  private order: string[] = [];
  private idx = -1;
  private timer: number;
  private pauseAt = 0;
  /** Loudness multiplier from the admin page (1 = as shipped). */
  private volume = adminSettings().music;

  constructor(
    private ctx: AudioContext,
    dest: AudioNode,
  ) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(dest);
    this.trackGain = ctx.createGain();
    this.trackGain.gain.value = 1;
    this.trackGain.connect(this.out);
    this.audio = new Audio();
    this.audio.preload = "auto";
    ctx.createMediaElementSource(this.audio).connect(this.trackGain);
    this.audio.addEventListener("ended", () => this.nextTrack());
    this.audio.addEventListener("error", () => setTimeout(() => this.nextTrack(), 1000));
    this.nextTrack(false);
    this.timer = window.setInterval(() => this.tick(), 250);
  }

  /** 0..1, smoothed. At 0 the track fades out and pauses. */
  set(level: number) {
    level = Math.max(0, Math.min(1, level));
    if (Math.abs(level - this.level) < 0.01) return;
    const now = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(level * VOLUME * this.volume, now, level > this.level ? 1.2 : 0.5);
    if (level > 0) {
      this.pauseAt = 0;
      if (this.audio.paused) void this.audio.play().catch(() => {});
    } else this.pauseAt = performance.now() + 3000; // once faded out
    this.level = level;
  }

  /** Change the loudness multiplier live (the admin page's Music volume). */
  setVolume(v: number) {
    this.volume = Math.max(0, v);
    this.out.gain.setTargetAtTime(this.level * VOLUME * this.volume, this.ctx.currentTime, 0.2);
  }

  dispose() {
    clearInterval(this.timer);
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.out.disconnect();
  }

  private tick() {
    if (this.pauseAt && performance.now() > this.pauseAt) {
      this.pauseAt = 0;
      this.audio.pause();
    }
    // fade the last seconds of a track out, so it never ends on a cut
    const a = this.audio;
    if (!a.paused && a.duration > FADE * 2 && a.duration - a.currentTime < FADE) {
      this.trackGain.gain.setTargetAtTime(0, this.ctx.currentTime, FADE / 4);
    }
  }

  /** The next track of a shuffled order; a new shuffle each time round (never the same twice running). */
  private nextTrack(play = true) {
    this.idx++;
    if (this.idx >= this.order.length) {
      const last = this.order[this.order.length - 1];
      this.order = [...TRACKS].sort(() => Math.random() - 0.5);
      if (this.order[0] === last && this.order.length > 1) this.order.push(this.order.shift()!);
      this.idx = 0;
    }
    this.audio.src = `assets/music/${this.order[this.idx]}`;
    const now = this.ctx.currentTime;
    this.trackGain.gain.cancelScheduledValues(now);
    this.trackGain.gain.setValueAtTime(0, now);
    this.trackGain.gain.setTargetAtTime(1, now, FADE / 4);
    if (play && this.level > 0) void this.audio.play().catch(() => {});
  }
}

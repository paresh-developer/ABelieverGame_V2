/**
 * The background score: every track in the project's music folder (BelieverGame/music: drop an
 * MP3, OGG, M4A or WAV in there and it is part of the game), played as a shuffled playlist, one
 * after another with a short fade between them. The admin page can leave tracks out, play one now
 * or skip to the next.
 *
 * Tracks are streamed through an <audio> element into the Web Audio graph (MediaElementSource), so
 * a 6 MB MP3 is never decoded whole into memory: important on low-memory phones. The element is
 * paused while the score is silent (menus with music off, the aarti, meditation, a blaring radio),
 * and picks up where it left off.
 */

import { adminSettings } from "../admin/settings";

const FILES = import.meta.glob("../../../music/*.{mp3,ogg,m4a,wav,opus}", { eager: true, query: "?url", import: "default" }) as Record<string, string>;
/** The tracks, by name (the file name without its extension), in name order. */
export const TRACKS = Object.entries(FILES)
  .map(([path, url]) => ({ name: path.split("/").pop()!.replace(/\.[^.]+$/, ""), url }))
  .sort((a, b) => a.name.localeCompare(b.name));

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
  /** Tracks left out of the playlist (admin page). */
  private off = new Set(adminSettings().musicOff);
  /** Name of the track loaded now (null: none). */
  current: string | null = null;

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

  /** Leave these tracks out (the admin page's track switches). The one playing finishes unless it was switched off. */
  setOff(names: string[]) {
    this.off = new Set(names);
    this.order = [];
    if (this.current && this.off.has(this.current)) this.nextTrack();
  }

  /** Play this track now (it joins the playlist if it was off). */
  playNow(name: string) {
    const t = TRACKS.find((x) => x.name === name);
    if (!t) return;
    this.off.delete(name);
    this.load(t.name, t.url, true);
  }

  /** Skip to the next track of the playlist. */
  skip() {
    this.nextTrack();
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
    const on = TRACKS.filter((t) => !this.off.has(t.name)).map((t) => t.name);
    if (!on.length) {
      // every track switched off: silence
      this.current = null;
      this.audio.pause();
      this.audio.removeAttribute("src");
      return;
    }
    this.idx++;
    if (this.idx >= this.order.length) {
      this.order = [...on].sort(() => Math.random() - 0.5);
      if (this.order[0] === this.current && this.order.length > 1) this.order.push(this.order.shift()!);
      this.idx = 0;
    }
    const t = TRACKS.find((x) => x.name === this.order[this.idx])!;
    this.load(t.name, t.url, play);
  }

  private load(name: string, url: string, play: boolean) {
    this.current = name;
    this.audio.src = url;
    const now = this.ctx.currentTime;
    this.trackGain.gain.cancelScheduledValues(now);
    this.trackGain.gain.setValueAtTime(0, now);
    this.trackGain.gain.setTargetAtTime(1, now, FADE / 4);
    if (play && this.level > 0) void this.audio.play().catch(() => {});
  }
}

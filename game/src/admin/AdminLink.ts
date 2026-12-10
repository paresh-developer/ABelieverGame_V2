import { type StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import type { PersonModel } from "../npc/PersonModel";
import type { Game } from "../core/Game";
import { HOLD_HAND, REST_HAND } from "../npc/PersonModel";
import type { Npc } from "../npc/Npc";
import { TRACKS } from "../audio/Score";
import { nightEnabled, setNightEnabled } from "../i18n/lang";
import { CHANNEL, FOCUS, GAIT, POSES, SFX, WHO, type AdminMsg, type PanelState } from "./protocol";
import { adminSettings } from "./settings";
import { retintAtlas } from "./skinShift";

/**
 * The game's end of the admin page: listens for the panel in another tab and applies what it shows,
 * live, to this game. Until a panel speaks it does nothing; when the panel closes, the game goes
 * back to its saved settings and its own camera.
 */
export class AdminLink {
  private ch: BroadcastChannel;
  private st: PanelState | null = null;
  private pose = "";
  private skin = "";
  private music = NaN;
  private off = "";
  private sfx = "";
  /** Arjun's hand-hold was started by the panel (and is the panel's to end). */
  private holding = false;
  /** The model whose face the panel holds. */
  private faced: PersonModel | null = null;
  private skinBusy = false;
  private skinAgain = false;

  constructor(private game: Game) {
    this.ch = new BroadcastChannel(CHANNEL);
    this.ch.onmessage = (e: MessageEvent<AdminMsg>) => this.on(e.data);
    this.send({ type: "hello" });
    game.scene.onBeforeRenderObservable.add(() => this.frame());
  }

  private send(m: AdminMsg) {
    this.ch.postMessage(m);
  }

  private on(m: AdminMsg) {
    const g = this.game;
    switch (m.type) {
      case "ping":
        this.here();
        break;
      case "express":
        if (this.st) this.subject(this.st.who)?.model.express(m.kind, 2.5);
        break;
      case "sfx":
        g.audio.sample(m.sample);
        break;
      case "music":
        if (m.play) g.audio.score?.playNow(m.play);
        if (m.skip) g.audio.score?.skip();
        setTimeout(() => this.here(), 100);
        break;
      case "state": {
        const { type: _, ...st } = m;
        this.st = st;
        if (st.pose !== this.pose) this.setPose(st.pose);
        const skin = `${st.s.skin.tone},${st.s.skin.warm}`;
        if (skin !== this.skin) {
          this.skin = skin;
          void this.retint();
        }
        if (st.s.music !== this.music) {
          this.music = st.s.music;
          g.audio.score?.setVolume(st.s.music);
        }
        const sfx = JSON.stringify(st.s.sfx ?? {});
        if (sfx !== this.sfx && st.s.sfx) {
          this.sfx = sfx;
          for (const [k] of SFX) g.audio.setSfx(k, st.s.sfx[k]);
        }
        const off = (st.s.musicOff ?? []).join("|");
        if (off !== this.off) {
          this.off = off;
          g.audio.score?.setOff(st.s.musicOff ?? []);
        }
        break;
      }
      case "night":
        setNightEnabled(m.on);
        g.hud.syncNight();
        this.here();
        break;
      case "reload":
        location.reload();
        break;
      case "bye":
        this.release();
        break;
    }
  }

  private here() {
    const playing = this.game.audio.score?.current ?? null;
    this.send({ type: "here", night: nightEnabled(), tracks: TRACKS.map((t) => t.name), playing });
  }

  /** The panel closed: saved hands, skin and music, the game's camera, Arjun free again. */
  private release() {
    if (!this.st) return;
    this.st = null;
    this.pose = "";
    const g = this.game;
    const saved = adminSettings();
    Object.assign(REST_HAND, saved.hands);
    if (`${saved.skin.tone},${saved.skin.warm}` !== this.skin) {
      this.skin = `${saved.skin.tone},${saved.skin.warm}`;
      void this.retint();
    }
    this.music = saved.music;
    g.audio.score?.setVolume(saved.music);
    Object.assign(HOLD_HAND, saved.grip);
    this.off = saved.musicOff.join("|");
    this.sfx = JSON.stringify(saved.sfx);
    for (const [k] of SFX) g.audio.setSfx(k, saved.sfx[k]);
    g.audio.score?.setOff(saved.musicOff);
    const m = g.player?.model;
    if (m) {
      m.tune = null;
      m.stopAnticNow();
      if (this.holding) m.holdHand = 0;
      m.forceSpeed = null;
    }
    if (this.faced) this.faced.faceTune = null;
    this.faced = null;
    this.holding = false;
    if ((g.cam.override as { hands?: boolean } | null)?.hands) g.cam.override = null;
  }

  private setPose(name: string) {
    this.pose = name;
    const kind = POSES.find((x) => x[0] === name)?.[1];
    const m = this.game.player?.model;
    if (!m) return;
    m.stopAnticNow();
    m.forceSpeed = kind && kind in GAIT ? GAIT[kind] : null;
    if (this.holding && kind !== "holdHand") {
      m.holdHand = 0;
      this.holding = false;
    }
    if (kind === "holdHand") {
      if (m.holdHand === 0) {
        m.holdHand = 1; // his right hand, as when he walks Dadi across
        this.holding = true;
      }
    } else if (kind && !(kind in GAIT)) m.doAntic(kind as Exclude<typeof kind, "holdHand" | "walk" | "run">);
  }

  /** The character the close-up camera looks at. */
  private subject(name: string): { model: PersonModel; position: Vector3; yaw: number } | null {
    const g = this.game;
    if (name === "Arjun" || !WHO.includes(name)) return g.player;
    const ms = g.mission;
    const npc: Npc | undefined =
      name === "Pandit-ji" ? ms.priest
      : name === "Dadi" ? ms.dadi
      : name === "Sadhu" ? ms.sadhu
      : name === "Chaiwala" ? ms.chaiwala
      : g.peds.walkers.find((w) => w.role === "poor" && w.npc.model.sitIdle === "poor")?.npc;
    return npc ?? null;
  }

  /** Re-colour Arjun's texture (one pass at a time; a change during a pass runs once more after it). */
  private async retint() {
    if (this.skinBusy) {
      this.skinAgain = true;
      return;
    }
    this.skinBusy = true;
    try {
      const mat = this.game.scene.getMaterialByName("arjun_atlas") as StandardMaterial | null;
      const s = this.st?.s.skin ?? adminSettings().skin;
      if (mat) await retintAtlas(this.game.scene, mat, s.tone, s.warm);
    } finally {
      this.skinBusy = false;
    }
    if (this.skinAgain) {
      this.skinAgain = false;
      void this.retint();
    }
  }

  private frame() {
    const st = this.st;
    const g = this.game;
    const m = g.player?.model;
    if (!st || !m || !g.player.enabled) return;
    const kind = POSES.find((x) => x[0] === st.pose)?.[1];
    // the sliders shape everyone's relaxed hand, and the hand that holds Dadi's
    Object.assign(REST_HAND, st.s.hands);
    Object.assign(HOLD_HAND, st.s.grip);
    if (kind === undefined) {
      // play normally: nothing else is held
      m.tune = null;
    } else {
      // a warm-up plays on a loop while it is picked; standing (and holding a hand) stays still
      if (kind && kind !== "holdHand" && !(kind in GAIT)) {
        if (!m.anticKind) m.doAntic(kind as Exclude<typeof kind, "holdHand" | "walk" | "run">);
      } else if (!(kind && kind in GAIT)) m.holdStill();
      // the sliders shape the held pose only: holding Dadi's hand, gripping and gestures keep their own hands
      const t: Record<string, number> = {};
      for (const k of st.touched) t[`${k}L`] = t[`${k}R`] = st.s.hands[k as keyof typeof st.s.hands];
      m.tune = st.touched.length && kind !== "holdHand" && !(kind && kind in GAIT) && m.holdHand === 0 && (m.anticKind ?? null) === kind ? t : null;
    }
    const who = this.subject(st.who);
    // the face sliders hold the face of whoever the camera looks at
    const fm = st.face && who ? who.model : null;
    if (this.faced && this.faced !== fm) this.faced.faceTune = null;
    if (fm) fm.faceTune = st.face;
    this.faced = fm;
    // Arjun's close-up only while he holds a pose; anyone else's whenever a view is picked
    if (st.view === null || !who || (who === g.player && kind === undefined)) {
      if ((g.cam.override as { hands?: boolean } | null)?.hands) g.cam.override = null;
      return;
    }
    const focus = FOCUS[st.focus] ?? FOCUS[0];
    const hands = who.model.root.getDescendants(false, (n) => n instanceof TransformNode && focus[1].test(n.name)) as TransformNode[];
    const target = hands.length
      ? hands.reduce((a, n) => a.addInPlace(n.getAbsolutePosition()), new Vector3()).scaleInPlace(1 / hands.length)
      : who.position.add(new Vector3(0, 0.9, 0));
    const yaw = who.yaw + st.view;
    // one hand: come in closer (half the distance) and aim at the fingers, a little below the wrist
    const d = st.focus ? st.zoom * 0.5 : st.zoom;
    if (st.focus) target.y -= 0.06;
    const pos = target.add(new Vector3(Math.sin(yaw) * d, 0.12 + d * 0.1, Math.cos(yaw) * d));
    g.cam.override = Object.assign({ pos, target }, { hands: true });
  }
}

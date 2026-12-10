import { type StandardMaterial, TransformNode, Vector3 } from "@babylonjs/core";
import type { Game } from "../core/Game";
import type { Antic } from "../npc/PersonModel";
import { REST_HAND } from "../npc/PersonModel";
import { type AdminSettings, BUILT_IN, adminSettings, clearAdminSettings, saveAdminSettings } from "../admin/settings";
import { retintAtlas } from "../admin/skinShift";
import { nightEnabled, setNightEnabled } from "../i18n/lang";

/**
 * The admin panel: everything tunable by eye, live in the running game.
 *  - admin.html shows the game on the left and this panel on the right (the panel's code runs in
 *    the game's own page, so it drives the same Babylon scene);
 *  - ?hands puts the same panel over the game.
 * Hands: pose, close-up camera and sliders for everyone's relaxed hand. Skin: Arjun's tone and
 * warmth. World: night and music loudness. "Save as game defaults" keeps it all in this browser,
 * and the game starts with it from then on; "Copy values" gives the numbers to make them built-in.
 */

const SLIDERS: { key: keyof AdminSettings["hands"]; label: string; min: number; max: number }[] = [
  { key: "wt", label: "↻ Rotate hand", min: -2, max: 2 },
  { key: "c", label: "Finger curl (open → fist)", min: -0.3, max: 1 },
  { key: "fs", label: "Finger spread (together → fanned)", min: -1, max: 1 },
  { key: "t", label: "Thumb curl", min: 0, max: 1 },
  { key: "i", label: "Index finger extra curl", min: -0.6, max: 0.8 },
  { key: "wf", label: "Wrist bend (back → palm)", min: -0.6, max: 0.8 },
  { key: "wd", label: "Wrist side (thumb ↔ little finger)", min: -1, max: 0.6 },
];

/** Pose to hold while tuning (undefined: leave Arjun alone and just play). */
const POSES: [string, Antic | null | undefined][] = [
  ["Play normally", undefined],
  ["Standing", null],
  ["Arm circles", "armCircles"],
  ["Side bend", "sideBend"],
  ["Toe touch", "toeTouch"],
  ["Stretch", "stretch"],
  ["Twist", "twist"],
  ["Knee lift", "kneeLift"],
  ["Garba", "garba"],
];

const VIEWS: [string, number | null][] = [
  ["Front", 0],
  ["Back", Math.PI],
  ["Left", Math.PI / 2],
  ["Right", -Math.PI / 2],
  ["Game camera", null],
];

const FOCUS: [string, RegExp][] = [
  ["Both hands", /(^|_)hand_[lr]$/],
  ["Left hand", /(^|_)hand_l$/],
  ["Right hand", /(^|_)hand_r$/],
];

const BTN = "flex:1 1 auto;padding:5px 7px;border:0;border-radius:6px;font:12px system-ui;cursor:pointer;color:#2a1c12";

export class AdminPanel {
  private s: AdminSettings = adminSettings();
  /** Hand sliders moved since the page opened (only these shape the pose being tuned). */
  private touched = new Set<string>();
  private pose = "Standing";
  private view: number | null = 0;
  private focus = 0;
  private zoom = 1.1;
  private doc: Document;
  private root: HTMLElement;
  private out!: HTMLPreElement;
  private status!: HTMLDivElement;
  private skinBusy = false;
  private skinAgain = false;

  constructor(
    private game: Game,
    host?: HTMLElement,
  ) {
    this.doc = host?.ownerDocument ?? document;
    if (host) {
      host.replaceChildren(); // (the game page reloaded: start the panel afresh)
      this.root = host;
      this.root.style.cssText += ";color:#f6ead8;font:13px system-ui,sans-serif;padding:12px 14px;box-sizing:border-box";
    } else {
      this.pose = "Standing";
      this.root = this.doc.createElement("div");
      this.root.style.cssText =
        "position:fixed;right:8px;top:8px;z-index:50;width:300px;max-height:calc(100vh - 16px);overflow:auto;" +
        "background:rgba(40,28,20,.9);color:#f6ead8;font:13px system-ui,sans-serif;padding:10px 12px;border-radius:10px;" +
        "box-shadow:0 4px 18px rgba(0,0,0,.4)";
      // keep clicks and drags on the panel away from the game (camera, pointer lock)
      for (const ev of ["pointerdown", "pointerup", "click", "wheel", "touchstart"]) this.root.addEventListener(ev, (e) => e.stopPropagation());
      this.doc.body.appendChild(this.root);
    }
    this.build();
    if (this.s.music !== BUILT_IN.music) this.game.audio.score?.setVolume(this.s.music);
    const tick = () => {
      this.frame();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  // ------------------------------------------------------------------ building blocks

  private el<K extends keyof HTMLElementTagNameMap>(tag: K, css = "", text = ""): HTMLElementTagNameMap[K] {
    const e = this.doc.createElement(tag);
    if (css) e.style.cssText = css;
    if (text) e.textContent = text;
    return e;
  }

  private heading(t: string) {
    this.root.appendChild(this.el("div", "font-weight:700;font-size:14px;margin:14px 0 4px;color:#f0b45a", t));
  }

  private cap(t: string) {
    this.root.appendChild(this.el("div", "opacity:.8;margin-top:6px", t));
  }

  private row(labels: string[], on: (i: number) => void, active: () => number) {
    const r = this.el("div", "display:flex;flex-wrap:wrap;gap:4px;margin:4px 0 6px");
    const bs = labels.map((l, i) => {
      const b = this.el("button", BTN, l);
      b.onclick = () => {
        on(i);
        paint();
      };
      r.appendChild(b);
      return b;
    });
    const paint = () => bs.forEach((b, i) => (b.style.background = i === active() ? "#f0b45a" : "#e9dcc8"));
    paint();
    this.root.appendChild(r);
  }

  private slider(label: string, min: number, max: number, value: number, on: (v: number) => void, step = 0.01) {
    const lab = this.el("div", "display:flex;justify-content:space-between;margin-top:8px");
    const val = this.el("span", "font-variant-numeric:tabular-nums;opacity:.85", value.toFixed(2));
    lab.append(this.el("span", "", label), val);
    const inp = this.el("input", "width:100%");
    inp.type = "range";
    inp.min = String(min);
    inp.max = String(max);
    inp.step = String(step);
    inp.value = String(value);
    inp.oninput = () => {
      val.textContent = (+inp.value).toFixed(2);
      on(+inp.value);
      this.show();
    };
    this.root.append(lab, inp);
  }

  private build() {
    this.root.appendChild(this.el("div", "font-weight:800;font-size:16px", "⚙ A Believer: admin"));
    this.root.appendChild(
      this.el("div", "opacity:.75;font-size:12px;margin-top:2px", "Changes show live. Save as game defaults to keep them."),
    );

    // ---- hands
    this.heading("✋ Hands (everyone's relaxed hand)");
    this.cap("Hold a pose");
    this.row(POSES.map((x) => x[0]), (i) => this.setPose(i), () => POSES.findIndex((x) => x[0] === this.pose));
    this.cap("Look from");
    this.row(VIEWS.map((x) => x[0]), (i) => (this.view = VIEWS[i][1]), () => VIEWS.findIndex((x) => x[1] === this.view));
    this.cap("Close-up on");
    this.row(FOCUS.map((x) => x[0]), (i) => (this.focus = i), () => this.focus);
    this.slider("Camera distance", 0.6, 3, this.zoom, (v) => (this.zoom = v), 0.05);
    for (const sl of SLIDERS) {
      this.slider(sl.label, sl.min, sl.max, this.s.hands[sl.key], (v) => {
        this.s.hands[sl.key] = v;
        this.touched.add(sl.key);
      });
    }

    // ---- skin
    this.heading("🎨 Arjun's skin");
    this.slider("Skin tone (lighter → darker)", -1, 1, this.s.skin.tone, (v) => {
      this.s.skin.tone = v;
      void this.retint();
    });
    this.slider("Skin warmth (cooler → warmer)", -1, 1, this.s.skin.warm, (v) => {
      this.s.skin.warm = v;
      void this.retint();
    });

    // ---- world
    this.heading("🌙 World");
    this.row(["Day", "Night"], (i) => {
      setNightEnabled(i === 1);
      this.game.hud.syncNight();
    }, () => (nightEnabled() ? 1 : 0));
    this.slider("Music volume", 0, 2, this.s.music, (v) => {
      this.s.music = v;
      this.game.audio.score?.setVolume(v);
    });

    // ---- keep
    this.heading("💾 Keep");
    const btns = this.el("div", "display:flex;flex-wrap:wrap;gap:6px;margin-top:4px");
    const mk = (t: string, f: () => void, bg = "#e9dcc8") => {
      const b = this.el("button", BTN + ";padding:7px;background:" + bg, t);
      b.onclick = f;
      btns.appendChild(b);
      return b;
    };
    mk("Save as game defaults", () => {
      saveAdminSettings(this.s);
      this.say("Saved. Reload the game to see the hands on every character.");
    }, "#f0b45a");
    mk("Reload game", () => location.reload());
    mk("Back to built-in", () => {
      clearAdminSettings();
      location.reload();
    });
    const copy = mk("Copy values", () => {
      navigator.clipboard?.writeText(this.text()).then(
        () => (copy.textContent = "Copied ✓"),
        () => (copy.textContent = "Select the text below"),
      );
      setTimeout(() => (copy.textContent = "Copy values"), 1800);
    });
    this.root.appendChild(btns);
    this.status = this.el("div", "min-height:16px;margin-top:6px;color:#bfe3a5;font-size:12px");
    this.root.appendChild(this.status);
    this.out = this.el(
      "pre",
      "white-space:pre-wrap;user-select:text;background:rgba(0,0,0,.3);padding:6px;border-radius:6px;margin:6px 0 0;font:11px ui-monospace,monospace",
    );
    this.root.appendChild(this.out);
    this.show();
    if (this.s.skin.tone || this.s.skin.warm) this.say("Arjun's saved skin shift is on.");
  }

  private say(t: string) {
    this.status.textContent = t;
  }

  private text() {
    const r = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +v.toFixed(2)]));
    return `pose: ${this.pose}\nhands: ${JSON.stringify(r(this.s.hands))}\nskin: ${JSON.stringify(r(this.s.skin))}\nmusic: ${this.s.music.toFixed(2)}`;
  }

  private show() {
    this.out.textContent = this.text();
  }

  // ------------------------------------------------------------------ live effects

  private setPose(i: number) {
    const [name, kind] = POSES[i];
    this.pose = name;
    const m = this.game.player?.model;
    if (!m) return;
    m.stopAnticNow();
    if (kind) m.doAntic(kind);
    if (kind === undefined) this.view = null;
  }

  /** Re-colour Arjun's texture (one pass at a time; a move during a pass runs once more after it). */
  private async retint() {
    if (this.skinBusy) {
      this.skinAgain = true;
      return;
    }
    this.skinBusy = true;
    try {
      const mat = this.game.scene.getMaterialByName("arjun_atlas") as StandardMaterial | null;
      if (mat) await retintAtlas(this.game.scene, mat, this.s.skin.tone, this.s.skin.warm);
    } finally {
      this.skinBusy = false;
    }
    if (this.skinAgain) {
      this.skinAgain = false;
      void this.retint();
    }
  }

  private frame() {
    const g = this.game;
    const m = g.player?.model;
    if (!m || !g.player.enabled) return;
    const kind = POSES.find((x) => x[0] === this.pose)?.[1];
    if (kind === undefined) {
      // play normally: the sliders still shape every relaxed hand, nothing else is held
      m.tune = null;
      Object.assign(REST_HAND, this.s.hands);
    } else {
      // a warm-up plays on a loop while it is picked; standing stays standing
      if (kind) {
        if (!m.anticKind) m.doAntic(kind);
      } else m.holdStill();
      // the sliders shape the held pose only: holding Dadi's hand, gripping and gestures keep their own hands
      const t: Record<string, number> = {};
      for (const k of this.touched) t[`${k}L`] = t[`${k}R`] = this.s.hands[k as keyof AdminSettings["hands"]];
      m.tune = this.touched.size && m.holdHand === 0 && (m.anticKind ?? null) === kind ? t : null;
    }
    if (this.view === null) {
      if (g.cam.override && (g.cam.override as { hands?: boolean }).hands) g.cam.override = null;
      return;
    }
    const hands = m.root.getDescendants(false, (n) => n instanceof TransformNode && FOCUS[this.focus][1].test(n.name)) as TransformNode[];
    const target = hands.length
      ? hands.reduce((a, n) => a.addInPlace(n.getAbsolutePosition()), new Vector3()).scaleInPlace(1 / hands.length)
      : g.player.position.add(new Vector3(0, 0.9, 0));
    const yaw = g.player.yaw + this.view;
    // one hand: come in closer (half the distance) and aim at the fingers, a little below the wrist
    const d = this.focus ? this.zoom * 0.5 : this.zoom;
    if (this.focus) target.y -= 0.06;
    const pos = target.add(new Vector3(Math.sin(yaw) * d, 0.12 + d * 0.1, Math.cos(yaw) * d));
    g.cam.override = Object.assign({ pos, target }, { hands: true });
  }
}

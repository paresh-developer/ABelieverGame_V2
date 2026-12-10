import { DynamicTexture, StandardMaterial, Texture, TransformNode, Vector3 } from "@babylonjs/core";
import type { Game } from "../core/Game";
import type { Antic } from "../npc/PersonModel";

/**
 * Hand-tuning panel (open the game with ?hands in the address). Sliders set Arjun's finger and
 * wrist values live on both hands; pose and camera buttons show the hands close up in every
 * situation; "Copy values" puts the settings on the clipboard to send back, so the defaults can be
 * set to exactly what looked right.
 */
const SLIDERS: { key: string; label: string; min: number; max: number; base: number }[] = [
  { key: "wt", label: "↻ Rotate hand", min: -2, max: 2, base: -0.47 },
  { key: "c", label: "Finger curl (open → fist)", min: -0.3, max: 1, base: -0.05 },
  { key: "fs", label: "Finger spread (together → fanned)", min: -1, max: 1, base: -0.98 },
  { key: "t", label: "Thumb curl", min: 0, max: 1, base: 0.3 },
  { key: "i", label: "Index finger extra curl", min: -0.6, max: 0.8, base: 0 },
  { key: "wf", label: "Wrist bend (back → palm)", min: -0.6, max: 0.8, base: 0.08 },
  { key: "wd", label: "Wrist side (thumb ↔ little finger)", min: -1, max: 0.6, base: -0.45 },
];

const POSES: [string, Antic | null][] = [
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

/**
 * Shift the skin in a baked character atlas, leaving clothes and hair alone. Skin is told apart by
 * colour: orange-brown hue (about 15..45 degrees), moderate saturation (the rust shirt is redder and
 * more saturated; hair, trousers and teeth are grey). tone: -1 lighter .. +1 darker; warm: -1 cooler
 * .. +1 warmer. The same maths bakes the chosen values into the files (scripts/skin_shift.py).
 */
export function shiftSkin(src: Uint8ClampedArray, dst: Uint8ClampedArray, tone: number, warm: number) {
  const sm = (a: number, b: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const k = Math.pow(2, -tone * 0.7);
  for (let i = 0; i < src.length; i += 4) {
    const r = src[i] / 255, g = src[i + 1] / 255, b = src[i + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    const v = mx, sat = mx ? d / mx : 0;
    let h = 0;
    if (d) h = 60 * (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4);
    const w = sm(12, 20, h) * (1 - sm(40, 50, h)) * sm(0.12, 0.22, sat) * (1 - sm(0.58, 0.68, sat)) * sm(0.08, 0.16, v);
    if (w <= 0) {
      dst[i] = src[i]; dst[i + 1] = src[i + 1]; dst[i + 2] = src[i + 2]; dst[i + 3] = src[i + 3];
      continue;
    }
    const v2 = Math.min(1, v * k);
    const s2 = Math.max(0, Math.min(1, sat * (1 + 0.2 * tone + 0.15 * warm)));
    const h2 = (((h - warm * 7) % 360) + 360) % 360;
    const c = v2 * s2, x = c * (1 - Math.abs(((h2 / 60) % 2) - 1)), m = v2 - c;
    const [r1, g1, b1] = h2 < 60 ? [c, x, 0] : h2 < 120 ? [x, c, 0] : h2 < 180 ? [0, c, x] : h2 < 240 ? [0, x, c] : h2 < 300 ? [x, 0, c] : [c, 0, x];
    dst[i] = src[i] + ((r1 + m) * 255 - src[i]) * w;
    dst[i + 1] = src[i + 1] + ((g1 + m) * 255 - src[i + 1]) * w;
    dst[i + 2] = src[i + 2] + ((b1 + m) * 255 - src[i + 2]) * w;
    dst[i + 3] = src[i + 3];
  }
}

export class HandTuner {
  private touched = new Set<string>();
  private values: Record<string, number> = {};
  private pose: string = "Standing";
  private view: number | null = 0;
  private focus = 0;
  private zoom = 1.1;
  private out!: HTMLPreElement;

  constructor(private game: Game) {
    for (const s of SLIDERS) this.values[s.key] = s.base;
    this.build();
    const tick = () => {
      this.frame();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  private build() {
    const p = document.createElement("div");
    p.style.cssText =
      "position:fixed;right:8px;top:8px;z-index:50;width:290px;max-height:calc(100vh - 16px);overflow:auto;" +
      "background:rgba(40,28,20,.88);color:#f6ead8;font:13px system-ui,sans-serif;padding:10px 12px;border-radius:10px;" +
      "box-shadow:0 4px 18px rgba(0,0,0,.4)";
    // keep clicks and drags on the panel away from the game (camera, pointer lock)
    for (const ev of ["pointerdown", "pointerup", "click", "wheel", "touchstart"]) p.addEventListener(ev, (e) => e.stopPropagation());
    const h = document.createElement("div");
    h.textContent = "✋ Hand tuning (both hands)";
    h.style.cssText = "font-weight:700;font-size:14px;margin-bottom:6px";
    p.appendChild(h);

    const row = (labels: string[], on: (i: number) => void, active: () => number) => {
      const r = document.createElement("div");
      r.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;margin:4px 0 8px";
      const bs = labels.map((l, i) => {
        const b = document.createElement("button");
        b.textContent = l;
        b.style.cssText = "flex:1 1 auto;padding:4px 6px;border:0;border-radius:6px;font:12px system-ui;cursor:pointer";
        b.onclick = () => {
          on(i);
          paint();
        };
        r.appendChild(b);
        return b;
      });
      const paint = () => bs.forEach((b, i) => (b.style.background = i === active() ? "#f0b45a" : "#e9dcc8"));
      paint();
      p.appendChild(r);
    };
    const cap = (t: string) => {
      const d = document.createElement("div");
      d.textContent = t;
      d.style.cssText = "opacity:.8;margin-top:4px";
      p.appendChild(d);
    };

    cap("Pose");
    row(POSES.map((x) => x[0]), (i) => this.setPose(i), () => POSES.findIndex((x) => x[0] === this.pose));
    cap("Look from");
    row(VIEWS.map((x) => x[0]), (i) => (this.view = VIEWS[i][1]), () => VIEWS.findIndex((x) => x[1] === this.view));
    cap("Close-up on");
    row(FOCUS.map((x) => x[0]), (i) => (this.focus = i), () => this.focus);

    const zoom = document.createElement("input");
    zoom.type = "range";
    zoom.min = "0.6";
    zoom.max = "3";
    zoom.step = "0.05";
    zoom.value = String(this.zoom);
    zoom.style.width = "100%";
    zoom.oninput = () => (this.zoom = +zoom.value);
    cap("Camera distance");
    p.appendChild(zoom);

    for (const s of SLIDERS) {
      const lab = document.createElement("div");
      lab.style.cssText = "display:flex;justify-content:space-between;margin-top:8px";
      const name = document.createElement("span");
      name.textContent = s.label;
      const val = document.createElement("span");
      val.style.cssText = "font-variant-numeric:tabular-nums;opacity:.85";
      lab.append(name, val);
      const inp = document.createElement("input");
      inp.type = "range";
      inp.min = String(s.min);
      inp.max = String(s.max);
      inp.step = "0.01";
      inp.value = String(s.base);
      inp.style.width = "100%";
      const show = () => (val.textContent = this.touched.has(s.key) ? (+inp.value).toFixed(2) : "game");
      inp.oninput = () => {
        this.values[s.key] = +inp.value;
        this.touched.add(s.key);
        show();
        this.apply();
      };
      show();
      p.append(lab, inp);
      (this.resets ??= []).push(() => {
        inp.value = String(s.base);
        show();
      });
    }

    const skinHead = document.createElement("div");
    skinHead.textContent = "Arjun's skin";
    skinHead.style.cssText = "font-weight:700;margin-top:12px";
    p.appendChild(skinHead);
    for (const [key, label] of [["tone", "Skin tone (lighter → darker)"], ["warm", "Skin warmth (cooler → warmer)"]] as const) {
      const lab = document.createElement("div");
      lab.style.cssText = "display:flex;justify-content:space-between;margin-top:8px";
      const name = document.createElement("span");
      name.textContent = label;
      const val = document.createElement("span");
      val.style.cssText = "font-variant-numeric:tabular-nums;opacity:.85";
      val.textContent = "game";
      lab.append(name, val);
      const inp = document.createElement("input");
      inp.type = "range";
      inp.min = "-1";
      inp.max = "1";
      inp.step = "0.01";
      inp.value = "0";
      inp.style.width = "100%";
      inp.oninput = () => {
        this.skin[key] = +inp.value;
        this.skinMoved = true;
        val.textContent = (+inp.value).toFixed(2);
        void this.retint();
        this.apply();
      };
      p.append(lab, inp);
    }

    const btns = document.createElement("div");
    btns.style.cssText = "display:flex;gap:6px;margin-top:10px";
    const mk = (t: string, f: () => void) => {
      const b = document.createElement("button");
      b.textContent = t;
      b.style.cssText = "flex:1;padding:6px;border:0;border-radius:6px;background:#e9dcc8;font:12px system-ui;cursor:pointer";
      b.onclick = f;
      btns.appendChild(b);
      return b;
    };
    mk("Reset to game", () => {
      this.touched.clear();
      for (const s of SLIDERS) this.values[s.key] = s.base;
      this.resets?.forEach((f) => f());
      this.apply();
    });
    const copy = mk("Copy values", () => {
      navigator.clipboard?.writeText(this.text()).then(
        () => (copy.textContent = "Copied ✓"),
        () => (copy.textContent = "Select the text below"),
      );
      setTimeout(() => (copy.textContent = "Copy values"), 1800);
    });
    p.appendChild(btns);
    this.out = document.createElement("pre");
    this.out.style.cssText = "white-space:pre-wrap;user-select:text;background:rgba(0,0,0,.3);padding:6px;border-radius:6px;margin:8px 0 0;font:11px ui-monospace,monospace";
    p.appendChild(this.out);
    document.body.appendChild(p);
    this.apply();
  }

  private resets?: (() => void)[];

  private text() {
    const v: Record<string, number> = {};
    for (const k of this.touched) v[k] = +this.values[k].toFixed(2);
    const skin = this.skinMoved ? `\nskin: ${JSON.stringify({ tone: +this.skin.tone.toFixed(2), warm: +this.skin.warm.toFixed(2) })}` : "";
    return `pose: ${this.pose}\n${Object.keys(v).length ? JSON.stringify(v) : "(no sliders moved)"}${skin}`;
  }

  private skin = { tone: 0, warm: 0 };
  private skinMoved = false;
  private skinSrc: ImageData | null = null;
  private skinTex: DynamicTexture | null = null;
  private skinBusy = false;
  private skinAgain = false;

  /** Re-colour Arjun's atlas live (one pass at a time; a move during a pass runs once more after it). */
  private async retint() {
    if (this.skinBusy) {
      this.skinAgain = true;
      return;
    }
    this.skinBusy = true;
    try {
      const scene = this.game.scene;
      const mat = scene.getMaterialByName("arjun_atlas") as StandardMaterial | null;
      if (!mat) return;
      if (!this.skinSrc) {
        const url = (mat.diffuseTexture as Texture).url!;
        const img = new Image();
        img.src = url;
        await img.decode();
        const cv = document.createElement("canvas");
        cv.width = img.width;
        cv.height = img.height;
        const cx = cv.getContext("2d")!;
        cx.drawImage(img, 0, 0);
        this.skinSrc = cx.getImageData(0, 0, img.width, img.height);
        this.skinTex = new DynamicTexture("arjunSkinTune", { width: img.width, height: img.height }, scene, true);
        mat.diffuseTexture = this.skinTex;
      }
      const src = this.skinSrc;
      const out = new ImageData(src.width, src.height);
      shiftSkin(src.data, out.data, this.skin.tone, this.skin.warm);
      (this.skinTex!.getContext() as unknown as CanvasRenderingContext2D).putImageData(out, 0, 0);
      this.skinTex!.update(false);
    } finally {
      this.skinBusy = false;
    }
    if (this.skinAgain) {
      this.skinAgain = false;
      void this.retint();
    }
  }

  private tuneNow: Record<string, number> | null = null;

  private apply() {
    const t: Record<string, number> = {};
    for (const k of this.touched) t[`${k}L`] = t[`${k}R`] = this.values[k];
    this.tuneNow = Object.keys(t).length ? t : null;
    if (this.out) this.out.textContent = this.text();
  }

  private setPose(i: number) {
    const [name, kind] = POSES[i];
    this.pose = name;
    const m = this.game.player?.model;
    if (!m) return;
    m.stopAnticNow();
    if (kind) m.doAntic(kind);
    this.apply();
  }

  private frame() {
    const g = this.game;
    const m = g.player?.model;
    if (!m || !g.player.enabled) return;
    // a warm-up plays on a loop while it is picked; standing stays standing
    const kind = POSES.find((x) => x[0] === this.pose)?.[1] ?? null;
    if (kind) {
      if (!m.anticKind) m.doAntic(kind);
    } else m.holdStill();
    // the sliders shape the picked pose only: holding Dadi's hand, gripping, gestures keep their own hands
    m.tune = this.tuneNow && m.holdHand === 0 && (m.anticKind ?? null) === kind ? this.tuneNow : null;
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

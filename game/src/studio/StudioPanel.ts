import { EXPRESSION_NAMES, type Expression, HOLD_HAND, JOINT_KEYS, type Joints, REST_HAND, RUN_HAND } from "../npc/PersonModel";
import type { FacePose } from "../npc/SkinnedBody";
import { adminSettings, BUILT_IN, saveAdminSettings } from "../admin/settings";
import { ANIMS, LIGHTS, Studio, VIEWS } from "./Studio";
import { MODELS } from "./models";

const BTN = "flex:1 1 auto;padding:5px 7px;border:0;border-radius:6px;font:12px system-ui;cursor:pointer;color:#2a1c12;background:#e9dcc8";
const ON = "#f0b45a";
const LO_KEY = "aBeliever.studio.lo";
const LAST_KEY = "aBeliever.studio";

/** Every joint the animation drives: [key, label, min, max], grouped by body part. */
const JOINT_GROUPS: [string, [keyof Joints, string, number, number][]][] = [
  ["Body", [
    ["hy", "Hip height (m)", 0, 1.3], ["hz", "Hips forward (m)", -0.8, 0.8], ["hx", "Lean whole body", -1.8, 1.8],
    ["sp", "Spine bend", -1, 1.2], ["hd", "Head nod", -0.9, 0.9], ["hdy", "Head turn", -1.3, 1.3], ["skirt", "Skirt length", 0.2, 1.4],
  ]],
  ...(["L", "R"] as const).map((s): [string, [keyof Joints, string, number, number][]] => [
    `${s === "L" ? "Left" : "Right"} arm`, [
      [`s${s}x` as keyof Joints, "Shoulder: forward ↔ back", -3.2, 1.6], [`s${s}y` as keyof Joints, "Shoulder: twist", -1.6, 1.6],
      [`s${s}z` as keyof Joints, "Shoulder: raise sideways", -3.2, 3.2], [`e${s}` as keyof Joints, "Elbow bend", -2.6, 0.2], [`e${s}z` as keyof Joints, "Forearm sideways", -1.6, 1.6],
    ],
  ]),
  ...(["L", "R"] as const).map((s): [string, [keyof Joints, string, number, number][]] => [
    `${s === "L" ? "Left" : "Right"} hand`, [
      [`c${s}` as keyof Joints, "Finger curl (open → fist)", -0.3, 1.05], [`t${s}` as keyof Joints, "Thumb curl", -0.1, 1],
      [`i${s}` as keyof Joints, "Index finger extra curl", -0.6, 0.8], [`fs${s}` as keyof Joints, "Finger spread", -1, 1],
      [`wf${s}` as keyof Joints, "Wrist bend (back → palm)", -0.9, 0.9], [`wd${s}` as keyof Joints, "Wrist side", -1, 0.8],
      [`wt${s}` as keyof Joints, "Rotate hand", -2.2, 2.2],
    ],
  ]),
  ...(["L", "R"] as const).map((s): [string, [keyof Joints, string, number, number][]] => [
    `${s === "L" ? "Left" : "Right"} leg`, [
      [`t${s}x` as keyof Joints, "Hip: swing forward ↔ back", -2.4, 1.2], [`t${s}y` as keyof Joints, "Hip: turn", -1.2, 1.2],
      [`k${s}` as keyof Joints, "Knee bend", -0.1, 2.6], [`k${s}z` as keyof Joints, "Knee sideways", -1, 1],
      [`a${s}` as keyof Joints, "Ankle (toes up ↔ down)", -1, 1.2], [`toe${s}` as keyof Joints, "Toes bend", -0.4, 1],
    ],
  ]),
];

const HAND: [keyof typeof REST_HAND, string, number, number][] = [
  ["c", "Finger curl (open → fist)", -0.3, 1], ["fs", "Finger spread", -1, 1], ["t", "Thumb curl", 0, 1],
  ["i", "Index finger extra curl", -0.6, 0.8], ["wf", "Wrist bend", -0.6, 0.8], ["wd", "Wrist side", -1, 0.6], ["wt", "Rotate hand", -2, 2],
];
const GRIP: [keyof typeof HOLD_HAND, string, number, number][] = [
  ["c", "Grip: finger curl", -0.3, 1.2], ["t", "Grip: thumb curl", 0, 1], ["fs", "Grip: finger spread", -1, 1], ["wt", "Grip: rotate hand", -2, 2],
];
const RUN: [keyof typeof RUN_HAND, string, number, number][] = [
  ["c", "Run: finger curl (open → fist)", -0.3, 1.05], ["t", "Run: thumb curl", 0, 1], ["fs", "Run: finger spread", -1, 1],
  ["wf", "Run: wrist bend", -0.6, 0.8], ["wt", "Run: rotate hand", -2, 2],
];
const FACE: [string, string, number, number][] = [
  ["smile", "Smile (frown → smile)", -1, 1], ["brow", "Brows (down → raised)", -1, 1],
  ["browIn", "Brow middle (worried → cross)", -1, 1], ["lids", "Eyes (wide → shut)", -0.5, 1], ["jaw", "Mouth (shut → open)", 0, 1],
  ["browSide", "One brow up (right ↔ left)", -1, 1], ["smileSide", "Smirk (right ↔ left)", -1, 1], ["cheek", "Cheeks up (squint)", 0, 1],
  ["lipUp", "Upper lip up (teeth)", 0, 1], ["oh", "Round mouth (oh)", 0, 1],
];

/**
 * The model studio's controls (left) and view (right), on the admin page's "Model studio" tab.
 * Pick a person, an animation, a camera; slow it, freeze it, change faces, hands and any joint.
 */
export class StudioPanel {
  readonly studio: Studio;
  private side: HTMLElement;
  private root: HTMLElement;
  private chip: HTMLElement;
  private info: HTMLElement;
  private repaint: (() => void)[] = [];
  private joints: Partial<Joints> = {};
  private jointSet: Record<string, (v: number) => void> = {};
  private face: Partial<FacePose> | null = null;
  private faceSet: ((v: number) => void)[] = [];
  private copyBox: HTMLTextAreaElement | null = null;

  constructor(host: HTMLElement) {
    host.style.cssText = "display:flex;height:100%;min-height:0;font:13px system-ui;color:#f3e6d3";
    this.side = this.el("div", "width:390px;flex:0 0 390px;overflow-y:auto;padding:10px 12px 40px;box-sizing:border-box;background:#2a1c14");
    const view = this.el("div", "position:relative;flex:1 1 auto;min-width:0;background:#111");
    const canvas = this.el("canvas", "width:100%;height:100%;display:block;outline:none;touch-action:none");
    this.chip = this.el("div", "position:absolute;left:10px;top:10px;padding:6px 9px;border-radius:7px;background:rgba(20,12,8,.72);font-size:12px;line-height:1.5;pointer-events:none;max-width:60%");
    const hint = this.el("div", "position:absolute;right:10px;bottom:8px;font-size:11px;opacity:.65;pointer-events:none;text-align:right",
      "drag: turn · wheel: zoom · right-drag: move");
    view.append(canvas, this.chip, hint);
    host.append(this.side, view);
    this.root = this.side;
    const low = localStorage.getItem(LO_KEY) === "1";
    this.studio = new Studio(canvas, low);
    this.studio.onChange = () => this.show();
    (window as unknown as { studio: Studio }).studio = this.studio;
    this.info = this.el("div", "font-size:12px;opacity:.85;line-height:1.5;margin-top:6px");
    this.build();
    const last = (() => {
      try {
        return JSON.parse(localStorage.getItem(LAST_KEY) ?? "{}") as { model?: string; anim?: string; view?: string };
      } catch {
        return {};
      }
    })();
    this.studio.anim = ANIMS.find((a) => a.id === last.anim) ?? ANIMS[0];
    this.studio.load(last.model ?? "arjun");
    this.studio.setView(last.view ?? "Full body");
    this.show();
    setInterval(() => this.chipText(), 500);
  }

  setRunning(on: boolean) {
    this.studio.setRunning(on);
  }

  // ------------------------------------------------------------------ building blocks

  private el<K extends keyof HTMLElementTagNameMap>(tag: K, css = "", text = ""): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (css) e.style.cssText = css;
    if (text) e.textContent = text;
    return e;
  }

  /** A folding section; its open/closed state is remembered. */
  private section(title: string, open: boolean, body: () => void) {
    const d = this.el("details", "margin-top:10px;border-top:1px solid #4a3426;padding-top:6px");
    const key = `aBeliever.studio.open.${title}`;
    const saved = localStorage.getItem(key);
    d.open = saved === null ? open : saved === "1";
    d.addEventListener("toggle", () => localStorage.setItem(key, d.open ? "1" : "0"));
    const s = this.el("summary", "cursor:pointer;font-weight:700;font-size:14px;color:#f0b45a;padding:2px 0", title);
    d.appendChild(s);
    const prev = this.root;
    this.root = d;
    body();
    this.root = prev;
    this.root.appendChild(d);
  }

  private cap(t: string) {
    this.root.appendChild(this.el("div", "opacity:.8;margin-top:8px;font-size:12px", t));
  }

  private row(labels: string[], on: (i: number) => void, active: () => number) {
    const r = this.el("div", "display:flex;flex-wrap:wrap;gap:4px;margin-top:4px");
    const bs = labels.map((l, i) => {
      const b = this.el("button", BTN, l);
      b.onclick = () => {
        on(i);
        this.repaint.forEach((f) => f());
      };
      r.appendChild(b);
      return b;
    });
    const paint = () => bs.forEach((b, i) => (b.style.background = i === active() ? ON : "#e9dcc8"));
    paint();
    this.repaint.push(paint);
    this.root.appendChild(r);
  }

  private check(label: string, value: boolean, on: (v: boolean) => void) {
    const l = this.el("label", "display:inline-flex;align-items:center;gap:5px;margin:6px 12px 0 0;font-size:12px;cursor:pointer");
    const c = this.el("input");
    c.type = "checkbox";
    c.checked = value;
    c.onchange = () => on(c.checked);
    l.append(c, document.createTextNode(label));
    this.root.appendChild(l);
  }

  /** A slider; returns a setter that moves it without calling `on`. */
  private slider(label: string, min: number, max: number, value: number, on: (v: number) => void, step = 0.01): (v: number) => void {
    const lab = this.el("div", "display:flex;justify-content:space-between;margin-top:6px;font-size:12px");
    const name = this.el("span", "", label);
    const val = this.el("span", "opacity:.7;font-variant-numeric:tabular-nums", value.toFixed(2));
    lab.append(name, val);
    const inp = this.el("input", "width:100%");
    inp.type = "range";
    inp.min = String(min);
    inp.max = String(max);
    inp.step = String(step);
    inp.value = String(value);
    inp.oninput = () => {
      const v = Number(inp.value);
      val.textContent = v.toFixed(2);
      on(v);
      name.style.color = ON;
    };
    this.root.append(lab, inp);
    return (v: number) => {
      inp.value = String(v);
      val.textContent = v.toFixed(2);
      name.style.color = "";
    };
  }

  private button(label: string, on: () => void, css = "") {
    const b = this.el("button", BTN + ";flex:0 0 auto;margin:6px 6px 0 0;" + css, label);
    b.onclick = on;
    this.root.appendChild(b);
    return b;
  }

  private remember() {
    const s = this.studio;
    localStorage.setItem(LAST_KEY, JSON.stringify({ model: s.def?.id, anim: s.anim.id, view: this.viewName }));
  }

  private viewName = "Full body";

  // ------------------------------------------------------------------ the panel

  private build() {
    const s = this.studio;
    this.root.appendChild(this.el("div", "font-weight:800;font-size:16px", "🎭 Model studio"));
    this.root.appendChild(
      this.el("div", "opacity:.75;font-size:12px;margin-top:2px", "One person in a scene of their own: no town, no mission. Changes here are for looking; hands can be saved as the game's defaults."),
    );

    this.section("👤 Model", true, () => {
      for (const group of ["Story", "Townsfolk", "Stand-ins"] as const) {
        const list = MODELS.filter((m) => m.group === group);
        if (!list.length) continue;
        this.cap(group === "Stand-ins" ? "Stand-ins (built in code, no Blender body yet)" : group === "Story" ? "Story characters" : "Townsfolk (Blender bodies)");
        this.row(list.map((m) => m.label), (i) => {
          s.load(list[i].id);
          this.resetHeld();
          this.remember();
        }, () => list.findIndex((m) => m.id === s.def?.id));
      }
      this.root.appendChild(this.info);
      this.check("Phone body (the light model phones load)", s.low, (v) => {
        localStorage.setItem(LO_KEY, v ? "1" : "0");
        location.reload();
      });
    });

    this.section("🎬 Animation", true, () => {
      const groups = [...new Set(ANIMS.map((a) => a.group))];
      for (const g of groups) {
        const list = ANIMS.filter((a) => a.group === g);
        this.cap(g);
        this.row(list.map((a) => a.label), (i) => {
          s.play(list[i].id);
          this.remember();
        }, () => list.indexOf(s.anim));
      }
      const sp = this.slider("Walk / run speed on the spot (m/s)", 0, 6, s.speed, (v) => (s.speed = v), 0.05);
      this.repaint.push(() => sp(s.speed));
      this.check("Loop (play one-offs again)", s.loop, (v) => (s.loop = v));
      this.button("↺ Restart", () => s.play(s.anim.id));
      // to adjust in Blender: blend/anims/<clip>.blend (built by scripts/assets/16_anims_to_blend.py)
      const rec = this.button("⤓ Record for Blender", () => {
        rec.textContent = "Recording…";
        void import("./blenderClips")
          .then((b) => b.saveForBlender(s, s.anim.id))
          .then((line) => (rec.textContent = `⤓ Saved ${line}`))
          .catch((e: Error) => (rec.textContent = `⤓ ${e.message}`));
      });
      rec.title = "Saves this animation on this body for Blender (dev server only)";
    });

    this.section("⏯ Playback", true, () => {
      const rates = [0, 0.1, 0.25, 0.5, 1, 2];
      this.row(["Freeze", "×0.1", "×0.25", "×0.5", "×1", "×2"], (i) => {
        s.rate = rates[i] || 1;
        s.paused = rates[i] === 0;
      }, () => (s.paused ? 0 : rates.indexOf(s.rate)));
      this.button("Step one frame ▸", () => {
        s.paused = true;
        s.step();
        this.repaint.forEach((f) => f());
      });
    });

    this.section("🎥 Camera", true, () => {
      this.row(VIEWS.map((v) => v[0]), (i) => {
        this.viewName = VIEWS[i][0];
        s.setView(this.viewName);
        this.remember();
      }, () => VIEWS.findIndex((v) => v[0] === this.viewName));
      this.check("Follow the part as it moves", s.follow, (v) => (s.follow = v));
      this.check("Turntable", false, (v) => {
        s.camera.useAutoRotationBehavior = v;
        if (s.camera.autoRotationBehavior) s.camera.autoRotationBehavior.idleRotationSpeed = 0.35;
      });
    });

    this.section("🙂 Face", false, () => {
      this.root.appendChild(this.el("div", "opacity:.75;font-size:12px", "Buttons play a passing expression. Sliders hold a face; blinking carries on."));
      const LABEL: Record<Expression, string> = {
        happy: "Smile", sad: "Sad", angry: "Angry", laugh: "Laugh", wink: "Wink", surprised: "Surprised",
        skeptical: "Sceptical", love: "Heart eyes", grin: "Grin", pain: "Pain",
      };
      this.row(EXPRESSION_NAMES.slice(0, 5).map((k) => LABEL[k]), (i) => s.express(EXPRESSION_NAMES[i]), () => -1);
      this.row(EXPRESSION_NAMES.slice(5).map((k) => LABEL[k]), (i) => s.express(EXPRESSION_NAMES[5 + i]), () => -1);
      this.faceSet = FACE.map(([k, label, lo, hi]) =>
        this.slider(label, lo, hi, 0, (v) => {
          this.face ??= {};
          if (k === "lids") this.face.lidL = this.face.lidR = v;
          else (this.face as Record<string, number>)[k] = v;
          s.setFace(this.face);
        }),
      );
      this.check("Talking (mouth moves)", false, (v) => {
        if (s.model) s.model.talking = v;
      });
      this.slider("Looks to the side (head turn)", -1.2, 1.2, 0, (v) => {
        if (s.model) s.model.look = v;
      });
      this.button("Let the face go", () => {
        this.face = null;
        s.setFace(null);
        this.faceSet.forEach((f) => f(0));
      });
    });

    this.section("✋ Hands (everyone's)", true, () => {
      this.root.appendChild(this.el("div", "opacity:.75;font-size:12px", "Three hands every character shares. Pick the matching animation and a hand camera to see each."));
      this.cap("Relaxed hand (standing, walking, idle)");
      const sets = HAND.map(([k, label, lo, hi]) => this.slider(label, lo, hi, REST_HAND[k], (v) => (REST_HAND[k] = v)));
      this.cap("Running hand (Run; blends in as a walk speeds up)");
      const rsets = RUN.map(([k, label, lo, hi]) => this.slider(label, lo, hi, RUN_HAND[k], (v) => (RUN_HAND[k] = v)));
      this.cap("Holding someone's hand (Holding a hand)");
      const gsets = GRIP.map(([k, label, lo, hi]) => this.slider(label, lo, hi, HOLD_HAND[k], (v) => (HOLD_HAND[k] = v)));
      const note = this.el("div", "font-size:12px;margin-top:6px;opacity:.85");
      this.button("💾 Save as game defaults", () => {
        saveAdminSettings({ ...adminSettings(), hands: { ...REST_HAND }, grip: { ...HOLD_HAND }, run: { ...RUN_HAND } });
        note.textContent = "Saved. The game uses these hands from its next start.";
      });
      this.button("Built-in hands", () => {
        Object.assign(REST_HAND, BUILT_IN.hands);
        Object.assign(HOLD_HAND, BUILT_IN.grip);
        Object.assign(RUN_HAND, BUILT_IN.run);
        HAND.forEach(([k], i) => sets[i](REST_HAND[k]));
        RUN.forEach(([k], i) => rsets[i](RUN_HAND[k]));
        GRIP.forEach(([k], i) => gsets[i](HOLD_HAND[k]));
        note.textContent = "Back to the built-in hands (not saved yet).";
      });
      this.root.appendChild(note);
    });

    this.section("💡 Scene", false, () => {
      let light = 0;
      this.row([...LIGHTS], (i) => {
        light = i;
        s.setLight(LIGHTS[i]);
      }, () => light);
      this.slider("Breeze in hair and cloth", 0, 1, s.breeze, (v) => (s.breeze = v));
    });

    this.section("🦴 Joints (advanced)", false, () => {
      this.root.appendChild(
        this.el("div", "opacity:.75;font-size:12px", "Every joint the animation drives. Moving a slider holds that joint (its name turns gold) over whatever plays; freeze first to shape a pose. Angles are in radians."),
      );
      this.button("Grab the pose now", () => this.grab(false));
      this.button("Hold the whole pose", () => this.grab(true));
      this.button("Release all", () => this.resetHeld());
      this.button("Copy held values", () => {
        const txt = JSON.stringify(Object.fromEntries(Object.entries(this.joints).map(([k, v]) => [k, Math.round((v as number) * 100) / 100])));
        if (this.copyBox) this.copyBox.value = txt;
        void navigator.clipboard?.writeText(txt).catch(() => undefined);
      });
      this.copyBox = this.el("textarea", "width:100%;height:46px;margin-top:6px;font:11px monospace;background:#1d140e;color:#f3e6d3;border:1px solid #4a3426;border-radius:5px");
      this.copyBox.readOnly = true;
      this.copyBox.placeholder = "Held joint values appear here (and on the clipboard)";
      this.root.appendChild(this.copyBox);
      for (const [g, list] of JOINT_GROUPS) {
        this.cap(`— ${g}`);
        for (const [k, label, lo, hi] of list) {
          this.jointSet[k] = this.slider(label, lo, hi, 0, (v) => {
            this.joints[k] = v;
            s.setJoints(this.joints);
          });
        }
      }
    });
  }

  /** Read the joints now into the sliders; `hold` keeps them all. */
  private grab(hold: boolean) {
    const m = this.studio.model;
    if (!m) return;
    const j = m.joints;
    for (const k of JOINT_KEYS) this.jointSet[k]?.(j[k]);
    if (hold) {
      this.joints = { ...j };
      this.studio.setJoints(this.joints);
    }
  }

  private resetHeld() {
    this.joints = {};
    this.studio.setJoints(null);
    const m = this.studio.model;
    for (const k of JOINT_KEYS) this.jointSet[k]?.(m ? m.joints[k] : 0);
    if (this.copyBox) this.copyBox.value = "";
    this.face = null;
    this.faceSet.forEach((f) => f(0));
  }

  private show() {
    this.repaint.forEach((f) => f());
    const st = this.studio.stats;
    const d = this.studio.def;
    if (!d) return;
    this.info.innerHTML = st
      ? `<b>${d.label}</b> · ${d.note}<br>${st.file} · ${st.triangles.toLocaleString()} triangles · ${st.vertices.toLocaleString()} vertices${st.bones ? ` · ${st.bones} bones` : ""} · texture ${st.texture} · loaded in ${st.loadMs} ms`
      : `<b>${d.label}</b> · ${d.note}<br>loading…`;
    this.chipText();
  }

  private chipText() {
    const s = this.studio;
    const d = s.def;
    if (!d) return;
    const fps = Math.round(s.engine.getFps());
    this.chip.innerHTML = `<b>${d.label}</b> · ${s.anim.label}${s.paused ? " · frozen" : s.rate !== 1 ? ` · ×${s.rate}` : ""}<br>` +
      `<span style="opacity:.75">${s.stats ? `${s.stats.triangles.toLocaleString()} tris · ` : ""}${fps} fps${s.low ? " · phone body" : ""}</span>`;
  }
}

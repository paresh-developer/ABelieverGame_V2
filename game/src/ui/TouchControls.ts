import type { Input } from "../input/Input";

export type TouchMode = "hidden" | "foot" | "car" | "talk" | "puja";

type Btn = { el: HTMLDivElement; code: string; modes: TouchMode[]; show?: () => boolean };

/**
 * Phone / tablet controls as a light DOM overlay (no textures, no extra draw calls):
 * - left thumb: a floating analog joystick; pushing it to the edge breaks into a run;
 * - right thumb: drag anywhere on the screen to look around; two fingers pinch to zoom the camera;
 * - buttons: E (interact, hold to breathe in dhyana), jump, car, prana, horn, brake, ledger, pause.
 * Buttons feed the same key codes as the keyboard, so the game code doesn't know the difference.
 */
export class TouchControls {
  readonly root: HTMLDivElement;
  private zone: HTMLDivElement;
  private base: HTMLDivElement;
  private knob: HTMLDivElement;
  private buttons: Btn[] = [];
  private stickId = -1;
  private stickOrigin = { x: 0, y: 0 };
  /** fingers on the game view (not on the joystick or a button): one looks, two pinch-zoom */
  private looks = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;
  private mode: TouchMode | "" = "";
  private running = false;
  private static readonly R = 58;
  private static readonly CHOICE = 70;
  private choiceBtns: HTMLDivElement[] = [];
  private eBtn!: HTMLDivElement;
  private viewBtn!: HTMLDivElement;
  private eAboveBox = false;

  constructor(
    private input: Input,
    canvas: HTMLCanvasElement,
    private extra: {
      prana: () => boolean;
      /** numbered choices on screen now (0 = none) */
      choices: () => number;
      /** dialogue box top edge and centre, CSS px: the 1-4 buttons sit in a row just above it */
      choiceAnchor: () => { top: number; cx: number } | null;
      /** the puja's mantra panel top edge, CSS px (null when it is not up): E and the eye button sit above it in portrait */
      pujaTop?: () => number | null;
    },
  ) {
    const css = document.createElement("style");
    css.textContent = `
      .tc-root { position: fixed; inset: 0; pointer-events: none; z-index: 5; user-select: none; -webkit-user-select: none;
                 font: 700 15px "Segoe UI", "Nirmala UI", sans-serif; }
      .tc-zone { position: absolute; left: 0; bottom: 0; width: 42%; height: 55%; pointer-events: auto; touch-action: none; }
      .tc-base { position: fixed; pointer-events: none; width: 116px; height: 116px; margin: -58px 0 0 -58px; border-radius: 50%;
                 border: 2px solid rgba(255,230,180,.45); background: rgba(30,18,8,.28); opacity: .55; transition: opacity .15s; }
      .tc-knob { position: absolute; left: 50%; top: 50%; width: 52px; height: 52px; margin: -26px 0 0 -26px; border-radius: 50%;
                 background: rgba(255,214,150,.75); box-shadow: 0 2px 8px rgba(0,0,0,.35); }
      .tc-base.run { border-color: rgba(255,170,60,.9); }
      .tc-btn { position: absolute; display: flex; align-items: center; justify-content: center; border-radius: 50%;
                pointer-events: auto; touch-action: none; color: #2a1606; background: rgba(255,214,150,.78);
                border: 2px solid rgba(255,245,225,.65); box-shadow: 0 2px 8px rgba(0,0,0,.35); text-align: center; line-height: 1.05; }
      .tc-btn.down { background: rgba(255,170,60,.95); transform: scale(.94); }
      .tc-btn.small { background: rgba(30,18,8,.55); color: #f3d9a8; border-color: rgba(243,217,168,.5); }
      .tc-dbg { position: fixed; left: 50%; top: 4px; transform: translateX(-50%); padding: 3px 8px; border-radius: 6px;
                background: rgba(0,0,0,.7); color: #9f9; font: 12px monospace; white-space: pre; pointer-events: none; }
    `;
    document.head.appendChild(css);
    this.root = document.createElement("div");
    this.root.className = "tc-root";
    document.body.appendChild(this.root);

    this.zone = document.createElement("div");
    this.zone.className = "tc-zone";
    this.base = document.createElement("div");
    this.base.className = "tc-base";
    this.knob = document.createElement("div");
    this.knob.className = "tc-knob";
    this.base.appendChild(this.knob);
    this.root.appendChild(this.zone);
    this.root.appendChild(this.base);
    this.restBase();

    // a phone browser must never treat our touches as page zoom / scroll / double-tap: it would
    // cancel them (pointercancel) and the joystick and camera would both stop dead
    // (menus and dialogue are drawn on the canvas and use pointer events, so they still work)
    const block = (e: Event) => e.preventDefault();
    for (const t of ["touchstart", "touchmove", "gesturestart", "gesturechange", "dblclick"])
      document.addEventListener(t, block, { passive: false });

    // Phones: native touch events (every touch has its own identifier and screen position);
    // pointer events are only used for a mouse (desktop testing with ?touch) or touch-less pens.
    const useTouch = "ontouchstart" in window;
    const mousey = (e: PointerEvent) => !useTouch || e.pointerType === "mouse";
    const pid = (e: PointerEvent) => -1000 - e.pointerId; // negative: never collides with touch identifiers (>= 0)

    // joystick (left zone)
    this.zone.addEventListener(
      "touchstart",
      (e) => {
        e.preventDefault();
        const t = e.changedTouches[0];
        if (t) this.stickStart(t.identifier, t.clientX, t.clientY, e.type);
      },
      { passive: false },
    );
    this.zone.addEventListener("pointerdown", (e) => {
      if (!mousey(e)) return;
      e.preventDefault();
      this.stickStart(pid(e), e.clientX, e.clientY, e.type);
    });
    // look / pinch (the game view)
    canvas.addEventListener(
      "touchstart",
      (e) => {
        e.preventDefault();
        for (const t of Array.from(e.changedTouches)) this.lookStart(t.identifier, t.clientX, t.clientY, e.type);
      },
      { passive: false },
    );
    canvas.addEventListener("pointerdown", (e) => {
      if (!mousey(e) || e.pointerType === "mouse") return; // a desktop mouse already looks by dragging
      this.lookStart(pid(e), e.clientX, e.clientY, e.type);
    });
    // moves and ends are followed anywhere on the page
    window.addEventListener(
      "touchmove",
      (e) => {
        for (const t of Array.from(e.changedTouches)) this.fingerMove(t.identifier, t.clientX, t.clientY, e.type);
      },
      { passive: false },
    );
    const touchEnd = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) this.fingerEnd(t.identifier, e.type);
      // whatever the browser no longer reports as touching is gone (lost "end" events)
      const live = new Set(Array.from(e.touches).map((t) => t.identifier));
      if (this.stickId >= 0 && !live.has(this.stickId)) this.fingerEnd(this.stickId, "sweep");
      for (const id of [...this.looks.keys()]) if (id >= 0 && !live.has(id)) this.fingerEnd(id, "sweep");
    };
    window.addEventListener("touchend", touchEnd);
    window.addEventListener("touchcancel", touchEnd);
    window.addEventListener("pointermove", (e) => {
      if (mousey(e)) this.fingerMove(pid(e), e.clientX, e.clientY, e.type);
    });
    const pEnd = (e: PointerEvent) => {
      if (mousey(e)) this.fingerEnd(pid(e), e.type);
    };
    window.addEventListener("pointerup", pEnd);
    window.addEventListener("pointercancel", pEnd);

    // ?touchdebug: a live readout of what the controls receive (for diagnosing a phone)
    if (new URLSearchParams(location.search).has("touchdebug")) {
      this.dbg = document.createElement("div");
      this.dbg.className = "tc-dbg";
      this.root.appendChild(this.dbg);
      this.dbgNote("touch events: " + useTouch);
    }

    // right-hand cluster (bottom-right): big E, jump / brake, car, prana / horn
    // E does nothing while a choice is asked, so it gives way to the numbered buttons
    this.button("E", "KeyE", ["foot", "car", "talk", "puja"], { r: 26, b: 112, s: 78 }, () => this.mode !== "talk" || this.extra.choices() === 0);
    this.eBtn = this.buttons[this.buttons.length - 1].el;
    // choices: big round 1, 2, 3, 4 (same look as E), placed above the dialogue box each frame
    for (let i = 1; i <= 4; i++) {
      this.button(String(i), `Digit${i}`, ["talk"], { r: 0, b: 0, s: TouchControls.CHOICE }, () => this.extra.choices() >= i);
      this.choiceBtns.push(this.buttons[this.buttons.length - 1].el);
    }
    this.button("⤒", "Space", ["foot"], { r: 112, b: 30, s: 64 }); // jump
    this.button("Brake", "Space", ["car"], { r: 112, b: 30, s: 64 });
    this.button("🚗", "KeyF", ["foot", "car"], { r: 26, b: 26, s: 60 });
    this.button("Prana", "KeyQ", ["foot"], { r: 118, b: 112, s: 54 }, () => this.extra.prana());
    this.button("📯", "KeyH", ["car"], { r: 118, b: 112, s: 54 }); // horn
    // meditate, by the prana button (left of it)
    this.button("🧘", "KeyM", ["foot"], { r: 182, b: 112, s: 50 });
    // top bar: ledger and pause (small)
    this.button("📜", "Tab", ["foot", "car"], { r: 64, t: 12, s: 42 }, undefined, true);
    this.button("❚❚", "Escape", ["foot", "car"], { r: 12, t: 12, s: 42 }, undefined, true);
    // seated at the puja: change the camera view, and get up (held, like S on a keyboard)
    this.button("👁", "KeyC", ["puja"], { r: 120, b: 124, s: 56 });
    this.viewBtn = this.buttons[this.buttons.length - 1].el;
    this.button("Get up", "KeyS", ["puja"], { r: 26, b: 26, s: 60 }, undefined, true);
    this.setMode("hidden");
  }

  /** Phones and tablets (or ?touch for testing on a desktop). */
  static wanted() {
    // a phone or tablet's main pointer is a finger; touchscreen laptops keep a mouse/trackpad as primary
    return new URLSearchParams(location.search).has("touch") || matchMedia("(pointer: coarse)").matches;
  }

  private dbg: HTMLDivElement | null = null;
  private dbgNote(what: string) {
    if (!this.dbg) return;
    const st = this.input.stick;
    this.dbg.textContent = `${what}\nstick ${st.x.toFixed(2)},${st.y.toFixed(2)} id ${this.stickId}  looks ${this.looks.size}  mode ${this.mode}`;
  }

  private stickStart(id: number, x: number, y: number, ev: string) {
    // a new touch always takes the stick, so a lost "end" can never leave it dead
    this.stickId = id;
    this.stickOrigin = { x, y };
    this.base.style.left = `${x}px`;
    this.base.style.top = `${y}px`;
    this.base.style.opacity = "1";
    this.moveStick(x, y);
    this.dbgNote(`${ev} stick ${Math.round(x)},${Math.round(y)}`);
  }

  private lookStart(id: number, x: number, y: number, ev: string) {
    if (this.mode === "hidden" || this.mode === "talk") return;
    if (this.looks.size >= 2) this.looks.clear(); // stale fingers
    this.looks.set(id, { x, y });
    this.pinchDist = this.looks.size === 2 ? this.spread() : 0;
    this.dbgNote(`${ev} look ${Math.round(x)},${Math.round(y)}`);
  }

  private fingerMove(id: number, x: number, y: number, ev: string) {
    if (id === this.stickId) {
      this.moveStick(x, y);
      this.dbgNote(`${ev} stick ${Math.round(x)},${Math.round(y)}`);
      return;
    }
    const f = this.looks.get(id);
    if (!f) return;
    const dx = x - f.x;
    const dy = y - f.y;
    f.x = x;
    f.y = y;
    if (this.looks.size === 1) {
      this.input.addLook(dx * 1.6, dy * 1.6);
    } else if (this.looks.size === 2) {
      const d = this.spread();
      // fingers apart = closer; ~40 px of spread per metre
      if (this.pinchDist > 0) this.input.addZoom(-(d - this.pinchDist) / 40);
      this.pinchDist = d;
    }
    this.dbgNote(`${ev} look ${Math.round(x)},${Math.round(y)} d ${Math.round(dx)},${Math.round(dy)}`);
  }

  private fingerEnd(id: number, ev: string) {
    if (id === this.stickId) this.releaseStick();
    if (this.looks.delete(id)) this.pinchDist = 0; // the finger left on screen goes back to looking
    this.dbgNote(`${ev} end ${id}`);
  }

  private releaseStick() {
    this.stickId = -1;
    this.input.stick.x = this.input.stick.y = 0;
    this.setRun(false);
    this.knob.style.transform = "";
    this.restBase();
  }

  private spread() {
    const [a, b] = [...this.looks.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  /**
   * Numbered choice buttons. Landscape: bottom-right under the right thumb where E sits (a row of
   * up to two, a 2 x 2 grid for three or four), clear of the dialogue box and of Arjun. Portrait
   * (the box spans the width): a row centred just above the box.
   */
  private placeChoices() {
    this.placeE();
    const n = this.mode === "talk" ? this.extra.choices() : 0;
    if (!n) return;
    const s = TouchControls.CHOICE;
    if (innerWidth > innerHeight) {
      const gap = 16;
      this.choiceBtns.forEach((el, i) => {
        if (i >= n) return;
        const col = n === 1 ? 1 : i % 2;
        const row = n <= 2 ? 1 : Math.floor(i / 2); // row 1 = bottom
        el.style.left = "";
        el.style.right = `${26 + (1 - col) * (s + gap)}px`;
        el.style.bottom = `${30 + (1 - row) * (s + gap)}px`;
      });
      return;
    }
    const a = this.extra.choiceAnchor();
    const gap = 22;
    const total = n * s + (n - 1) * gap;
    const cx = a ? a.cx : innerWidth / 2;
    const bottom = a ? innerHeight - a.top + 12 : 140;
    const left0 = Math.max(8, Math.min(innerWidth - total - 8, cx - total / 2));
    this.choiceBtns.forEach((el, i) => {
      if (i >= n) return;
      el.style.right = "";
      el.style.left = `${Math.round(left0 + i * (s + gap))}px`;
      el.style.bottom = `${Math.round(bottom)}px`;
    });
  }

  /**
   * Portrait, while a line is read: the box spans the width and its scaled-up text reaches the E button's usual
   * place, so E moves to just above the box's top-right corner. Back to its place when the box closes.
   */
  private placeE() {
    const portrait = innerWidth <= innerHeight;
    const a = this.mode === "talk" && portrait ? this.extra.choiceAnchor() : null;
    const pt = this.mode === "puja" && portrait ? (this.extra.pujaTop?.() ?? null) : null;
    if (a) {
      this.eBtn.style.bottom = `${Math.round(innerHeight - a.top + 10)}px`;
      this.eAboveBox = true;
    } else if (pt !== null) {
      // seated at the puja in portrait: E and the eye button above the mantra panel
      const b = Math.round(innerHeight - pt + 10);
      this.eBtn.style.bottom = `${b}px`;
      this.viewBtn.style.bottom = `${b + 11}px`;
      this.eAboveBox = true;
    } else if (this.eAboveBox) {
      this.eBtn.style.bottom = "112px";
      this.viewBtn.style.bottom = "124px";
      this.eAboveBox = false;
    }
  }

  private restBase() {
    this.base.style.left = "92px";
    this.base.style.top = "calc(100% - 104px)";
    this.base.style.opacity = "0.55";
  }

  private moveStick(x: number, y: number) {
    const R = TouchControls.R;
    let dx = x - this.stickOrigin.x;
    let dy = y - this.stickOrigin.y;
    const d = Math.hypot(dx, dy);
    if (d > R) {
      dx *= R / d;
      dy *= R / d;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    // small dead zone, then a gentle curve so slow walking is easy
    const m = Math.min(1, d / R);
    const k = m < 0.12 ? 0 : (m - 0.12) / 0.88;
    const s = d > 0 ? k / m : 0;
    this.input.stick.x = (dx / R) * s;
    this.input.stick.y = (-dy / R) * s;
    this.setRun(d > R * 0.97 && m > 0.9); // pushed to the rim: run (same Shift ramp: brisk walk, then run)
  }

  private setRun(on: boolean) {
    if (on === this.running) return;
    this.running = on;
    this.base.classList.toggle("run", on);
    if (on) this.input.virtualDown("ShiftLeft");
    else this.input.virtualUp("ShiftLeft");
  }

  private button(label: string, code: string, modes: TouchMode[], at: { r: number; b?: number; t?: number; s: number }, show?: () => boolean, small = false) {
    const el = document.createElement("div");
    el.className = `tc-btn${small ? " small" : ""}`;
    el.textContent = label;
    el.style.width = el.style.height = `${at.s}px`;
    el.style.right = `${at.r}px`;
    if (at.b !== undefined) el.style.bottom = `${at.b}px`;
    if (at.t !== undefined) el.style.top = `${at.t}px`;
    if (label.length > 2) el.style.fontSize = "13px";
    else el.style.fontSize = `${Math.round(at.s * 0.36)}px`;
    const up = () => {
      el.classList.remove("down");
      this.input.virtualUp(code);
    };
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      el.classList.add("down");
      this.input.virtualDown(code);
    });
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    this.root.appendChild(el);
    this.buttons.push({ el, code, modes, show });
  }

  /** Called every frame by the game: which controls fit what Arjun is doing. */
  setMode(mode: TouchMode) {
    if (mode !== this.mode) {
      this.mode = mode;
      this.zone.style.display = mode === "foot" || mode === "car" ? "" : "none";
      if (mode === "hidden" || mode === "talk") this.looks.clear();
      if (this.zone.style.display === "none" && this.stickId !== -1) this.releaseStick();
      this.base.style.display = this.zone.style.display;
    }
    this.placeChoices();
    for (const b of this.buttons) {
      const vis = b.modes.includes(mode) && (!b.show || b.show());
      const d = vis ? "flex" : "none";
      if (b.el.style.display !== d) {
        b.el.style.display = d;
        if (!vis) {
          b.el.classList.remove("down");
          this.input.virtualUp(b.code);
        }
      }
    }
  }
}

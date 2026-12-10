import { type AdminSettings, adminSettings, clearAdminSettings, saveAdminSettings } from "../admin/settings";
import { CHANNEL, FOCUS, POSES, SFX, VIEWS, WHO, type AdminMsg } from "../admin/protocol";

/**
 * The admin panel: everything tunable by eye, applied live to the game.
 *  - admin.html is the panel on its own page; open the game in another tab and the two talk over a
 *    BroadcastChannel (see admin/protocol.ts; the game's end is admin/AdminLink.ts);
 *  - ?hands puts the same panel over the game.
 * Hands: pose, close-up camera and sliders for everyone's relaxed hand. Skin: Arjun's tone and
 * warmth. World: night and music loudness. "Save as game defaults" keeps it all in this browser,
 * and the game starts with it from then on; "Copy values" gives the numbers to make them built-in.
 * No Babylon here, so the admin page loads at once.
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

const GRIP: { key: keyof AdminSettings["grip"]; label: string; min: number; max: number }[] = [
  { key: "c", label: "Grip: finger curl", min: -0.3, max: 1.2 },
  { key: "t", label: "Grip: thumb curl", min: 0, max: 1 },
  { key: "fs", label: "Grip: finger spread", min: -1, max: 1 },
  { key: "wt", label: "Grip: rotate hand", min: -2, max: 2 },
];

const BTN = "flex:1 1 auto;padding:5px 7px;border:0;border-radius:6px;font:12px system-ui;cursor:pointer;color:#2a1c12";

export class AdminPanel {
  private s: AdminSettings = adminSettings();
  /** Hand sliders moved since the page opened (only these shape the pose being tuned). */
  private touched = new Set<string>();
  private pose = "Play normally";
  private view: number | null = null;
  private focus = 0;
  private who = "Arjun";
  /** Face sliders (null until one is moved; "Let the face go" clears it). */
  private face: Record<string, number> | null = null;
  private tracks: string[] = [];
  private playing: string | null = null;
  private tracksBox!: HTMLDivElement;
  private zoom = 1.1;
  private doc: Document;
  private root: HTMLElement;
  private out!: HTMLPreElement;
  private status!: HTMLDivElement;
  private conn!: HTMLDivElement;
  private ch = new BroadcastChannel(CHANNEL);
  /** When a game tab last answered, and whether its night is on. */
  private seen = 0;
  private night = false;
  private repaint: (() => void)[] = [];
  /** The game's state, from its last answer ("play", "start", "paused", ...). */
  private mode = "play";

  constructor(host?: HTMLElement) {
    this.doc = host?.ownerDocument ?? document;
    if (host) {
      host.replaceChildren();
      this.root = host;
      this.root.style.cssText += ";color:#f6ead8;font:13px system-ui,sans-serif;padding:12px 14px;box-sizing:border-box";
    } else {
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
    this.ch.onmessage = (e: MessageEvent<AdminMsg>) => {
      const m = e.data;
      if (m.type === "hello") this.push(); // a game tab (re)started: give it the panel's state
      if (m.type === "here") {
        this.seen = Date.now();
        this.mode = m.mode ?? "play";
        if (m.night !== this.night) {
          this.night = m.night;
          this.repaint.forEach((f) => f());
        }
        if (m.tracks.join("|") !== this.tracks.join("|") || m.playing !== this.playing) {
          this.tracks = m.tracks;
          this.playing = m.playing;
          this.trackList();
        }
        this.connection();
      }
    };
    addEventListener("pagehide", () => this.send({ type: "bye" }));
    this.push();
    const ping = () => {
      this.send({ type: "ping" });
      setTimeout(() => this.connection(), 600);
    };
    ping();
    setInterval(ping, 2500);
  }

  private send(m: AdminMsg) {
    this.ch.postMessage(m);
  }

  /** Send everything the panel shows to every open game tab. */
  private push() {
    if (this.out) this.show();
    this.send({ type: "state", s: this.s, pose: this.pose, view: this.view, who: this.who, face: this.face, focus: this.focus, zoom: this.zoom, touched: [...this.touched] });
  }

  private connection() {
    const on = Date.now() - this.seen < 3500;
    // Arjun and the people only move in play: on the start screen or paused, changes wait
    const waiting: Record<string, string> = {
      start: "it is on its start screen: press Start there, then changes show live.",
      paused: "it is paused: press Esc or Resume there, then changes show live.",
      ledger: "it shows the karma ledger: close it there, then changes show live.",
    };
    this.conn.innerHTML = on
      ? waiting[this.mode]
        ? `<span style="color:#f3c77a">● Game connected</span>, but ${waiting[this.mode]}`
        : '<span style="color:#9fdc7c">● Game connected</span>: changes show there live.'
      : '<span style="color:#f08a6a">○ No game open.</span> <a href="./" target="_blank" style="color:#f3c77a">Open the game ↗</a> in another tab.';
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
    this.repaint.push(paint);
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
      this.push();
    };
    this.root.append(lab, inp);
  }

  private build() {
    this.root.appendChild(this.el("div", "font-weight:800;font-size:16px", "⚙ A Believer: admin"));
    this.root.appendChild(
      this.el("div", "opacity:.75;font-size:12px;margin-top:2px", "Changes show live in the game. Save as game defaults to keep them."),
    );
    this.conn = this.el("div", "margin-top:8px;font-size:12px;line-height:1.5");
    this.root.appendChild(this.conn);
    this.connection();

    // ---- hands
    this.heading("✋ Hands and poses");
    this.root.appendChild(
      this.el("div", "opacity:.75;font-size:12px", "The hand sliders shape every character's relaxed hand. Arjun holds the poses; the camera can look at anyone."),
    );
    this.cap("Arjun holds a pose");
    this.row(POSES.map((x) => x[0]), (i) => this.setPose(i), () => POSES.findIndex((x) => x[0] === this.pose));
    // the hand that holds Dadi's has its own sliders: they sit right under the poses, shown with that pose
    const grip = this.el("div", "margin:4px 0 2px;padding:4px 8px 6px;border-left:3px solid #d08a2c;background:rgba(208,138,44,.12);border-radius:4px");
    const box = this.root;
    this.root = grip;
    this.cap("His right hand, holding Dadi's: these Grip sliders shape it. (The hand sliders below shape his free hand and everyone's relaxed hands.)");
    for (const sl of GRIP) this.slider(sl.label, sl.min, sl.max, this.s.grip[sl.key], (v) => (this.s.grip[sl.key] = v));
    this.root = box;
    this.root.appendChild(grip);
    const showGrip = () => (grip.style.display = POSES.find((x) => x[0] === this.pose)?.[1] === "holdHand" ? "" : "none");
    showGrip();
    this.repaint.push(showGrip);
    this.cap("Camera looks at");
    this.row(WHO, (i) => {
      this.who = WHO[i];
      if (this.who !== "Arjun" && this.view === null) this.view = 0;
      this.repaint.forEach((f) => f());
      this.push();
    }, () => WHO.indexOf(this.who));
    this.cap("Look from");
    this.row(VIEWS.map((x) => x[0]), (i) => {
      this.view = VIEWS[i][1];
      this.push();
    }, () => VIEWS.findIndex((x) => x[1] === this.view));
    this.cap("Close-up on");
    this.row(FOCUS.map((x) => x[0]), (i) => {
      this.focus = i;
      this.push();
    }, () => this.focus);
    this.slider("Camera distance", 0.6, 3, this.zoom, (v) => (this.zoom = v), 0.05);
    for (const sl of SLIDERS) {
      this.slider(sl.label, sl.min, sl.max, this.s.hands[sl.key], (v) => {
        this.s.hands[sl.key] = v;
        this.touched.add(sl.key);
      });
    }

    // ---- face
    this.heading("🙂 Face");
    this.root.appendChild(
      this.el("div", "opacity:.75;font-size:12px", "On the character the camera looks at. Moving a slider holds that face; the buttons play a passing expression."),
    );
    this.row(["Happy", "Sad", "Surprised", "Angry", "Pain"], (i) => {
      this.send({ type: "express", kind: (["happy", "sad", "surprised", "angry", "pain"] as const)[i] });
    }, () => -1);
    const FACE: [string, string, number, number][] = [
      ["smile", "Smile (frown → smile)", -1, 1],
      ["brow", "Brows (down → raised)", -1, 1],
      ["browIn", "Brow middle (worried → cross)", -1, 1],
      ["lids", "Eyes (wide → shut)", -0.3, 1],
      ["jaw", "Mouth (shut → open)", 0, 1],
    ];
    for (const [k, label, lo, hi] of FACE) {
      this.slider(label, lo, hi, 0, (v) => {
        this.face ??= {};
        if (k === "lids") this.face.lidL = this.face.lidR = v;
        else this.face[k] = v;
      });
    }
    const letGo = this.el("button", BTN + ";margin-top:6px;background:#e9dcc8", "Let the face go");
    letGo.onclick = () => {
      this.face = null;
      this.push();
    };
    this.root.appendChild(letGo);

    // ---- skin
    this.heading("🎨 Arjun's skin");
    this.slider("Skin tone (lighter → darker)", -1, 1, this.s.skin.tone, (v) => (this.s.skin.tone = v));
    this.slider("Skin warmth (cooler → warmer)", -1, 1, this.s.skin.warm, (v) => (this.s.skin.warm = v));

    // ---- world
    this.heading("🌙 World");
    this.row(["Day", "Night"], (i) => {
      this.night = i === 1;
      this.send({ type: "night", on: this.night });
    }, () => (this.night ? 1 : 0));

    // ---- music
    this.heading("🎵 Music");
    this.root.appendChild(
      this.el("div", "opacity:.75;font-size:12px", "Every track in the BelieverGame/music folder. Add or remove files there and reload the game."),
    );
    this.slider("Music volume", 0, 2, this.s.music, (v) => (this.s.music = v));
    this.tracksBox = this.el("div", "margin-top:8px");
    this.root.appendChild(this.tracksBox);
    const skip = this.el("button", BTN + ";margin-top:6px;background:#e9dcc8", "⏭ Next track");
    skip.onclick = () => this.send({ type: "music", skip: true });
    this.root.appendChild(skip);
    this.trackList();

    // ---- sound effects
    this.heading("🔊 Sound effects");
    this.root.appendChild(this.el("div", "opacity:.75;font-size:12px", "▶ plays one in the game so you can tell which is which. 0 = off."));
    for (const [k, label] of SFX) {
      this.slider(label, 0, 2, this.s.sfx[k], (v) => (this.s.sfx[k] = v));
      const hear = this.el("button", BTN + ";flex:none;margin-top:2px;background:#e9dcc8", "▶ Hear it");
      hear.onclick = () => this.send({ type: "sfx", sample: k });
      this.root.appendChild(hear);
    }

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
    mk("Reload game", () => {
      this.send({ type: "reload" });
      this.say("Game reloading…");
    });
    mk("Back to built-in", () => {
      clearAdminSettings();
      this.send({ type: "reload" });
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

  /** One row per track: in the playlist or not, and ▶ to play it now; the one playing is lit. */
  private trackList() {
    const box = this.tracksBox;
    box.replaceChildren();
    if (!this.tracks.length) {
      box.appendChild(this.el("div", "opacity:.7;font-size:12px", "(the tracks show here once the game is open)"));
      return;
    }
    for (const name of this.tracks) {
      const on = !this.s.musicOff.includes(name);
      const r = this.el("div", "display:flex;align-items:center;gap:6px;padding:3px 4px;border-radius:6px" + (name === this.playing ? ";background:rgba(240,180,90,.22)" : ""));
      const cb = this.el("input");
      cb.type = "checkbox";
      cb.checked = on;
      cb.title = "In the playlist";
      cb.onchange = () => {
        this.s.musicOff = cb.checked ? this.s.musicOff.filter((x) => x !== name) : [...this.s.musicOff, name];
        this.show();
        this.push();
      };
      const lab = this.el("span", "flex:1;font-size:12px" + (on ? "" : ";opacity:.5;text-decoration:line-through"), (name === this.playing ? "♪ " : "") + name);
      const play = this.el("button", BTN + ";flex:none;background:#e9dcc8", "▶");
      play.title = "Play now";
      play.onclick = () => {
        this.s.musicOff = this.s.musicOff.filter((x) => x !== name);
        this.push();
        this.send({ type: "music", play: name });
      };
      r.append(cb, lab, play);
      box.appendChild(r);
    }
  }

  private say(t: string) {
    this.status.textContent = t;
  }

  private text() {
    const r = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +v.toFixed(2)]));
    return `pose: ${this.pose}\nhands: ${JSON.stringify(r(this.s.hands))}\ngrip: ${JSON.stringify(r(this.s.grip))}\nskin: ${JSON.stringify(r(this.s.skin))}\nmusic: ${this.s.music.toFixed(2)}${this.s.musicOff.length ? `  (off: ${this.s.musicOff.join(", ")})` : ""}
sfx: ${JSON.stringify(r(this.s.sfx))}`;
  }

  private show() {
    this.out.textContent = this.text();
  }

  private setPose(i: number) {
    const [name, kind] = POSES[i];
    this.pose = name;
    // play normally hands the camera back to the game; holding a pose starts from the front
    if (kind === undefined) this.view = null;
    else if (this.view === null) this.view = 0;
    // holding Dadi's hand: look at Arjun's holding (right) hand, close up, so the Grip sliders show
    if (kind === "holdHand") {
      this.who = "Arjun";
      this.focus = FOCUS.findIndex((x) => x[0] === "Right hand");
    }
    this.repaint.forEach((f) => f());
    this.push();
  }
}

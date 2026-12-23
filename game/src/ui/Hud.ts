import { Scene } from "@babylonjs/core";
import { AdvancedDynamicTexture, Button, Control, Rectangle, ScrollViewer, StackPanel, TextBlock } from "@babylonjs/gui";
import { KEY_HELP } from "../input/keymap";
import type { LedgerEntry } from "../karma/KarmaSystem";
import { LANG_LABEL, cycleLang, lang, musicEnabled, nightEnabled, setMusicEnabled, setNightEnabled, setVoiceEnabled, tr, voiceEnabled } from "../i18n/lang";

const FONT = '"Segoe UI", "Nirmala UI", sans-serif';
const SAFFRON = "#f39c12";
const CREAM = "#fff3dc";
const DARK = "rgba(28,18,10,0.78)";

export interface DialogueLine {
  speaker: string;
  text: string;
}
export interface Choice {
  label: string;
  hint?: string;
}

function text(t: string, size = 18, color = CREAM, bold = false) {
  const tb = new TextBlock();
  tb.text = t;
  tb.fontSize = size;
  tb.color = color;
  tb.fontFamily = FONT;
  tb.fontWeight = bold ? "bold" : "normal";
  tb.textWrapping = true;
  tb.resizeToFit = true;
  return tb;
}

/** A glowing keyboard key, e.g. [E], so the player sees exactly what to press. */
function keycap(label: string, size = 30) {
  const r = new Rectangle("key_" + label);
  r.width = `${size + (label.length - 1) * 11}px`;
  r.height = `${size}px`;
  r.cornerRadius = 7;
  r.thickness = 2;
  r.color = "#fff3d6";
  r.background = SAFFRON;
  r.shadowColor = "rgba(255,190,60,0.95)";
  r.shadowBlur = 14;
  const t = new TextBlock();
  t.text = label;
  t.fontSize = Math.round(size * 0.62);
  t.fontWeight = "bold";
  t.fontFamily = FONT;
  t.color = "#24160a";
  r.addControl(t);
  return r;
}

function bar(label: string, color: string, width = 260) {
  const wrap = new StackPanel();
  wrap.isVertical = true;
  wrap.width = `${width}px`;
  wrap.adaptHeightToChildren = true;
  const lab = text(label, 14, CREAM, true);
  lab.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
  lab.paddingBottom = "2px";
  const bg = new Rectangle();
  bg.height = "16px";
  bg.thickness = 1;
  bg.color = "rgba(255,255,255,0.5)";
  bg.background = "rgba(0,0,0,0.45)";
  bg.cornerRadius = 4;
  const fill = new Rectangle();
  fill.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
  fill.thickness = 0;
  fill.background = color;
  fill.width = 0.5;
  fill.cornerRadius = 3;
  bg.addControl(fill);
  wrap.addControl(lab);
  wrap.addControl(bg);
  wrap.paddingBottom = "6px";
  return { wrap, fill, lab };
}

/** All on-screen UI (Babylon GUI). */
export class Hud {
  readonly ui: AdvancedDynamicTexture;
  private health: ReturnType<typeof bar>;
  private sh: ReturnType<typeof bar>;
  private stamina: ReturnType<typeof bar>;
  private money: TextBlock;
  private objective: TextBlock;
  private clock: TextBlock;
  private prompt: Rectangle;
  private promptText: TextBlock;
  private toasts: StackPanel;
  private dlg: Rectangle;
  private dlgSpeaker: TextBlock;
  private dlgText: TextBlock;
  private dlgChoices: StackPanel;
  private dlgHint: TextBlock;
  private dlgKeys: StackPanel;
  private promptKeys: StackPanel;
  private keycaps: Rectangle[] = [];
  private banner: TextBlock;
  private bannerTimer = 0;
  private overlay: Rectangle | null = null;
  private shLabel: TextBlock;

  dialogueActive = false;
  private lines: DialogueLine[] = [];
  private lineIdx = 0;
  private choices: Choice[] = [];
  private dlgInner!: StackPanel;
  private objBox!: Rectangle;
  private resolver: ((choice: number) => void) | null = null;
  private promptRow!: StackPanel;
  private hintRow!: StackPanel;
  /** Text scale of the dialogue box and of the [E] prompt: 1 on desktop, larger on phones (see fitDialogue). */
  private fs = 1;
  private pfs = 1;
  /** The box's distance above the bottom edge (GUI units), before the cutscene bars push it up. */
  private dlgBase = 30;
  private barsH = 0;
  /** Set by the game: a tap on the [E] / [F] prompt presses that key (phones). */
  onPromptTap: ((key: string) => void) | null = null;

  constructor(scene: Scene) {
    this.ui = AdvancedDynamicTexture.CreateFullscreenUI("hud", true, scene);
    this.ui.idealHeight = 900;
    // portrait phones: the narrow side sets the scale, so the HUD and minimap fit the width
    this.ui.idealWidth = 700;
    this.ui.useSmallestIdeal = true;

    // top-left stats
    const stats = new Rectangle("stats");
    stats.width = "300px";
    stats.adaptHeightToChildren = true;
    stats.thickness = 0;
    stats.background = DARK;
    stats.cornerRadius = 10;
    stats.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    stats.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    stats.left = "16px";
    stats.top = "16px";
    const sp = new StackPanel();
    sp.paddingTop = "10px";
    sp.paddingBottom = "8px";
    sp.paddingLeft = "20px";
    sp.paddingRight = "20px";
    sp.adaptHeightToChildren = true;
    stats.addControl(sp);
    this.health = bar("Health", "#e74c3c");
    this.sh = bar("Spiritual Health", SAFFRON);
    this.shLabel = this.sh.lab;
    this.stamina = bar("Prana", "#5dade2");
    this.stamina.wrap.isVisible = false;
    this.money = text("₹ 200", 18, "#f9e79f", true);
    this.money.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    sp.addControl(this.health.wrap);
    sp.addControl(this.sh.wrap);
    sp.addControl(this.stamina.wrap);
    sp.addControl(this.money);
    this.ui.addControl(stats);

    // objective (top centre)
    const obj = new Rectangle("objective");
    this.objBox = obj;
    obj.adaptWidthToChildren = true;
    obj.adaptHeightToChildren = true;
    obj.thickness = 0;
    obj.background = DARK;
    obj.cornerRadius = 10;
    obj.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    obj.top = "16px";
    const osp = new StackPanel();
    osp.adaptWidthToChildren = true;
    osp.paddingLeft = "18px";
    osp.paddingRight = "18px";
    osp.paddingTop = "6px";
    osp.paddingBottom = "6px";
    this.objective = text("", 19, CREAM, true);
    this.objective.textWrapping = false;
    this.clock = text("", 15, "#f5cba7");
    this.clock.textWrapping = false;
    osp.addControl(this.objective);
    osp.addControl(this.clock);
    obj.addControl(osp);
    this.ui.addControl(obj);

    // interaction prompt
    this.prompt = new Rectangle("prompt");
    this.prompt.adaptWidthToChildren = true;
    this.prompt.height = "44px";
    this.prompt.thickness = 2;
    this.prompt.color = SAFFRON;
    this.prompt.background = DARK;
    this.prompt.cornerRadius = 22;
    this.prompt.verticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
    this.prompt.top = "-150px";
    this.promptText = text("", 19, CREAM, true);
    this.promptText.textWrapping = false;
    this.promptText.paddingLeft = "10px";
    this.promptText.paddingRight = "22px";
    const prow = new StackPanel("promptRow");
    this.promptRow = prow;
    prow.isVertical = false;
    prow.height = "44px";
    this.promptKeys = new StackPanel("promptKeys");
    this.promptKeys.isVertical = false;
    this.promptKeys.height = "44px";
    this.promptKeys.paddingLeft = "8px";
    prow.addControl(this.promptKeys);
    prow.addControl(this.promptText);
    this.prompt.addControl(prow);
    this.prompt.isVisible = false;
    // phones: the prompt is a button too (the E button is a thumb's stretch away, and the prompt is what the eye is on)
    this.prompt.isPointerBlocker = true;
    this.prompt.onPointerUpObservable.add(() => {
      if (!this.touch || !this.prompt.isVisible) return;
      const m = /^\[(\w+)\]/.exec(this.promptShown);
      this.onPromptTap?.(m ? m[1] : "E");
    });
    this.ui.addControl(this.prompt);

    // karma toasts (right)
    this.toasts = new StackPanel("toasts");
    this.toasts.width = "380px";
    this.toasts.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    this.toasts.verticalAlignment = Control.VERTICAL_ALIGNMENT_TOP;
    this.toasts.top = "16px";
    this.toasts.left = "-16px";
    this.ui.addControl(this.toasts);

    // banner (centre)
    this.banner = text("", 40, "#fdebd0", true);
    this.banner.shadowColor = "black";
    this.banner.shadowBlur = 8;
    this.banner.top = "-120px";
    this.banner.isVisible = false;
    this.ui.addControl(this.banner);

    // dialogue
    this.dlg = new Rectangle("dialogue");
    this.dlg.width = "760px";
    this.dlg.adaptHeightToChildren = true;
    this.dlg.thickness = 2;
    this.dlg.color = SAFFRON;
    this.dlg.background = "rgba(28,18,10,0.9)";
    this.dlg.cornerRadius = 12;
    this.dlg.verticalAlignment = Control.VERTICAL_ALIGNMENT_BOTTOM;
    this.dlg.top = "-30px";
    this.dlg.zIndex = 20; // over the minimap and the cinematic bars
    // inner column: an explicit width (box minus 2 x 24 px margin) rather than side padding, which
    // shifted the options and the "Press ..." line right without narrowing them, so they were cut off
    const dsp = new StackPanel();
    this.dlgInner = dsp;
    dsp.paddingTop = "12px";
    dsp.paddingBottom = "12px";
    dsp.adaptHeightToChildren = true;
    this.dlgSpeaker = text("", 18, SAFFRON, true);
    this.dlgSpeaker.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.dlgText = text("", 20, CREAM);
    this.dlgText.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
    this.dlgText.paddingTop = "4px";
    this.dlgChoices = new StackPanel();
    this.dlgChoices.adaptHeightToChildren = true;
    this.dlgChoices.paddingTop = "8px";
    this.dlgHint = text("", 17, "#ffe7b8", true);
    this.dlgHint.textWrapping = false;
    this.dlgHint.paddingLeft = "10px";
    const hrow = new StackPanel("hintRow");
    this.hintRow = hrow;
    hrow.isVertical = false;
    hrow.height = "42px";
    hrow.horizontalAlignment = Control.HORIZONTAL_ALIGNMENT_RIGHT;
    hrow.paddingTop = "8px";
    this.dlgKeys = new StackPanel("hintKeys");
    this.dlgKeys.isVertical = false;
    this.dlgKeys.height = "34px";
    hrow.addControl(this.dlgKeys);
    hrow.addControl(this.dlgHint);
    dsp.addControl(this.dlgSpeaker);
    dsp.addControl(this.dlgText);
    dsp.addControl(this.dlgChoices);
    dsp.addControl(hrow);
    this.dlg.addControl(dsp);
    // phones: a tap anywhere on the box reads on (as the E button does); a choice still needs its own button
    this.dlg.isPointerBlocker = true;
    this.dlg.onPointerUpObservable.add(() => {
      if (this.touch) this.dialogueInput(true, -1);
    });
    this.dlg.isVisible = false;
    this.ui.addControl(this.dlg);
    this.fitDialogue();
    scene.getEngine().onResizeObservable.add(() => this.fitDialogue());

    // pulse the key caps so they catch the eye
    scene.onBeforeRenderObservable.add(() => {
      const a = 0.5 + 0.5 * Math.sin(performance.now() / 260);
      for (const k of this.keycaps) {
        k.shadowBlur = 6 + 16 * a;
        k.scaleX = k.scaleY = 1 + 0.06 * a;
      }
    });

  }

  setStats(health: number, sh: number, money: number, stamina: number | null, blessed: boolean, low: boolean) {
    this.health.fill.width = Math.max(0.001, health / 100);
    this.sh.fill.width = Math.max(0.001, sh / 100);
    this.sh.fill.background = low ? "#7f8c8d" : blessed ? "#ffd54f" : SAFFRON;
    this.shLabel.text = `Spiritual Health  ${Math.round(sh)}${blessed ? "  ✦ Aashirvad" : low ? "  (clouded)" : ""}`;
    this.money.text = `₹ ${money}`;
    this.stamina.wrap.isVisible = stamina !== null;
    if (stamina !== null) this.stamina.fill.width = Math.max(0.001, stamina);
  }

  setObjective(t: string, clock = "") {
    this.objective.text = t;
    this.clock.text = clock;
    this.clock.isVisible = !!clock;
  }

  setClock(clock: string) {
    this.clock.text = clock;
    this.clock.isVisible = !!clock;
  }

  private setKeys(panel: StackPanel, keys: string[], size: number) {
    for (const c of panel.children.slice()) {
      this.keycaps = this.keycaps.filter((k) => k !== c);
      c.dispose();
    }
    keys.forEach((k, i) => {
      const cap = keycap(k, size);
      if (i > 0) cap.paddingLeft = "6px";
      if (i > 0) cap.width = `${parseInt(cap.width as string) + 6}px`;
      panel.addControl(cap);
      this.keycaps.push(cap);
    });
  }

  private promptShown = "";

  setPrompt(t: string | null) {
    this.prompt.isVisible = !!t && !this.dialogueActive && !this.overlay;
    if (!t || t === this.promptShown) return;
    this.promptShown = t;
    const m = /^\[(\w+)\]\s*(.*)$/.exec(t);
    this.setKeys(this.promptKeys, m ? [m[1]] : [], Math.round(30 * this.pfs));
    this.promptText.text = m ? m[2] : t;
  }

  toast(t: string, positive: boolean) {
    const r = new Rectangle();
    r.height = "56px";
    r.thickness = 0;
    r.background = positive ? "rgba(120,72,10,0.85)" : "rgba(70,30,40,0.85)";
    r.cornerRadius = 8;
    r.paddingBottom = "6px";
    const tb = text(t, 16, positive ? "#ffe9b3" : "#f5b7b1", true);
    tb.paddingLeft = "12px";
    tb.paddingRight = "12px";
    r.addControl(tb);
    this.toasts.addControl(r);
    let life = 4.5;
    const obs = this.ui.getScene()!.onBeforeRenderObservable.add(() => {
      life -= this.ui.getScene()!.getEngine().getDeltaTime() / 1000;
      if (life < 1) r.alpha = Math.max(0, life);
      if (life <= 0) {
        this.toasts.removeControl(r);
        r.dispose();
        this.ui.getScene()!.onBeforeRenderObservable.remove(obs);
      }
    });
  }

  showBanner(t: string, seconds = 3) {
    this.banner.text = t;
    this.banner.isVisible = true;
    this.banner.alpha = 1;
    this.bannerTimer = seconds;
  }

  update(dt: number) {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer < 0.8) this.banner.alpha = Math.max(0, this.bannerTimer / 0.8);
      if (this.bannerTimer <= 0) this.banner.isVisible = false;
    }
  }

  // ---------------------------------------------------------------- dialogue

  /** GUI pixels per CSS pixel is 1/k: the HUD scales by the smaller of width / 700 and height / 900. */
  private guiScale() {
    const cv = this.ui.getScene()?.getEngine().getRenderingCanvas();
    if (!cv || !cv.clientWidth) return 1;
    return Math.min(this.ui.idealWidth ? cv.clientWidth / this.ui.idealWidth : Infinity, cv.clientHeight / (this.ui.idealHeight || 900));
  }

  /**
   * The box is 760 wide on a desktop. Phones: the HUD is scaled to fit the screen's narrow side (0.4 to 0.55 CSS px a
   * GUI unit), which left the lines 8 to 11 CSS px tall, too small to read in landscape; there the text is scaled up to
   * about 15 CSS px. Portrait: the box spans the width. Landscape: it sits bottom-left, wide, and clear of the E and
   * choice buttons at the right thumb. It is lifted a little above the bottom edge (home indicator, gesture bar).
   */
  private fitDialogue() {
    const cv = this.ui.getScene()?.getEngine().getRenderingCanvas();
    const k = this.guiScale();
    const cw = cv?.clientWidth ?? 0;
    const ch = cv?.clientHeight ?? 0;
    const avail = cw ? cw / k - 24 : 760;
    const phone = this.touch && cw > 0;
    const landscape = phone && cw > ch;
    const f = phone ? Math.max(1, 15 / (20 * k)) : 1;
    this.fs = f;
    let w = Math.min(760, avail);
    if (landscape) w = Math.min(avail, Math.max(760, (cw - 212) / k));
    w = Math.round(w);
    this.dlg.width = `${w}px`;
    this.dlgInner.width = `${w - 48}px`;
    this.dlg.horizontalAlignment = landscape ? Control.HORIZONTAL_ALIGNMENT_LEFT : Control.HORIZONTAL_ALIGNMENT_CENTER;
    this.dlg.left = landscape ? `${Math.round(12 / k)}px` : "0px";
    this.dlgBase = phone ? 30 + Math.round(14 / k) : 30;
    this.dlg.top = `${-this.dlgBase - this.barsH * 9}px`;
    this.dlgSpeaker.fontSize = Math.round(18 * f);
    this.dlgText.fontSize = Math.round(20 * f);
    this.dlgHint.fontSize = Math.round(17 * f);
    this.hintRow.height = `${Math.round(42 * f)}px`;
    this.dlgKeys.height = `${Math.round(34 * f)}px`;
    for (const c of this.dlgChoices.children) this.sizeChoice(c as Button);
    if (this.dialogueActive) this.renderHint();
    // the [E] prompt: at least ~14 CSS px on a phone
    const pf = phone ? Math.max(1, 14 / (19 * k)) : 1;
    if (pf !== this.pfs) {
      this.pfs = pf;
      this.promptShown = ""; // rebuilds its key cap at the new size
    }
    const ph = `${Math.round(44 * pf)}px`;
    this.prompt.height = ph;
    this.prompt.cornerRadius = Math.round(22 * pf);
    this.promptRow.height = ph;
    this.promptKeys.height = ph;
    this.promptText.fontSize = Math.round(19 * pf);
    // narrow (portrait) screens: the top row has no room between the stats panel and the minimap,
    // so the objective sits below both instead of on top of them
    const narrow = avail + 24 < 1000;
    this.objBox.top = narrow ? "285px" : "16px";
    // narrow touch screens: the [E] prompt goes above the joystick / E / jump cluster (~200 CSS px tall)
    this.prompt.top = narrow && this.touch ? `-${Math.ceil(205 / k)}px` : "-150px";
  }

  /** A choice button's size follows the box's text scale. */
  private sizeChoice(b: Button) {
    const f = this.fs;
    b.height = `${Math.round(40 * f)}px`;
    b.fontSize = Math.round(18 * f);
    b.paddingBottom = `${Math.round(6 * f)}px`;
    if (b.textBlock) {
      b.textBlock.fontSize = Math.round(18 * f); // the label keeps its own size, not the button's
      b.textBlock.paddingLeft = `${Math.round(12 * f)}px`;
    }
  }

  /** How many numbered choices are on screen right now (0 while lines are still being read). */
  get choiceCount() {
    return this.dialogueActive && this.lineIdx === this.lines.length - 1 ? this.choices.length : 0;
  }

  /** The dialogue box's top edge and centre in CSS pixels (for touch buttons placed above it). */
  dialogueAnchor(): { top: number; cx: number } | null {
    if (!this.dialogueActive) return null;
    const cv = this.ui.getScene()?.getEngine().getRenderingCanvas();
    const m = this.dlg._currentMeasure;
    if (!cv || !cv.clientWidth || !m.width) return null;
    const px = cv.width / cv.clientWidth; // GUI texture pixels per CSS pixel
    return { top: m.top / px, cx: (m.left + m.width / 2) / px };
  }

  /** Called with the English speaker name and the translated text of each line shown; null when the box closes. */
  onLine: ((speaker: string | null, text: string) => void) | null = null;

  /** Show lines; if choices are given they appear with the last line. Resolves with the choice index (or -1). */
  dialogue(lines: DialogueLine[], choices: Choice[] = []): Promise<number> {
    this.lines = lines;
    this.lineIdx = 0;
    this.choices = choices;
    this.dialogueActive = true;
    this.fitDialogue();
    this.dlg.isVisible = true;
    this.prompt.isVisible = false;
    this.renderLine();
    return new Promise((res) => (this.resolver = res));
  }

  private renderLine() {
    const l = this.lines[this.lineIdx];
    this.dlgSpeaker.text = tr(l.speaker);
    this.dlgText.text = tr(l.text);
    this.onLine?.(l.speaker, tr(l.text));
    this.dlgChoices.clearControls();
    const last = this.lineIdx === this.lines.length - 1;
    if (last && this.choices.length) {
      this.choices.forEach((c, i) => {
        const b = Button.CreateSimpleButton(`choice${i}`, `${i + 1}.  ${tr(c.label)}${c.hint ? `   (${c.hint})` : ""}`);
        b.color = CREAM;
        b.background = "rgba(243,156,18,0.18)";
        b.thickness = 1;
        b.cornerRadius = 6;
        b.fontFamily = FONT;
        if (b.textBlock) b.textBlock.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
        this.sizeChoice(b);
        b.onPointerUpObservable.add(() => this.choose(i));
        this.dlgChoices.addControl(b);
      });
    }
    this.renderHint();
  }

  /** The key caps and the "Press / Tap ..." line under the text. */
  private renderHint() {
    const last = this.lineIdx === this.lines.length - 1;
    const size = Math.round(30 * this.fs);
    if (last && this.choices.length) {
      const keys = this.choices.map((_, i) => String(i + 1));
      this.setKeys(this.dlgKeys, keys, size);
      const verb = this.touch ? "Tap" : "Press";
      this.dlgHint.text = tr(`${verb} ${keys.slice(0, -1).join(", ")} or ${keys[keys.length - 1]} to choose`);
    } else {
      this.setKeys(this.dlgKeys, ["E"], size);
      this.dlgHint.text = tr(this.touch ? (last ? "Tap here or E to close" : "Tap here or E to continue") : last ? "Press E to close" : "Press E to continue");
    }
  }

  /** Called by the game with key presses. */
  dialogueInput(advance: boolean, choice: number) {
    if (!this.dialogueActive) return;
    const last = this.lineIdx === this.lines.length - 1;
    if (last && this.choices.length) {
      if (choice >= 0 && choice < this.choices.length) this.choose(choice);
      return;
    }
    if (advance) {
      if (last) this.choose(-1);
      else {
        this.lineIdx++;
        this.renderLine();
      }
    }
  }

  private choose(i: number) {
    this.onLine?.(null, "");
    this.dialogueActive = false;
    this.dlg.isVisible = false;
    const r = this.resolver;
    this.resolver = null;
    r?.(i);
  }

  // ---------------------------------------------------------------- overlays

  get overlayOpen() {
    return !!this.overlay;
  }

  closeOverlay() {
    if (this.overlay) {
      this.ui.removeControl(this.overlay);
      this.overlay.dispose();
      this.overlay = null;
    }
  }

  private makeOverlay(alpha = 0.82) {
    this.closeOverlay();
    const o = new Rectangle("overlay");
    o.thickness = 0;
    o.background = `rgba(18,10,6,${alpha})`;
    this.ui.addControl(o);
    this.overlay = o;
    this.prompt.isVisible = false;
    return o;
  }

  private panel(o: Rectangle, width = 720) {
    const p = new StackPanel();
    p.width = `${width}px`;
    p.adaptHeightToChildren = true;
    o.addControl(p);
    return p;
  }

  private button(label: string, onClick: () => void, primary = false) {
    const b = Button.CreateSimpleButton(label, label);
    b.width = "320px";
    b.height = "52px";
    b.color = primary ? "#2b1a0b" : CREAM;
    b.background = primary ? SAFFRON : "rgba(255,255,255,0.08)";
    b.cornerRadius = 26;
    b.thickness = primary ? 0 : 1;
    b.fontFamily = FONT;
    b.fontSize = 20;
    b.fontWeight = "bold";
    b.paddingTop = "10px";
    b.onPointerUpObservable.add(onClick);
    return b;
  }

  /** Language and voice toggles shared by the start and pause menus. */
  private languageButtons(p: StackPanel) {
    const langBtn = this.button(`Dialogue: ${LANG_LABEL[lang()]}`, () => {
      const l = cycleLang();
      if (langBtn.textBlock) langBtn.textBlock.text = `Dialogue: ${LANG_LABEL[l]}`;
      for (const b of this.guideButtons) if (b.textBlock) b.textBlock.text = tr("Game guide");
    });
    const voiceBtn = this.button(`Voices: ${voiceEnabled() ? "On" : "Off"}`, () => {
      setVoiceEnabled(!voiceEnabled());
      if (voiceBtn.textBlock) voiceBtn.textBlock.text = `Voices: ${voiceEnabled() ? "On" : "Off"}`;
    });
    const musicBtn = this.button(`Music: ${musicEnabled() ? "On" : "Off"}`, () => {
      setMusicEnabled(!musicEnabled());
      if (musicBtn.textBlock) musicBtn.textBlock.text = `Music: ${musicEnabled() ? "On" : "Off"}`;
    });
    const nightBtn = this.button(`Night: ${nightEnabled() ? "On" : "Off"}`, () => {
      setNightEnabled(!nightEnabled());
      if (nightBtn.textBlock) nightBtn.textBlock.text = `Night: ${nightEnabled() ? "On" : "Off"}`;
    });
    this.nightButtons.push(nightBtn);
    p.addControl(langBtn);
    p.addControl(voiceBtn);
    p.addControl(musicBtn);
    p.addControl(nightBtn);
    if (this.graphics) {
      const g = this.graphics;
      const gBtn = this.button(`Graphics: ${g.label()}`, () => {
        g.cycle();
        if (gBtn.textBlock) gBtn.textBlock.text = `Graphics: ${g.label()}`;
      });
      p.addControl(gBtn);
    }
  }

  private nightButtons: Button[] = [];
  /** The pause menu's "Game guide" button: relabelled when the dialogue language changes. */
  private guideButtons: Button[] = [];
  /** Keep the menus' Night button in step after the N key. */
  syncNight() {
    for (const b of this.nightButtons) if (b.textBlock) b.textBlock.text = `Night: ${nightEnabled() ? "On" : "Off"}`;
  }

  /** Set by the game: the graphics quality toggle shown in the menus. */
  graphics: { label: () => string; cycle: () => void } | null = null;

  private bars: Rectangle[] = [];
  private barsOn = false;
  /** Cinema letterbox bars for cutscenes. */
  letterbox(on: boolean) {
    this.barsOn = on;
    if (!this.bars.length) {
      for (const top of [true, false]) {
        const r = new Rectangle(top ? "barTop" : "barBottom");
        r.width = "100%";
        r.height = "0%";
        r.thickness = 0;
        r.background = "black";
        r.isPointerBlocker = false;
        r.verticalAlignment = top ? Control.VERTICAL_ALIGNMENT_TOP : Control.VERTICAL_ALIGNMENT_BOTTOM;
        this.ui.addControl(r);
        this.bars.push(r);
      }
      let h = 0;
      this.ui.getScene()!.onBeforeRenderObservable.add(() => {
        const dt = this.ui.getScene()!.getEngine().getDeltaTime() / 1000;
        const want = this.barsOn ? 11 : 0;
        if (Math.abs(want - h) < 0.01) return;
        h += Math.sign(want - h) * Math.min(Math.abs(want - h), dt * 14);
        for (const b of this.bars) b.height = `${h}%`;
        // keep the dialogue (aarti choices) above the bottom bar (GUI is 900 units tall)
        this.barsH = h;
        this.dlg.top = `${-this.dlgBase - h * 9}px`;
      });
    }
  }

  /** Set by the game on phones / tablets: the menus show the touch layout instead of keys. */
  private _touch = false;
  get touch() {
    return this._touch;
  }
  set touch(on: boolean) {
    this._touch = on;
    this.fitDialogue();
  }

  private controlsList(p: StackPanel) {
    const help: [string, string][] = this.touch
      ? [
          ["Left thumb", "Move  ·  push to the edge to run"],
          ["Right thumb", "Drag to look around"],
          ["Two fingers", "Pinch to zoom the camera"],
          ["E", "Interact  ·  Next line  ·  Hold to breathe"],
          ["⤒  /  🚗", "Jump  /  Get in or out of a car"],
          ["📜  /  ❚❚", "Karma ledger  /  Pause"],
        ]
      : KEY_HELP;
    for (const [k, v] of help) {
      const row = text(`${k}   —   ${v}`, 16, "#f0dcc0");
      row.paddingTop = "2px";
      p.addControl(row);
    }
  }

  showStart(hasSave: boolean, onNew: () => void, onContinue: () => void) {
    const o = this.makeOverlay(0.7);
    const p = this.panel(o);
    const t = text("A BELIEVER", 64, SAFFRON, true);
    t.shadowColor = "black";
    t.shadowBlur = 10;
    p.addControl(t);
    p.addControl(text("Ratnapur  ·  Sandhya Aarti Seva", 22, CREAM));
    const sub = text("A modern town. An ancient dharma. Every deed is written.", 17, "#d5b48a");
    sub.paddingTop = "6px";
    sub.paddingBottom = "18px";
    p.addControl(sub);
    if (hasSave) p.addControl(this.button("Continue", onContinue, true));
    p.addControl(this.button(hasSave ? "New journey" : "Begin", onNew, !hasSave));
    if (hasSave) {
      const n = text(tr("Continue keeps your past choices. New journey starts every encounter fresh."), 14, "#d5b48a");
      n.paddingTop = "4px";
      p.addControl(n);
    }
    this.languageButtons(p);
    const ctl = text("Controls", 18, SAFFRON, true);
    ctl.paddingTop = "22px";
    p.addControl(ctl);
    this.controlsList(p);
    const note = text("Prototype · stand-in characters until the Blender art pass", 13, "#a08060");
    note.paddingTop = "14px";
    p.addControl(note);
  }

  showPause(onResume: () => void, onRestart: () => void) {
    const o = this.makeOverlay();
    const p = this.panel(o, 560);
    p.addControl(text("Paused", 42, SAFFRON, true));
    p.addControl(this.button("Resume", onResume, true));
    p.addControl(this.button("Restart mission", onRestart));
    // the illustrated guide (public/guide), in a new tab so the game keeps its place
    const guideBtn = this.button(tr("Game guide"), () => window.open("guide/index.html", "_blank", "noopener"));
    this.guideButtons = [guideBtn];
    p.addControl(guideBtn);
    this.languageButtons(p);
    const ctl = text("Controls", 18, SAFFRON, true);
    ctl.paddingTop = "18px";
    p.addControl(ctl);
    this.controlsList(p);
  }

  showLedger(
    entries: LedgerEntry[],
    punya: number,
    paap: number,
    sh: number,
    final?: { title: string; text: string; blessed: boolean; onAgain: () => void },
    onClose?: () => void,
  ) {
    const o = this.makeOverlay(final ? 0.88 : 0.8);
    const p = this.panel(o, 760);
    const head = text(final ? "Chitragupta's Ledger" : "Karma Ledger", 40, SAFFRON, true);
    p.addControl(head);
    p.addControl(text(final ? "The record of your day in Ratnapur" : "Your deeds so far  ·  [Tab] or [Esc] to go back", 16, "#d5b48a"));
    const totals = text(`Punya ${punya}    ·    Paap ${paap}    ·    Spiritual Health ${Math.round(sh)}`, 20, CREAM, true);
    totals.paddingTop = "10px";
    totals.paddingBottom = "8px";
    p.addControl(totals);

    const sv = new ScrollViewer();
    sv.width = "740px";
    sv.height = final ? "300px" : "420px";
    sv.thickness = 1;
    sv.color = "rgba(243,156,18,0.4)";
    sv.barColor = SAFFRON;
    const list = new StackPanel();
    list.width = "700px";
    list.adaptHeightToChildren = true;
    if (!entries.length) list.addControl(text("No deeds recorded yet.", 17, "#bfa58a"));
    for (const e of entries) {
      const good = e.punya > 0;
      const mm = Math.floor(e.time / 60);
      const ss = String(Math.floor(e.time % 60)).padStart(2, "0");
      const row = text(`${good ? "✦" : "✕"}  ${mm}:${ss}   ${e.label}    ${good ? `+${e.punya} punya` : `+${e.paap} paap`}   (SH ${e.sh >= 0 ? "+" : ""}${e.sh})`, 17, good ? "#ffe0a3" : "#f5b7b1");
      row.textHorizontalAlignment = Control.HORIZONTAL_ALIGNMENT_LEFT;
      row.paddingTop = "4px";
      list.addControl(row);
    }
    sv.addControl(list);
    p.addControl(sv);
    if (onClose) {
      const back = this.button("Back to game", onClose, true);
      back.paddingTop = "14px";
      p.addControl(back);
    }

    if (final) {
      const v = text(final.title, 34, final.blessed ? "#ffd54f" : "#d5dbdb", true);
      v.paddingTop = "16px";
      p.addControl(v);
      const vt = text(final.text, 18, CREAM);
      vt.paddingBottom = "10px";
      p.addControl(vt);
      p.addControl(this.button("Play again", final.onAgain, true));
      const next = text("Next in development: more of Ratnapur, more missions, Blender characters.", 13, "#a08060");
      next.paddingTop = "10px";
      p.addControl(next);
    }
  }

  showDeath(text1: string, onContinue: () => void) {
    const o = this.makeOverlay(0.75);
    const p = this.panel(o, 600);
    p.addControl(text("You were hurt", 38, "#f5b7b1", true));
    const t = text(text1, 18, CREAM);
    t.paddingBottom = "14px";
    p.addControl(t);
    p.addControl(this.button("Continue", onContinue, true));
  }
}

/**
 * Karma & dharma bookkeeping. Pure logic (no Babylon) so it can be unit-tested.
 *
 * - Punya / paap are hidden running totals.
 * - Spiritual Health (SH) is the visible 0-100 meter.
 * - Every applied deed is written to the ledger (Chitragupta's record).
 */

export interface DharmaRule {
  id: string;
  label: string;
  punya: number;
  paap: number;
  sh: number;
  /** Can only ever happen once per playthrough. */
  once?: boolean;
  /** Seconds before the same rule can fire again. */
  cooldown?: number;
}

export interface DharmaConfig {
  startSH: number;
  blessingThreshold: number;
  lowThreshold: number;
  rules: DharmaRule[];
}

export interface LedgerEntry {
  ruleId: string;
  label: string;
  punya: number;
  paap: number;
  sh: number;
  /** Game time in seconds when it happened. */
  time: number;
}

export interface KarmaState {
  punya: number;
  paap: number;
  sh: number;
  ledger: LedgerEntry[];
  lastFired: Record<string, number>;
}

export type KarmaListener = (entry: LedgerEntry, state: Readonly<KarmaState>) => void;

export const clampSH = (v: number) => Math.max(0, Math.min(100, v));

/** The most Spiritual Health meditation alone can give in one game. */
export const DHYANA_MAX_SH = 12;

export class KarmaSystem {
  readonly config: DharmaConfig;
  private rules = new Map<string, DharmaRule>();
  private listeners: KarmaListener[] = [];
  state: KarmaState;

  constructor(config: DharmaConfig) {
    this.config = config;
    for (const r of config.rules) this.rules.set(r.id, r);
    this.state = KarmaSystem.freshState(config);
  }

  static freshState(config: DharmaConfig): KarmaState {
    return { punya: 0, paap: 0, sh: clampSH(config.startSH), ledger: [], lastFired: {} };
  }

  get sh() {
    return this.state.sh;
  }

  get blessed() {
    return this.state.sh >= this.config.blessingThreshold;
  }

  get low() {
    return this.state.sh < this.config.lowThreshold;
  }

  rule(id: string) {
    return this.rules.get(id);
  }

  onDeed(fn: KarmaListener) {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }

  /** True if the rule would apply right now (exists, not used up, not cooling down). */
  canApply(id: string, now: number): boolean {
    const r = this.rules.get(id);
    if (!r) return false;
    const last = this.state.lastFired[id];
    if (last === undefined) return true;
    if (r.once) return false;
    if (r.cooldown !== undefined) return now - last >= r.cooldown;
    return true;
  }

  /** Apply a deed. Returns the ledger entry, or null if it did not apply. */
  apply(id: string, now: number): LedgerEntry | null {
    const r = this.rules.get(id);
    if (!r) throw new Error(`Unknown dharma rule: ${id}`);
    if (!this.canApply(id, now)) return null;
    const before = this.state.sh;
    this.state.sh = clampSH(before + r.sh);
    this.state.punya += r.punya;
    this.state.paap += r.paap;
    this.state.lastFired[id] = now;
    const entry: LedgerEntry = {
      ruleId: id,
      label: r.label,
      punya: r.punya,
      paap: r.paap,
      sh: this.state.sh - before,
      time: now,
    };
    this.state.ledger.push(entry);
    for (const l of this.listeners) l(entry, this.state);
    return entry;
  }

  /**
   * One calm breath in dhyana: SH rises by one step. A whole sitting is one ledger line
   * whose SH and punya grow with every calm breath taken since `sessionStart`.
   */
  breathe(sessionStart: number, now: number): LedgerEntry | null {
    const r = this.rules.get("dhyana");
    if (!r) return null;
    // dhyana calms, but cannot replace good deeds: at most DHYANA_MAX_SH from it in a whole game
    const fromDhyana = this.state.ledger.filter((e) => e.ruleId === "dhyana").reduce((a, e) => a + e.sh, 0);
    if (fromDhyana >= DHYANA_MAX_SH) return null;
    const last = this.state.ledger[this.state.ledger.length - 1];
    if (!last || last.ruleId !== "dhyana" || last.time < sessionStart) return this.apply("dhyana", now);
    const before = this.state.sh;
    this.state.sh = clampSH(before + r.sh);
    last.sh += this.state.sh - before;
    last.punya += r.punya;
    this.state.punya += r.punya;
    this.state.lastFired.dhyana = now;
    for (const l of this.listeners) l(last, this.state);
    return last;
  }

  hasDone(id: string) {
    return this.state.lastFired[id] !== undefined;
  }

  /** Short verdict used on the ledger screen. */
  verdict(): { title: string; text: string } {
    const { punya, paap, sh } = this.state;
    if (sh >= this.config.blessingThreshold && punya > paap * 2)
      return { title: "Dharmatma", text: "Your deeds shine brighter than the aarti flame. Pandit-ji blesses you with a full heart." };
    if (sh >= 40 && punya >= paap)
      return { title: "Seeker", text: "You walk the path of dharma, though not without stumbling. Keep walking." };
    if (paap > punya)
      return { title: "Lost in Maya", text: "The city distracted you from dharma. The flame still waits for your return." };
    return { title: "Ordinary Soul", text: "Neither great punya nor great paap today. Tomorrow is another chance." };
  }

  load(state: KarmaState) {
    this.state = {
      punya: state.punya ?? 0,
      paap: state.paap ?? 0,
      sh: clampSH(state.sh ?? this.config.startSH),
      ledger: Array.isArray(state.ledger) ? state.ledger : [],
      lastFired: state.lastFired ?? {},
    };
  }

  reset() {
    this.state = KarmaSystem.freshState(this.config);
  }
}

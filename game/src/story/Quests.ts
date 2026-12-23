/**
 * The quest engine (story plan S2): chapters made of milestones made of steps, written as data
 * (see chapter2.ts) and played by Story. The save keeps where the player is and the Seva Diary.
 *
 * Rules from the plan: nothing can be failed or timed out; every milestone ends with a change in the
 * town (a flag that Story turns into props, boards and greetings) and a page in the Seva Diary.
 */

/** A named place Story knows how to find (a door, a person, a spot in the temple). */
export type Where = string;

export interface StepDef {
  id: string;
  /** The objective line on screen. */
  text: string;
  /** Where to go: a marker beam and the [E] prompt stand here. */
  at?: Where;
  /** How close counts as there (metres). */
  radius?: number;
  /** The [E] prompt; with none the scene starts as soon as Arjun is there. */
  prompt?: string;
  /** The scene to play here (a script in the chapter's file). */
  scene?: string;
  /** Only from this hour (the clock moves on by itself; sleeping or resting skips to it). */
  fromHour?: number;
}

export interface MilestoneDef {
  id: string;
  title: string;
  /** The Seva Diary page written when it is done. */
  diary: string;
  /** Flag set in the town when done (a board goes up, people greet Arjun differently...). */
  change?: string;
  steps: StepDef[];
}

export interface ChapterDef {
  id: string;
  n: number;
  title: string;
  /** One line for the chapter card. */
  tagline: string;
  milestones: MilestoneDef[];
}

export interface DiaryEntry {
  day: number;
  /** The tithi line from the Panchang, as the day was written. */
  tithi: string;
  title: string;
  text: string;
}

export interface QuestState {
  chapter: string;
  milestone: number;
  step: number;
  /** Milestone ids finished, in every chapter. */
  done: string[];
  /** Town changes switched on. */
  changes: string[];
  diary: DiaryEntry[];
}

export type QuestEvent =
  | { kind: "step"; step: StepDef }
  | { kind: "milestone"; milestone: MilestoneDef; chapter: ChapterDef }
  | { kind: "chapter"; chapter: ChapterDef };

export class QuestLog {
  state: QuestState = { chapter: "", milestone: 0, step: 0, done: [], changes: [], diary: [] };

  constructor(private chapters: ChapterDef[]) {}

  get chapter(): ChapterDef | null {
    return this.chapters.find((c) => c.id === this.state.chapter) ?? null;
  }

  get milestone(): MilestoneDef | null {
    return this.chapter?.milestones[this.state.milestone] ?? null;
  }

  get step(): StepDef | null {
    return this.milestone?.steps[this.state.step] ?? null;
  }

  /** Is a chapter under way (not finished, not yet begun)? */
  get active() {
    return !!this.step;
  }

  has(change: string) {
    return this.state.changes.includes(change);
  }

  finished(chapterId: string) {
    const c = this.chapters.find((x) => x.id === chapterId);
    return !!c && c.milestones.every((m) => this.state.done.includes(m.id));
  }

  /** Begin a chapter from its first milestone (or carry on where the save left it). */
  begin(chapterId: string): QuestEvent[] {
    if (this.state.chapter === chapterId && this.active) return [];
    const c = this.chapters.find((x) => x.id === chapterId);
    if (!c || this.finished(chapterId)) return [];
    this.state.chapter = chapterId;
    this.state.milestone = 0;
    this.state.step = 0;
    return [{ kind: "chapter", chapter: c }, { kind: "step", step: this.step! }];
  }

  /**
   * The current step is done: move on. Returns what happened (a new step, a milestone finished with
   * its diary page written, the chapter finished) for Story to show.
   */
  advance(day: number, tithi: string): QuestEvent[] {
    const c = this.chapter;
    const m = this.milestone;
    if (!c || !m) return [];
    const out: QuestEvent[] = [];
    this.state.step++;
    if (this.state.step >= m.steps.length) {
      if (!this.state.done.includes(m.id)) this.state.done.push(m.id);
      if (m.change && !this.state.changes.includes(m.change)) this.state.changes.push(m.change);
      this.state.diary.push({ day, tithi, title: m.title, text: m.diary });
      out.push({ kind: "milestone", milestone: m, chapter: c });
      this.state.milestone++;
      this.state.step = 0;
      if (this.state.milestone >= c.milestones.length) {
        out.push({ kind: "chapter", chapter: c });
        return out;
      }
    }
    out.push({ kind: "step", step: this.step! });
    return out;
  }

  /** Where the milestone count stands, for the diary: "3 of 5". */
  progress(): { done: number; of: number } {
    const c = this.chapter;
    if (!c) return { done: 0, of: 0 };
    return { done: c.milestones.filter((m) => this.state.done.includes(m.id)).length, of: c.milestones.length };
  }

  save(): QuestState {
    return JSON.parse(JSON.stringify(this.state)) as QuestState;
  }

  load(s: QuestState | undefined) {
    if (!s) return;
    this.state = {
      chapter: s.chapter ?? "",
      milestone: s.milestone ?? 0,
      step: s.step ?? 0,
      done: s.done ?? [],
      changes: s.changes ?? [],
      diary: s.diary ?? [],
    };
    // a save from an older version of the chapter: keep inside the milestone's steps
    const m = this.milestone;
    if (m && this.state.step >= m.steps.length) this.state.step = 0;
  }
}

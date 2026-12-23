import type { Vector3 } from "@babylonjs/core";
import { dist2D } from "../core/helpers";

/** Something Arjun can use with [E]. */
export interface Interactable {
  id: string;
  pos: () => Vector3;
  radius: number;
  /** Prompt text, or null when not available right now. */
  label: () => string | null;
  act: () => void;
  /** Vertical tolerance (e.g. bell on the platform). */
  maxDy?: number;
  /** Wins over nearer prompts while in range (the story's current step). */
  priority?: boolean;
}

export class Interactions {
  private items: Interactable[] = [];
  current: Interactable | null = null;

  add(i: Interactable) {
    this.items.push(i);
    return i;
  }

  remove(id: string) {
    this.items = this.items.filter((i) => i.id !== id);
  }

  clear() {
    this.items = [];
    this.current = null;
  }

  /** Pick the nearest available interactable to the player's feet. */
  update(feet: Vector3) {
    let best: Interactable | null = null;
    let bestD = Infinity;
    for (const it of this.items) {
      const p = it.pos();
      const d = dist2D(p, feet);
      if (d > it.radius) continue;
      if (Math.abs(p.y - feet.y) > (it.maxDy ?? 2.5)) continue;
      if (!it.label()) continue;
      if (it.priority) {
        best = it;
        break;
      }
      if (d < bestD) {
        bestD = d;
        best = it;
      }
    }
    this.current = best;
    return best;
  }
}

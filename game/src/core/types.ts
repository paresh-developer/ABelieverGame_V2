import type { Scene, Vector3 } from "@babylonjs/core";
import type { AudioSynth } from "../audio/AudioSynth";
import type { Interactions } from "../interaction/Interactable";
import type { KarmaSystem } from "../karma/KarmaSystem";
import type { PlayerController } from "../player/PlayerController";
import type { ThirdPersonCamera } from "../player/ThirdPersonCamera";
import type { Hud } from "../ui/Hud";
import type { Quality } from "./Quality";
import type { Car } from "../vehicle/Car";
import type { District } from "../world/District";
import type { ShopLife } from "../world/ShopLife";

/** What a mission can use from the game. */
export interface GameCtx {
  scene: Scene;
  hud: Hud;
  karma: KarmaSystem;
  audio: AudioSynth;
  player: PlayerController;
  car: Car;
  cam: ThirdPersonCamera;
  district: District;
  /** Ratnapur Bazaar's shops and keepers (absent in tests that build no town). */
  shops?: ShopLife;
  quality: Quality;
  interactions: Interactions;
  /** Seconds since the mission started (game time, paused when paused). */
  time: number;
  money: number;
  flags: Record<string, boolean | number>;
  /** Apply a dharma rule and show feedback. */
  deed(ruleId: string): void;
  /** Feet position of Arjun (or the car when driving). */
  focus(): Vector3;
  /** Where every other body is now (people, animals, the car). */
  bodiesAround(): Vector3[];
  driving(): boolean;
  setMarkers(points: Vector3[]): void;
  save(): void;
  finish(): void;
}

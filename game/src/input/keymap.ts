/** All key bindings in one place. Values are KeyboardEvent.code strings. */
export const KEYMAP = {
  forward: ["KeyW", "ArrowUp"],
  back: ["KeyS", "ArrowDown"],
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  run: ["ShiftLeft", "ShiftRight"],
  jump: ["Space"],
  interact: ["KeyE"],
  vehicle: ["KeyF"],
  prana: ["KeyQ"],
  ledger: ["Tab"],
  pause: ["Escape", "KeyP"],
  horn: ["KeyH"],
  meditate: ["KeyM"],
  night: ["KeyN"],
  diary: ["KeyJ"],
  phone: ["KeyY"],
  handbrake: ["Space"],
  choice1: ["Digit1", "Numpad1"],
  choice2: ["Digit2", "Numpad2"],
  choice3: ["Digit3", "Numpad3"],
  choice4: ["Digit4", "Numpad4"],
  advance: ["KeyE", "Enter"],
  /** In the puja: the next camera view. */
  view: ["KeyC"],
} as const;

export type Action = keyof typeof KEYMAP;

export const KEY_HELP: [string, string][] = [
  ["W A S D / Arrows", "Move (relative to camera)"],
  ["Shift (hold)", "Run"],
  ["Space", "Jump  ·  Handbrake in car"],
  ["Mouse / Wheel", "Look around / Zoom"],
  ["E", "Interact  ·  Next line"],
  ["1 / 2 / 3", "Choose in a dialogue"],
  ["F", "Get in / out of car"],
  ["H", "Horn (in car)"],
  ["Q", "Prana sprint (after Aashirvad)"],
  ["M", "Meditate (move to stop)"],
  ["N", "Night on / off (first evening)"],
  ["J", "Seva Diary"],
  ["Y", "Look at the phone (when it buzzes)"],
  ["Tab", "Karma ledger"],
  ["Esc / P", "Pause"],
];

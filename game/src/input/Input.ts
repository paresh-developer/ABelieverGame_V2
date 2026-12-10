import { KEYMAP, type Action } from "./keymap";

/**
 * Keyboard + mouse state. Call endFrame() once per frame after the game has read it.
 * Mouse look works with pointer lock (click the canvas) and also while dragging.
 */
export class Input {
  private down = new Set<string>();
  private pressedThisFrame = new Set<string>();
  mouseDX = 0;
  mouseDY = 0;
  wheel = 0;
  /** Pinch zoom this frame, in metres of camera distance (+ = further away). */
  zoom = 0;
  private dragging = false;
  /** Set false while a modal UI is open so clicks don't grab the pointer. */
  allowPointerLock = true;
  /** On-screen joystick (touch), -1..1 each; zero when not touching. */
  stick = { x: 0, y: 0 };
  /** Keys held by on-screen buttons (same KeyboardEvent codes as the keymap). */
  private virtual = new Set<string>();
  private lastPointer = "mouse";

  constructor(private canvas: HTMLCanvasElement) {
    window.addEventListener("keydown", (e) => {
      if (e.code === "Tab" || e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
      if (!this.down.has(e.code)) this.pressedThisFrame.add(e.code);
      this.down.add(e.code);
    });
    window.addEventListener("keyup", (e) => this.down.delete(e.code));
    window.addEventListener("blur", () => this.down.clear());

    canvas.addEventListener("click", () => {
      if (this.lastPointer === "touch") return; // phones: no pointer lock, the screen is the controller
      if (this.allowPointerLock && document.pointerLockElement !== canvas) {
        canvas.requestPointerLock?.()?.catch?.(() => undefined);
      }
    });
    canvas.addEventListener("pointerdown", (e) => {
      this.lastPointer = e.pointerType;
      if (e.pointerType !== "touch") this.dragging = true;
    });
    window.addEventListener("pointerup", () => (this.dragging = false));
    window.addEventListener("mousemove", (e) => {
      if (this.locked || this.dragging) {
        this.mouseDX += e.movementX;
        this.mouseDY += e.movementY;
      }
    });
    canvas.addEventListener(
      "wheel",
      (e) => {
        this.wheel += Math.sign(e.deltaY);
        e.preventDefault();
      },
      { passive: false },
    );
  }

  get locked() {
    return document.pointerLockElement === this.canvas;
  }

  releasePointer() {
    if (this.locked) document.exitPointerLock();
  }

  held(action: Action) {
    const st = this.stick;
    if (action === "forward" && st.y > 0.5) return true;
    if (action === "back" && st.y < -0.5) return true;
    if (action === "right" && st.x > 0.5) return true;
    if (action === "left" && st.x < -0.5) return true;
    return KEYMAP[action].some((c) => this.down.has(c) || this.virtual.has(c));
  }

  /** On-screen button pressed / released (touch controls). */
  virtualDown(code: string) {
    if (!this.virtual.has(code)) this.pressedThisFrame.add(code);
    this.virtual.add(code);
  }
  virtualUp(code: string) {
    this.virtual.delete(code);
  }
  /** Touch pinch: fingers apart moves the camera in (negative), together moves it out. */
  addZoom(metres: number) {
    this.zoom += metres;
  }
  /** Touch look: drag on the screen turns the camera like the mouse. */
  addLook(dx: number, dy: number) {
    this.mouseDX += dx;
    this.mouseDY += dy;
  }

  pressed(action: Action) {
    return KEYMAP[action].some((c) => this.pressedThisFrame.has(c));
  }

  /** -1..1 axes from WASD, or the analog on-screen joystick. */
  axis() {
    if (this.stick.x * this.stick.x + this.stick.y * this.stick.y > 0.0025) return { x: this.stick.x, y: this.stick.y };
    const x = (this.held("right") ? 1 : 0) - (this.held("left") ? 1 : 0);
    const y = (this.held("forward") ? 1 : 0) - (this.held("back") ? 1 : 0);
    return { x, y };
  }

  endFrame() {
    this.pressedThisFrame.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
    this.zoom = 0;
  }
}

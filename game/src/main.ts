import { Engine, HavokPlugin } from "@babylonjs/core";
import HavokPhysics from "@babylonjs/havok";
// served locally by Vite from node_modules (no CDN)
import havokWasmUrl from "@babylonjs/havok/lib/esm/HavokPhysics.wasm?url";
import { Game } from "./core/Game";

async function boot() {
  const canvas = document.getElementById("game") as HTMLCanvasElement;
  canvas.tabIndex = 0;
  const engine = new Engine(canvas, true, { stencil: true, preserveDrawingBuffer: false }, false);
  const havok = await HavokPhysics({ locateFile: () => havokWasmUrl });
  const plugin = new HavokPlugin(true, havok);
  const game = new Game(engine, canvas, plugin);
  (window as unknown as { game: Game }).game = game; // handy for debugging in the console
  document.getElementById("boot")?.remove();
  // admin panel: beside the game on admin.html (which opens the game with ?admin), or over it with ?hands
  const q = new URLSearchParams(location.search);
  const host = q.has("admin") && window.parent !== window ? window.parent.document.getElementById("admin-panel") : null;
  if (host || q.has("hands")) void import("./ui/AdminPanel").then((m) => new m.AdminPanel(game, host ?? undefined));
  engine.runRenderLoop(() => game.scene.render());
  window.addEventListener("resize", () => engine.resize());
}

boot().catch((e) => {
  console.error(e);
  const el = document.getElementById("boot");
  if (el) el.textContent = `Could not start: ${e?.message ?? e}`;
});

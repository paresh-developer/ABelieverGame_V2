import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";

/** Dev server only: the Model studio saves animation recordings for Blender here
 *  (BelieverGame/blend/anims/recorded/<clip>.json; see src/studio/blenderClips.ts). */
function studioClips(): Plugin {
  const dir = resolve(__dirname, "../blend/anims/recorded");
  return {
    name: "studio-clips",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__studio/save-clip", (req, res) => {
        const name = new URL(req.url ?? "", "http://localhost").searchParams.get("name") ?? "";
        if (req.method !== "POST" || !/^[a-z0-9_]{1,60}$/.test(name)) {
          res.statusCode = 400;
          res.end("bad request");
          return;
        }
        const parts: Buffer[] = [];
        req.on("data", (c: Buffer) => parts.push(c));
        req.on("end", () => {
          mkdirSync(dir, { recursive: true });
          writeFileSync(resolve(dir, `${name}.json`), Buffer.concat(parts));
          res.end("ok");
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [studioClips()],
  // the music comes straight from the project's music folder (BelieverGame/music), one level up
  server: { port: 5173, strictPort: true, fs: { allow: [".."] }, allowedHosts: [".trycloudflare.com"] },
  // public tunnels: a cloudflared quick tunnel (random *.trycloudflare.com address) to either server,
  // and the named tunnel "believer-game". game.gayatrisanatanvedicfoundation.org is now served from the foundation's server
  // (tools/deploy-server.ps1). ~/.cloudflared/game.yml on this PC can still point the same tunnel at this preview.
  preview: { port: 4173, strictPort: true, allowedHosts: [".trycloudflare.com", "game.gayatrisanatanvedicfoundation.org"] },
  optimizeDeps: { exclude: ["@babylonjs/havok"] },
  // two pages: the game, and the admin page (a panel of live settings for the game in another tab)
  // built files (with a content hash in the name) go to build/, apart from public/assets, whose names never change:
  // the server caches build/ for a year and the rest for an hour (tools/deploy-server.ps1)
  build: { assetsDir: "build", chunkSizeWarningLimit: 8000, rollupOptions: { input: { main: "index.html", admin: "admin.html" } } },
  test: { environment: "node", include: ["tests/**/*.test.ts"] },
} as any);

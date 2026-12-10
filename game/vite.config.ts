import { defineConfig } from "vite";

export default defineConfig({
  // the music comes straight from the project's music folder (BelieverGame/music), one level up
  server: { port: 5173, strictPort: true, fs: { allow: [".."] }, allowedHosts: [".trycloudflare.com"] },
  // public tunnel: a cloudflared quick tunnel (random *.trycloudflare.com address) to either server
  preview: { port: 4173, strictPort: true, allowedHosts: [".trycloudflare.com"] },
  optimizeDeps: { exclude: ["@babylonjs/havok"] },
  // two pages: the game, and the admin page (a panel of live settings for the game in another tab)
  build: { chunkSizeWarningLimit: 8000, rollupOptions: { input: { main: "index.html", admin: "admin.html" } } },
  test: { environment: "node", include: ["tests/**/*.test.ts"] },
} as any);

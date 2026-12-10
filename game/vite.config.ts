import { defineConfig } from "vite";

export default defineConfig({
  server: { port: 5173, strictPort: true },
  // public tunnel: cloudflared quick tunnel (random *.trycloudflare.com address) to the built game
  preview: { port: 4173, strictPort: true, allowedHosts: [".trycloudflare.com"] },
  optimizeDeps: { exclude: ["@babylonjs/havok"] },
  // two pages: the game, and the admin page (the game beside a panel of live settings)
  build: { chunkSizeWarningLimit: 8000, rollupOptions: { input: { main: "index.html", admin: "admin.html" } } },
  test: { environment: "node", include: ["tests/**/*.test.ts"] },
} as any);

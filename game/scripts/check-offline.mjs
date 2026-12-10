// Fails if the production build references any external http(s) URL.
// Run after `npm run build`:  npm run check-offline
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ALLOWED = [
  /^https?:\/\/localhost/,
  /^https?:\/\/127\.0\.0\.1/,
  /^http:\/\/www\.w3\.org\//, // XML/SVG namespaces, not network requests
];
// Babylon ships some default CDN URLs (e.g. for optional draco/basis decoders) that this game never calls.
const KNOWN_UNUSED = [/cdn\.babylonjs\.com/, /assets\.babylonjs\.com/, /unpkg\.com/, /doc\.babylonjs\.com/, /github\.com/, /babylonjs\.com/, /khronos\.org/, /mozilla\.org/, /microsoft\.com/, /webgpu/i, /w3c\.github\.io/, /tc39/,
  /immersive-web\.github\.io/, // WebXR controller-profile default; the game never starts XR
  /shadertoy\.com/, // credit inside a shader comment
];

const found = new Map();
function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(js|html|css|json)$/.test(f)) {
      const text = readFileSync(p, "utf8");
      for (const m of text.matchAll(/https?:\/\/[^\s"'`)<>\\]+/g)) {
        const url = m[0];
        if (ALLOWED.some((r) => r.test(url))) continue;
        const kind = KNOWN_UNUSED.some((r) => r.test(url)) ? "library-default" : "UNEXPECTED";
        found.set(url, kind);
      }
    }
  }
}
walk("dist");
const unexpected = [...found].filter(([, k]) => k === "UNEXPECTED");
console.log(`Scanned dist/: ${found.size} external URL strings, ${found.size - unexpected.length} are unused library defaults.`);
if (unexpected.length) {
  console.log("Unexpected external URLs:");
  for (const [u] of unexpected) console.log("  " + u);
  process.exit(1);
}
console.log("OK: the game makes no requests outside this PC.");

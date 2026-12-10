// Compressed GPU textures (KTX2, Basis ETC1S) for the character atlases, made on this PC.
// A 1024 px atlas takes 5.3 MB of graphics memory as a JPG (unpacked to RGBA with mipmaps);
// as KTX2 the GPU keeps it compressed (BC1/BC3 on desktops, ETC2/ASTC on phones): about 0.7 MB.
// The JPG/PNG files stay as the fallback (and for the admin skin re-tint, which reads pixels).
//
// Usage (from BelieverGame/):  node scripts/assets/make_ktx2.mjs [dir] [--force]
//   dir: default game/public/assets/characters. Only images newer than their .ktx2 are redone.
// Encoder: scripts/tools/basis/basis_encoder.{js,wasm} (Babylon's build of Basis Universal v2.50).
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const tools = join(here, "..", "tools", "basis");
const require = createRequire(import.meta.url);
const BASIS = require(join(tools, "basis_encoder.js"));

const args = process.argv.slice(2);
const force = args.includes("--force");
const dir = args.find((a) => !a.startsWith("--")) ?? join(here, "..", "..", "game", "public", "assets", "characters");

const M = await BASIS({ wasmBinary: readFileSync(join(tools, "basis_encoder.wasm")) });
M.initializeBasis();

/** Encode one JPG/PNG to KTX2 ETC1S with mipmaps. Colour textures are sRGB. */
function encode(file) {
  const png = file.endsWith(".png");
  const enc = new M.BasisEncoder();
  enc.setDebug(false);
  enc.setPrintStats(false);
  enc.setStatusOutput(false);
  enc.setCreateKTX2File(true);
  enc.setKTX2AndBasisSRGBTransferFunc(true);
  enc.setUASTC(false); // ETC1S: smallest files, one format the decoder turns into what each GPU reads
  enc.setPerceptual(true);
  enc.setMipSRGB(true);
  enc.setMipGen(true);
  enc.setYFlip(false); // the game loads these with invertY false (glTF layout), as it does the JPGs
  enc.setQualityLevel(190); // 1..255: higher = fewer colour blocks merged (faces and fabric stay clean)
  enc.setETC1SCompressionLevel(2);
  enc.setCheckForAlpha(png); // the detail textures cut out hair cards and the cornea by alpha
  const src = new Uint8Array(readFileSync(file));
  enc.setSliceSourceImage(0, src, 0, 0, png ? M.ldr_image_type.cPNGImage.value : M.ldr_image_type.cJPGImage.value);
  const out = new Uint8Array(32 * 1024 * 1024);
  const n = enc.encode(out);
  enc.delete();
  if (!n) throw new Error(`encode failed: ${file}`);
  return out.subarray(0, n);
}

let done = 0, skipped = 0, before = 0, after = 0;
for (const f of readdirSync(dir).sort()) {
  if (!/\.(jpg|png)$/.test(f)) continue;
  const src = join(dir, f);
  const dst = src.replace(/\.(jpg|png)$/, ".ktx2");
  if (!force && existsSync(dst) && statSync(dst).mtimeMs >= statSync(src).mtimeMs) {
    skipped++;
    continue;
  }
  const t0 = Date.now();
  const data = encode(src);
  writeFileSync(dst, data);
  before += statSync(src).size;
  after += data.length;
  done++;
  console.log(`${f} -> ${(data.length / 1024).toFixed(0)} KB (${Date.now() - t0} ms)`);
}
console.log(`done ${done}, up to date ${skipped}; files ${(before / 1048576).toFixed(1)} MB -> ${(after / 1048576).toFixed(1)} MB`);

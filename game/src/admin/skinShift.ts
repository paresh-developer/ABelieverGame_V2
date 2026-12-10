import { DynamicTexture, type Scene, type StandardMaterial, type Texture } from "@babylonjs/core";

/**
 * Shift the skin in a baked character atlas, leaving clothes and hair alone. Skin is told apart by
 * colour: orange-brown hue (about 15..45 degrees) and moderate saturation (Arjun's rust shirt is
 * redder and more saturated; hair, trousers and teeth are grey). tone: -1 lighter .. +1 darker;
 * warm: -1 cooler .. +1 warmer.
 */
export function shiftSkin(src: Uint8ClampedArray, dst: Uint8ClampedArray, tone: number, warm: number) {
  const sm = (a: number, b: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const k = Math.pow(2, -tone * 0.7);
  for (let i = 0; i < src.length; i += 4) {
    const r = src[i] / 255, g = src[i + 1] / 255, b = src[i + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    const v = mx, sat = mx ? d / mx : 0;
    let h = 0;
    if (d) h = 60 * (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4);
    const w = sm(12, 20, h) * (1 - sm(40, 50, h)) * sm(0.12, 0.22, sat) * (1 - sm(0.58, 0.68, sat)) * sm(0.08, 0.16, v);
    if (w <= 0) {
      dst[i] = src[i]; dst[i + 1] = src[i + 1]; dst[i + 2] = src[i + 2]; dst[i + 3] = src[i + 3];
      continue;
    }
    const v2 = Math.min(1, v * k);
    const s2 = Math.max(0, Math.min(1, sat * (1 + 0.2 * tone + 0.15 * warm)));
    const h2 = (((h - warm * 7) % 360) + 360) % 360;
    const c = v2 * s2, x = c * (1 - Math.abs(((h2 / 60) % 2) - 1)), m = v2 - c;
    const [r1, g1, b1] = h2 < 60 ? [c, x, 0] : h2 < 120 ? [x, c, 0] : h2 < 180 ? [0, c, x] : h2 < 240 ? [0, x, c] : h2 < 300 ? [x, 0, c] : [c, 0, x];
    dst[i] = src[i] + ((r1 + m) * 255 - src[i]) * w;
    dst[i + 1] = src[i + 1] + ((g1 + m) * 255 - src[i + 1]) * w;
    dst[i + 2] = src[i + 2] + ((b1 + m) * 255 - src[i + 2]) * w;
    dst[i + 3] = src[i + 3];
  }
}

const sources = new WeakMap<StandardMaterial, { data: ImageData; tex: DynamicTexture }>();

/** Re-colour the skin on a character's atlas material (its original texture is kept for later shifts). */
export async function retintAtlas(scene: Scene, mat: StandardMaterial, tone: number, warm: number) {
  let s = sources.get(mat);
  if (!s) {
    // the original JPG (a compressed .ktx2 atlas has no pixels to read)
    const t = mat.diffuseTexture as Texture | null;
    const url = (t?.metadata as { source?: string } | null)?.source ?? t?.url;
    if (!url) return;
    const img = new Image();
    img.src = url;
    await img.decode();
    const cv = document.createElement("canvas");
    cv.width = img.width;
    cv.height = img.height;
    const cx = cv.getContext("2d")!;
    cx.drawImage(img, 0, 0);
    const tex = new DynamicTexture(`${mat.name}_skin`, { width: img.width, height: img.height }, scene, true);
    s = { data: cx.getImageData(0, 0, img.width, img.height), tex };
    sources.set(mat, s);
    const old = mat.diffuseTexture;
    mat.diffuseTexture = tex;
    old?.dispose();
  }
  const out = new ImageData(s.data.width, s.data.height);
  shiftSkin(s.data.data, out.data, tone, warm);
  (s.tex.getContext() as unknown as CanvasRenderingContext2D).putImageData(out, 0, 0);
  s.tex.update(false);
}

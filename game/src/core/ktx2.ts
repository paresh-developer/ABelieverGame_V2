import { KhronosTextureContainer2, type Scene, Texture } from "@babylonjs/core";
import { TranscodeTarget } from "@babylonjs/core/Materials/Textures/ktx2decoderTypes";
import "@babylonjs/core/Materials/Textures/Loaders/ktxTextureLoader";

/**
 * Compressed GPU textures (KTX2 / Basis ETC1S, made by scripts/assets/make_ktx2.mjs). The GPU keeps
 * them compressed: a 1024 px character atlas takes ~0.7 MB of graphics memory instead of ~5.3 MB.
 * The decoder is served from the game itself (public/ktx2/), never from a CDN.
 * `localStorage["aBeliever.ktx2"] = "0"` turns them off (the JPG/PNG files load instead), to compare.
 */
export const ktx2On = (() => {
  try {
    return globalThis.localStorage?.getItem("aBeliever.ktx2") !== "0";
  } catch {
    return true;
  }
})();

let configured = false;
function configure() {
  if (configured) return;
  configured = true;
  const base = new URL("ktx2/", document.baseURI).href;
  // only ETC1S textures are made, so only its transcoder is needed; the rest stay unset (never fetched)
  KhronosTextureContainer2.URLConfig = {
    jsDecoderModule: `${base}babylon.ktx2Decoder.js`,
    wasmUASTCToASTC: null,
    wasmUASTCToBC7: null,
    wasmUASTCToRGBA_UNORM: null,
    wasmUASTCToRGBA_SRGB: null,
    wasmUASTCToR8_UNORM: null,
    wasmUASTCToRG8_UNORM: null,
    jsMSCTranscoder: `${base}msc_basis_transcoder.js`,
    wasmMSCTranscoder: `${base}msc_basis_transcoder.wasm`,
    wasmZSTDDecoder: null,
  };
  // Which GPU format each texture becomes. Babylon's default puts BC7 (1 byte a pixel) before BC1
  // (half a byte) on desktops, but an ETC1S texture holds nothing BC1 cannot show: BC1/BC3 first.
  // Phones: ETC2 (or ETC1 for opaque); anything else: BC7, then plain RGBA.
  const fmt = (t: TranscodeTarget, engineFormat: number) => ({ transcodeFormat: t, engineFormat });
  const tree = {
    ETC1S: {
      cap: "etc2",
      yes: { alpha: true, yes: fmt(TranscodeTarget.ETC2_RGBA, 37496), no: fmt(TranscodeTarget.ETC1_RGB, 37492) },
      no: {
        cap: "s3tc",
        yes: { alpha: true, yes: fmt(TranscodeTarget.BC3_RGBA, 33779), no: fmt(TranscodeTarget.BC1_RGB, 33776) },
        no: {
          cap: "etc1",
          alpha: false,
          yes: fmt(TranscodeTarget.ETC1_RGB, 36196),
          no: { cap: "bptc", yes: fmt(TranscodeTarget.BC7_RGBA, 36492), no: { ...fmt(TranscodeTarget.RGBA32, 32856), roundToMultiple4: false } },
        },
      },
    },
  };
  // (the options object is built by an internal method; it is sent to the decoder workers as is)
  const D = KhronosTextureContainer2.DefaultDecoderOptions as unknown as { _getKTX2DecoderOptions(): object };
  const base0 = D._getKTX2DecoderOptions.bind(D);
  D._getKTX2DecoderOptions = () => ({ ...base0(), transcodeFormatDecisionTree: tree });
}

/**
 * A texture from `file` (a .jpg or .png path): its .ktx2 twin when compressed textures are on,
 * falling back to the file itself if the .ktx2 is missing or cannot be decoded here.
 */
export function gpuTexture(file: string, scene: Scene, invertY = false): Texture {
  if (!ktx2On) return new Texture(file, scene, { invertY });
  configure();
  const ktx = file.replace(/\.(jpg|jpeg|png)$/i, ".ktx2");
  let fellBack = false;
  // A compressed texture cannot be flipped on upload, so Babylon's KTX loader flips V in the
  // shader instead when invertY is false. The .ktx2 files are already in the glTF layout (as the
  // JPGs load with invertY false), so they must not be flipped: invertY is the opposite here.
  const tex: Texture = new Texture(ktx, scene, {
    invertY: !invertY,
    onError: () => {
      if (fellBack) return;
      fellBack = true;
      console.warn(`KTX2 texture unavailable, using ${file}`);
      (tex as unknown as { _invertY: boolean })._invertY = invertY;
      tex.updateURL(file);
    },
  });
  // the original file, for code that needs pixels (the admin skin re-tint)
  tex.metadata = { source: file };
  return tex;
}

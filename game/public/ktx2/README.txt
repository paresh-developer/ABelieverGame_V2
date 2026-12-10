KTX2 texture decoder, served from the game itself (no CDN).
From cdn.babylonjs.com on 2026-12-10: babylon.ktx2Decoder.js, ktx2Transcoders/1/msc_basis_transcoder.{js,wasm}.
babylon.ktx2Decoder.js: its default https://cdn.babylonjs.com/... addresses were changed to ./ (local).
The game sets every decoder URL to this folder (src/core/ktx2.ts). Only ETC1S (msc) textures are used.

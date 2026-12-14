import {
  CascadedShadowGenerator,
  DefaultRenderingPipeline,
  DirectionalLight,
  DepthOfFieldEffectBlurLevel,
  Engine,
  ImageProcessingConfiguration,
  Mesh,
  Scene,
  ShadowGenerator,
  VolumetricLightScatteringPostProcess,
  type Camera,
} from "@babylonjs/core";

export type QualityLevel = "low" | "medium" | "high";
export type QualityChoice = QualityLevel | "auto";

const KEY = "believer.quality";

/** What this device can probably handle: phones and tablets start on low, integrated GPUs on medium. */
export function detectQuality(engine: Engine): QualityLevel {
  const coarse = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  if (coarse || mem <= 4) return "low";
  const gpu = (engine.getGlInfo().renderer || "").toLowerCase();
  if (/intel|uhd|iris|mali|adreno|powervr|apple gpu|swiftshader|llvmpipe/.test(gpu)) return "medium";
  return "high";
}

export function savedChoice(): QualityChoice {
  const v = localStorage.getItem(KEY);
  return v === "low" || v === "medium" || v === "high" ? v : "auto";
}

export function saveChoice(c: QualityChoice) {
  localStorage.setItem(KEY, c);
}

/**
 * The level the world is built for at load (how many people, towers, trees). Switching graphics
 * in the menu changes shadows and post-processing at once; the crowd follows on the next load.
 */
export function buildLevel(engine: Engine): QualityLevel {
  const c = savedChoice();
  return c === "auto" ? detectQuality(engine) : c;
}

/**
 * The look of the game at three costs.
 * - low (phones): render at most ~720 lines, small shadow map with only people and vehicles,
 *   no post-processing passes; tone mapping, contrast and vignette still run inside the materials.
 * - medium (laptops): ~1080 lines, 1024 shadows, bloom (flames, diyas and the sun glow), FXAA, film grain.
 * - high: full resolution, 2048 soft shadows, stronger bloom, sharpen, sun rays (god rays), depth of field in cutscenes.
 */
export class Quality {
  level: QualityLevel = "medium";
  choice: QualityChoice = "auto";
  private pipeline: DefaultRenderingPipeline | null = null;
  private rays: VolumetricLightScatteringPostProcess | null = null;
  private cinematic = false;

  constructor(
    private engine: Engine,
    private scene: Scene,
    private camera: Camera,
    private atmo: { shadows: ShadowGenerator; sun: DirectionalLight },
    private sunDisc: Mesh,
    /** Meshes that move (people, vehicles): the only shadow casters on low. */
    private dynamicCasters: () => Mesh[],
    private staticCasters: () => Mesh[],
  ) {
    const ip = scene.imageProcessingConfiguration;
    ip.toneMappingEnabled = true;
    ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
    this.set(savedChoice());
    window.addEventListener("resize", () => this.applyResolution());
  }

  set(choice: QualityChoice) {
    this.choice = choice;
    saveChoice(choice);
    this.level = choice === "auto" ? detectQuality(this.engine) : choice;
    this.apply();
  }

  /** Cutscenes (aarti, dhyana): soft background on high. */
  setCinematic(on: boolean, focusDistance = 3000) {
    this.cinematic = on;
    const p = this.pipeline;
    if (!p) return;
    p.depthOfFieldEnabled = on && this.level === "high";
    if (p.depthOfFieldEnabled) {
      p.depthOfField.focusDistance = focusDistance; // mm
      p.depthOfField.fStop = 2.2;
      p.depthOfField.focalLength = 50;
    }
  }

  private applyResolution() {
    const lines = { low: 720, medium: 1080, high: 1440 }[this.level];
    const dpr = Math.min(window.devicePixelRatio || 1, this.level === "high" ? 2 : 1.5);
    const cssH = Math.max(1, this.engine.getRenderingCanvas()?.clientHeight ?? 720);
    // pixels per CSS pixel: as sharp as the screen allows, but never more than `lines` rows
    const ratio = Math.min(dpr, lines / cssH);
    this.engine.setHardwareScalingLevel(1 / Math.max(0.5, ratio));
  }

  private apply() {
    const lvl = this.level;
    this.applyResolution();

    // shadows: a fresh generator per level.
    //  low: 512, people and vehicles only, hard edges; medium: one 1536 map following Arjun, soft edges;
    //  high: three cascades (crisp near the camera, still there on distant buildings), soft edges.
    const sun = this.atmo.sun;
    this.atmo.shadows.dispose();
    let sg: ShadowGenerator;
    if (lvl === "high") {
      const csm = new CascadedShadowGenerator(2048, sun);
      csm.numCascades = 3;
      csm.lambda = 0.82;
      csm.shadowMaxZ = 140;
      csm.stabilizeCascades = true;
      csm.cascadeBlendPercentage = 0.08;
      csm.autoCalcDepthBounds = false;
      csm.penumbraDarkness = 1;
      sg = csm;
    } else {
      sg = new ShadowGenerator(lvl === "low" ? 512 : 1536, sun);
      sun.shadowFrustumSize = lvl === "low" ? 44 : 64;
    }
    sg.usePercentageCloserFiltering = lvl !== "low";
    sg.filteringQuality = lvl === "high" ? ShadowGenerator.QUALITY_MEDIUM : ShadowGenerator.QUALITY_LOW;
    sg.bias = lvl === "high" ? 0.0015 : 0.002;
    sg.normalBias = 0.02;
    // golden-hour sun: deep, warm-edged shadows (the hemisphere light fills them softly)
    sg.darkness = lvl === "low" ? 0.38 : 0.28;
    sg.getShadowMap()!.renderList = lvl === "low" ? this.dynamicCasters() : [...this.staticCasters(), ...this.dynamicCasters()];
    this.atmo.shadows = sg;

    // post-processing
    this.rays?.dispose(this.camera);
    this.rays = null;
    this.pipeline?.dispose();
    this.pipeline = null;
    if (lvl !== "low") {
      const p = new DefaultRenderingPipeline("cinema", true, this.scene, [this.camera]);
      p.samples = 1;
      p.fxaaEnabled = true;
      p.bloomEnabled = true;
      // bloom runs on the raw (HDR) light, before tone mapping: only flames, diyas and the sun glow
      p.bloomThreshold = 1.4;
      p.bloomWeight = lvl === "high" ? 0.5 : 0.38;
      p.bloomKernel = lvl === "high" ? 64 : 32;
      p.bloomScale = 0.5;
      p.grainEnabled = true;
      p.grain.intensity = 6;
      p.grain.animated = true;
      p.sharpenEnabled = lvl === "high";
      if (p.sharpenEnabled) p.sharpen.edgeAmount = 0.25;
      p.depthOfFieldBlurLevel = DepthOfFieldEffectBlurLevel.Low;
      // tone mapping (ACES), SH saturation curves and the vignette move from the materials into this pass
      p.imageProcessingEnabled = true;
      this.pipeline = p;
      this.setCinematic(this.cinematic);
    }
    if (lvl === "high") {
      // god rays from the setting sun
      const r = new VolumetricLightScatteringPostProcess("sunRays", 0.5, this.camera, this.sunDisc, 60, undefined, this.engine, false, this.scene);
      r.exposure = 0.16;
      r.decay = 0.965;
      r.weight = 0.55;
      r.density = 0.92;
      this.rays = r;
    }
  }
}

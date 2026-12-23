import {
  AbstractMesh,
  Color3,
  Color4,
  Constants,
  DirectionalLight,
  DynamicTexture,
  HemisphericLight,
  Mesh,
  MeshBuilder,
  Scene,
  ShadowGenerator,
  StandardMaterial,
  Vector3,
  VertexData,
} from "@babylonjs/core";
import { lerp } from "./helpers";

/**
 * Golden hour -> dusk. progress 0 = late afternoon, 1 = aarti time (sun just set).
 * Night mode blends over that (night 0..1): moonlight, a starry sky, a dark blue haze.
 */
export class Atmosphere {
  readonly sun: DirectionalLight;
  readonly hemi: HemisphericLight;
  /** Replaced by Quality to match the graphics level (cascaded shadows on high). */
  shadows: ShadowGenerator;
  /** Current sky colours (the river reflects them). */
  skyTop = new Color3(0.36, 0.55, 0.82);
  skyHorizon = new Color3(1, 0.78, 0.5);
  private skyTex: DynamicTexture;
  private sky: Mesh;
  readonly sunDisc: Mesh;
  private stars: Mesh;
  private starMat: StandardMaterial;
  progress = 0;
  night = 0;
  /**
   * How dark it is for the birds: 0 by day, 1 once the sun is down (dusk) or at night. Pigeons,
   * crows and kites go to roost as it rises; none of them fly after dusk (see Birds).
   */
  static dark = 0;
  /** Fog density for the hour, before the thinning with height (see follow). */
  private baseFog = 0.0045;
  private fogLift = 1;

  constructor(private scene: Scene) {
    this.hemi = new HemisphericLight("hemi", new Vector3(0.1, 1, 0.2), scene);
    this.sun = new DirectionalLight("sun", new Vector3(-0.6, -0.45, 0.65), scene);
    this.sun.position = new Vector3(60, 80, -60);
    // one shadow map that follows the player (cheap enough for integrated GPUs)
    this.sun.autoUpdateExtends = false;
    this.sun.shadowFrustumSize = 64;
    this.sun.shadowMinZ = 1;
    this.sun.shadowMaxZ = 220;
    this.shadows = new ShadowGenerator(1024, this.sun);
    this.shadows.usePercentageCloserFiltering = true;
    this.shadows.filteringQuality = ShadowGenerator.QUALITY_LOW;
    this.shadows.bias = 0.002;
    this.shadows.normalBias = 0.02;
    this.shadows.darkness = 0.3;

    // sky dome with a vertical gradient texture
    this.sky = MeshBuilder.CreateSphere("sky", { diameter: 900, segments: 16, sideOrientation: Mesh.BACKSIDE }, scene);
    this.skyTex = new DynamicTexture("skyTex", { width: 8, height: 256 }, scene, false);
    const sm = new StandardMaterial("skyMat", scene);
    sm.emissiveTexture = this.skyTex;
    sm.disableLighting = true;
    sm.fogEnabled = false;
    this.sky.material = sm;
    this.sky.infiniteDistance = true;
    this.sky.isPickable = false;

    this.sunDisc = MeshBuilder.CreateDisc("sunDisc", { radius: 14, tessellation: 24 }, scene);
    const sd = new StandardMaterial("sunMat", scene);
    sd.emissiveColor = new Color3(1, 0.8, 0.45);
    sd.disableLighting = true;
    sd.fogEnabled = false;
    this.sunDisc.material = sd;
    this.sunDisc.infiniteDistance = true;
    this.sunDisc.billboardMode = Mesh.BILLBOARDMODE_ALL;

    // stars: tiny points (one draw call), crisp at any screen size; faded in at night (additive,
    // so nothing by day)
    const N = 700;
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < N; i++) {
      const az = rnd() * Math.PI * 2;
      const el = Math.asin(0.06 + rnd() * 0.94); // upper sky only, evenly spread
      pos.push(Math.cos(el) * Math.sin(az) * 400, Math.sin(el) * 400, Math.cos(el) * Math.cos(az) * 400);
      const b = (0.35 + rnd() * 0.55) * Math.min(1, el / 0.35);
      col.push(b, b, Math.min(1, b * 1.1), 1);
      idx.push(i);
    }
    this.stars = new Mesh("stars", scene);
    const vd = new VertexData();
    vd.positions = pos;
    vd.colors = col;
    vd.indices = idx;
    vd.applyToMesh(this.stars);
    this.starMat = new StandardMaterial("starMat", scene);
    this.starMat.emissiveColor = Color3.White();
    this.starMat.diffuseColor = Color3.Black();
    this.starMat.specularColor = Color3.Black();
    this.starMat.disableLighting = true;
    this.starMat.fogEnabled = false;
    this.starMat.pointsCloud = true;
    this.starMat.pointSize = 1.6;
    this.starMat.alphaMode = Constants.ALPHA_ADD;
    this.starMat.alpha = 0;
    this.stars.material = this.starMat;
    this.stars.hasVertexAlpha = false;
    this.stars.infiniteDistance = true;
    this.stars.isPickable = false;
    this.stars.setEnabled(false);

    scene.fogMode = Scene.FOGMODE_EXP2;
    this.set(0);
  }

  /** Keep the shadow map centred on the player. */
  follow(p: Vector3) {
    this.sun.position.copyFrom(p).subtractInPlace(this.sun.direction.scale(110));
    // the haze lies in the valley: up on the picnic hill the view clears, and the town and the
    // sea show through (the town floor is y 0, the hill top about 26 m)
    const up = Math.max(0, Math.min(1, (p.y - 2) / 20));
    this.fogLift = 1 - 0.5 * up * up * (3 - 2 * up);
    this.scene.fogDensity = this.baseFog * this.fogLift;
  }

  addCasters(meshes: AbstractMesh[]) {
    for (const m of meshes) this.shadows.addShadowCaster(m, false);
  }

  /**
   * progress/night: the golden-hour dials (see the class note). `sun`: where the sun really is
   * (degrees; the day clock), else it sinks with progress as in the first evening. `overcast`
   * 0..1 greys the sky and dims the sun (a shower).
   */
  set(progress: number, night = this.night, sun?: { elev: number; az: number }, overcast = 0) {
    this.progress = progress;
    this.night = night;
    const p = progress;
    const n = night;
    // sun sinks from ~22° to -4° elevation in the west-south-west; the moon stands high in the east
    const elev = (sun ? Math.max(-6, sun.elev) : lerp(22, -4, p)) * (Math.PI / 180);
    const az = (sun ? sun.az : lerp(235, 255, p)) * (Math.PI / 180);
    const sunDir = new Vector3(Math.sin(az) * Math.cos(elev), Math.sin(elev), Math.cos(az) * Math.cos(elev));
    const me = 38 * (Math.PI / 180), ma = 115 * (Math.PI / 180);
    const moonDir = new Vector3(Math.sin(ma) * Math.cos(me), Math.sin(me), Math.cos(ma) * Math.cos(me));
    const dir = Vector3.Lerp(sunDir, moonDir, n).normalize();
    this.sun.direction = dir.scale(-1);
    this.sunDisc.position = dir.scale(400);
    this.sunDisc.isVisible = n > 0.5 || elev > -0.03;
    this.sunDisc.scaling.setAll(lerp(1, 0.5, n));

    // midday (the day clock only, the sun above ~20°): the golden-hour palette gives way to a
    // clear blue sky, near-white sunlight and a thin, pale haze. Mission 1's sun never climbs
    // past 22°, so its first evening keeps its look.
    const nd = sun ? Math.max(0, Math.min(1, (sun.elev - 20) / 28)) : 0;
    const noon = nd * nd * (3 - 2 * nd);
    const sunCol = Color3.Lerp(Color3.Lerp(new Color3(1, 0.86, 0.66), new Color3(1, 0.45, 0.2), p), new Color3(1, 0.96, 0.9), noon);
    this.sun.diffuse = Color3.Lerp(sunCol, new Color3(0.55, 0.66, 0.95), n);
    this.sun.intensity = lerp(lerp(lerp(2.1, 0.25, Math.pow(p, 1.3)), 1.8, noon), 0.5, n);
    // the sky's fill: blue by day; at dusk enough of the afterglow that a street in shade still
    // reads (it fell nearly black), warm bounce off the dusty ground
    this.hemi.diffuse = Color3.Lerp(Color3.Lerp(Color3.Lerp(new Color3(0.75, 0.78, 0.9), new Color3(0.56, 0.5, 0.66), p), new Color3(0.8, 0.86, 0.98), noon), new Color3(0.42, 0.5, 0.78), n);
    this.hemi.groundColor = Color3.Lerp(Color3.Lerp(Color3.Lerp(new Color3(0.45, 0.36, 0.28), new Color3(0.26, 0.18, 0.16), p), new Color3(0.5, 0.44, 0.36), noon), new Color3(0.12, 0.12, 0.17), n);
    // night stays readable: a game night, not a black screen
    this.hemi.intensity = lerp(lerp(lerp(0.65, 0.6, p), 0.7, noon), 0.62, n);

    const oc = Math.max(0, Math.min(1, overcast));
    // under cloud the sun's light goes soft and flat: weaker, and its shadows fade
    this.sun.intensity *= 1 - 0.82 * oc;
    this.hemi.intensity *= 1 - 0.12 * oc;
    this.shadows.darkness = 0.3 + 0.55 * oc;
    const grey = (c: Color3, k = 1) => Color3.Lerp(c, new Color3(0.55, 0.58, 0.62).scale(lerp(1, 0.35, Math.max(p * 0.6, n))), oc * k);
    const top0 = Color3.Lerp(Color3.Lerp(Color3.Lerp(new Color3(0.36, 0.55, 0.82), new Color3(0.12, 0.12, 0.32), p), new Color3(0.26, 0.48, 0.84), noon), new Color3(0.05, 0.08, 0.2), n);
    const top = grey(top0);
    // (the afternoon's middle sky a softer, less brown beige; blue at noon)
    const mid0 = Color3.Lerp(Color3.Lerp(Color3.Lerp(new Color3(0.8, 0.75, 0.68), new Color3(0.72, 0.36, 0.38), p), new Color3(0.56, 0.7, 0.88), noon), new Color3(0.11, 0.15, 0.3), n);
    // the town's lights leave a faint warm glow on the horizon at night
    const mid = grey(mid0);
    const horizon0 = Color3.Lerp(Color3.Lerp(Color3.Lerp(new Color3(1, 0.78, 0.5), new Color3(1, 0.5, 0.25), p), new Color3(0.86, 0.88, 0.88), noon), new Color3(0.3, 0.26, 0.32), n);
    const horizon = grey(horizon0, 0.9);
    this.skyTop = top;
    this.skyHorizon = horizon;
    const ctx = this.skyTex.getContext() as unknown as CanvasRenderingContext2D;
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    // texture row 0 maps to the bottom of the dome, so the gradient runs ground -> zenith
    g.addColorStop(0, Color3.Lerp(Color3.FromHexString("#3b3029"), new Color3(0.03, 0.03, 0.05), n).toHexString());
    g.addColorStop(0.44, Color3.Lerp(Color3.FromHexString("#6b5a4a"), new Color3(0.08, 0.08, 0.12), n).toHexString());
    g.addColorStop(0.5, horizon.toHexString());
    g.addColorStop(0.62, mid.toHexString());
    g.addColorStop(1, top.toHexString());
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 8, 256);
    this.skyTex.update();
    this.stars.setEnabled(n > 0.02);
    this.starMat.alpha = n;

    // the afternoon haze a little thinner and less orange (the town and the hills were drowned
    // in it from the tekri); a pale, thin dust haze at noon
    const fog0 = Color3.Lerp(Color3.Lerp(Color3.Lerp(new Color3(0.9, 0.79, 0.64), new Color3(0.5, 0.33, 0.35), p), new Color3(0.8, 0.83, 0.86), noon), new Color3(0.12, 0.14, 0.24), n);
    const fog = grey(fog0);
    this.scene.fogColor = fog;
    this.baseFog = lerp(lerp(lerp(0.004, 0.006, p), 0.003, noon), 0.0075, n) * (1 + oc * 1.4);
    this.scene.fogDensity = this.baseFog * this.fogLift;
    // the sun touches the horizon at progress ~0.85 (22° → -4°): the birds go home as it sets
    const dusk = Math.max(0, Math.min(1, (p - 0.8) / 0.12));
    Atmosphere.dark = Math.max(n, dusk * dusk * (3 - 2 * dusk));
    this.scene.clearColor = Color4.FromColor3(fog, 1);
    const disc = Color3.Lerp(Color3.Lerp(new Color3(1, 0.88, 0.6), new Color3(1, 0.45, 0.2), p), new Color3(1, 0.97, 0.88), noon);
    (this.sunDisc.material as StandardMaterial).emissiveColor = Color3.Lerp(disc, new Color3(0.92, 0.94, 1), n);
  }
}

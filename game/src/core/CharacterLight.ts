import { type AbstractMesh, Color3, DirectionalLight, FresnelParameters, type Scene, type StandardMaterial, Vector3 } from "@babylonjs/core";
import { lerp } from "./helpers";

/** Every character's meshes (the worn Blender bodies and the stand-ins): the only things the fill light touches. */
const CHAR_MESHES: AbstractMesh[] = [];
/** The characters' materials, which carry the rim (see rim). */
const CHAR_MATS = new Set<StandardMaterial>();
/** The rim's colour now (the sky's), shared by every character material. */
const RIM = new Color3(0, 0, 0);

/**
 * A soft light on the people only, from the camera's side, that comes up as the daylight goes. In the evening the
 * sun sinks low in the west-south-west at a quarter of its strength and the sky light turns a dim purple with an
 * almost black ground bounce: anyone not facing the sunset was a dark silhouette, faces and clothes lost (the
 * user: "on evening time the characters showing very dark side"). A photographer's fill: from a little above and
 * beside the camera, so whoever you look at shows their face and the shape of their clothes, warm at dusk and a
 * cool moonlit blue at night; barely there by day. The town itself keeps its evening light.
 */
export class CharacterLight {
  private static current: CharacterLight | null = null;
  readonly light: DirectionalLight;
  private level = 0;
  private colour = new Color3(1, 0.85, 0.7);

  constructor(private scene: Scene) {
    this.light = new DirectionalLight("charFill", new Vector3(0, -0.5, 1), scene);
    this.light.intensity = 0;
    this.light.specular = Color3.Black(); // no shiny highlights from a light that isn't there
    this.light.includedOnlyMeshes = CHAR_MESHES;
    CharacterLight.current = this;
  }

  /** A character's meshes, lit by the fill from now on (gone again when they are disposed). */
  /**
   * A soft edge light on a character material: the sky catching the outline of a cheek, a shoulder, the folds of
   * a kurta, the way a film lights its people so they stand off the street behind them. A Fresnel term on the
   * emissive (black where the surface faces the camera, the sky's colour where it turns away), so it costs one line
   * of shader and no light; its colour and strength follow the hour (setSky).
   */
  static rim(mat: StandardMaterial) {
    if (CHAR_MATS.has(mat)) return;
    const f = new FresnelParameters();
    f.leftColor = Color3.White(); // (the edge)
    f.rightColor = Color3.Black(); // (facing the camera)
    f.bias = 0;
    // a low power keeps it to the outline: 1 - cos^0.6 is a third at 60° from the eye, two thirds at 84°
    f.power = 0.6;
    mat.emissiveFresnelParameters = f;
    mat.emissiveColor = RIM;
    CHAR_MATS.add(mat);
  }

  static add(meshes: AbstractMesh[]) {
    for (const m of meshes) {
      const mat = m.material as { maxSimultaneousLights?: number } | null;
      // (room for it beside the sun, the sky, the lamps and the home's lights)
      if (mat && (mat.maxSimultaneousLights ?? 4) < 10) mat.maxSimultaneousLights = 10;
      CHAR_MESHES.push(m);
    }
  }

  /**
   * How much fill the hour needs: p 0 (afternoon) .. 1 (the sun just down), night 0..1 (moonlight), overcast 0..1.
   * Called with the sky (Atmosphere.set's dials).
   */
  setSky(p: number, night: number, overcast = 0) {
    const dusk = Math.pow(Math.max(0, Math.min(1, p)), 1.4);
    // a touch by day (the shade side of a face in the afternoon), most at dusk, a little less in moonlight
    this.level = lerp(lerp(0.12, 0.62, dusk), 0.5, night) + 0.12 * overcast * (1 - night);
    const warm = Color3.Lerp(new Color3(1, 0.93, 0.84), new Color3(1, 0.8, 0.66), dusk);
    this.colour = Color3.Lerp(warm, new Color3(0.72, 0.8, 1), night);
    // the rim: a hint of skylight by day, the sunset's glow at dusk, moonlight blue at night
    const rimDay = new Color3(0.9, 0.92, 1).scale(0.07);
    const rimDusk = new Color3(1, 0.62, 0.4).scale(0.22);
    const rimNight = new Color3(0.45, 0.55, 0.9).scale(0.2);
    RIM.copyFrom(Color3.Lerp(Color3.Lerp(rimDay, rimDusk, dusk), rimNight, night));
  }

  /** Each frame: aim from the camera's side at what it looks at. */
  update() {
    const cam = this.scene.activeCamera;
    if (!cam) return;
    // an empty list would mean "light everything": nothing until the first person is here
    this.light.intensity = CHAR_MESHES.length ? this.level : 0;
    this.light.diffuse.copyFrom(this.colour);
    const f = cam.getDirection(Vector3.Forward());
    // from up and to the left of the camera: the light falls across the face (a flat front light reads as paper)
    const side = new Vector3(f.z, 0, -f.x).normalize();
    const d = new Vector3(f.x, 0, f.z).normalize().scaleInPlace(0.85).addInPlace(side.scaleInPlace(0.45));
    d.y = -0.55;
    this.light.direction.copyFrom(d.normalize());
  }

  static get instance() {
    return CharacterLight.current;
  }
}

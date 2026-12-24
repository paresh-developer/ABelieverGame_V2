/**
 * Cloth that meets the floor lies on it. Sitting cross-legged, a saree's skirt, a dhoti's folds and a kurta's hem are
 * carried by the thighs and shins they hang from (SkinnedBody.loosenSkirts): turned with the crossed shins, the loose
 * cloth swung down through the floor (measured on the skin: a kurta hem 10 cm under it, a dhoti 13 cm, a saree 26-28 cm),
 * and seen from above the legs looked sunk into the floor.
 *
 * A plugin on the bodies' own materials (so they keep the game's lights, rim light, shadows and fog): while a person
 * sits or lies on a floor, any of their skin that would pass under it is laid on it instead, spread a little outward
 * from where they sit as cloth pools, the deeper folds a hair higher (so overlapping layers don't flicker), and facing
 * up so it is lit as cloth lying on the floor. Standing and walking it does nothing (the floor is set far below).
 *
 * The bodies of one Blender model share their materials, so the floor is a per-mesh value: each mesh's draw re-binds
 * the material only when its floor differs from the one last bound (scene.resetCachedMaterial before the draw).
 */
import { type AbstractMesh, type Material, MaterialPluginBase, Mesh, type Scene, type SubMesh, type UniformBuffer } from "@babylonjs/core";

/** Where a person's cloth lies: the floor's height and the point it spreads from (world), and how far it spreads per
 *  metre it would have gone under (0: straight up onto the floor, as for someone lying). */
export interface ClothFloor {
  y: number;
  x: number;
  z: number;
  spread: number;
}

const OFF: ClothFloor = { y: -1e4, x: 0, z: 0, spread: 0 };
const floors = new WeakMap<AbstractMesh, ClothFloor>();
const plugins = new WeakMap<Material, ClothFloorPlugin>();
const watched = new WeakSet<AbstractMesh>();

export class ClothFloorPlugin extends MaterialPluginBase {
  /** the floor last bound into this material's uniforms */
  bound: ClothFloor = OFF;

  constructor(material: Material) {
    super(material, "ClothFloor", 210, { CLOTHFLOOR: false });
    this._enable(true);
    plugins.set(material, this);
  }

  override prepareDefines(defines: Record<string, unknown>) {
    defines.CLOTHFLOOR = true;
  }

  override getClassName() {
    return "ClothFloorPlugin";
  }

  override getUniforms() {
    return {
      ubo: [{ name: "clothFloor", size: 4, type: "vec4" }],
      vertex: "uniform vec4 clothFloor;",
    };
  }

  override bindForSubMesh(ubo: UniformBuffer, _scene: Scene, _engine: unknown, subMesh: SubMesh) {
    const f = floors.get(subMesh.getMesh()) ?? OFF;
    ubo.updateFloat4("clothFloor", f.y, f.x, f.z, f.spread);
    this.bound = f;
  }

  override getCustomCode(shaderType: string) {
    if (shaderType !== "vertex") return null;
    return {
      CUSTOM_VERTEX_UPDATE_WORLDPOS: `
        #ifdef CLOTHFLOOR
        float cfUnder = clothFloor.x - worldPos.y;
        if (cfUnder > 0.0) {
          float cfD = min(cfUnder, 0.45);
          vec2 cfOut = worldPos.xz - clothFloor.yz;
          float cfL = length(cfOut);
          if (cfL > 1e-4) worldPos.xz += cfOut / cfL * cfD * clothFloor.w;
          worldPos.y = clothFloor.x + 0.003 + cfD * 0.025;
          #ifdef NORMAL
          vNormalW = normalize(mix(vNormalW, vec3(0.0, 1.0, 0.0), clamp(cfUnder * 25.0, 0.0, 1.0)));
          #endif
        }
        #endif
      `,
    };
  }
}

/** Put the plugin on a body material (once). */
export function clothFloorOn(material: Material) {
  if (!plugins.has(material)) new ClothFloorPlugin(material);
}

const same = (a: ClothFloor, b: ClothFloor) => a.y === b.y && a.x === b.x && a.z === b.z && a.spread === b.spread;

/**
 * Every mesh drawn with a plugged material must be watched (call once per body mesh as it is made): before it draws,
 * if its material last bound another mesh's floor, the material binds again for this mesh's own (none, unless set).
 */
export function watchClothFloor(m: AbstractMesh) {
  if (watched.has(m) || !(m instanceof Mesh)) return;
  watched.add(m);
  // (fires as the mesh starts to render, before its material binds)
  m.onBeforeRenderObservable.add(() => {
    const p = m.material ? plugins.get(m.material) : undefined;
    if (p && !same(p.bound, floors.get(m) ?? OFF)) m.getScene().resetCachedMaterial();
  });
}

/**
 * The floor these meshes' cloth lies on (null: none, the cloth hangs free). Cheap to call every frame: an unchanged
 * floor is left as it is.
 */
export function setClothFloor(meshes: readonly AbstractMesh[], f: ClothFloor | null) {
  const v = f ?? OFF;
  for (const m of meshes) {
    const was = floors.get(m) ?? OFF;
    if (same(was, v)) continue;
    floors.set(m, v === OFF ? OFF : { ...v });
    watchClothFloor(m);
  }
}

/** The floor last set for a mesh (tests and the studio). */
export function clothFloorOf(mesh: AbstractMesh): ClothFloor | null {
  const f = floors.get(mesh);
  return f && f !== OFF ? f : null;
}

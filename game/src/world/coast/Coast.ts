/**
 * Ratnapur Chowpatty, all of it: the boats on the water (Boats, on boatSim), the shore (Shore: jetty, groyne, nets,
 * boats on the sand, the bhel cart, shells and footprints), the people and gulls on the beach (BeachFolk), and what
 * the sea's shader shows of them (the boats' wakes, the lamps' glints). Game makes one and calls update each frame,
 * after Landscape's.
 */
import { type Scene, Vector3 } from "@babylonjs/core";
import { Atmosphere } from "../../core/Atmosphere";
import { Landscape } from "../Landscape";
import { Wind } from "../Wind";
import { BeachFolk } from "./BeachFolk";
import { Boats } from "./Boats";
import { LAMP_AT } from "./boatModels";
import { Shore } from "./Shore";
import { SEA_Y } from "./shoreline";

export class Coast {
  readonly boats: Boats;
  readonly shore: Shore;
  readonly folk: BeachFolk;
  private lampT = 0;

  constructor(scene: Scene, low: boolean, private sea: Landscape) {
    this.boats = new Boats(scene, low);
    this.shore = new Shore(scene, low, this.boats);
    this.folk = new BeachFolk(scene, low, this.shore.piles);
  }

  update(dt: number, cam: Vector3, focus: Vector3, player: Vector3 | null) {
    const dark = Atmosphere.dark;
    const seaT = this.sea.time;
    this.boats.update(dt, seaT, Wind.gust, cam, dark);
    this.boats.wakes(cam, this.sea.nBoats, this.sea.boatA, this.sea.boatB);
    this.shore.update(dt, focus, dark, seaT);
    this.folk.update(dt, focus, dark, seaT, player);
    // the lamps the sea mirrors after dark: the shore's nearest the camera, then the boats' lanterns
    this.lampT -= dt;
    if (this.lampT <= 0) {
      this.lampT = 0.25;
      const L = this.sea.lamps;
      L.fill(0);
      if (dark > 0.2) {
        const lit = Math.min(1, (dark - 0.2) / 0.5);
        const cand: { x: number; y: number; z: number }[] = this.shore.lamps.map((l) => l.pos);
        for (const b of this.boats.sim.boats) {
          if (!b.lamp) continue;
          const p = LAMP_AT[b.kind];
          cand.push({ x: b.x + Math.sin(b.yaw) * p[2], y: SEA_Y + p[1], z: b.z + Math.cos(b.yaw) * p[2] });
        }
        cand.sort((a, c) => (a.x - cam.x) ** 2 + (a.z - cam.z) ** 2 - ((c.x - cam.x) ** 2 + (c.z - cam.z) ** 2));
        cand.slice(0, Landscape.N_LAMPS).forEach((p, i) => L.set([p.x, p.y, p.z, lit], i * 4));
      }
    }
  }

  /** The people on the beach (for shadows and for those who keep out of each other's way). */
  npcs() {
    return this.folk.npcs();
  }
}

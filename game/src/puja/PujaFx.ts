import {
  Color3, Color4, DynamicTexture, InstancedMesh, Mesh, MeshBuilder, ParticleSystem, PointLight, StandardMaterial, Texture, TransformNode, Vector3,
} from "@babylonjs/core";
import { PujaKit, smooth } from "./PujaKit";
import { FLOOR, LINGA, TOPS } from "./place";

const G = 9.81;

/** Flowing streaks for liquids (a scrolling opacity texture). */
function streakTex(kit: PujaKit) {
  const d = new DynamicTexture("pujaStreaks", { width: 32, height: 128 }, kit.scene, true);
  const c = d.getContext() as unknown as CanvasRenderingContext2D;
  c.fillStyle = "rgba(255,255,255,0.78)";
  c.fillRect(0, 0, 32, 128);
  for (let i = 0; i < 40; i++) {
    c.fillStyle = `rgba(255,255,255,${0.5 + Math.random() * 0.5})`;
    c.fillRect(Math.random() * 32, Math.random() * 128, 1 + Math.random() * 2, 8 + Math.random() * 30);
  }
  d.update();
  d.hasAlpha = true;
  d.wrapU = d.wrapV = Texture.WRAP_ADDRESSMODE;
  return d;
}

interface Bit {
  m: InstancedMesh;
  p: Vector3;
  v: Vector3;
  spin: Vector3;
  rest: boolean;
  drag: number;
  /** Lies on the linga's crown, the yoni or the floor. */
  on: "air" | "linga" | "yoni" | "floor";
}

/**
 * What the offerings do to the sanctum: the poured stream (a real falling arc from the lota's lip),
 * the liquid coating and running down the linga, pooling in the yoni and pouring off the jaladhari's
 * spout; flowers, bilva and rice that fall with gravity and air drag and stay where they land;
 * incense and camphor smoke; golden sparks at the aarti; the tripundra, the cloth and the janeu on the
 * linga; and the warm light of the lamps, which grows through the puja.
 */
export class PujaFx {
  private stream: Mesh;
  private streamPath: Vector3[] = [];
  private streamMat: StandardMaterial;
  private coat: Mesh;
  private coatMat: StandardMaterial;
  private rivulets: Mesh[] = [];
  private rivMat: StandardMaterial;
  private pool: Mesh;
  private poolMat: StandardMaterial;
  private spoutFall: Mesh;
  private spoutPath: Vector3[] = [];
  private puddle: Mesh;
  private splash: ParticleSystem;
  private smoke: ParticleSystem;
  private camphorSmoke: ParticleSystem;
  private sparks: ParticleSystem;
  private bits: Bit[] = [];
  private tmpl: Record<"flower" | "marigold" | "bilva" | "grain", Mesh>;
  private tripundra: Mesh[] = [];
  private tripundraPaths: Vector3[][] = [];
  private cloth: Mesh;
  private janeu: Mesh;
  readonly light: PointLight;
  private t = 0;
  /** How wet the linga is (0 dry .. 1 streaming) and with what colour. */
  private wet = 0;
  private wetCol = new Color3(1, 1, 1);
  private pouring = 0;
  private pourCol = new Color3(1, 1, 1);
  private flowAfter = 0;
  /** Lamps lit so far (the sanctum warms with each). */
  warmth = 0;

  constructor(private kit: PujaKit) {
    const s = kit.scene;
    const L = LINGA;
    const streaks = streakTex(kit);

    // ---- the stream from the lota
    for (let i = 0; i < 14; i++) this.streamPath.push(new Vector3(0, 2 + i * 0.01, L.pos.z));
    this.stream = kit.keep(MeshBuilder.CreateTube("pujaStream", { path: this.streamPath, radius: 0.008, tessellation: 8, updatable: true }, s));
    this.streamMat = new StandardMaterial("pujaStreamMat", s);
    this.streamMat.specularColor = new Color3(1, 1, 1);
    this.streamMat.specularPower = 90;
    this.streamMat.opacityTexture = streaks;
    this.streamMat.backFaceCulling = false;
    this.stream.material = this.streamMat;
    this.stream.isVisible = false;

    // ---- the coat on the linga (a skin a hair larger than the stone)
    this.coat = kit.keep(MeshBuilder.CreateCapsule("pujaCoat", { height: 0.62 + 0.008, radius: L.r + 0.004, tessellation: 20, capSubdivisions: 6 }, s));
    this.coat.position.set(L.pos.x, L.waist, L.pos.z);
    this.coatMat = new StandardMaterial("pujaCoatMat", s);
    this.coatMat.specularColor = new Color3(1, 1, 1);
    this.coatMat.specularPower = 120;
    this.coatMat.alpha = 0;
    this.coat.material = this.coatMat;

    // ---- rivulets down the linga, over the yoni's edge
    this.rivMat = new StandardMaterial("pujaRivMat", s);
    this.rivMat.specularColor = new Color3(1, 1, 1);
    this.rivMat.specularPower = 100;
    this.rivMat.opacityTexture = streaks;
    this.rivMat.alpha = 0;
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + 0.3;
      const path: Vector3[] = [];
      for (let i = 0; i <= 12; i++) {
        const u = i / 12;
        // over the crown (a quarter circle) then straight down the side
        const crown = Math.min(1, u * 3);
        const ang = crown * (Math.PI / 2);
        const r = Math.sin(ang) * (L.r + 0.003);
        const y = u < 1 / 3 ? L.top - (1 - Math.cos(ang)) * L.r : L.top - L.r - (u - 1 / 3) * 1.5 * (L.top - L.r - L.yoniTop);
        const wob = Math.sin(u * 9 + k) * 0.06 * u;
        path.push(new Vector3(L.pos.x + Math.cos(a + wob) * r, Math.max(L.yoniTop + 0.003, y), L.pos.z + Math.sin(a + wob) * r));
      }
      const tube = kit.keep(MeshBuilder.CreateTube("pujaRiv", { path, radiusFunction: (i) => 0.004 + (i / 12) * 0.004, tessellation: 6 }, s));
      tube.material = this.rivMat;
      this.rivulets.push(tube);
    }

    // ---- the pool on the yoni and the channel to the spout
    this.pool = kit.keep(MeshBuilder.CreateDisc("pujaPool", { radius: L.yoniR - 0.04, tessellation: 32 }, s));
    this.pool.rotation.x = Math.PI / 2;
    this.pool.position.set(L.pos.x, L.yoniTop + 0.003, L.pos.z);
    this.poolMat = new StandardMaterial("pujaPoolMat", s);
    this.poolMat.specularColor = new Color3(1, 1, 1);
    this.poolMat.specularPower = 140;
    this.poolMat.alpha = 0;
    this.pool.material = this.poolMat;
    const channel = kit.keep(MeshBuilder.CreateBox("pujaChannel", { width: 0.2, height: 0.004, depth: 0.05 }, s));
    // (the spout's side: the channel runs from the yoni out to it, the water falls on beyond it)
    const out = Math.sign(L.spout.x - L.pos.x) || 1;
    channel.position.set(L.spout.x - out * 0.13, L.spout.y + 0.012, L.spout.z);
    channel.rotation.z = -out * 0.08;
    channel.material = this.poolMat;

    // ---- off the spout's tip, down to the floor, and the puddle there
    for (let i = 0; i < 8; i++) this.spoutPath.push(L.spout.clone());
    this.spoutFall = kit.keep(MeshBuilder.CreateTube("pujaSpoutFall", { path: this.spoutPath, radius: 0.006, tessellation: 6, updatable: true }, s));
    this.spoutFall.material = this.streamMat;
    this.spoutFall.isVisible = false;
    this.puddle = kit.keep(MeshBuilder.CreateDisc("pujaPuddle", { radius: 0.2, tessellation: 24 }, s));
    this.puddle.rotation.x = Math.PI / 2;
    this.puddle.position.set(L.spout.x + out * 0.12, FLOOR + 0.002, L.spout.z);
    this.puddle.scaling.setAll(0.01);
    this.puddle.material = this.poolMat;

    // ---- particles: splashes, incense smoke, camphor smoke, sparks
    const dot = kit.softDot("pujaDot");
    this.splash = new ParticleSystem("pujaSplash", 120, s);
    this.splash.particleTexture = dot;
    this.splash.emitter = new Vector3(0, L.top, L.pos.z);
    this.splash.minSize = 0.006;
    this.splash.maxSize = 0.016;
    this.splash.minLifeTime = 0.25;
    this.splash.maxLifeTime = 0.6;
    this.splash.emitRate = 0;
    this.splash.gravity = new Vector3(0, -G, 0);
    this.splash.direction1 = new Vector3(-0.6, 1.2, -0.6);
    this.splash.direction2 = new Vector3(0.6, 1.8, 0.6);
    this.splash.minEmitPower = 0.3;
    this.splash.maxEmitPower = 0.8;
    this.splash.blendMode = ParticleSystem.BLENDMODE_STANDARD;
    this.splash.start();

    const smokeTex = kit.softDot("pujaSmoke", "rgba(235,230,225,0.9)");
    const mkSmoke = (name: string, col: Color4, size: [number, number], rate: number) => {
      const p = new ParticleSystem(name, 260, s);
      p.particleTexture = smokeTex;
      p.emitter = new Vector3(0, -10, 0);
      p.minSize = size[0];
      p.maxSize = size[1];
      p.minLifeTime = 2.2;
      p.maxLifeTime = 3.8;
      p.emitRate = rate;
      p.color1 = col;
      p.color2 = col;
      p.colorDead = new Color4(col.r, col.g, col.b, 0);
      p.gravity = new Vector3(0, 0.06, 0); // warm smoke rises
      p.direction1 = new Vector3(-0.02, 0.12, -0.02);
      p.direction2 = new Vector3(0.02, 0.2, 0.02);
      p.minEmitPower = 0.5;
      p.maxEmitPower = 0.8;
      p.minAngularSpeed = -0.6;
      p.maxAngularSpeed = 0.6;
      p.addSizeGradient(0, size[0]);
      p.addSizeGradient(1, size[1] * 3.2);
      p.blendMode = ParticleSystem.BLENDMODE_STANDARD;
      // the column curls as it climbs (a slow swirl, stronger higher up)
      const base = p.updateFunction;
      p.updateFunction = (particles) => {
        base(particles);
        const now = this.t;
        for (const q of particles) {
          const age = q.age;
          q.position.x += Math.sin(now * 1.3 + q.position.y * 9) * 0.0016 * age;
          q.position.z += Math.cos(now * 1.1 + q.position.y * 7) * 0.0016 * age;
        }
      };
      p.start();
      return p;
    };
    this.smoke = mkSmoke("pujaIncense", new Color4(0.85, 0.83, 0.8, 0.22), [0.025, 0.05], 0);
    this.camphorSmoke = mkSmoke("pujaCamphor", new Color4(0.25, 0.22, 0.2, 0.18), [0.03, 0.06], 0);

    this.sparks = new ParticleSystem("pujaSparks", 300, s);
    this.sparks.particleTexture = kit.softDot("pujaSpark", "rgba(255,230,160,1)");
    this.sparks.emitter = new Vector3(0, -10, 0);
    this.sparks.minSize = 0.01;
    this.sparks.maxSize = 0.03;
    this.sparks.minLifeTime = 1.2;
    this.sparks.maxLifeTime = 2.6;
    this.sparks.emitRate = 0;
    this.sparks.color1 = new Color4(1, 0.85, 0.45, 1);
    this.sparks.color2 = new Color4(1, 0.6, 0.2, 1);
    this.sparks.colorDead = new Color4(1, 0.5, 0.1, 0);
    this.sparks.gravity = new Vector3(0, 0.25, 0);
    this.sparks.direction1 = new Vector3(-0.15, 0.3, -0.15);
    this.sparks.direction2 = new Vector3(0.15, 0.6, 0.15);
    this.sparks.minEmitPower = 0.1;
    this.sparks.maxEmitPower = 0.3;
    this.sparks.blendMode = ParticleSystem.BLENDMODE_ADD;
    this.sparks.start();

    // ---- templates for things that fall (instanced: one draw call per kind)
    const tm = (m: Mesh) => {
      m.isVisible = false;
      kit.keep(m);
      return m;
    };
    const fl = tm(MeshBuilder.CreateSphere("pujaFlowerT", { diameter: 0.036, segments: 6 }, s));
    fl.scaling.set(1, 0.55, 1);
    fl.material = kit.mat("#fbfbf4", { emissive: 0.3 });
    const mg = tm(MeshBuilder.CreateSphere("pujaMarigoldT", { diameter: 0.042, segments: 6 }, s));
    mg.scaling.set(1, 0.7, 1);
    mg.material = kit.mat("#f39c12", { emissive: 0.35 });
    const lf = tm(new Mesh("pujaBilvaT", s));
    {
      const node = new TransformNode("bilvaTmp", s);
      const parts: Mesh[] = [];
      for (let i = 0; i < 3; i++) {
        const leaf = kit.leaf("bilvaPart", 0.055, 0.028, kit.mat("#3f8f3a", { emissive: 0.1, spec: 0.3 }), node);
        leaf.rotation.set(-0.12, (i - 1) * 0.75, 0);
        parts.push(leaf);
      }
      const merged = Mesh.MergeMeshes(parts, true, true)!;
      kit.keep(merged);
      merged.isVisible = false;
      this.tmplBilva = merged;
      node.dispose();
    }
    const gr = tm(MeshBuilder.CreateSphere("pujaGrainT", { diameter: 0.007, segments: 3 }, s));
    gr.scaling.set(1, 0.6, 2);
    gr.material = kit.mat("#fffaf0", { emissive: 0.3 });
    this.tmpl = { flower: fl, marigold: mg, bilva: this.tmplBilva ?? lf, grain: gr };

    // ---- what stays on the linga: tripundra, cloth, janeu
    const chandan = kit.mat("#f6e7b8", { emissive: 0.35 });
    for (let i = 0; i < 3; i++) {
      const path: Vector3[] = [];
      for (let k = 0; k <= 10; k++) path.push(PujaFx.tripundraPoint(i, k / 10, 0));
      this.tripundraPaths.push(path);
      const line = kit.keep(MeshBuilder.CreateTube("pujaTripundra", { path, radius: 0.0075, tessellation: 6, cap: Mesh.CAP_ALL, updatable: true }, s));
      line.material = chandan;
      line.setEnabled(false);
      this.tripundra.push(line);
    }
    this.cloth = kit.keep(MeshBuilder.CreateCylinder("pujaVastra", { height: 0.07, diameter: (L.r + 0.012) * 2, tessellation: 24, cap: Mesh.NO_CAP }, s));
    this.cloth.position.set(L.pos.x, L.waist - 0.17, L.pos.z);
    this.cloth.material = kit.mat("#c81d25", { emissive: 0.15 });
    this.cloth.material.backFaceCulling = false;
    this.cloth.setEnabled(false);
    this.janeu = kit.keep(MeshBuilder.CreateTorus("pujaJaneu", { diameter: (L.r + 0.008) * 2, thickness: 0.004, tessellation: 32 }, s));
    this.janeu.position.set(L.pos.x, L.waist + 0.05, L.pos.z);
    this.janeu.rotation.set(0.45, 0, 0.3);
    this.janeu.material = kit.mat("#fffdf2", { emissive: 0.4 });
    this.janeu.setEnabled(false);

    // ---- the lamps' light on the linga, the murti and the two of them
    this.light = new PointLight("pujaLight", new Vector3(L.pos.x, L.top + 0.5, L.pos.z - 0.6), s);
    this.light.diffuse = new Color3(1, 0.68, 0.36);
    this.light.specular = new Color3(1, 0.8, 0.5);
    this.light.range = 4.5;
    this.light.intensity = 0;
  }
  private tmplBilva: Mesh | null = null;

  /** Lit by the puja light only: the set, the murti, the two people (others keep their own lights). */
  lightOnly(meshes: Mesh[]) {
    this.light.includedOnlyMeshes = meshes;
  }

  // ------------------------------------------------------------------ pouring
  /**
   * Pour from `lip` (world) in direction `dir` (the lota's tilt) at `rate` 0..1; the stream falls on a
   * true arc and stops at the first thing it meets: the linga, the yoni, or the floor.
   */
  pour(lip: Vector3, dir: Vector3, rate: number, col: Color3, thick: number) {
    this.pouring = rate;
    this.pourCol = col;
    if (rate <= 0.01) return;
    const v0 = dir.scale(0.45 + rate * 0.35);
    let p = lip.clone();
    let v = v0.clone();
    const pts: Vector3[] = [p.clone()];
    let hit: Vector3 | null = null;
    const dt = 0.018;
    for (let i = 0; i < 60 && !hit; i++) {
      v = v.add(new Vector3(0, -G * dt, 0));
      const q = p.add(v.scale(dt));
      hit = this.surfaceHit(q);
      p = q;
      pts.push(p.clone());
    }
    // resample to the tube's fixed point count
    const n = this.streamPath.length;
    for (let i = 0; i < n; i++) {
      const f = (i / (n - 1)) * (pts.length - 1);
      const a = Math.floor(f);
      const b = Math.min(pts.length - 1, a + 1);
      Vector3.LerpToRef(pts[a], pts[b], f - a, this.streamPath[i]);
    }
    const r0 = thick * (0.6 + rate * 0.9);
    // a falling stream thins as it speeds up
    this.stream = MeshBuilder.CreateTube("pujaStream", { path: this.streamPath, radiusFunction: (i) => r0 * (1 - (i / n) * 0.45), instance: this.stream });
    if (hit) {
      (this.splash.emitter as Vector3).copyFrom(hit);
      this.lastHit = hit;
    }
  }
  private lastHit: Vector3 | null = null;

  /** True where a point is inside the linga, the yoni drum or below the floor. */
  private surfaceHit(q: Vector3): Vector3 | null {
    const L = LINGA;
    const dx = q.x - L.pos.x;
    const dz = q.z - L.pos.z;
    const rr = Math.hypot(dx, dz);
    // linga: a capsule from yoniTop to top
    const axisY = Math.max(L.yoniTop, Math.min(L.top - L.r, q.y));
    if (Math.hypot(rr, q.y - axisY) < L.r && q.y > L.yoniTop) return q;
    if (rr < L.yoniR && q.y < L.yoniTop) return new Vector3(q.x, L.yoniTop, q.z);
    if (q.y < FLOOR) return new Vector3(q.x, FLOOR, q.z);
    return null;
  }

  // ------------------------------------------------------------------ things that fall
  /** Drop flowers / bilva / grains from a point (thrown with velocity `v`). */
  drop(kind: "flower" | "marigold" | "bilva" | "grain", at: Vector3, count: number, v = Vector3.Zero(), spread = 0.15) {
    const t = this.tmpl[kind];
    for (let i = 0; i < count; i++) {
      if (this.bits.length > 260) {
        const old = this.bits.shift()!;
        old.m.dispose();
      }
      const m = t.createInstance(`${t.name}_i`);
      m.isPickable = false;
      m.layerMask = 0x1fffffff; // seen also while Kailash hides the town (LOK_BIT)
      this.kit.meshes.push(m as unknown as Mesh);
      const jitter = new Vector3((Math.random() - 0.5) * spread, Math.random() * spread * 0.5, (Math.random() - 0.5) * spread);
      m.position.copyFrom(at);
      m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      this.bits.push({
        m,
        p: at.clone(),
        v: v.add(jitter),
        spin: new Vector3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8),
        rest: false,
        drag: kind === "grain" ? 0.6 : kind === "bilva" ? 3.5 : 2.6,
        on: "air",
      });
    }
  }

  private stepBits(dt: number) {
    const L = LINGA;
    for (const b of this.bits) {
      if (b.rest) continue;
      // gravity, air drag (light flowers and leaves float down), and a flutter
      b.v.y -= G * dt;
      b.v.scaleInPlace(Math.max(0, 1 - b.drag * dt));
      if (b.drag > 1) {
        b.v.x += Math.sin(this.t * 7 + b.p.y * 30) * 0.4 * dt;
        b.v.z += Math.cos(this.t * 6 + b.p.y * 25) * 0.4 * dt;
      }
      b.p.addInPlace(b.v.scale(dt));
      b.m.rotation.addInPlace(b.spin.scale(dt));
      const dx = b.p.x - L.pos.x;
      const dz = b.p.z - L.pos.z;
      const rr = Math.hypot(dx, dz) || 1e-4;
      // the linga: crown (a sphere) and sides; things slide off the round top, a few lodge there
      const cy = L.top - L.r;
      if (b.p.y > cy) {
        const d = Math.hypot(rr, b.p.y - cy);
        if (d < L.r + 0.008) {
          const nx = dx / d, ny = (b.p.y - cy) / d, nz = dz / d;
          b.p.set(L.pos.x + nx * (L.r + 0.008), cy + ny * (L.r + 0.008), L.pos.z + nz * (L.r + 0.008));
          if (ny > 0.62 && b.drag > 1) {
            b.rest = true; // a leaf or flower settles on the crown
            b.on = "linga";
          } else {
            // slide down the slope
            const vn = b.v.x * nx + b.v.y * ny + b.v.z * nz;
            b.v.subtractInPlace(new Vector3(nx, ny, nz).scale(vn * 1.2));
            b.v.addInPlace(new Vector3(nx, 0, nz).scale(0.4));
          }
        }
      } else if (b.p.y > L.yoniTop && rr < L.r + 0.008) {
        b.p.x = L.pos.x + (dx / rr) * (L.r + 0.009);
        b.p.z = L.pos.z + (dz / rr) * (L.r + 0.009);
        b.v.x = (dx / rr) * 0.15;
        b.v.z = (dz / rr) * 0.15;
      }
      // the yoni's top and the floor
      // (and the stools, the chowki and the stands: a grain sprinkled over the kalash went through its stand)
      const top = TOPS.find((q) => b.p.x > q.x0 && b.p.x < q.x1 && b.p.z > q.z0 && b.p.z < q.z1 && b.p.y < q.y + 0.006 && b.p.y > q.y - 0.05);
      if (rr < L.yoniR && b.p.y < L.yoniTop + 0.006 && b.p.y > L.yoniTop - 0.05) {
        b.p.y = L.yoniTop + 0.006;
        b.rest = true;
        b.on = "yoni";
      } else if (top) {
        b.p.y = top.y + 0.006;
        b.rest = true;
        b.on = "floor";
      } else if (b.p.y < FLOOR + 0.006) {
        b.p.y = FLOOR + 0.006;
        b.rest = true;
        b.on = "floor";
      }
      if (b.rest) b.m.rotation.set(0, Math.random() * 6, 0);
      b.m.position.copyFrom(b.p);
    }
  }

  // ------------------------------------------------------------------ marks on the linga
  /**
   * The tripundra drawn so far (0..1): three strokes, the top line first, each drawn from its left end (Arjun's left)
   * as far as the fingers have come. (Each line once grew from its middle, both ways at once.)
   */
  tripundraAt(k: number) {
    this.tripundra.forEach((line, i) => {
      const f = Math.max(0, Math.min(1, k * 3 - (2 - i)));
      line.setEnabled(f > 0.02);
      if (f <= 0.02 || this.tripundraShown[i] === f) return;
      this.tripundraShown[i] = f;
      const path = this.tripundraPaths[i].map((p, j) => (j / 10 <= f ? p : PujaFx.tripundraPoint(i, f, 0)));
      this.tripundra[i] = MeshBuilder.CreateTube("pujaTripundra", { path, radius: 0.0075, cap: Mesh.CAP_ALL, instance: line });
    });
  }
  private tripundraShown = [-1, -1, -1];

  /**
   * A point of the tripundra's line `i` (0 the lowest), `t` of the way along it from Arjun's left to his right, `off`
   * out from the stone's face (m): the lines wrap the linga's front (toward Arjun's seat) just above its widest part,
   * over the three lines of ash painted on it (ShivaMurti: 3.2 cm apart, the spread of three fingers).
   */
  static tripundraPoint(i: number, t: number, off: number) {
    const L = LINGA;
    const a = PujaFx.tripundraAngle(t);
    return new Vector3(L.pos.x + Math.cos(a) * (L.r + 0.006 + off), L.waist + 0.035 + i * 0.032, L.pos.z + Math.sin(a) * (L.r + 0.006 + off));
  }

  /** The angle round the linga (radians, about its axis) of the tripundra's point `t` of the way along. */
  static tripundraAngle(t: number) {
    return -Math.PI / 2 + (t - 0.5) * 1.2;
  }
  dress(cloth: boolean, janeu: boolean) {
    this.cloth.setEnabled(cloth);
    this.janeu.setEnabled(janeu);
  }

  /** Incense smoke from a point (null stops it). */
  incense(at: Vector3 | null) {
    if (at) (this.smoke.emitter as Vector3).copyFrom(at);
    this.smoke.emitRate = at ? 26 : 0;
  }
  camphor(at: Vector3 | null) {
    if (at) {
      (this.camphorSmoke.emitter as Vector3).copyFrom(at);
      (this.sparks.emitter as Vector3).copyFrom(at);
    }
    this.camphorSmoke.emitRate = at ? 16 : 0;
    this.sparks.emitRate = at ? 22 : 0;
  }

  // ------------------------------------------------------------------ every frame
  update(dt: number) {
    this.t += dt;
    const L = LINGA;
    // the stream
    const p = this.pouring;
    this.stream.isVisible = p > 0.01;
    if (this.stream.isVisible) {
      this.streamMat.diffuseColor = this.pourCol;
      this.streamMat.emissiveColor = this.pourCol.scale(0.35);
      this.streamMat.alpha = this.pourCol.r > 0.95 && this.pourCol.b > 0.95 ? 0.6 : 0.92;
      (this.streamMat.opacityTexture as Texture).vOffset -= dt * 3;
      this.splash.emitRate = 90 * p;
      this.splash.color1 = new Color4(this.pourCol.r, this.pourCol.g, this.pourCol.b, 0.9);
      this.splash.color2 = this.splash.color1;
      this.splash.colorDead = new Color4(this.pourCol.r, this.pourCol.g, this.pourCol.b, 0);
      // the linga takes the colour of what is poured, and stays wet a while after
      if (this.lastHit && this.lastHit.y > L.yoniTop + 0.01) {
        this.wet = Math.min(1, this.wet + dt * 1.6 * p);
        Color3.LerpToRef(this.wetCol, this.pourCol, Math.min(1, dt * 1.2), this.wetCol);
      }
      this.flowAfter = 2.5;
    } else {
      this.splash.emitRate = 0;
      this.flowAfter = Math.max(0, this.flowAfter - dt);
      this.wet = Math.max(0.25 * Math.min(1, this.coatHold), this.wet - dt * 0.12);
    }
    const flow = smooth(this.flowAfter / 2.5) * Math.max(this.wet, 0.0);
    // coat: thick liquids (milk, curd, honey) leave a colour; water rinses it back to the black stone
    const isWater = this.wetCol.b > 0.9 && this.wetCol.r < 0.85;
    this.coatMat.diffuseColor = this.wetCol;
    this.coatMat.emissiveColor = this.wetCol.scale(0.18);
    this.coatMat.alpha = isWater ? this.wet * 0.18 : this.wet * 0.42;
    this.coatHold = isWater ? Math.max(0, this.coatHold - dt * 0.5) : Math.min(1, this.coatHold + dt * 0.3 * p);
    this.rivMat.diffuseColor = this.wetCol;
    this.rivMat.emissiveColor = this.wetCol.scale(0.3);
    this.rivMat.alpha = flow * 0.9;
    (this.rivMat.opacityTexture as Texture).vOffset -= dt * 1.6;
    this.poolMat.diffuseColor = this.wetCol;
    this.poolMat.emissiveColor = this.wetCol.scale(0.2);
    this.poolMat.alpha = Math.min(0.55, this.wet * 0.55);
    // off the spout: a thin stream falling to the floor while it flows, and the puddle growing
    this.spoutFall.isVisible = flow > 0.05;
    if (this.spoutFall.isVisible) {
      const tip = L.spout;
      const out = Math.sign(tip.x - L.pos.x) || 1;
      for (let i = 0; i < this.spoutPath.length; i++) {
        const u = i / (this.spoutPath.length - 1);
        const t = u * Math.sqrt((2 * (tip.y - FLOOR)) / G);
        this.spoutPath[i].set(tip.x + out * 0.12 * t * 2.2, tip.y - 0.5 * G * t * t, tip.z);
      }
      this.spoutFall = MeshBuilder.CreateTube("pujaSpoutFall", { path: this.spoutPath, radius: 0.004 + flow * 0.004, instance: this.spoutFall });
      const s = Math.min(1, this.puddle.scaling.x + dt * 0.05 * flow);
      this.puddle.scaling.setAll(Math.max(0.01, s));
    }
    this.stepBits(dt);
    // the lamps: the sanctum glows warmer with each lamp offered; flames flicker
    const f = 0.88 + Math.sin(this.t * 13) * 0.06 + Math.random() * 0.06;
    this.light.intensity = (0.5 + this.warmth * 1.1) * f;
  }
  private coatHold = 0;

  /** Clear the flowers and marks (a new day's puja starts clean). */
  reset() {
    for (const b of this.bits) b.m.dispose();
    this.bits = [];
    this.tripundraAt(0);
    this.dress(false, false);
    this.wet = 0;
    this.coatHold = 0;
    this.puddle.scaling.setAll(0.01);
    this.warmth = 0;
  }

  dispose() {
    this.splash.dispose();
    this.smoke.dispose();
    this.camphorSmoke.dispose();
    this.sparks.dispose();
    this.light.dispose();
  }
}

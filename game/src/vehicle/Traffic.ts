import { Mesh, MeshBuilder, PhysicsBody, PhysicsMotionType, PhysicsShapeBox, Quaternion, Scene, Vector3 } from "@babylonjs/core";
import { GROUP, angleDiff, dist2D } from "../core/helpers";
import { Driver, type DriverKind } from "./Driver";
import { BUS, BUS_STAND, INNER, LoopSampler, OUTER, RING, SCHOOL_STOP, loopPath } from "../world/layout";
import { autoRickshaw, car, type CarBody, type VehicleModel } from "./VehicleModels";
import { schoolBus, stBus } from "./BusBody";
import { motorbike, schoolVan, scooter } from "./SmallVehicles";
import { setLamps } from "./Lamps";
import { groundY } from "../world/StreetLife";

export type TrafficKind = "car" | "auto" | "bus" | "van" | "bike" | "scooter";

/** A place on its lap where a vehicle pulls up at the kerb (the bus stand, an auto's pick-up, a car dropping someone). */
export interface Stop {
  name: string;
  /** distance along its lane (counting laps) of the next time it pulls up there */
  next: number;
  /** standing there now, and for how long */
  at: boolean;
  dwell: number;
  /** stays at least this long, and while `hold` is set (people still getting on or off) */
  min: number;
  hold: boolean;
  /** times it has pulled up */
  arrivals: number;
  /** seconds of the right indicator before pulling out (a look in the mirror) */
  leaveT: number;
}

export interface TrafficCar {
  model: VehicleModel;
  collider: Mesh;
  body: PhysicsBody;
  lane: LoopSampler;
  d: number;
  speed: number;
  maxSpeed: number;
  kind: TrafficKind;
  driver: Driver | null;
  /** stand-in passengers (cheap): children in the school bus and van, people in cars and autos, a pillion */
  sitters: Driver[];
  /** the bus's seats (Cabin.seats indices) those stand-ins sit in */
  sitterSeats?: number[];
  yaw: number;
  /** An auto with the FM radio on, loud (or a car with its stereo playing). */
  radio: boolean;
  /** Its station: which playlist it plays. */
  station: number;
  stop?: Stop;
  /** The door(s) wanted open (Boarding): they swing over about a second. */
  doorOpen: boolean;
  /** Indicator flashing: which side, and since when. */
  blink: "left" | "right" | null;
  blinkT: number;
  braking: boolean;
}

const SPEEDS: Record<TrafficKind, number> = { car: 9, auto: 7, bus: 6, van: 7.5, bike: 9.5, scooter: 8 };

/**
 * Kinematic traffic on the ring road: two lanes (Indian left-hand driving: clockwise traffic keeps to the outer lane).
 * Vehicles brake for anything in front. Cars, autos, scooters, motorbikes, the school bus and van, and the S.T. bus,
 * each with its driver and (stand-ins for) passengers; brake lamps when slowing or standing, indicators into the bends
 * and at the kerb, headlamps at dusk. Three of them pull up at the kerb on each lap and wait while people get on and
 * off (Boarding runs that): the S.T. bus at the bus stand, an auto by the market mouth and a car on the east road; and
 * (not on phones) the school bus on the north road, where a brother and sister get down and walk home.
 */
export class Traffic {
  cars: TrafficCar[] = [];
  private lanes: LoopSampler[];
  /** Positions the traffic must not hit (player, pedestrians, Dadi, player car). */
  obstacles: () => Vector3[] = () => [];
  honk: (pos: Vector3) => void = () => {};
  private honkTimer = 0;
  /** Set by the game: how dark it is (0 day .. 1 night): headlamps come on at dusk. */
  dark = 0;
  /** Set by the game: where the camera's subject is; passengers far from it are not drawn or posed. */
  focus: Vector3 | null = null;
  private t = 0;
  /** The vehicles that pull up for people (Boarding): the S.T. bus, the auto and the car. */
  readonly stbus: TrafficCar;
  readonly pickupAuto: TrafficCar;
  readonly pickupCar: TrafficCar;
  /** The school bus, and where it lets children down (not on phones: null then). */
  readonly schoolbus: TrafficCar | null = null;

  constructor(scene: Scene, private low = false) {
    // clockwise (seen from above) on the outer lane = driving on the left, Indian style
    const outer = new LoopSampler(loopPath(RING + 2.2, 10, 8));
    const inner = new LoopSampler(loopPath(RING - 2.2, 8, 8), true);
    this.lanes = [outer, inner];
    // Indian roads: mostly white and silver, some grey, black, maroon, blue
    const colours = ["#f2f2ee", "#b8bcc0", "#f2f2ee", "#4a4f55", "#6e1423", "#1f3f7a", "#e9e9e4", "#8a9096"];
    const twoWheel = ["#c0392b", "#1f3f7a", "#2b2b2b", "#e9e9e4", "#7d3c98", "#117a65"];
    const bodies: CarBody[] = ["hatchback", "sedan", "suv", "hatchback"];
    // what runs in each lane, in order round it (phones: no two-wheelers or van)
    const plan: { kind: TrafficKind; body?: CarBody; pickup?: boolean }[][] = [
      [{ kind: "car", body: "sedan", pickup: true }, { kind: "auto", pickup: true }, { kind: "scooter" }, { kind: "car" }, { kind: "bike" }, { kind: "bus" }],
      [{ kind: "auto" }, { kind: "car" }, { kind: "scooter" }, { kind: "van" }, { kind: "bike" }, { kind: "auto" }, { kind: "car" }],
    ];
    let carN = 0;
    let n = 0;
    let pickupCar: TrafficCar | null = null;
    let pickupAuto: TrafficCar | null = null;
    let school = null as TrafficCar | null;
    for (const [li, lane] of this.lanes.entries()) {
      const list = plan[li].filter((p) => !(low && (p.kind === "bike" || p.kind === "scooter" || p.kind === "van")));
      list.forEach((p, i) => {
        const nm = `${p.kind}${n}`;
        const model =
          p.kind === "bus" ? schoolBus(scene, `schoolBus${li}`, low)
          : p.kind === "van" ? schoolVan(scene, nm, low)
          : p.kind === "auto" ? autoRickshaw(scene, `auto${n}`, low)
          : p.kind === "scooter" ? scooter(scene, twoWheel[n % twoWheel.length], nm)
          : p.kind === "bike" ? motorbike(scene, twoWheel[(n + 3) % twoWheel.length], nm)
          : car(scene, p.body ?? bodies[carN++ % bodies.length], colours[n % colours.length], `traffic${n}`, { low, taxi: p.pickup });
        const c = this.add(scene, model, lane, (lane.length / list.length) * i + li * 13, p.kind, SPEEDS[p.kind], n);
        if (p.pickup && p.kind === "car") pickupCar = c;
        if (p.pickup && p.kind === "auto") pickupAuto = c;
        else this.seatSitters(scene, c, n);
        if (p.kind === "bus" && !low) school = c;
        n++;
      });
    }
    this.pickupCar = pickupCar!;
    this.pickupAuto = pickupAuto!;
    this.schoolbus = school;
    // the S.T. bus to Ahmedabad: round the ring on the outer lane, pulling up at the bus stand on the south road
    // (heading west) each time round, with its conductor and passengers (Boarding)
    this.stbus = this.add(scene, stBus(scene, "stBus", low), outer, outer.length * 0.47, "bus", 6.5, n++);
    this.stbus.stop = this.makeStop("bus stand", outer, new Vector3(BUS_STAND.stopX, 0, -(RING + 2.2)), this.stbus.d, 14);
    // the auto stops by the market mouth on the south road, the car on the east road (heading south)
    this.pickupAuto.stop = this.makeStop("auto stop", outer, new Vector3(12, 0, -(RING + 2.2)), this.pickupAuto.d, 6);
    this.pickupCar.stop = this.makeStop("car stop", outer, new Vector3(RING + 2.2, 0, 12), this.pickupCar.d, 6);
    // the school bus: on the north road (heading east), by the flats at x 8 (SCHOOL_STOP), its door to the footpath
    if (school) school.stop = this.makeStop("school stop", outer, new Vector3(SCHOOL_STOP.x, 0, RING + 2.2), school.d, 9);
    // the radio is on, loud, in about half the autos, and a stereo plays in some cars (which ones
    // changes every visit); each has its own station, its own playlist of songs
    const autos = this.cars.filter((c) => c.kind === "auto").sort(() => Math.random() - 0.5);
    for (const c of autos.slice(0, Math.max(1, Math.round(autos.length / 2)))) {
      c.radio = true;
      c.driver?.setMusic(true);
    }
    for (const c of this.cars) if (c.kind === "car" && Math.random() < 0.3) c.radio = true;
    this.cars.forEach((c, i) => (c.station = i + Math.floor(Math.random() * 1000) * 64));
    this.update(0);
  }

  /** Where on its lane a vehicle pulls up for `at`, the first time after d0 (+20 m). */
  private makeStop(name: string, lane: LoopSampler, at: Vector3, d0: number, min: number): Stop {
    let best = Infinity;
    let d = 0;
    for (let s = 0; s < lane.length; s += 0.25) {
      const e = Vector3.Distance(lane.sample(s).pos, at);
      if (e < best) {
        best = e;
        d = s;
      }
    }
    while (d < d0 + 20) d += lane.length;
    return { name, next: d, at: false, dwell: 0, min, hold: false, arrivals: 0, leaveT: 0 };
  }

  /** Stand-in passengers: children filling the school bus and van, a person or two in cars and autos, a pillion. */
  private seatSitters(scene: Scene, c: TrafficCar, n: number) {
    const m = c.model;
    const R = (k: number) => ((Math.sin(n * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1;
    const kind: DriverKind = c.kind === "bus" || c.kind === "van" ? "bus" : c.kind === "auto" ? "auto" : c.kind === "car" ? "car" : "bike";
    const add = (place: { x: number; y: number; z: number; floor: number; yaw?: number }, child: boolean, woman: boolean, k: number) =>
      c.sitters.push(new Driver(scene, m, kind, n * 17 + k, { place: child ? { ...place, y: place.y - 0.025 } : place, child, woman, bag: ["#1f618d", "#c0392b", "#7d3c98", "#117a65"][k % 4] }));
    if (c.kind === "bus" && m.cabin) {
      // the school bus: children at the windows down both sides
      const seats = m.cabin.seats.filter((s) => s.inner !== undefined || Math.abs(s.x) > 0.8);
      const take = this.low ? 3 : 8;
      c.sitterSeats = [];
      for (let k = 0; k < take && k < seats.length; k++) {
        const s = seats[Math.floor((k * seats.length) / take)];
        add({ x: s.x, y: s.top + 0.1, z: s.z, floor: s.floor }, true, false, k);
        c.sitterSeats.push(s.i);
      }
      return;
    }
    const places = m.places ?? [];
    if (c.kind === "van") {
      places.slice(1, this.low ? 3 : 7).forEach((p, k) => add(p, true, false, k));
      return;
    }
    if (c.kind === "scooter" || c.kind === "bike") {
      if (!this.low && places[0] && R(1) < 0.55) add(places[0], false, c.kind === "scooter", 1);
      return;
    }
    const count = this.low ? (R(2) < 0.4 ? 1 : 0) : Math.floor(R(3) * 3);
    const first = Math.floor(R(4) * places.length);
    for (let k = 0; k < count && k < places.length; k++) add(places[(first + k) % places.length], R(5 + k) < 0.25, R(7 + k) < 0.5, k + 2);
  }

  private add(scene: Scene, model: VehicleModel, lane: LoopSampler, d: number, kind: TrafficKind, maxSpeed: number, n: number) {
    const collider = MeshBuilder.CreateBox("trafficCol", { width: model.width, height: 1.4, depth: model.length }, scene);
    collider.isVisible = false;
    collider.metadata = { traffic: true };
    collider.rotationQuaternion = Quaternion.Identity();
    const body = new PhysicsBody(collider, PhysicsMotionType.ANIMATED, false, scene);
    const shape = new PhysicsShapeBox(Vector3.Zero(), Quaternion.Identity(), new Vector3(model.width, 1.4, model.length), scene);
    shape.filterMembershipMask = GROUP.TRAFFIC;
    body.shape = shape;
    body.disablePreStep = false;
    const dk: DriverKind = kind === "van" ? "car" : kind === "scooter" ? "bike" : kind;
    const driver = model.seat ? new Driver(scene, model, dk, n) : null;
    const c: TrafficCar = { model, collider, body, lane, d, speed: 0, maxSpeed, kind, driver, sitters: [], yaw: 0, radio: false, station: 0, doorOpen: false, blink: null, blinkT: 0, braking: false };
    this.cars.push(c);
    return c;
  }

  /** The radio auto nearest to p (and how far it is), if any. */
  nearestRadio(p: Vector3): { car: TrafficCar; d: number } | null {
    let best: { car: TrafficCar; d: number } | null = null;
    for (const c of this.cars) {
      if (!c.radio) continue;
      const d = dist2D(c.model.root.position, p);
      if (!best || d < best.d) best = { car: c, d };
    }
    return best;
  }

  meshes() {
    return this.cars.flatMap((c) => c.model.root.getChildMeshes());
  }

  update(dt: number) {
    this.t += dt;
    const obs = this.obstacles();
    this.honkTimer -= dt;
    const near = this.low ? 45 : 70;
    for (const c of this.cars) {
      const { pos, yaw } = c.lane.sample(c.d);
      const fwd = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
      // look ahead for obstacles
      let blocked = false;
      for (const o of obs) {
        // people on the footpaths never stop the traffic (round a corner the look-ahead cuts
        // across the kerb, and the queue at the bus stand would hold up the whole ring)
        const ring = Math.max(Math.abs(o.x), Math.abs(o.z));
        if (ring < INNER - 0.3 || ring > OUTER + 0.3) continue;
        const rel = o.subtract(pos);
        const along = Vector3.Dot(rel, fwd);
        const side = Math.abs(rel.x * fwd.z - rel.z * fwd.x);
        if (along > 0 && along < 7 + c.model.length / 2 && side < 2.2) {
          blocked = true;
          if (along < 6 && this.honkTimer <= 0 && c.speed < 1) {
            this.honk(pos);
            this.honkTimer = 4 + Math.random() * 3;
          }
          break;
        }
      }
      if (!blocked) {
        for (const other of this.cars) {
          if (other === c || other.lane !== c.lane) continue;
          const gap = (other.d - c.d + c.lane.length) % c.lane.length;
          if (gap > 0 && gap < 4 + (other.model.length + c.model.length) / 2) {
            blocked = true;
            break;
          }
        }
      }
      let target = blocked ? 0 : c.maxSpeed;
      if (c.stop) target = this.stopAt(c, dt, target, pos, yaw);
      const was = c.speed;
      c.speed += Math.sign(target - c.speed) * Math.min(Math.abs(target - c.speed), (blocked ? 14 : 3) * dt);
      c.braking = c.speed < was - 1e-4 || (c.speed < 0.2 && target < 0.2);
      c.d += c.speed * dt;
      c.model.root.position.set(pos.x, groundY(pos.x, pos.z), pos.z); // on the drawn road, not 3 cm into it
      c.model.root.rotation.y = yaw;
      const yawRate = dt > 0 ? angleDiff(c.yaw, yaw) / dt : 0;
      const close = !this.focus || dist2D(pos, this.focus) < near;
      if (c.driver && dt > 0) c.driver.update(dt, c.speed, yawRate);
      for (const s of c.sitters) {
        s.setEnabled(close);
        if (close && dt > 0) s.update(dt, c.speed, yawRate);
      }
      c.yaw = yaw;
      for (const w of c.model.wheels) w.rotation.x += (c.speed * dt) / 0.3;
      c.collider.position.set(pos.x, 0.7, pos.z);
      c.collider.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), yaw);
      this.doors(c, dt);
      this.lamps(c, dt, yaw, close);
    }
  }

  /** The doors swing to where Boarding wants them, easing at both ends (about a second). */
  private doors(c: TrafficCar, dt: number) {
    for (const d of c.model.doors ?? []) {
      const want = c.doorOpen ? 1 : 0;
      if (d.k === want) continue;
      d.k = Math.max(0, Math.min(1, d.k + Math.sign(want - d.k) * dt / 0.9));
      const e = d.k * d.k * (3 - 2 * d.k);
      d.pivot.rotation.y = d.open * e;
    }
  }

  /**
   * Brake lamps when slowing or standing; the indicator into a bend coming up and at the kerb (left pulling in, right
   * pulling out), flashing at 1.5 Hz; headlamps (and a bus's markers and tube light) from dusk.
   */
  private lamps(c: TrafficCar, dt: number, yaw: number, close: boolean) {
    const l = c.model.lamps;
    if (!l) return;
    let side: "left" | "right" | null = null;
    const st = c.stop;
    if (st && st.leaveT > 0) side = "right";
    else if (st && (st.at || (st.next - c.d < 40 && st.next - c.d > 0))) side = "left";
    else {
      // a bend in the next 14 m (seen as the lane turning): turning right (yaw growing) or left
      const ahead = angleDiff(yaw, c.lane.sample(c.d + 14).yaw);
      if (Math.abs(ahead) > 0.5) side = ahead > 0 ? "right" : "left";
    }
    if (side !== c.blink) {
      c.blink = side;
      c.blinkT = 0;
    }
    c.blinkT += dt;
    if (!close) {
      setLamps(l, { brake: false, left: false, right: false, head: this.dark > 0.3 });
      return;
    }
    const flash = (c.blinkT * 1.5) % 1 < 0.5;
    setLamps(l, { brake: c.braking, left: c.blink === "left" && flash, right: c.blink === "right" && flash, head: this.dark > 0.3 });
  }

  /** Pulling up at its stop: ease in to the kerb, stand with the door open while people get on and off, signal, go. */
  private stopAt(c: TrafficCar, dt: number, target: number, pos: Vector3, yaw: number) {
    const st = c.stop!;
    if (st.at) {
      st.dwell += dt;
      if (c === this.stbus) {
        // (the old bus-stand state, kept in step)
        const hl = c.model.length / 2;
        BUS.door.set(pos.x + Math.sin(yaw) * (hl - 0.8) - Math.cos(yaw) * (c.model.width / 2 + 0.55), 0.1, pos.z + Math.cos(yaw) * (hl - 0.8) + Math.sin(yaw) * (c.model.width / 2 + 0.55));
      }
      if (st.dwell >= st.min && !st.hold && !c.doorOpen && (c.model.doors ?? []).every((d) => d.k === 0)) {
        if (st.leaveT === 0) st.leaveT = 1.8;
        else {
          st.leaveT = Math.max(1e-3, st.leaveT - dt);
          if (st.leaveT <= 1e-3) {
            st.at = false;
            st.leaveT = 0;
            st.next += c.lane.length;
            if (c === this.stbus) BUS.dwelling = false;
            if (c.kind === "bus") this.honk(pos);
            return target;
          }
        }
      }
      return 0;
    }
    const rem = st.next - c.d;
    if (rem < 0.5) {
      // at the stop (or a little past it): stand, then the doors open
      if (c.speed < 0.3) {
        st.at = true;
        st.dwell = 0;
        st.arrivals++;
        if (c === this.stbus) {
          BUS.dwelling = true;
          BUS.arrivals++;
        }
      }
      return 0;
    }
    // brake gently into the stop
    return rem < 30 ? Math.min(target, Math.sqrt(2 * 1.3 * Math.max(0, rem)) + 0.2) : target;
  }

  nearestDistance(p: Vector3) {
    let best = Infinity;
    for (const c of this.cars) best = Math.min(best, dist2D(c.model.root.position, p));
    return best;
  }
}

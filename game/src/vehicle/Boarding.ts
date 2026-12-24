import { type Engine, Scene, Vector3 } from "@babylonjs/core";
import { buildLevel } from "../core/Quality";
import { angleDiff, dist2D, rng } from "../core/helpers";
import { businessman, schoolKid } from "../npc/Folk";
import { Npc } from "../npc/Npc";
import type { Pedestrians, Walker } from "../npc/Pedestrians";
import { type PersonSpec, randomTownsperson } from "../npc/PersonModel";
import { Stairs, type Flight } from "../world/Stairs";
import type { Seat, XZ } from "./Cabin";
import { SCHOOL_STOP } from "../world/layout";
import { Frame, Ride, perchIn, perchOut, stepsFlight, walkIn, walkOut } from "./Ride";
import type { TrafficCar } from "./Traffic";

/**
 * People getting on and off: the S.T. bus at the bus stand, an auto and a car pulling up at the kerb.
 *
 * The S.T. bus comes in with its conductor standing by the door and its passengers in their seats. It stops, the door
 * folds open, the conductor steps down and calls out where it's going; those getting off stand up one at a time (the
 * front rows first), walk down the aisle and the steps and go off along the footpath (a mother waits at the kerb for
 * her son and walks him home by the hand; a schoolgirl or schoolboy goes off alone with the school bag). Then those
 * waiting step up one at a time (the first to a seat at the back, so nobody has to pass anyone in the aisle), walk in,
 * turn into their row and sit down. The conductor gets back on, the door closes, the bus signals and pulls away.
 * Whoever got on gets off at the next stop and waits at the stand again.
 *
 * The auto drops its passenger (who swings out, stands, pays the driver and walks to the footpath) and next time round
 * picks them up again; the car lets its passenger out of the back door and picks her up the lap after.
 *
 * The school bus (not on phones) pulls up on the north road the same way, its door to the footpath: a brother and
 * sister in uniform, school bags on their backs, get up from their double seat, come down the aisle and the steps (she
 * calls goodbye to the driver), and walk home together to the flats behind the shops. Once nobody is near to see, they
 * have gone in; and while the bus is far off round the ring they are in their seat again for the next lap.
 */

type State = "wait" | "toQueue" | "queued" | "boarding" | "aboard" | "alighting" | "toHome";

interface Person {
  npc: Npc;
  name: string;
  ride: Ride | null;
  state: State;
  home: Vector3;
  homeYaw: number;
  seat: Seat | null;
  /** off at the next stop */
  getsOff: boolean;
  /** riding on through (never gets off) */
  through?: boolean;
  /** the crowd's walker, if this is one of the people waiting at the stand */
  walker?: Walker;
  /** mother and son: each other */
  partner?: Person;
  child?: boolean;
  /** where to queue for the door (world) */
  queueAt?: Vector3;
  /** got off at this stop (doesn't get straight back on) */
  offAt?: number;
  /** a mother standing at the kerb until her son is down */
  hold?: boolean;
  /** a child the school bus brings home every lap: their seat, and gone in (hidden) at home */
  school?: { seat: Seat; inside: boolean; t: number };
}

interface Line {
  /** "S.T. bus", "school bus" (both: walking in and out by the door and the aisle); the auto and the car: "" */
  bus: string;
  car: TrafficCar;
  frame: Frame;
  people: Person[];
  crew: Person | null;
  phase: "away" | "open" | "off" | "on" | "close";
  t: number;
  seen: number;
  flight: Flight | null;
  offList: Person[];
  onList: Person[];
}

/** Seconds a single move may take before someone counts as stuck. */
const STUCK = 12;

export class Boarding {
  readonly people: Person[] = [];
  private lines: Line[] = [];
  /** Moves that took too long (for the tests): who, what, how long. */
  readonly stuck: { who: string; what: string; t: number }[] = [];
  /** Finished chains: who, what ("on", "off"), when (s). */
  readonly done: { who: string; what: string; t: number }[] = [];
  private time = 0;

  constructor(private scene: Scene, traffic: { stbus: TrafficCar; pickupAuto: TrafficCar; pickupCar: TrafficCar; schoolbus?: TrafficCar | null }, peds: Pedestrians | null, private low = false) {
    const R = rng(2412);
    let n = 0;
    const make = (spec: PersonSpec, at: Vector3, yaw: number) => {
      const npc = new Npc(scene, spec, at, yaw);
      npc.rank = 1;
      return npc;
    };
    const person = (npc: Npc, home: Vector3, homeYaw: number): Person => ({ npc, name: npc.name, ride: null, state: "wait", home: home.clone(), homeYaw, seat: null, getsOff: false });

    // ---- the S.T. bus
    {
      const car = traffic.stbus;
      const line = this.line(car, "S.T. bus");
      const cab = car.model.cabin!;
      const seats = cab.seats;
      const seatAt = (i: number) => seats[Math.max(0, Math.min(seats.length - 1, i))];
      // the conductor, in khaki, standing by the door
      const cs: PersonSpec = { ...businessman(R, n++), name: "Conductor Bhikhabhai", glb: "shop_halfshirt", extras: [] };
      const crew = person(make(cs, car.model.root.position.clone(), 0), car.model.root.position, 0);
      crew.state = "aboard";
      crew.ride = new Ride(crew.npc, line.frame, cab);
      crew.ride.inside = true;
      crew.ride.at.x = cab.crew!.x;
      crew.ride.at.z = cab.crew!.z;
      crew.ride.at.y = cab.floor;
      crew.ride.yaw = Math.PI / 2;
      crew.ride.queue({ t: "ride" });
      crew.ride.motion = () => ({ speed: car.speed, yawRate: this.yawRate(line) });
      line.crew = crew;
      // passengers riding on through to Ahmedabad: in the back half
      const through = low ? 1 : this.most() ? 3 : 2;
      const back = seats.filter((s) => s.inner === undefined && s.z < 0).slice(0, through);
      for (const s of back) {
        const spec = randomTownsperson(R, 300 + n++);
        spec.glb = ["young_man", "lady_saree1", "biz_bundi", "lady_salwar2"][n % 4];
        if (low && !["young_man", "lady_saree1", "biz_bundi"].includes(spec.glb!)) spec.glb = "young_man";
        const p = person(make(spec, car.model.root.position.clone(), 0), car.model.root.position, 0);
        p.through = true;
        this.seatAboard(line, p, s);
      }
      // a mother bringing her son back from school in Ahmedabad, and a schoolgirl coming home on her own
      if (!low) {
        const pair = seats.findIndex((s, i) => s.inner === i + 1 && s.z > 0 && s.z < 2.5);
        const mSpec: PersonSpec = { ...randomTownsperson(R, 400), name: "Hansaben", female: true, glb: "lady_saree2" };
        const kSpec: PersonSpec = { ...schoolKid(R, 401), name: "Chintu" };
        kSpec.glb = "school_boy";
        kSpec.female = false;
        const home = new Vector3(38.6, 0.1, -55.6);
        const mum = person(make(mSpec, home, Math.PI / 2), home, Math.PI / 2);
        const son = person(make(kSpec, home.add(new Vector3(0, 0, 0.6)), Math.PI / 2), home.add(new Vector3(0, 0, 0.6)), Math.PI / 2);
        son.child = true;
        mum.partner = son;
        son.partner = mum;
        this.seatAboard(line, son, seatAt(pair));
        this.seatAboard(line, mum, seatAt(pair + 1));
        mum.getsOff = son.getsOff = true;
        const gSpec: PersonSpec = { ...schoolKid(R, 402), name: "Mira" };
        gSpec.glb = "school_girl";
        gSpec.female = true;
        const gHome = new Vector3(23.6, 0.1, -55.5);
        const girl = person(make(gSpec, gHome, Math.PI / 2), gHome, Math.PI / 2);
        girl.child = true;
        const gSeat = seats.findIndex((s, i) => s.inner === i + 1 && s.z < -0.5 && !line.people.some((q) => q.seat === s || q.seat === seats[i + 1]));
        this.seatAboard(line, girl, seatAt(gSeat));
        girl.getsOff = true;
      }
      // the people waiting at the stand (the crowd's), who get on now and then
      for (const w of peds?.walkers.filter((x) => x.stand) ?? []) {
        const p = person(w.npc, w.stand!.home, w.stand!.yaw);
        p.walker = w;
        line.people.push(p);
        this.people.push(p);
      }
    }

    // ---- the school bus: a brother and sister on a double seat near the door (one the stand-ins leave free), she on
    // the aisle side (she gets up first), he at the window
    const sb = traffic.schoolbus;
    if (sb?.stop && sb.model.cabin && !low) {
      const line = this.line(sb, "school bus");
      const seats = sb.model.cabin.seats;
      const busy = new Set(sb.sitterSeats ?? []);
      const pairs = seats.filter((s) => s.inner !== undefined && !busy.has(s.i) && !busy.has(s.inner)).sort((a, b) => b.z - a.z);
      const pair = pairs.find((s) => s.z < 3) ?? pairs[0];
      const KR = rng(2417);
      if (pair) {
        const home = SCHOOL_STOP.home;
        const kids: [string, boolean, Seat, Vector3][] = [
          ["Kavya", true, seats[pair.inner!], home.add(new Vector3(-0.35, 0, 0))],
          ["Raju", false, pair, home.add(new Vector3(0.3, 0, 0))],
        ];
        for (const [name, girl, seat, at] of kids) {
          // (their own draws: the auto's and the car's passengers below keep theirs)
          const spec: PersonSpec = { ...schoolKid(KR, girl ? 601 : 602), name, female: girl, glb: girl ? "school_girl" : "school_boy" };
          if (girl) {
            spec.hair = "long";
            spec.extras = ["schoolbag", "plaits", "bindi"];
            spec.height = 1.36;
          } else {
            spec.hair = "short";
            spec.extras = ["schoolbag", "tie"];
            spec.height = 1.24;
          }
          const p = person(make(spec, at, 0), at, 0); // (home: facing the flats' door, north)
          p.child = true;
          p.school = { seat, inside: false, t: 0 };
          this.seatAboard(line, p, seat);
          p.getsOff = true;
        }
      }
    }

    // ---- the auto and the car, each with one passenger who rides a lap, gets off, and is picked up the next time
    for (const [car, glb, name, homeAt] of [
      [traffic.pickupAuto, "biz_tie", "Dinesh-bhai", new Vector3(12.6, 0.1, -55.6)],
      [traffic.pickupCar, "lady_salwar1", "Rekha-ben", new Vector3(55.7, 0.1, 12.6)],
    ] as const) {
      const line = this.line(car, "");
      const spec: PersonSpec = { ...randomTownsperson(R, 500 + n++), name, glb, female: glb.startsWith("lady") };
      if (low && glb === "lady_salwar1") spec.glb = "lady_salwar1";
      const p = person(make(spec, homeAt.clone(), 0), homeAt, 0);
      p.homeYaw = Math.atan2(-homeAt.x, -homeAt.z); // facing the road
      this.seatAboard(line, p, car.model.cabin!.seats[0], true);
      p.getsOff = true;
    }
  }

  private most() {
    return !this.low && buildLevel(this.scene.getEngine() as Engine) === "high";
  }

  private line(car: TrafficCar, bus: string): Line {
    const l: Line = { bus, car, frame: new Frame(car.model), people: [], crew: null, phase: "away", t: 0, seen: car.stop?.arrivals ?? 0, flight: null, offList: [], onList: [] };
    this.lines.push(l);
    return l;
  }

  private seatAboard(line: Line, p: Person, seat: Seat, perch = false) {
    p.ride = new Ride(p.npc, line.frame, line.car.model.cabin!);
    p.ride.placeSeated(seat);
    p.ride.queue({ t: "ride" });
    p.ride.motion = () => ({ speed: line.car.speed, yawRate: this.yawRate(line) });
    p.seat = seat;
    p.state = "aboard";
    void perch;
    if (!line.people.includes(p)) line.people.push(p);
    if (!this.people.includes(p)) this.people.push(p);
  }

  private yawRates = new Map<Line, { y: number; r: number }>();
  private yawRate(line: Line) {
    return this.yawRates.get(line)?.r ?? 0;
  }

  /** People out on foot (for the traffic to stop for): not those inside a vehicle. */
  onFoot(): Vector3[] {
    return this.people.filter((p) => !p.ride?.inside && p.npc.model.root.isEnabled()).map((p) => p.npc.position);
  }

  npcs(): Npc[] {
    return this.people.filter((p) => !p.walker).map((p) => p.npc).concat(this.lines.flatMap((l) => (l.crew ? [l.crew.npc] : [])));
  }

  /** Everyone, the crew included. */
  all(): Person[] {
    return [...this.people, ...this.lines.flatMap((l) => (l.crew ? [l.crew] : []))];
  }

  update(dt: number, focus: Vector3 | null) {
    this.time += dt;
    for (const l of this.lines) {
      const prev = this.yawRates.get(l);
      const y = l.car.model.root.rotation.y;
      this.yawRates.set(l, { y, r: prev && dt > 0 ? angleDiff(prev.y, y) / dt : 0 });
      if (l.bus) this.busStop(l, dt);
      else this.kerbStop(l, dt);
      const far = focus ? dist2D(l.car.model.root.position, focus) > (this.low ? 45 : 70) : false;
      for (const p of [...l.people, ...(l.crew ? [l.crew] : [])]) this.step(p, dt, far, focus);
    }
  }

  /** One person this frame: their ride's moves, or walking on foot (to the queue, home). */
  private step(p: Person, dt: number, vehicleFar: boolean, focus: Vector3 | null) {
    const npc = p.npc;
    if (p.ride) {
      const inside = p.ride.inside || p.state === "aboard";
      const show = !(inside && vehicleFar);
      if (npc.model.root.isEnabled() !== show) npc.model.root.setEnabled(show);
      const r = p.ride;
      r.shown = show;
      r.update(dt); // (its last move may hand them back to their feet: p.ride is null then)
      if (r.busy && r.moveT > STUCK && !this.stuck.some((s) => s.who === p.name && Math.abs(s.t - this.time) < STUCK)) {
        this.stuck.push({ who: p.name, what: r.doing ?? "?", t: this.time });
      }
      return;
    }
    if (p.walker && p.state === "wait") return; // the crowd poses them
    if (p.school && p.state === "wait" && this.schoolHome(p, dt, focus)) return;
    const far = focus ? dist2D(npc.position, focus) > (this.low ? 55 : 80) : false;
    if (npc.model.root.isEnabled() === far) npc.model.root.setEnabled(!far);
    npc.animate = !far;
    if (p.state === "toHome") {
      if (p.child && p.partner?.state === "toHome" && npc.led) {
        // walking by the hand at mother's left
        const m = p.partner.npc;
        npc.led.pos.set(m.position.x - Math.cos(m.yaw) * 0.48, m.position.y, m.position.z + Math.sin(m.yaw) * 0.48);
        npc.led.yaw = m.yaw;
      }
      if (p.hold) {
        // (waiting at the kerb for her son)
      } else if (!npc.led && dist2D(npc.position, p.home) < 0.3 && !npc.target) this.arriveHome(p);
      else if (!npc.led && !npc.target && dist2D(npc.position, p.home) >= 0.3) npc.walkTo(p.home);
      if (npc.led && p.partner && p.partner.state === "wait") {
        // mother is home: let go, stand beside her
        npc.led = null;
        npc.model.holdHand = 0;
        p.partner.npc.model.holdHand = 0;
        npc.handIn = p.partner.npc.handIn = null;
        npc.walkTo(p.home);
      }
    } else if (p.state === "toQueue") {
      if (p.queueAt && dist2D(npc.position, p.queueAt) < 0.3 && !npc.target) {
        p.state = "queued";
        const l = this.lineOf(p)!;
        void npc.turnTo(l.frame.toWorld(l.car.model.cabin!.doorOut.x, 0, l.car.model.cabin!.doorOut.z));
      } else if (p.queueAt && !npc.target) npc.walkTo(p.queueAt);
    }
    npc.update(dt);
  }

  /** A school child at home: standing at the door a little, gone in once nobody near sees, and back in their seat
   *  while the bus is far off round the ring (true: hidden, nothing more to do this frame). */
  private schoolHome(p: Person, dt: number, focus: Vector3 | null): boolean {
    const s = p.school!;
    const l = this.lineOf(p)!;
    s.t += dt;
    if (!s.inside) {
      const seen = focus ? dist2D(p.npc.position, focus) < 22 : false;
      if (s.t < 2.5 || seen) return false;
      s.inside = true;
      p.npc.model.root.setEnabled(false);
      return true;
    }
    const st = l.car.stop!;
    const away = l.phase === "away" && !st.at && st.next - l.car.d > 50 && (!focus || dist2D(l.car.model.root.position, focus) > 60);
    if (away) {
      s.inside = false;
      s.t = 0;
      this.seatAboard(l, p, s.seat);
      p.getsOff = true;
    }
    return true;
  }

  private arriveHome(p: Person) {
    p.state = "wait";
    p.npc.target = null;
    void p.npc.turnTo(p.npc.position.add(new Vector3(Math.sin(p.homeYaw), 0, Math.cos(p.homeYaw))));
    if (p.walker) {
      p.walker.stand!.state = "wait";
      p.walker.stand!.home.copyFrom(p.home);
    }
    this.done.push({ who: p.name, what: "home", t: this.time });
  }

  private lineOf(p: Person) {
    return this.lines.find((l) => l.people.includes(p) || l.crew === p);
  }

  /** Off the vehicle and onto the footpath: back to the crowd (or walking home by the hand). */
  private release(l: Line, p: Person) {
    p.ride = null;
    p.seat = null;
    p.state = "toHome";
    p.getsOff = false;
    p.offAt = l.car.stop!.arrivals;
    p.npc.model.seat = null;
    p.npc.model.lean.fwd = p.npc.model.lean.side = 0;
    p.npc.model.armsIn = 0; // (eased off already, out on the steps)
    p.npc.model.root.setEnabled(true);
    this.done.push({ who: p.name, what: "off", t: this.time });
  }

  // ------------------------------------------------------------------------------------------ the bus stand

  private busStop(l: Line, dt: number) {
    const car = l.car;
    const st = car.stop!;
    const cab = car.model.cabin!;
    const f = l.frame;
    l.t += dt;
    switch (l.phase) {
      case "away": {
        if (!st.at || st.arrivals === l.seen) return;
        l.seen = st.arrivals;
        st.hold = true;
        car.doorOpen = true;
        l.flight = stepsFlight(f, cab);
        if (l.flight) Stairs.add(l.flight);
        // who gets off (front rows first; on a double seat the aisle side first), who gets on (two of those waiting)
        l.offList = l.people.filter((p) => p.state === "aboard" && p.getsOff).sort((a, b) => b.seat!.z - a.seat!.z || Math.abs(a.seat!.x) - Math.abs(b.seat!.x));
        const waiting = l.people.filter((p) => p.state === "wait" && !p.ride && p.offAt !== st.arrivals && !p.child && p.npc.fallenTimer <= 0);
        // a mother and son get on together; others one or two
        const pick: Person[] = [];
        for (const p of waiting.sort(() => Math.random() - 0.5)) {
          if (pick.length >= (this.low ? 1 : 2)) break;
          if (p.partner) {
            if (pick.length === 0) pick.push(p.partner, p); // the son leads up the steps, his mother right behind
          } else pick.push(p);
        }
        l.onList = this.assignSeats(l, pick);
        // the ones getting on line up on the footpath behind the door (clear of the way off)
        l.onList.forEach((p, i) => {
          // (back along the kerb, clear of the way off and of anyone waiting there for someone still aboard)
          const q = f.toWorld(cab.doorOut.x - 0.35, 0, cab.doorOut.z - 1.9 - i * 0.8);
          q.y = 0.1;
          p.queueAt = q;
          p.state = "toQueue";
          if (p.walker) p.walker.stand!.state = "ride";
          p.npc.walkTo(q);
        });
        l.phase = "open";
        l.t = 0;
        return;
      }
      case "open": {
        if (!car.model.doors?.every((d) => d.k >= 1)) return;
        // the conductor steps down first and calls out the destination
        const c = l.crew;
        if (c?.ride) {
          const out: XZ = { x: cab.doorOut.x - 0.1, z: cab.doorOut.z + 0.95 };
          c.ride.queue(
            { t: "walk", to: cab.doorIn! },
            { t: "walk", to: cab.doorOut },
            { t: "walk", to: out },
            { t: "turn", yaw: Math.PI },
            { t: "do", f: () => (c.npc.say("Amdavad! Amdavad! Chalo, jaldi!", 2.6), c.npc.model.setPose("call")) },
            { t: "wait", s: 2.4 },
            { t: "do", f: () => c.npc.model.setPose("none") },
          );
        }
        l.phase = "off";
        l.t = 0;
        return;
      }
      case "off": {
        // one after another: the next stands up once the one before has gone 0.9 m up the aisle past their row
        for (let i = 0; i < l.offList.length; i++) {
          const p = l.offList[i];
          if (p.state !== "aboard") continue;
          const before = l.offList[i - 1];
          const clear = !before || before.state === "toHome" || (before.ride && before.state === "alighting" && before.ride.at.z > p.seat!.aisle.z + 0.9 && before.ride.doing === "walk");
          const crewOut = !l.crew?.ride || l.crew.ride.at.x < cab.doorOut.x + 0.3;
          if (!clear || !crewOut) break;
          p.state = "alighting";
          const seat = p.seat!;
          p.ride!.queue(...walkOut(cab, seat));
          // a little way off the kerb, out of the door's way, then home (a mother waits there for her son)
          // (a mother waits off to the side, out of her son's way down the steps)
          const away = p.partner && !p.child ? { x: cab.doorOut.x - 1.25, z: cab.doorOut.z - 0.6 } : { x: cab.doorOut.x - 0.85, z: cab.doorOut.z - 0.15 };
          p.ride!.queue({ t: "walk", to: away }, { t: "do", f: () => this.offTheBus(l, p) });
          break;
        }
        if (l.offList.every((p) => p.state === "toHome" || p.state === "wait")) {
          l.phase = "on";
          l.t = 0;
        }
        return;
      }
      case "on": {
        for (let i = 0; i < l.onList.length; i++) {
          const p = l.onList[i];
          if (p.state !== "queued") continue;
          const before = l.onList[i - 1];
          const bz = before?.ride ? before.ride.at.z : 0;
          // (a mother lets her son reach his seat first: hers is beside it)
          const clear = !before || before.state === "aboard" || (before !== p.partner && before.state === "boarding" && !!before.ride && before.ride.at.x > cab.doorIn!.x - 0.05 && bz < cab.doorIn!.z - 0.9);
          if (!clear) break;
          p.state = "boarding";
          p.npc.led = null;
          p.npc.model.holdHand = 0;
          p.npc.handIn = null;
          p.partner && (p.partner.npc.handIn = null);
          p.partner && (p.partner.npc.model.holdHand = 0);
          p.ride = new Ride(p.npc, f, cab);
          p.ride.motion = () => ({ speed: car.speed, yawRate: this.yawRate(l) });
          p.ride.queue(...walkIn(cab, p.seat!), { t: "do", f: () => this.seated(l, p) }, { t: "ride" });
          break;
        }
        // waited long enough for anyone dawdling to the queue: those not there by now stay for the next bus
        for (const p of l.onList) {
          if (p.state === "toQueue" && l.t > 25) {
            p.state = "toHome";
            p.seat = null;
            p.npc.walkTo(p.home);
          }
        }
        if (l.onList.every((p) => p.state === "aboard" || p.state === "toHome")) {
          // the conductor gets back on last, the door closes
          const c = l.crew;
          if (c?.ride) {
            c.ride.queue(
              { t: "walk", to: cab.doorOut },
              { t: "walk", to: cab.doorIn! },
              { t: "walk", to: cab.crew! },
              { t: "turn", yaw: Math.PI / 2 },
              { t: "do", f: () => c.npc.say("Chalo, chalo! Aagal vadho!", 2) },
              { t: "ride" },
            );
          }
          l.phase = "close";
          l.t = 0;
        }
        return;
      }
      case "close": {
        const c = l.crew;
        if (c?.ride && !c.ride.riding) return;
        car.doorOpen = false;
        if (car.model.doors?.every((d) => d.k <= 0)) {
          if (l.flight) Stairs.remove(l.flight);
          l.flight = null;
          st.hold = false;
          l.phase = "away";
          this.done.push({ who: l.bus, what: "left", t: this.time });
        }
        return;
      }
    }
  }

  /** Free seats for those getting on: a whole empty double seat's window place (or a half-empty one's aisle place),
   *  a mother's son at the window beside her; the first in line gets the seat furthest back. */
  private assignSeats(l: Line, pick: Person[]): Person[] {
    const seats = l.car.model.cabin!.seats;
    const taken = new Set(l.people.filter((p) => p.seat && p.state !== "alighting").map((p) => p.seat!.i));
    for (const p of l.offList) if (p.seat) taken.add(p.seat.i);
    const out: Person[] = [];
    const used: Seat[] = [];
    for (const p of pick) {
      if (p.partner && pick.includes(p.partner)) {
        if (!p.child) continue;
        // a whole empty double seat for the two of them
        const s = seats.find((x) => x.inner !== undefined && !taken.has(x.i) && !taken.has(x.inner) && x.z > -2.5);
        if (!s) continue;
        taken.add(s.i);
        taken.add(s.inner!);
        out.push(p, p.partner);
        used.push(s, seats[s.inner!]);
        continue;
      }
      // window seats of empty pairs, then aisle seats whose window is taken
      const s = seats.find((x) => x.inner !== undefined && !taken.has(x.i) && !taken.has(x.inner) && x.z > -2.5) ?? seats.find((x) => x.inner === undefined && !taken.has(x.i) && Math.abs(x.x) > 0.01 && x.z > -2.5);
      if (!s) continue;
      taken.add(s.i);
      out.push(p);
      used.push(s);
    }
    // the first up the steps goes furthest back (nobody passes anyone in the aisle); a mother and son keep their order
    const order = out.map((p, i) => ({ p, s: used[i] }));
    const pairs = order.filter((o) => o.p.partner && out.includes(o.p.partner));
    const singles = order.filter((o) => !pairs.includes(o));
    singles.sort((a, b) => a.s.z - b.s.z);
    const all = [...pairs, ...singles];
    // (a pair goes first if its seat is further back than any single's, else after)
    if (pairs.length && singles.length && pairs[0].s.z > singles[0].s.z) all.splice(0, all.length, ...singles, ...pairs);
    for (const o of all) o.p.seat = o.s;
    return all.map((o) => o.p);
  }

  private seated(l: Line, p: Person) {
    p.state = "aboard";
    p.getsOff = true;
    this.done.push({ who: p.name, what: "on", t: this.time });
    void l;
  }

  private offTheBus(l: Line, p: Person) {
    this.release(l, p);
    const npc = p.npc;
    if (p.child && p.partner && p.partner.state === "toHome") {
      // mother is waiting at the kerb: take her hand, walk home together
      const m = p.partner;
      m.hold = false;
      npc.model.holdHand = 1;
      m.npc.model.holdHand = -1;
      npc.handIn = m.npc;
      m.npc.handIn = npc;
      npc.led = { pos: npc.position.clone(), yaw: m.npc.yaw };
      m.npc.walkTo(m.home);
      npc.say("Mummy, bhookh lagi hai!", 2.2);
      return;
    }
    if (p.school && p.npc.model.spec.female) npc.say("Aavjo, driver uncle!", 2);
    if (p.partner && !p.child) {
      // a mother waits for her son to come down
      p.hold = true;
      npc.target = null;
      void npc.turnTo(l.frame.toWorld(l.car.model.cabin!.doorOut.x, 0, l.car.model.cabin!.doorOut.z));
      return;
    }
    npc.walkTo(p.home);
  }

  // ------------------------------------------------------------------------------------------ the auto and the car

  private kerbStop(l: Line, dt: number) {
    const car = l.car;
    const st = car.stop!;
    const cab = car.model.cabin!;
    const p = l.people[0];
    const seat = cab.seats[0];
    const hasDoor = !!car.model.doors?.length;
    const doorOpen = () => (car.model.doors ?? []).every((d) => d.k >= 1);
    l.t += dt;
    switch (l.phase) {
      case "away": {
        if (!st.at || st.arrivals === l.seen) return;
        l.seen = st.arrivals;
        st.hold = true;
        l.t = 0;
        if (p.state === "aboard") {
          // dropping them: (open the door,) swing out, stand, pay the driver (an auto), close the door, off home
          if (hasDoor) car.doorOpen = true;
          p.state = "alighting";
          p.ride!.queue({ t: "until", f: () => !hasDoor || doorOpen() }, ...perchOut(seat));
          if (car.kind === "auto") {
            p.ride!.queue(
              { t: "turn", yaw: Math.PI * 0.15 },
              { t: "do", f: () => (p.npc.say("Kitna hua, bhaiya? ... Ye lo.", 2.4), p.npc.model.setPose("give")) },
              { t: "wait", s: 1.6 },
              { t: "do", f: () => p.npc.model.setPose("none") },
            );
          } else {
            // step clear of the door before it shuts
            p.ride!.queue({ t: "walk", to: { x: seat.perch!.out.x - 0.25, z: seat.perch!.out.z - 0.45 } }, { t: "do", f: () => (p.npc.say("Thank you, bhai!", 1.8), (car.doorOpen = false)) });
          }
          p.ride!.queue({ t: "do", f: () => (this.release(l, p), p.npc.walkTo(p.home)) });
          l.phase = "off";
        } else if (p.state === "wait") {
          // picking them up: they come to the kerb, (the door opens,) sit on the edge, swing the legs in
          p.state = "boarding";
          const out = seat.perch!.out;
          const q = l.frame.toWorld(out.x - 0.25, 0, out.z - 0.35);
          q.y = l.frame.ground(out.x, out.z) + l.frame.base.y;
          p.queueAt = q;
          p.npc.walkTo(q, () => {
            p.ride = new Ride(p.npc, l.frame, cab);
            p.ride.motion = () => ({ speed: car.speed, yawRate: this.yawRate(l) });
            if (hasDoor) car.doorOpen = true;
            p.ride.queue({ t: "until", f: () => !hasDoor || doorOpen() }, ...perchIn(seat), { t: "do", f: () => this.seated(l, p) });
            if (hasDoor) p.ride.queue({ t: "do", f: () => (car.doorOpen = false) });
            if (car.kind === "auto") p.ride.queue({ t: "do", f: () => p.npc.say("Bus stand, bhaiya. Chalo.", 2) });
            p.ride.queue({ t: "ride" });
          });
          l.phase = "on";
        } else {
          st.hold = false;
          l.phase = "away";
        }
        return;
      }
      case "off": {
        if (p.state === "toHome" && (!hasDoor || (!car.doorOpen && car.model.doors!.every((d) => d.k <= 0)))) {
          st.hold = false;
          l.phase = "away";
        }
        return;
      }
      case "on": {
        // they walk over on their own (Npc), then their ride; give up after a while (they stay for the next lap)
        if (p.state === "boarding" && !p.ride) {
          if (l.t > 30) {
            p.state = "toHome";
            p.npc.walkTo(p.home);
            st.hold = false;
            l.phase = "away";
          }
          return;
        }
        if (p.state === "aboard" && (!hasDoor || car.model.doors!.every((d) => d.k <= 0))) {
          st.hold = false;
          l.phase = "away";
        }
        return;
      }
      default:
        st.hold = false;
        l.phase = "away";
    }
  }
}

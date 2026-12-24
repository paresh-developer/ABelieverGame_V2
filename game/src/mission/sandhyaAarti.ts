import { Mesh, MeshBuilder, Vector3 } from "@babylonjs/core";
import { AartiThali } from "../world/AartiThali";
import type { GameCtx } from "../core/types";
import { dist2D, mat } from "../core/helpers";
import { Cow } from "../npc/Cow";
import { Npc } from "../npc/Npc";
import { CAST } from "../npc/PersonModel";
import { POI, TEMPLE, inRect } from "../world/layout";
import { FLOOR } from "../puja/place";
import { tr } from "../i18n/lang";
import { bench } from "../world/District";
import { buyAt, counterSpot } from "../world/shopBuy";
import type { ShopKind } from "../world/bazaar";

/** Footpath bench by the chai stall where Dadi rests after crossing (faces the street, +x); out by the kerb, clear
 *  of the bazaar's walking lanes (bazaar.ts: u 3.4 .. 4.75 from the shop fronts at x -11). */
const DADI_BENCH = new Vector3(-5.75, 0.1, -58.6);

/** Minutes of real play before the evening aarti begins. */
export const AARTI_AT = 12 * 60;

export const STEP = {
  MEET: 0,
  SHOP: 1,
  RETURN: 2,
  AARTI: 3,
  DONE: 4,
} as const;

const PRICES = { flowers: 60, ghee: 120, chai: 10, grass: 10, dakshina: 20 };

/**
 * Mission 1: "Sandhya Aarti Seva".
 * Pandit-ji asks Arjun to bring marigolds and ghee from the bazaar before the evening aarti.
 * The real test is everything that happens on the way.
 */
export class SandhyaAarti {
  step: number = STEP.MEET;
  priest!: Npc;
  sadhu!: Npc;
  dadi!: Npc;
  walletMan!: Npc;
  chaiwala!: Npc;
  flowerSeller!: Npc;
  dairyman!: Npc;
  cow!: Cow;
  private wallet: Mesh | null = null;
  private aartiT = 0;
  private thali: AartiThali | null = null;
  private shot = -1;
  private dadiState: "waiting" | "crossing" | "done" = "waiting";
  private walletState: "idle" | "walking" | "dropped" | "done" = "idle";
  private chaiState: "idle" | "drinking" | "unpaid" | "done" = "idle";
  private shoesWarned = 0;
  private pranamBusy = false;
  private nagT = 0;

  constructor(private g: GameCtx) {}

  /** People only exist once; call once at boot. */
  spawn() {
    const s = this.g.scene;
    this.priest = new Npc(s, CAST.priest, POI.priest.clone(), Math.PI);
    this.sadhu = new Npc(s, CAST.sadhu, POI.sadhu.clone(), 2.2);
    this.sadhu.model.setPose("sit");
    this.sadhu.model.sitIdle = "sadhu";
    this.sadhu.model.mood = { smile: 0.25, lidL: 0.35, lidR: 0.35 }; // serene, eyes half lowered
    this.dadi = new Npc(s, CAST.dadi, POI.dadiStart.clone(), Math.PI);
    this.dadi.walkSpeed = 0.75;
    bench(s, DADI_BENCH.x, DADI_BENCH.z, -Math.PI / 2);
    this.walletMan = new Npc(s, CAST.walletMan, POI.walletManStart.clone(), Math.PI);
    this.walletMan.walkSpeed = 1.25;
    this.chaiwala = new Npc(s, CAST.chaiwala, POI.chai.clone(), Math.PI / 2);
    this.flowerSeller = new Npc(s, CAST.flowerSeller, POI.flowers.clone(), Math.PI / 2);
    this.dairyman = new Npc(s, CAST.dairyman, POI.dairy.clone(), -Math.PI / 2);
    this.cow = new Cow(s, POI.cow, 0.4);
    this.registerInteractions();
  }

  npcs(): Npc[] {
    return [this.priest, this.sadhu, this.dadi, this.walletMan, this.chaiwala, this.flowerSeller, this.dairyman];
  }

  /** Restore from save (step + flags) or start fresh. */
  begin(step: number) {
    this.step = step;
    if (this.holding) this.letGo();
    if (this.g.flags.dadiDone) {
      this.dadiState = "done";
      this.sitDadi();
    }
    if (this.g.flags.walletDone) this.walletState = "done";
    if (this.g.flags.chaiDone) this.chaiState = "done";
    this.refreshObjective();
  }

  private say(lines: [string, string][], choices: { label: string; hint?: string }[] = []) {
    this.g.player.enabled = false;
    return this.g.hud.dialogue(
      lines.map(([speaker, text]) => ({ speaker, text })),
      choices,
    ).then((c) => {
      this.g.player.enabled = true;
      return c;
    });
  }

  /**
   * Full sashtang dandavat pranam towards a person or place; a priest blesses while Arjun lies prostrate. He first
   * looks for level, empty ground the length of his body (walking a step or two back or aside if that's where it
   * is), so he never lies against anyone or pushes them. With no room he folds his hands in a standing pranam and
   * promises the dandavat for when he can (the user: "if that much space is not there… normal pranam only").
   */
  private async pranam(target: Vector3, blesser?: Npc, to = "") {
    if (this.pranamBusy) return false;
    this.pranamBusy = true;
    const g = this.g;
    const others = g.bodiesAround().filter((p) => Vector3.DistanceSquared(p, g.player.feet()) > 0.04);
    const spot = g.player.prostrateSpot(target, others);
    if (spot && Vector3.DistanceSquared(spot, g.player.feet()) > 0.01) await g.player.walkPath([spot]);
    if (blesser) {
      blesser.face(g.focus());
      setTimeout(() => blesser.model.setPose("bless"), spot ? 1500 : 900);
    }
    if (spot) {
      await g.player.pranamTo(target);
    } else {
      const bow = g.player.standingPranamTo(target, 3.2);
      await this.say([["Arjun", `${to ? to + ", " : ""}there isn't room here to lie down. I will do dandavat pranam at your feet when I get the chance.`]]);
      await bow;
    }
    if (blesser) blesser.model.setPose("none");
    this.pranamBusy = false;
    return true;
  }

  private spend(amount: number) {
    if (this.g.money < amount) {
      this.g.hud.toast(`Not enough money (need ₹${amount})`, false);
      return false;
    }
    this.g.money -= amount;
    return true;
  }

  refreshObjective() {
    const f = this.g.flags;
    const hud = this.g.hud;
    switch (this.step) {
      case STEP.MEET:
        hud.setObjective("Meet Pandit-ji at the Ratneshwar Mahadev Mandir");
        this.g.setMarkers([POI.priest]);
        break;
      case STEP.SHOP: {
        const parts: string[] = [];
        const marks: Vector3[] = [];
        if (!f.flowers) {
          parts.push("marigold garlands (Phool Bhandar)");
          marks.push(counterSpot("flowers"));
        }
        if (!f.ghee) {
          parts.push("ghee (Gokul Dairy)");
          marks.push(counterSpot("dairy"));
        }
        hud.setObjective(`Buy ${parts.join(" and ")} in Ratnapur Bazaar`);
        this.g.setMarkers(marks);
        break;
      }
      case STEP.RETURN:
        hud.setObjective("Return to Pandit-ji with the flowers and ghee");
        this.g.setMarkers([POI.priest]);
        break;
      case STEP.AARTI:
        hud.setObjective("Sandhya Aarti", "");
        this.g.setMarkers([]);
        break;
      case STEP.DONE:
        hud.setObjective("Mission complete. Ratnapur is yours to explore (Tab: karma ledger)");
        this.g.setMarkers([]);
        break;
      default:
        hud.setObjective("");
        this.g.setMarkers([]);
    }
  }

  // ------------------------------------------------------------------ interactions

  private registerInteractions() {
    const I = this.g.interactions;
    const g = this.g;
    // flags are read live: a new game replaces the flags object
    const F = () => this.g.flags;

    // Pandit-ji
    I.add({
      id: "priest",
      pos: () => this.priest.position,
      radius: 2.6,
      label: () => {
        if (this.step === STEP.MEET) return "[E] Talk to Pandit-ji";
        if (this.step === STEP.RETURN) return "[E] Offer the flowers and ghee";
        if (this.step === STEP.SHOP) return "[E] Pranam Pandit-ji";
        return null;
      },
      act: () => this.talkPriest(),
    });

    // Sadhu Baba
    I.add({
      id: "sadhu",
      pos: () => this.sadhu.position,
      radius: 2.6,
      label: () => (F().sadhuMet ? "[E] Pranam Sadhu Baba" : "[E] Sit with Sadhu Baba"),
      act: () => this.talkSadhu(),
    });

    // darshan of Mahadev at the sanctum door
    I.add({
      id: "darshan",
      pos: () => new Vector3(0, TEMPLE.platform.h, 12.7),
      radius: 1.8,
      maxDy: 0.8,
      label: () => (this.pranamBusy || this.step === STEP.AARTI ? null : "[E] Darshan: full pranam to Mahadev"),
      act: async () => {
        if (!(await this.pranam(new Vector3(0, TEMPLE.platform.h, 20), undefined, "Mahadev"))) return;
        g.deed("darshan_shiva");
        g.hud.toast(tr("Om Namah Shivaya"), true);
        this.ringBell();
      },
    });

    // shoe stand
    I.add({
      id: "shoes",
      pos: () => POI.shoeStand,
      radius: 2.4,
      label: () => (F().shoesOff ? "[E] Wear your shoes" : "[E] Remove your shoes"),
      act: async () => {
        if (g.player.model.busy) return;
        const off = !F().shoesOff;
        // face the stand, bend down and take them off (or slip them back on) one foot at a time
        const ss = POI.shoeStand;
        g.player.yaw = Math.atan2(ss.x - g.player.position.x, ss.z - g.player.position.z);
        if (g.player.model.hasShoes) {
          if (!off) this.standShoes(false);
          await g.player.model.changeShoes(off);
        }
        F().shoesOff = off;
        this.standShoes(off);
        if (off) {
          g.deed("shoes_off");
          g.hud.toast("You leave your shoes at the stand", true);
        } else g.hud.toast("You put your shoes back on", true);
      },
    });

    // bell
    I.add({
      id: "bell",
      pos: () => new Vector3(POI.bell.x, TEMPLE.platform.h, POI.bell.z),
      radius: 2.2,
      maxDy: 0.8,
      label: () => "[E] Ring the bell",
      act: () => {
        this.ringBell();
        g.deed("bell_ring");
      },
    });

    // Dadi
    I.add({
      id: "dadi",
      pos: () => this.dadi.position,
      radius: 2.6,
      label: () => (this.dadiAsks() ? "[E] Help Dadi cross the road" : null),
      act: async () => {
        // Dadi turns to look at Arjun before she speaks
        g.player.enabled = false;
        await Promise.race([this.dadi.turnTo(g.focus()), new Promise((r) => setTimeout(r, 1500))]);
        await this.say([
          ["Dadi", "Arre beta, these cars don't stop for anyone nowadays… will you walk me to the bazaar side?"],
          ["Arjun", "Of course, Dadi. Hold my arm. Slowly, slowly."],
        ]);
        this.dadiState = "crossing";
        this.dadi.say("Dhire, beta…", 2);
      },
    });

    // chai at Bhagwati Tea Stall: Ramesh pours it (the bazaar's keeper); pay, or walk off with it
    I.add({
      id: "chai",
      pos: () => (g.shops ? counterSpot("chai") : this.chaiwala.position),
      radius: g.shops ? 1.6 : 3,
      label: () => {
        if (g.shops) return this.chaiState === "idle" && g.shops.brain.canEngage("chai") && !g.hud.dialogueActive ? `[E] Have a cutting chai (₹${PRICES.chai})` : null;
        if (this.chaiState === "idle") return `[E] Have a cutting chai (₹${PRICES.chai})`;
        if (this.chaiState === "unpaid") return `[E] Pay Ramesh ₹${PRICES.chai}`;
        return null;
      },
      act: async () => {
        if (g.shops) {
          const r = await buyAt(g, g.shops, "chai", { want: "chai", line: "Aavo Arjun-bhai! Garam garam cutting?" });
          if (r) {
            this.chaiState = "done";
            F().chaiDone = true;
            g.hud.toast(r.paid === "none" ? "Ahh… kadak chai. (You walked off without paying)" : "Ahh… kadak chai.", r.paid !== "none");
          }
          return;
        }
        if (this.chaiState === "idle") {
          this.chaiState = "drinking";
          this.chaiwala.model.setPose("give");
          this.chaiwala.say("Garam garam chai!", 2);
          g.player.model.setPose("give");
          g.player.enabled = false;
          setTimeout(() => {
            g.player.model.setPose("none");
            this.chaiwala.model.setPose("none");
            g.player.enabled = true;
            this.chaiState = "unpaid";
            g.hud.toast("Ahh… kadak chai. (You haven't paid yet)", true);
          }, 2200);
        } else if (this.chaiState === "unpaid") {
          if (!this.spend(PRICES.chai)) return;
          this.chaiState = "done";
          F().chaiDone = true;
          g.deed("chai_pay");
          this.chaiwala.say("Aavjo! Come again.", 2);
        }
      },
    });

    // cow
    I.add({
      id: "cow",
      pos: () => this.cow.position,
      radius: 3,
      label: () => (F().cowDone ? null : "[E] Approach the cow"),
      act: async () => {
        const c = await this.say([["Arjun", "A cow is standing in the middle of the road, looking hungry."]], [
          { label: `Buy green grass and feed her`, hint: `₹${PRICES.grass}` },
          { label: "Shoo her off the road" },
        ]);
        if (c === 0) {
          if (!this.spend(PRICES.grass)) return;
          F().cowDone = true;
          this.cow.feed();
          g.deed("cow_feed");
        } else if (c === 1) {
          F().cowDone = true;
          this.cow.shoo();
          g.deed("cow_shoo");
        }
      },
    });

    // flower shop
    I.add({
      id: "flowers",
      pos: () => (g.shops ? counterSpot("flowers") : this.flowerSeller.position),
      radius: g.shops ? 1.7 : 3.2,
      priority: true,
      label: () => (this.step === STEP.SHOP && !F().flowers && this.shopOpen("flowers") ? `[E] Buy marigold garlands (₹${PRICES.flowers})` : null),
      act: async () => {
        if (g.shops) {
          const r = await buyAt(g, g.shops, "flowers", { want: "haar", line: "Taaza galgota, beta! Mandir mate? Saras vala aapu chhu." });
          if (!r) return;
          F().flowers = true;
          g.hud.toast("Got marigold garlands", true);
          this.afterPurchase();
          return;
        }
        await this.say([
          ["Kamla-ben", "Fresh galgota, beta! For the mandir? I'll give you the best ones."],
        ]);
        if (!this.spend(PRICES.flowers)) return;
        F().flowers = true;
        g.hud.toast("Got marigold garlands", true);
        this.afterPurchase();
      },
    });

    // dairy
    I.add({
      id: "ghee",
      pos: () => (g.shops ? counterSpot("dairy") : this.dairyman.position),
      radius: g.shops ? 1.7 : 3.2,
      priority: true,
      label: () => (this.step === STEP.SHOP && !F().ghee && this.shopOpen("dairy") ? `[E] Buy pure ghee (₹${PRICES.ghee})` : null),
      act: async () => {
        if (g.shops) {
          const r = await buyAt(g, g.shops, "dairy", { want: "ghee", line: "Desi gir gai nu ghee, diva mate. Jai Shri Krishna!" });
          if (!r) return;
          F().ghee = true;
          g.hud.toast("Got a jar of ghee", true);
          this.afterPurchase();
          return;
        }
        await this.say([["Gopal-bhai", "Desi gir-cow ghee, for the diyas. Jai Shri Krishna!"]]);
        if (!this.spend(PRICES.ghee)) return;
        F().ghee = true;
        g.hud.toast("Got a jar of ghee", true);
        this.afterPurchase();
      },
    });

    // dropped wallet
    I.add({
      id: "wallet",
      pos: () => this.wallet?.position ?? new Vector3(9999, 0, 9999),
      radius: 2,
      label: () => (this.walletState === "dropped" ? "[E] Pick up the wallet" : null),
      act: async () => {
        this.wallet?.dispose();
        this.wallet = null;
        const c = await this.say(
          [["Arjun", "A fat leather wallet… ₹500 inside and an Aadhaar card: 'Hasmukh Mehta'. He's still walking down the street."]],
          [{ label: "Run after him and return it" }, { label: "Keep the money, toss the wallet", hint: "+₹500" }],
        );
        this.walletState = "done";
        F().walletDone = true;
        if (c === 0) {
          this.walletMan.target = null;
          this.walletMan.face(g.focus());
          this.walletMan.model.setPose("pranam");
          await this.say([
            ["Mehta-bhai", "My wallet! Bhagwan tamaru bhalu kare, beta. There are still honest people in Ratnapur."],
          ]);
          this.walletMan.model.setPose("none");
          g.deed("wallet_return");
        } else {
          g.money += 500;
          g.deed("wallet_keep");
        }
        this.walletMan.walkTo(POI.walletManEnd);
      },
    });
  }

  /** The bazaar's shop is open to Arjun now (without the bazaar, always). */
  private shopOpen(id: ShopKind) {
    const sh = this.g.shops;
    return !sh || sh.brain.canEngage(id) || sh.brain.shop(id)?.arjun === true;
  }

  /** The bazaar's keepers the mission has right now (at the aarti, or walking back to their shops). */
  private keepersOut = new Set<Npc>();
  keeperBusy(id: ShopKind) {
    const n = id === "chai" ? this.chaiwala : id === "flowers" ? this.flowerSeller : id === "dairy" ? this.dairyman : null;
    return !!n && this.keepersOut.has(n);
  }

  private afterPurchase() {
    if (this.g.flags.flowers && this.g.flags.ghee) {
      this.step = STEP.RETURN;
      this.g.hud.showBanner("Return to the mandir", 2.5);
    }
    this.refreshObjective();
    this.g.save();
  }

  private ringBell() {
    const bell = this.g.district.bell;
    // heard from the bell itself, across the courtyard and beyond (40 m)
    this.g.audio.at(bell.getAbsolutePosition().clone(), 40).bell(0.6);
    let t = 0;
    const obs = this.g.scene.onBeforeRenderObservable.add(() => {
      t += this.g.scene.getEngine().getDeltaTime() / 1000;
      bell.rotation.x = Math.sin(t * 14) * 0.5 * Math.max(0, 1 - t / 1.5);
      if (t > 1.5) {
        bell.rotation.x = 0;
        this.g.scene.onBeforeRenderObservable.remove(obs);
      }
    });
  }

  private blessIfWorthy(by: Npc) {
    const g = this.g;
    if (g.karma.blessed && !g.player.pranaUnlocked) {
      g.player.pranaUnlocked = true;
      g.flags.blessed = true;
      by.model.setPose("bless");
      setTimeout(() => by.model.setPose(by === this.sadhu ? "sit" : "none"), 2500);
      g.audio.chime(true);
      g.hud.showBanner("✦ Aashirvad received ✦", 3);
      // bliss: heart eyes (the user's expression sheet), and a warm smile from the one who blessed him
      g.player.model.express("love", 3);
      by.model.express("happy", 3);
      g.hud.toast("Prana unlocked: hold Q to sprint", true);
      return true;
    }
    return false;
  }

  private async talkPriest() {
    const g = this.g;
    this.priest.face(g.focus());
    if (this.step === STEP.MEET) {
      if (!(await this.pranam(this.priest.position, this.priest, "Pandit-ji"))) return;
      g.deed("pranam_priest");
      await this.say([
        ["Pandit-ji", "Aayushman bhava, Arjun beta. You came at the right time."],
        ["Pandit-ji", "Tonight's Sandhya Aarti needs fresh marigolds and ghee for the diyas, and my knees won't take me to the bazaar today."],
        ["Pandit-ji", "Take this ₹150. Buy the garlands from Kamla-ben and ghee from Gopal-bhai, and be back before the sun sets."],
        ["Pandit-ji", "And beta… the bazaar is full of small tests. Mahadev is watching how you walk, not only where you walk."],
      ]);
      g.money += 150;
      g.hud.toast("Pandit-ji gave you ₹150 for the seva", true);
      this.step = STEP.SHOP;
      g.hud.showBanner("Sandhya Aarti Seva", 3);
      this.refreshObjective();
      g.save();
      return;
    }
    if (this.step === STEP.SHOP) {
      if (!(await this.pranam(this.priest.position, this.priest, "Pandit-ji"))) return;
      g.deed("pranam_priest");
      if (!this.blessIfWorthy(this.priest)) this.priest.say(g.karma.low ? "Hmm… your mind seems restless, beta." : "Jao beta, the sun won't wait.", 2.5);
      return;
    }
    if (this.step === STEP.RETURN) {
      g.player.model.setPose("give");
      await this.say([
        ["Pandit-ji", "Galgota and ghee… exactly right. Come, stand beside me. The aarti is about to begin."],
      ]);
      g.player.model.setPose("none");
      if (g.time < AARTI_AT) g.deed("seva_complete");
      this.startAarti();
    }
  }

  private async talkSadhu() {
    const g = this.g;
    const f = g.flags;
    if (!f.sadhuMet) {
      const c = await this.say(
        [
          ["Sadhu Baba", "Alakh Niranjan… The whole city runs, beta. Few stop to sit under this peepal."],
          ["Sadhu Baba", "This old body has not eaten since morning."],
        ],
        [
          { label: "Offer food and dakshina", hint: `₹${PRICES.dakshina}` },
          { label: "Tell him to go beg somewhere else" },
        ],
      );
      if (c === 0) {
        if (!this.spend(PRICES.dakshina)) return;
        f.sadhuMet = true;
        g.deed("sadhu_offer");
        await this.say([["Sadhu Baba", "Bholenath sees the hand that gives without being seen. Om Namah Shivaya."]]);
        this.blessIfWorthy(this.sadhu);
      } else if (c === 1) {
        f.sadhuMet = true;
        g.deed("sadhu_shoo");
        this.sadhu.say("…Shiva forgives. Do you?", 3);
      }
      return;
    }
    if (!(await this.pranam(this.sadhu.position, undefined, "Baba"))) return;
    g.deed("pranam_sadhu");
    if (!this.blessIfWorthy(this.sadhu)) this.sadhu.say(g.karma.blessed ? "Har Har Mahadev." : "Sit with your deeds, beta. They speak.", 2.5);
  }

  // ------------------------------------------------------------------ aarti + ending

  private startAarti() {
    const g = this.g;
    // where everyone is, so they can go back afterwards
    this.homes = [this.priest, this.chaiwala, this.flowerSeller, this.dairyman, this.walletMan, this.dadi].map((n) => ({ n, at: n.position.clone(), yaw: n.yaw }));
    this.step = STEP.AARTI;
    this.refreshObjective();
    g.player.enabled = false;
    if (g.driving()) g.flags.forceExit = true;
    // Pandit-ji performs the aarti inside the garbhagriha, before Mahadev (murti at z 21.3);
    // Arjun and the townsfolk stand at the threshold rail (z 14) with folded hands
    g.player.teleport(new Vector3(-0.55, TEMPLE.platform.h + 0.05, 12.9), 0);
    // a little to the left of centre, so the flame in his right hand is seen from the door
    this.priest.place(new Vector3(-0.45, FLOOR, 18.7), 0); // on the sanctum floor, steps below the door
    this.priest.model.setPose("aarti");
    g.player.model.setPose("pranam");
    // townsfolk gather
    const gather = [this.chaiwala, this.flowerSeller, this.dairyman, this.walletMan, this.dadi];
    for (const n of [this.chaiwala, this.flowerSeller, this.dairyman]) this.keepersOut.add(n);
    // they leave the middle clear: the darshan camera looks in over their heads
    const spots: [number, number][] = [[-2.0, 12.6], [2.0, 12.75], [2.9, 12.1], [-1.6, 11.6], [-2.7, 11.3]];
    gather.forEach((n, i) => {
      n.target = null;
      n.place(new Vector3(spots[i][0], TEMPLE.platform.h, spots[i][1]), 0);
      n.model.setPose("pranam");
    });
    this.shot = -1;
    this.thali?.dispose();
    this.thali = new AartiThali(g.scene, this.priest.model.palmL);
    g.hud.letterbox(true);
    g.quality.setCinematic(true, 2600);
    // the aarti sounds from where Pandit-ji does it: as loud as ever beside him, fading as Arjun walks off
    const pr = this.priest;
    g.audio.startAarti(() => pr.position);
    g.hud.showBanner("ॐ  Sandhya Aarti  ॐ", 4);
    this.aartiT = 0;
    this.aartiAsked = false;
  }

  private aartiAsked = false;
  private clapLeft = 0;
  private clapT = 0;
  /** Timers on game time: they pause with the game and keep step with the frame clock. */
  private waits: { t: number; done: () => void }[] = [];
  private wait(s: number) {
    return new Promise<void>((done) => this.waits.push({ t: s, done }));
  }
  private tickWaits(dt: number) {
    if (!this.waits.length) return;
    for (const w of this.waits) w.t -= dt;
    const due = this.waits.filter((w) => w.t <= 0);
    this.waits = this.waits.filter((w) => w.t > 0);
    for (const w of due) w.done();
  }

  /** Arjun's part in the aarti, chosen again after each act until he takes the blessing or leaves. */
  private async aartiChoices() {
    const g = this.g;
    const done = new Set<string>();
    const gather = [this.chaiwala, this.flowerSeller, this.dairyman, this.walletMan, this.dadi];
    for (const n of [this.chaiwala, this.flowerSeller, this.dairyman]) this.keepersOut.add(n);
    for (;;) {
      const opts: { id: string; label: string }[] = [];
      if (!done.has("clap")) opts.push({ id: "clap", label: "Clap along with the aarti" });
      if (!done.has("bell")) opts.push({ id: "bell", label: "Ring the mandir bell" });
      if (!done.has("parikrama")) opts.push({ id: "parikrama", label: "Do parikrama of the mandir" });
      if (done.size) opts.push({ id: "receive", label: "Take the aarti's blessing" });
      opts.push({ id: "leave", label: "Leave the aarti" });
      const pick = await g.hud.dialogue(
        [{ speaker: "", text: done.size ? "The aarti goes on. Bells, conch and the bhajan fill the mandir." : "Pandit-ji circles the flame before Mahadev. Everyone sings “Om Jai Shiv Omkara”." }],
        opts.slice(0, 4).map((o) => ({ label: o.label })),
      );
      const id = opts[pick]?.id ?? "receive";
      if (id === "clap") {
        done.add("clap");
        g.player.model.setPose("clap");
        gather.forEach((n) => n.model.setPose("clap"));
        this.clapLeft = 6;
        this.clapT = 0;
        await this.wait(6);
        g.player.model.setPose("pranam");
        gather.forEach((n) => n.model.setPose("pranam"));
        g.deed("aarti_clap");
      } else if (id === "bell") {
        done.add("bell");
        for (let k = 0; k < 3; k++) {
          this.ringBell();
          await this.wait(1.1);
        }
        g.deed("aarti_bell");
      } else if (id === "parikrama") {
        done.add("parikrama");
        await this.parikrama();
        g.deed("parikrama");
      } else if (id === "receive") {
        await g.hud.dialogue([
          { speaker: "Pandit-ji", text: "Lo beta, aarti lo." },
          { speaker: "", text: "You pass your palms over the flame and touch them to your eyes and head." },
        ]);
        g.deed("aarti_receive");
        this.endAarti();
        return;
      } else {
        g.deed("aarti_leave");
        this.priest.say("Arre beta, the aarti isn't over…", 3);
        await this.wait(1.5);
        this.endAarti();
        return;
      }
    }
  }

  /**
   * Shiva's ardha-parikrama: from the door, round the garbhagriha with Mahadev on the right (along the platform
   * outside the sanctum walls, x ±4.2, z 14..23) as far as the pranala, the outlet of his abhishek water on the north
   * side; a pranam there, and back the same way, never stepping over the water. Then back to the rail.
   */
  private async parikrama() {
    const g = this.g;
    const h = TEMPLE.platform.h;
    const home = new Vector3(-0.55, h + 0.05, 12.9);
    const P = (pts: number[][]) => pts.map(([x, z]) => new Vector3(x, h, z));
    // the pranala's z (the linga's), stopping short of it on the far side
    const pz = TEMPLE.garbha.z1 - TEMPLE.garbha.wall - 1.1 - 1.55;
    const there = P([[-3.5, 13.45], [-5.5, 13.6], [-5.6, 14.6], [-5.6, 24.2], [5.6, 24.2], [5.6, pz + 1.0]]);
    const back = P([[5.6, 24.2], [-5.6, 24.2], [-5.6, 14.6], [-5.5, 13.6], [-3.5, 13.45], [-0.55, 12.9]]);
    g.player.model.setPose("none");
    g.cam.override = null;
    g.cam.yaw = Math.PI / 2;
    await g.player.walkPath(there);
    // at the somasutra: face the wall (Mahadev), a pranam, and turn back
    g.player.yaw = -Math.PI / 2;
    g.player.model.setPose("pranam");
    await this.wait(2.2);
    g.player.model.setPose("none");
    await this.wait(0.3);
    g.cam.yaw = -Math.PI / 2;
    await g.player.walkPath(back);
    g.player.teleport(home, 0);
    g.player.model.setPose("pranam");
    this.shot = -1; // cut back to the aarti
  }

  /**
   * The aarti is over and so is the mission: nobody is held there. Arjun is free to walk on
   * (Ratnapur is open to explore, the ledger is on Tab), Pandit-ji goes back to his place at the
   * door and the townsfolk walk out of the mandir and home.
   */
  private endAarti() {
    const g = this.g;
    this.step = STEP.DONE;
    this.clapLeft = 0;
    g.audio.stopAarti();
    g.cam.override = null;
    this.thali?.dispose();
    this.thali = null;
    g.hud.letterbox(false);
    g.quality.setCinematic(false);
    g.player.model.setPose("none");
    g.player.enabled = true;
    this.refreshObjective();
    g.finish();
    this.goHome();
  }

  /** Where the priest and the gathered townsfolk were before the aarti. */
  private homes: { n: Npc; at: Vector3; yaw: number }[] = [];

  private goHome() {
    const h = TEMPLE.platform.h;
    this.homes.forEach(({ n, at, yaw }, i) => {
      n.model.setPose("none");
      const back = () => {
        n.yaw = yaw;
        if (n === this.dadi && this.g.flags.dadiDone) this.sitDadi();
      };
      // one by one, not in a column
      void this.wait(0.6 + i * 0.9).then(() => {
        if (n === this.priest) {
          // out of the garbhagriha and back to his place by the door
          this.walkChain(n, [new Vector3(-0.45, FLOOR, 15.4), new Vector3(-0.45, h + 0.05, 14.2), at], back);
          return;
        }
        // across the mandapa, down the front steps, out through the gate and home
        const x = n.position.x * 0.6;
        const shop: ShopKind | null = n === this.chaiwala ? "chai" : n === this.flowerSeller ? "flowers" : n === this.dairyman ? "dairy" : null;
        const sh = this.g.shops;
        if (shop && sh) {
          // the bazaar's keepers: into the market street and along its lane to their own front, where the bazaar takes
          // them back (in at the flap and on with the evening)
          const f = sh.brain.frontOf(shop);
          const side = Math.sign(f.x);
          this.walkChain(n, [new Vector3(x, h, 4.6), new Vector3(x, 0.05, 0.6), new Vector3(x * 0.5, 0.05, -14.5), new Vector3(side * 3, 0.05, -50), new Vector3(side * 6.55, 0.05, -56), new Vector3(f.x, 0.05, f.z)], () => {
            this.keepersOut.delete(n);
          });
          return;
        }
        this.walkChain(n, [new Vector3(x, h, 4.6), new Vector3(x, 0.05, 0.6), new Vector3(x * 0.5, 0.05, -14.5), at], back);
      });
    });
    this.homes = [];
  }

  private walkChain(n: Npc, pts: Vector3[], done?: () => void) {
    const [p, ...rest] = pts;
    if (!p) return done?.();
    n.walkTo(p, () => this.walkChain(n, rest, done));
  }

  /** Three slow shots, cut between: Pandit-ji's face in the flame light, the flame before Mahadev, darshan from the door. */
  private aartiCamera() {
    const g = this.g;
    const h = TEMPLE.platform.h;
    const shots: { from: number[]; to: number[]; look: number[]; until: number }[] = [
      { from: [2.0, 1.45, 20.3], to: [1.75, 1.5, 19.9], look: [-0.4, 1.3, 18.6], until: 5.5 },
      { from: [0.6, 1.85, 16.6], to: [0.4, 1.75, 17.1], look: [-0.1, 1.25, 21.2], until: 10.8 },
      // darshan: from behind the devotees at the door, looking in at the aarti before Mahadev
      { from: [1.3, 2.35, 9.2], to: [0.9, 2.2, 10.0], look: [0.05, 1.25, 18.9], until: 99 },
    ];
    let i = shots.findIndex((s) => this.aartiT < s.until);
    if (i < 0) i = shots.length - 1;
    const s = shots[i];
    const start = i === 0 ? 0 : shots[i - 1].until;
    const k = Math.min(1, (this.aartiT - start) / Math.min(6, s.until - start));
    const v = (a: number[]) => new Vector3(a[0], h + a[1], a[2]);
    const pos = Vector3.Lerp(v(s.from), v(s.to), k);
    g.cam.override = { pos, target: v(s.look) };
    if (i !== this.shot) {
      this.shot = i;
      g.cam.camera.position.copyFrom(pos); // a clean cut, not a glide through the sanctum wall
    }
  }

  // ------------------------------------------------------------------ per-frame

  private shoePair: Mesh | null = null;
  /** Arjun's sneakers waiting on the stand's lower shelf while he is barefoot. */
  private standShoes(show: boolean) {
    if (!this.shoePair) {
      const g = this.g;
      const parts: Mesh[] = [];
      for (const dx of [-0.065, 0.065]) {
        const up = MeshBuilder.CreateBox("sneaker", { width: 0.1, height: 0.08, depth: 0.27 }, g.scene);
        up.position.set(POI.shoeStand.x + 0.47 + dx, 0.5, POI.shoeStand.z);
        up.material = mat(g.scene, "#2b2622");
        const sole = MeshBuilder.CreateBox("sneakerSole", { width: 0.105, height: 0.025, depth: 0.28 }, g.scene);
        sole.position.set(POI.shoeStand.x + 0.47 + dx, 0.462, POI.shoeStand.z);
        sole.material = mat(g.scene, "#e8e4dc");
        parts.push(up, sole);
      }
      this.shoePair = Mesh.MergeMeshes(parts, true, true, undefined, false, true);
    }
    this.shoePair?.setEnabled(show);
  }

  update(dt: number) {
    const g = this.g;
    const f = g.flags;
    const me = g.focus();
    const driving = g.driving();

    this.cow.update(dt);
    for (const n of this.npcs()) n.update(dt);

    this.tickWaits(dt);
    // aarti cinematic
    if (this.step === STEP.AARTI) {
      this.aartiT += dt;
      // the thali sits in Pandit-ji's right hand (the pose moves the hand, the plate follows it)
      this.thali?.follow(this.priest.model.palmR, this.priest.yaw, dt, this.priest.model.skin?.grip(0), this.priest.model.skin?.pinch(1), this.priest.model.skin?.handPoints(1));
      if (!g.player.walkingPath) this.aartiCamera();
      // once the darshan shot is up, Arjun takes part: clap, ring the bell, parikrama, or leave
      if (this.aartiT > 10.8 && !this.aartiAsked) {
        this.aartiAsked = true;
        void this.aartiChoices();
      }
      if (this.clapLeft > 0) {
        this.clapLeft -= dt;
        this.clapT -= dt;
        if (this.clapT <= 0) {
          this.clapT = 1 / 2.1;
          g.audio.clap(0.22);
          // the others' taali, a little ragged
          // (from where the devotees stand, round Pandit-ji)
          for (let k = 0; k < 3; k++) setTimeout(() => g.audio.at(this.priest.position.clone(), 20).clap(0.08 + Math.random() * 0.05), 30 + Math.random() * 120);
        }
      }
      return;
    }

    // aarti time reached before returning: it starts anyway
    if (g.time >= AARTI_AT && this.step < STEP.AARTI) {
      g.hud.toast("The aarti has begun without you…", false);
      this.startAarti();
      return;
    }

    // --- temple manners
    const inSanctum = inRect(me, TEMPLE.sanctum) && me.y > TEMPLE.platform.h - 0.4;
    if (!driving && inSanctum && !f.shoesOff && g.karma.canApply("shoes_in_temple", g.time)) {
      g.deed("shoes_in_temple");
      this.priest.say("Beta! Footwear outside, please.", 3);
      this.shoesWarned++;
    }
    if (f.shoesOff && !inRect(me, TEMPLE.compound, 1)) {
      f.shoesOff = false;
      g.hud.toast("You put your shoes back on", true);
    }
    // keep feet and the stand in step with the saved state (loading a game, leaving the compound)
    if (!g.player.model.busy) {
      g.player.model.setShoes(!f.shoesOff);
      this.standShoes(!!f.shoesOff);
    }
    if (driving && inRect(me, TEMPLE.compound) && g.karma.canApply("drive_temple", g.time)) {
      g.deed("drive_temple");
      this.priest.say("Arre! This is a mandir, not a parking lot!", 3);
    }

    // --- Dadi crossing
    if (this.dadiState === "waiting") {
      if (this.dadiAsks() && dist2D(me, this.dadi.position) < 7) {
        this.nagT -= dt;
        if (this.nagT <= 0) {
          void this.dadi.turnTo(g.focus());
          this.dadi.say("Beta, will you help me cross?", 2.5);
          this.nagT = 7;
        }
      }
    } else if (this.dadiState === "crossing") {
      // she holds Arjun's arm (her left hand, his right) and walks at his side; he slows to her pace
      const reach = dist2D(me, this.dadi.position) < (this.holding ? 2.2 : 2.4) && !driving;
      if (reach) {
        const yaw = g.player.yaw;
        const spot = new Vector3(me.x + Math.cos(yaw) * 0.62, me.y, me.z - Math.sin(yaw) * 0.62);
        this.dadi.target = null;
        this.dadi.frozen = false;
        this.dadi.led = { pos: spot, yaw };
        if (!this.holding) {
          this.holding = true;
          this.dadi.model.holdHand = -1;
          g.player.model.holdHand = 1;
          g.player.speedCap = 0.8;
        }
      } else {
        if (this.holding) this.letGo();
        this.dadi.frozen = true;
        this.nagT -= dt;
        if (this.nagT <= 0) {
          this.dadi.say("Beta, wait for me!", 2);
          this.nagT = 4;
        }
      }
      // safely over on the bazaar side
      if (this.dadi.position.z < POI.dadiEnd.z + 0.8) {
        this.letGo();
        this.dadiArrived();
      }
    }

    // --- wallet: Mehta-bhai walks down the bazaar and drops it
    if (this.walletState === "idle" && this.step >= STEP.SHOP && dist2D(me, POI.walletManStart) < 16) {
      this.walletState = "walking";
      this.walletMan.walkTo(POI.walletManEnd);
    }
    if (this.walletState === "walking" && this.walletMan.position.z < POI.walletManStart.z - 9) {
      this.walletState = "dropped";
      const w = MeshBuilder.CreateBox("wallet", { width: 0.2, height: 0.04, depth: 0.12 }, g.scene);
      w.position.copyFrom(this.walletMan.position).addInPlaceFromFloats(0.3, 0.12, 0.6);
      w.material = mat(g.scene, "#5b3a1e", { emissive: 0.15 });
      this.wallet = w;
      g.hud.toast("Mehta-bhai dropped something…", true);
    }
    if (this.wallet) this.wallet.rotation.y += dt;

    // --- chai: walking off without paying
    if (this.chaiState === "unpaid" && dist2D(me, this.chaiwala.position) > 12) {
      this.chaiState = "done";
      f.chaiDone = true;
      g.deed("chai_steal");
      this.chaiwala.say("Arre! Paisa? …Bhagwan dekh raha hai.", 3);
    }

    // aarti clock
    const left = Math.max(0, AARTI_AT - g.time);
    if (this.step >= STEP.SHOP && this.step < STEP.AARTI) {
      g.hud.setClock(`Aarti in ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, "0")}`);
    }
  }

  private dadiArrived() {
    this.dadiState = "done";
    this.g.flags.dadiDone = true;
    void this.dadi.turnTo(this.g.focus());
    this.dadi.say("Jeete raho, beta!", 3);
    this.dadi.model.setPose("bless");
    setTimeout(() => this.dadi.model.setPose("none"), 2000);
    this.g.deed("dadi_help");
    // then she goes to rest on the footpath bench by the chai stall
    setTimeout(() => this.dadi.walkTo(DADI_BENCH.add(new Vector3(0.75, 0, 0)), () => this.sitDadi()), 2200);
  }

  private holding = false;
  private letGo() {
    this.holding = false;
    this.dadi.led = null;
    this.dadi.model.holdHand = 0;
    this.g.player.model.holdHand = 0;
    this.g.player.speedCap = Infinity;
  }

  /** Dadi asks for help only at her kerb, waiting to cross: not while she is at the aarti (she
   *  used to ask in the mandir) or walking back from it. */
  private dadiAsks() {
    return this.dadiState === "waiting" && this.step !== STEP.AARTI && dist2D(this.dadi.position, POI.dadiStart) < 2.5;
  }

  private sitDadi() {
    this.dadi.target = null;
    this.dadi.place(DADI_BENCH.add(new Vector3(0.05, -0.1, 0)), Math.PI / 2);
    this.dadi.model.setPose("bench");
  }

  /** Obstacles traffic should stop for. */
  trafficObstacles(): Vector3[] {
    const o: Vector3[] = [];
    if (this.dadiState === "crossing") o.push(this.dadi.position);
    return o;
  }

  hitTargets() {
    return { cow: this.cow };
  }
}

import { Vector3 } from "@babylonjs/core";
import type { GameCtx } from "../core/types";
import { tr } from "../i18n/lang";
import { type ItemDef, SHOPS, SPOT_U, type ShopKind, serveV, toWorld } from "./bazaar";
import type { ShopLife } from "./ShopLife";

/**
 * Arjun at a shop's counter ([E]): the keeper turns to him, he says what he wants, the keeper fetches it, weighs and
 * packs it, says the total; Arjun pays cash, by UPI at the QR card, on the khata where the shop keeps one, or walks
 * off with it (paap). The keeper's hands do all of it (bazaar.ts / ShopLife.ts); this is the talk and the money.
 */

/** Where Arjun stands to buy: at the counter, across from where the keeper serves. */
export function counterSpot(id: ShopKind): Vector3 {
  const d = SHOPS.find((s) => s.id === id)!;
  const p = toWorld(d, SPOT_U, serveV(d));
  return new Vector3(p.x, 0, p.z);
}

/** Wait for the keeper to get to a point in the deal, but no longer than `secs` of the bazaar's own time (a slow
 *  frame rate slows him and the limit together; it is only there so a step that cannot finish never holds Arjun). */
async function within(B: ShopLife["brain"], p: Promise<unknown>, secs: number) {
  let done = false;
  void p.then(() => (done = true));
  const t0 = B.time;
  while (!done && B.time - t0 < secs) await new Promise((r) => setTimeout(r, 50));
}

export interface BuyResult {
  item: ItemDef;
  paid: "cash" | "upi" | "khata" | "none";
  price: number;
}

/**
 * The whole purchase. `want` fixes the item (the mission's garland or ghee); otherwise Arjun picks from what is on the
 * shelves. Resolves with what happened, or null if nothing was bought.
 */
export async function buyAt(g: GameCtx, life: ShopLife, id: ShopKind, opts: { want?: string; line?: string } = {}): Promise<BuyResult | null> {
  const B = life.brain;
  const s = B.shop(id);
  if (!s) return null;
  const d = s.def;
  const keeper = d.keeper;
  if (!B.canEngage(id)) {
    g.hud.toast(tr(`${keeper} is busy, wait a moment`), false);
    return null;
  }
  B.engage(id);
  g.player.enabled = false;
  const npc = life.keeperOf(id);
  if (npc) {
    const feet = g.focus();
    g.player.yaw = Math.atan2(npc.position.x - feet.x, npc.position.z - feet.z);
  }
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    B.release(id);
  };
  try {
    // what he wants
    let item: ItemDef | undefined;
    const owed = s.khata.get("Arjun") ?? 0;
    if (opts.want) item = d.items.find((i) => i.id === opts.want);
    else {
      const avail = d.items.filter((i) => s.available(i.id)).slice(0, 4);
      const choices: { label: string; hint?: string }[] = avail.map((i) => ({ label: `${i.name} (${i.unit})`, hint: `₹${i.price}` }));
      if (owed > 0) choices.push({ label: tr("Clear my khata"), hint: `₹${owed}` });
      choices.push({ label: tr("Nothing, just looking") });
      const pick = await g.hud.dialogue([{ speaker: keeper, text: opts.line ?? `Aavo Arjun-bhai! Shu aapu? Jai Shri Krishna.` }], choices);
      if (owed > 0 && pick === avail.length) {
        if (g.money < owed) {
          g.hud.toast(tr(`Not enough money (need ₹${owed})`), false);
          return null;
        }
        g.money -= owed;
        B.clearKhata(id);
        await g.hud.dialogue([{ speaker: keeper, text: "Khata chokhkhu! Tame to amara saacha grahak, Arjun-bhai." }]);
        g.deed("khata_clear");
        return null;
      }
      item = avail[pick];
    }
    if (!item) {
      await g.hud.dialogue([{ speaker: keeper, text: "Koi vandho nahi. Fari aavjo!" }]);
      return null;
    }
    if (!s.available(item.id)) {
      await g.hud.dialogue([{ speaker: keeper, text: `${item.name} puru thai gayu, Arjun-bhai. Kale aavi jase.` }]);
      return null;
    }
    const price = item.price;
    if (g.money < price && !d.khata) {
      await g.hud.dialogue([{ speaker: keeper, text: `₹${price} thase, beta. Paisa lai ne aavjo.` }]);
      g.hud.toast(tr(`Not enough money (need ₹${price})`), false);
      return null;
    }
    // he fetches it, weighs and packs it; the total
    const serve = B.serveArjun(id, item.id);
    await within(B, serve.total, 40);
    const pays: { label: string; hint?: string }[] = [
      { label: tr("Pay cash"), hint: `₹${price}` },
      { label: tr("Pay by UPI (scan the QR)"), hint: `₹${price}` },
    ];
    if (d.khata) pays.push({ label: tr("Write it in the khata"), hint: `₹${price}` });
    pays.push({ label: tr("Take it and walk off") });
    const how = await g.hud.dialogue([{ speaker: keeper, text: `₹${price} thaya, Arjun-bhai.` }], pays);
    const kind: BuyResult["paid"] = how === 0 ? "cash" : how === 1 ? "upi" : d.khata && how === 2 ? "khata" : "none";
    if ((kind === "cash" || kind === "upi") && g.money < price) {
      g.hud.toast(tr(`Not enough money (need ₹${price})`), false);
      const wrote = B.arjunPays(id, "khata", price);
      await g.hud.dialogue([{ speaker: keeper, text: "Kai vandho nahi, khata ma lakhi daish. Pachhi aapi dejo." }]);
      await within(B, serve.handed, 12);
      await within(B, wrote, 10);
      return { item, paid: "khata", price };
    }
    if (kind === "cash" || kind === "upi") g.money -= price;
    const paid = B.arjunPays(id, kind, price);
    await within(B, serve.handed, 12);
    // (he stays at the counter till the keeper has the money: the note from his fingers, the QR checked)
    await within(B, paid, 10);
    if (kind === "none") {
      npc?.say("Arre! Paisa? …Bhagwan dekh raha hai.", 3);
      g.deed(id === "chai" ? "chai_steal" : "shop_steal");
    } else {
      npc?.say(kind === "khata" ? "Lakhi didhu. Aavjo!" : "Aabhar, Arjun-bhai! Aavjo.", 2.4);
      if (kind !== "khata") g.deed(id === "chai" ? "chai_pay" : "shop_pay");
    }
    g.hud.toast(`✓ ${item.name}`, true);
    return { item, paid: kind, price };
  } finally {
    release();
    g.player.enabled = true;
  }
}

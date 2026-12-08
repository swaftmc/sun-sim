// Run: node "sun sim/tests/engine-check.mjs" — checks multi-resource trades, upgrades, reverts and production.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { exchangeEngine } from "../src/engine.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = JSON.parse(readFileSync(join(root, "src/data.json"), "utf8"));
const game = exchangeEngine(DATA);
const assert = (ok, message) => { if (!ok) { console.error("FAIL:", message); process.exit(1); } };
const q = (inv, c, k) => inv.quantities[c][k];
const t = (s) => "2026-01-01T00:00:" + String(s).padStart(2, "0") + ".000Z";

let state = game.initial();
assert(DATA.upgrades.maxLevel === 5, "five upgrade levels configured");
assert(JSON.stringify(game.upgradeCost("E", 4)) === JSON.stringify([{ k: "L", n: 4 }, { k: "T", n: 4 }]), "level 4 cost scales");
assert(!("C" in DATA.resources), "credits removed from resources");
assert(Object.values(DATA.countries).every((c) => !("C" in c.facts)), "credits removed from facts");
assert(Object.values(DATA.cards).every((card) => card[1] !== "C"), "credits removed from cards");

const trade = { type: "trade", round: 1, offers: [
  { c: "ISR", items: [{ k: "E", n: 1 }, { k: "F", n: 1 }] },
  { c: "FSM", items: [{ k: "G", n: 1 }] },
] };
const inv0 = game.inventory(state.rounds[0]);
game.apply(state, game.decide(state, trade, t(1)));
let inv = game.inventory(state.rounds[0]);
assert(q(inv, "ISR", "E") === q(inv0, "ISR", "E") - 1, "multi trade deducts energy");
assert(q(inv, "ISR", "F") === q(inv0, "ISR", "F") - 1, "multi trade deducts food");
assert(q(inv, "FSM", "G") === q(inv0, "FSM", "G") - 1, "multi trade deducts goods");
assert(q(inv, "ISR", "G") === q(inv0, "ISR", "G") + 1, "multi trade credits goods");
assert(Object.values(inv.lots).every((lot) => Object.values(lot).every((n) => n >= 0)), "lots never negative");

game.apply(state, game.decide(state, { type: "undo", round: 1, id: 1 }, t(2)));
assert(JSON.stringify(game.inventory(state.rounds[0])) === JSON.stringify(inv0), "undo restores balances");

let blocked = false;
try { game.decide(state, { type: "trade", round: 1, offers: [{ c: "ISR", items: [{ k: "W", n: 1 }] }, { c: "FSM", items: [] }] }, t(3)); }
catch (err) { blocked = /cannot be traded/.test(err.message); }
assert(blocked, "manpower trade rejected");

const before = game.inventory(state.rounds[0]);
const up = game.decide(state, { type: "upgrade", round: 1, c: "ISR", engine: "E" }, t(4));
game.apply(state, up);
inv = game.inventory(state.rounds[0]);
assert(q(inv, "ISR", "L") === q(before, "ISR", "L") - 1, "upgrade spends land");
assert(q(inv, "ISR", "T") === q(before, "ISR", "T") - 1, "upgrade spends tech");
assert(up.level === 2, "upgrade level increments");
assert(game.levelsFor(state, "ISR").E === 2, "engine level recorded");

game.apply(state, game.decide(state, { type: "end", round: 1 }, t(5)));
game.apply(state, game.decide(state, { type: "new", round: 1 }, t(6)));
inv = game.inventory(state.rounds[1]);
assert(q(inv, "ISR", "E") === q(inv0, "ISR", "E") + 2, "level 2 energy production granted");
assert(q(inv, "ISR", "F") === q(inv0, "ISR", "F") + 1, "level 1 food production granted");
assert(!("C" in inv.quantities.ISR), "no credits in inventory");

const rid = state.rounds.at(-1).id;
// Reverting an older trade that a later trade depends on must be refused.
game.apply(state, game.decide(state, { type: "trade", round: rid, offers: [
  { c: "ISR", items: [{ k: "E", n: 1 }] }, { c: "FSM", items: [] },
] }, t(7)));
const first = state.rounds[1].trades.at(-1);
game.apply(state, game.decide(state, { type: "trade", round: rid, offers: [
  { c: "FSM", items: [{ k: "E", n: 2 }] }, { c: "ISR", items: [] },
] }, t(8)));
let refused = false;
try { game.decide(state, { type: "undo", round: rid, id: first.id }, t(9)); }
catch (err) { refused = /later trade/.test(err.message); }
assert(refused, "dependent later trade blocks revert");

// Reverting the latest trade restores it.
const second = state.rounds[1].trades.at(-1);
game.apply(state, game.decide(state, { type: "undo", round: rid, id: second.id }, t(10)));
assert(state.rounds[1].trades.at(-1).voided, "latest trade reverted");

// Undoing an upgrade removes its level.
game.apply(state, game.decide(state, { type: "upgrade", round: rid, c: "ISR", engine: "G" }, t(11)));
assert(game.levelsFor(state, "ISR").G === 2, "second engine upgraded");
const upgrade = state.rounds[1].upgrades.at(-1);
game.apply(state, game.decide(state, { type: "undo", round: rid, kind: "upgrade", id: upgrade.id }, t(12)));
assert(game.levelsFor(state, "ISR").G === 1, "upgrade revert lowers level");

// Admin lot edits add or remove printed units and show up in the round's inventory.
const lotId = Object.keys(DATA.cards).find((id) => DATA.cards[id][0] === "USA" && DATA.cards[id][1] === "G");
const beforeAdjust = game.inventory(state.rounds.at(-1));
const heldNow = beforeAdjust.lots[lotId]?.ISR || 0;
game.apply(state, game.decide(state, { type: "adjust", round: rid, changes: [{ id: lotId, c: "ISR", n: heldNow + 2 }] }, t(13)));
inv = game.inventory(state.rounds.at(-1));
assert(inv.lots[lotId].ISR === heldNow + 2, "admin edit sets lot count");
assert(q(inv, "ISR", "G") === q(beforeAdjust, "ISR", "G") + 2, "admin edit updates country balance");
let badAdjust = false;
try { game.decide(state, { type: "adjust", round: rid, changes: [{ id: lotId, c: "ISR", n: -1 }] }, t(14)); }
catch (err) { badAdjust = /non-negative/.test(err.message); }
assert(badAdjust, "negative admin lot count rejected");
assert(state.rounds.at(-1).adjustments.length === 1, "admin edit recorded in round");

console.log("engine-check: all assertions passed");

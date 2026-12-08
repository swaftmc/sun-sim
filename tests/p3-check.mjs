// Run: node "sun sim/tests/p3-check.mjs" — checks the Period 3 roster and deck.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { exchangeEngine } from "../src/engine.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = JSON.parse(readFileSync(join(root, "src/data-p3.json"), "utf8"));
const assert = (ok, message) => { if (!ok) { console.error("FAIL:", message); process.exit(1); } };

assert(Object.keys(DATA.countries).length === 30, "P3 has 30 countries");
assert(Object.keys(DATA.cards).length === 566, "P3 deck has 566 printed lots");
assert(!("C" in DATA.resources), "P3 has no trade credits");
assert(Object.values(DATA.countries).every((c) => !("C" in c.facts)), "P3 facts have no credits");
assert(Object.values(DATA.cards).every((card) => card[1] !== "C"), "P3 cards have no credits");
assert(DATA.countries.DEU.player === "Julian", "P3 uses original Germany delegate");
assert(DATA.countries.USA.player === "Aden", "P3 uses original United States delegate");
assert(!DATA.countries.SSD, "P3 excludes the P2-only South Sudan delegation");
assert(DATA.upgrades.maxLevel === 5, "P3 has five upgrade levels");

const game = exchangeEngine(DATA);
const state = game.initial();
assert(state.version === 2 && state.rounds.length === 1, "P3 creates a fresh desk");
assert(game.inventory(state.rounds[0]).quantities.DEU.E === DATA.countries.DEU.facts.E.units, "P3 inventory opens correctly");

console.log("p3-check: all assertions passed");

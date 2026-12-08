// Builds the Period 3 data set from the original 30-country roster.
// Run: node "sun sim/tools/build-p3-data.mjs"
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const current = JSON.parse(readFileSync(join(root, "src/data.json"), "utf8"));
const html = readFileSync(join(root, "assembly-exchange-original.html"), "utf8");
const match = html.match(/window\.__DATA__\s*=\s*(\{.*?\});\s*/s);
if (!match) throw Error("Original roster not found in assembly-exchange-original.html");
const original = JSON.parse(match[1]);
const keep = new Set(Object.keys(original.countries));

const countries = Object.fromEntries(Object.entries(current.countries)
  .filter(([code]) => keep.has(code))
  .map(([code, country]) => [code, { ...country, player: original.countries[code].player }]));
const cards = Object.fromEntries(Object.entries(current.cards).filter(([, [origin]]) => keep.has(origin)));
const data = { ...current, countries, cards };

writeFileSync(join(root, "src/data-p3.json"), JSON.stringify(data, null, 2) + "\n");
writeFileSync(join(root, "src/data-p3.js"), 'import DATA from "./data-p3.json";\nexport default DATA;\n');
console.log("P3 data:", Object.keys(countries).length, "countries,", Object.keys(cards).length, "lots");

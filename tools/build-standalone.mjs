// Builds assembly-exchange.html: the single-file offline desk used without a server.
// Run: node "sun sim/tools/build-standalone.mjs"
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts) => readFileSync(join(root, ...parts), "utf8");
const text = (file) => read(file).replace(/<\/script/gi, "<\\/script");

const css = read("public/exchange.css");
const jsqr = text("public/jsQR.js");
const desk = read("public/desk.js");
const engine = read("src/engine.js").replace("export function exchangeEngine", "function exchangeEngine");
const data = read("src/data.json").trim();
const favicon = "data:image/svg+xml;base64," + Buffer.from(read("public/favicon.svg")).toString("base64");

const previous = read("assembly-exchange.html");
const badges = previous.split(/\r?\n/).find((line) => line.startsWith("window.badges = ")) || "window.badges = {};";

let html = read("public/index.html")
  .replace('<link rel="icon" href="favicon.svg" type="image/svg+xml">', `<link rel="icon" href="${favicon}" type="image/svg+xml">`)
  .replace('<link rel="stylesheet" href="exchange.css">', `<style>\n${css}\n</style>`)
  .replace('<script src="jsQR.js"></script>', `<script>\n${jsqr}\n</script>\n<script>\n${badges}\n</script>`)
  .replace('<script type="module" src="desk.js"></script>', `<script type="module">
window.__SINGLE__ = true;
window.__OFFLINE__ = true;
window.__DATA__ = ${data};
${engine}
window.exchangeEngine = exchangeEngine;
${desk}
</script>`);

writeFileSync(join(root, "assembly-exchange.html"), html);
console.log("assembly-exchange.html", Math.round(html.length / 1024) + " KB");

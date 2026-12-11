// Builds the two single-file pages students and the dais open: dist/sun-planner.html and dist/sun-dais.html.
// Every <script src> and <link rel=stylesheet> in src/*.html is inlined, so each page works as one file.
import fs from "fs";
import path from "path";
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const src = (f) => fs.readFileSync(path.join(root, "src", f), "utf8");
function build(name, out) {
  let html = src(name);
  html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (_, f) => "<style>\n" + src(f) + "\n</style>");
  html = html.replace(/<script src="([^"]+)"><\/script>/g, (_, f) => "<script>\n" + src(f).replace(/<\/script/gi, "<\\/script") + "\n</script>");
  html = html.replace("<head>", "<head>\n<!-- Built " + new Date().toISOString().slice(0, 10) + " from github.com/swaftmc/sun-sim sun/src. Edit the source, then run: node sun/tools/build.mjs -->");
  fs.mkdirSync(path.join(root, "dist"), { recursive: true });
  fs.writeFileSync(path.join(root, "dist", out), html);
  console.log(out, Math.round(html.length / 1024) + " KB");
}
build("planner.html", "sun-planner.html");
build("dais.html", "sun-dais.html");

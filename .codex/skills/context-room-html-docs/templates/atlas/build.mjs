// Makes the page: one file, nothing from the network. node build.mjs [--fresh]
// --fresh leaves out the frozen text (freeze.mjs uses it).
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ATLAS } from "./atlas.config.mjs";
import { HERE, args, tool } from "./tools.mjs";

const LIMIT = 750_000;
const read = (p) => readFileSync(join(HERE, p), "utf8");
const has = (p) => existsSync(join(HERE, p));
const stop = (why) => { console.error("BUILD FAILED: " + why); process.exit(1); };

// The config must agree with itself and with the files.
const ids = Object.keys(ATLAS.regions), drawn = readdirSync(join(HERE, "src/regions")).filter((f) => f.endsWith(".js")).map((f) => f.slice(0, -3));
const known = (id, where) => ids.includes(id) || stop(where + ' names "' + id + '", which is not in regions');
drawn.forEach((id) => known(id, "src/regions/"));
for (const side of ["wide", "narrow"]) { const on = new Set(ATLAS.map[side].join(" ").split(/\s+/)); on.forEach((id) => id === "." || known(id, "map." + side)); ids.forEach((id) => on.has(id) || stop(id + " has no place in map." + side)); }
for (const [t, [, stops]] of Object.entries(ATLAS.threads)) stops.forEach(([id]) => known(id, "thread " + t));
for (const id of drawn) { const l = ATLAS.neighbours[id] || []; if (l.length < 2 || l.length > 4) stop(id + " needs 2 to 4 neighbours"); l.forEach(([k]) => known(k, "neighbours of " + id)); }

const order = ids.filter((id) => drawn.includes(id));
let css = [has("src/fonts.css") ? read("src/fonts.css") : "", read("src/kit.css"), read("src/shell.css"), ...order.map((id) => (has("src/regions/" + id + ".css") ? read("src/regions/" + id + ".css") : ""))].join("\n");
// Sound, only when hearing is the point: put one strip in base64 here as a const, and play it on a press.
let js = ["const ATLAS = " + JSON.stringify(ATLAS) + ";", read("src/kit.js"), read("src/words.js"), ...order.map((id) => read("src/regions/" + id + ".js")), read("src/shell.js")].join("\n");
const stamp = createHash("sha256").update(css + js).digest("hex").slice(0, 16);

const esbuild = tool("esbuild");
if (esbuild) { const small = (code, loader) => esbuild.transformSync(code, { loader, minify: true, charset: "utf8", target: ["chrome123", "safari17.5"] }).code; css = small(css, "css"); js = small(js, "js"); }
if (/<\/style/i.test(css) || /<\/script/i.test(js)) stop("a closing style or script tag inside the content");

let frozen = "", state = "none";
if (has("frozen.html") && !args.includes("--fresh")) { frozen = read("frozen.html"); state = frozen.startsWith("<!--" + stamp + "-->") ? "ok" : "stale"; }
const page = `<!doctype html>
<html lang="${ATLAS.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${ATLAS.title.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</title>
<style>
${css}
</style>
</head>
<body>
<main id="atlas" data-stamp="${stamp}" data-frozen="${state}">${frozen}</main>
<script>
${js}
</script>
</body>
</html>
`;
const size = Buffer.byteLength(page);
if (size > LIMIT) stop(size + " bytes, the limit is " + LIMIT);
writeFileSync(join(HERE, ATLAS.file), page);
console.log(ATLAS.file, size, "bytes,", esbuild ? "minified," : "not minified (no esbuild),", "regions:", order.join(" "));
if (state !== "ok" && !args.includes("--fresh")) console.log("The text read with no script is " + (state === "stale" ? "out of date" : "missing") + ". Run: node freeze.mjs");

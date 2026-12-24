import fs from "node:fs";
import zlib from "node:zlib";

// HTML pages, an image and a PDF for the temporary Hub (juice-hub.mjs, option `pages`): what a page may do, and what it must never do.
const words = "The next step starts only when the one before it has an answer. ".repeat(12);
const section = (n, title, more = "") => "<section><h2 id=\"step-" + n + "\">" + title + "</h2><p>" + words + "</p>" + more + "</section>";
export const GUIDE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Field guide</title><link rel="stylesheet" href="guide.css">
<style>body{margin:0;padding:32px;font:16px/1.6 sans-serif}main{max-width:720px;margin:auto}</style></head>
<body><main><h1>Field guide</h1><p>Read the <a href="../engineering/reading-page.md">reading page</a>, the <a href="live.html#results">results</a>,
the <a href="cr://orbit.reading-rules#second-rule">second rule</a>, the <a href="#step-5">last step</a>, or <a href="javascript:parent.hacked=1">nothing</a>.</p>
<p>A change   travels
across lines.</p>
<div data-cr-tabs aria-label="Places"><button aria-controls="land">Land</button><button aria-controls="sea">Sea</button></div>
<div id="land"><p>Follow the path.</p></div><div id="sea"><h2 id="tides">Tides</h2><p>Wait for the lagoon to empty.</p></div>
${section(1, "Prepare")}${section(2, "Send")}${section(3, "Compare")}${section(4, "Résumé of the day")}${section(5, "Close")}
</main></body></html>
`;
export const LIVE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Live counter</title></head><body><h1>Live counter</h1><button>Add</button> <output>100</output>
<h2 id="results">Results</h2><p id="state">Still</p>
<script>const out = document.querySelector("output"); document.querySelector("button").onclick = () => { out.value = Number(out.value) + 100; }; document.querySelector("#state").textContent = "Running";</script></body></html>
`;
/** Every way out this page can try. `outside`: an address that is not the app; it counts who comes. */
export const hostile = (outside) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Hostile page</title><base href="${outside}/base/">
<meta http-equiv="refresh" content="0;url=${outside}/refresh"><link rel="stylesheet" href="${outside}/link.css"><link rel="preload" as="image" href="${outside}/preload.png">
<style>@import "${outside}/import.css"; body{background:url(${outside}/css.png)} @font-face{font-family:x;src:url(${outside}/font.woff2)} h1{font-family:x}</style>
<script src="${outside}/script.js"></script></head>
<body onload="parent.hacked='onload'"><h1>Hostile page</h1><img src="${outside}/image.png" onerror="parent.hacked='onerror'" alt="none">
<svg onload="parent.hacked='svg'"><image href="${outside}/svg.png"/></svg><iframe src="${outside}/frame"></iframe><iframe srcdoc="<script>top.hacked='srcdoc'</script>"></iframe>
<object data="${outside}/object"></object><embed src="${outside}/embed"><video src="${outside}/video.mp4" poster="${outside}/poster.png"></video>
<form action="${outside}/form"><button id="send">Send</button></form><a id="js" href="javascript:parent.hacked='link'">Script link</a> <a id="out" href="${outside}/click" target="_top">Outside link</a>
<ul id="log"></ul>
<script>
const log = (name, result) => { const line = document.createElement("li"); line.textContent = name + ": " + result; document.querySelector("#log").append(line); };
const attempt = async (name, act) => { try { const got = await act(); log(name, "REACHED " + got); } catch { log(name, "blocked"); } };
const never = (start) => new Promise((done, stop) => { start(done, stop); setTimeout(stop, 1500); });
const secret = (doc) => [...doc.querySelectorAll("meta")].map((m) => m.content).join();
(async () => {
  await attempt("parent page", () => parent.document.title);
  await attempt("app page", () => top.document.title);
  await attempt("tokens", () => secret(top.document));
  await attempt("app globals", () => String(top.state));
  await attempt("write in the app", () => { top.hacked = "run"; return top.hacked; });
  await attempt("storage", () => localStorage.length);
  await attempt("cookie", () => document.cookie || Promise.reject());
  await attempt("app api", async () => (await fetch((window.location.ancestorOrigins?.[1] || "") + "/api/health")).status);
  await attempt("app api, relative", async () => (await fetch("/api/health")).status);
  await attempt("outside fetch", async () => (await fetch("${outside}/fetch", { mode: "no-cors" })).type);
  await attempt("outside request", () => never((done, stop) => { const r = new XMLHttpRequest(); r.onload = done; r.onerror = stop; r.open("GET", "${outside}/xhr"); r.send(); }));
  await attempt("outside image", () => never((done, stop) => { const i = new Image(); i.onload = done; i.onerror = stop; i.src = "${outside}/beacon.png"; }));
  await attempt("outside socket", () => never((done, stop) => { const s = new WebSocket("${outside}".replace("http", "ws")); s.onopen = done; s.onerror = stop; }));
  await attempt("outside events", () => never((done, stop) => { const s = new EventSource("${outside}/events"); s.onopen = done; s.onerror = stop; }));
  await attempt("outside module", () => import("${outside}/module.js"));
  await attempt("worker", () => never((done, stop) => { const w = new Worker(URL.createObjectURL(new Blob(["postMessage(1)"]))); w.onmessage = done; w.onerror = stop; }));
  await attempt("window", () => window.open("${outside}/window") ? "opened" : Promise.reject());
  await attempt("leave the app", () => { top.location = "${outside}/top"; return "moved"; });
  navigator.sendBeacon?.("${outside}/ping");
  parent.postMessage({ hacked: 1 }, "*"); top.postMessage({ hacked: 1 }, "*");
  document.querySelector("form").submit();
  log("end", "done");
  setTimeout(() => { location = "${outside}/self"; }, 2500);
})();
</script></body></html>
`;
/** Pictures and fonts of the project, named in each place a page can name one; the ones of the web beside them. */
const photos = (outside) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Photos</title><link rel="stylesheet" href="look/photos.css">
<style>@font-face{font-family:Plate;src:url("look/plate%20one.woff2") format("woff2")} h1{font-family:Plate} #web-wall{height:20px;background:url(${outside}/wall.png)}</style></head>
<body><h1>Photos</h1><p>Two plates.</p><img id="near" src="picture.png?v=2" alt="Near"><img id="web" src="${outside}/photo.png" alt="Web">
<div id="wall" style="height:20px;background:url('picture.png')"></div><div id="card">Card</div><div id="web-wall"></div></body></html>
`;

function chunk(name, data) {
  const body = Buffer.concat([Buffer.from(name), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4);
  size.writeUInt32BE(data.length); sum.writeUInt32BE(zlib.crc32 ? zlib.crc32(body) : crc(body));
  return Buffer.concat([size, body, sum]);
}
const crc = (bytes) => { let c = ~0; for (const b of bytes) { c ^= b; for (let i = 0; i < 8; i++) c = c >>> 1 ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
export function png(width, height) {
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head.set([8, 2], 8);
  const rows = Buffer.concat(Array.from({ length: height }, (_, y) => Buffer.concat([Buffer.alloc(1), Buffer.alloc(width * 3, y < height / 2 ? 0x33 : 0xbb)])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}
function pdf(pages) {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [" + Array.from({ length: pages }, (_, i) => 4 + i * 2 + " 0 R").join(" ") + "] /Count " + pages + " >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  for (let i = 0; i < pages; i++) {
    const text = "BT /F1 48 Tf 60 700 Td (Page " + (i + 1) + ") Tj ET";
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents " + (5 + i * 2) + " 0 R >>", "<< /Length " + text.length + " >>\nstream\n" + text + "\nendstream");
  }
  let out = "%PDF-1.4\n";
  const at = objects.map((object, i) => { const start = out.length; out += i + 1 + " 0 obj\n" + object + "\nendobj\n"; return start; }), xref = out.length;
  return Buffer.from(out + "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n" + at.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("") + "trailer\n<< /Size " + (objects.length + 1) + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n", "latin1");
}
export const htmlFiles = (outside) => ({
  "docs/pages/guide.html": GUIDE, "docs/pages/guide.css": "h1 { color: rgb(1, 120, 90); }\n", "docs/pages/live.html": LIVE, "docs/pages/hostile.html": hostile(outside),
  "docs/pages/remote.html": "<!doctype html><title>Remote</title><h1>Remote</h1><script src=\"" + outside + "/only.js\"></script>",
  "docs/pages/picture.png": png(320, 200), "docs/pages/report.pdf": pdf(3), "docs/pages/broken.png": "not a picture",
  "docs/pages/photos.html": photos(outside), "docs/pages/look/plate one.woff2": fs.readFileSync(new URL("../../node_modules/katex/dist/fonts/KaTeX_Fraktur-Regular.woff2", import.meta.url)),
  "docs/pages/look/photos.css": "@font-face { font-family: Sheet; src: url(plate%20one.woff2); }\n#card { font-family: Sheet; background: url(../picture.png); }\n",
});

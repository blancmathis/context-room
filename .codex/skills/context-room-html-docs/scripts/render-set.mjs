#!/usr/bin/env node
// Render each page of a set as images, in the real Context Room reader.
// Usage: node render-set.mjs <set folder> [--out <folder>] [--runtime <folder>] [--only <page name>] [--sample]
// --sample: home, Find and the longest page of each other type. A set of 15 pages or less renders whole: --sample is ignored.
// Images per page: <name>-1280.png, <name>-480.png, <name>-grey.png (1280 px, no colour), <name>-dark.png (1280 px, dark theme).
// A page with models also gets <name>-model-<id>.png: one row per case, 4 moments each, 480 px wide. In the page images the models show their end.
// render.json holds, for each image: width, height, horizontal overflow (closed <details> opened; a block past the column counts),
// clipped labels, code cut mid-word, pathRows (rows of the path bar; more than 2 at 480 fails), background.
// Two needs, both on this machine:
//   1. a Context Room runtime: --runtime, or CONTEXT_ROOM_RUNTIME, or ~/.local/share/context-room/current/runtime;
//   2. playwright-core with its Chromium. The runtime does not ship it. The script looks in PLAYWRIGHT_CORE
//      (the playwright-core folder), then in node_modules/playwright-core from the script's own folder upward,
//      then from the current folder upward, then in the runtime, then in the global npm root.
//      Example: PLAYWRIGHT_CORE=~/work/app/node_modules/playwright-core node render-set.mjs docs/guide
// --only and --sample merge their images into an existing render.json; a full run writes it anew.
// The script installs nothing. Exit code: 0 rendered, 1 a page failed or overflows, 2 not rendered (a need is missing).
// Exit 2 means "skipped". It never means "passed".
// The reader starts on a free local port with a temporary home. Your Hub is not touched. Placeholders {{x}} show as x.
// A render proves that nothing overflows. It does not judge order, contrast or sense: look at each image.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL, fileURLToPath } from "node:url";


// a <code> wrapped onto a new line at index i (the first character of the new line) is cut mid-word
// when a letter or digit comes before and a letter, digit or _ after, or inside an item ID (CHG-|R05); a break after a space, / _ . # : - is fine
// a <code> is cut only when it breaks although its whole text fits on one line of its block (whole);
// a code wider than its column may break anywhere (set.css), so it is no cut
export function cutsOf(c) {
  const short = shortCuts(c.text, c.breaks, c.code || c.link);
  if (c.code) return short.length ? short : c.whole && c.breaks.length ? [c.text.slice(0, 40) + " (fits on one line)"] : [];
  const cc = codeCuts(c.text, c.breaks);
  return cc.length ? cc : short;
}
// a short code word (24 characters at most, with - . _ or /; in a code or a link, any of them; elsewhere . _ or /) never breaks
export function shortCuts(text, breaks, any) {
  return breaks.filter((i) => { const a = text.slice(0, i).search(/\S+$/), w = a < 0 ? "" : text.slice(a, i) + text.slice(i).match(/^\S*/)[0];
    return w.length <= 24 && (any ? /[-._/]/ : /[._/]/).test(w) && /[\p{L}\p{N}]/u.test(w); }).map((i) => text.slice(Math.max(0, i - 12), i) + "|" + text.slice(i, i + 12) + " (short word)");
}
export function codeCuts(text, breaks) {
  return breaks.filter((i) => i > 0 && i < text.length && (/[\p{L}\p{N}]/u.test(text[i - 1]) && /[\p{L}\p{N}_]/u.test(text[i]) || /[A-Z]{3}-$/.test(text.slice(0, i)) && /^[RSDF]\d\d/.test(text.slice(i)) || /(?:^|\s)-{1,2}[\p{L}\p{N}-]*$/u.test(text.slice(0, i)) && /[\p{L}\p{N}]/u.test(text[i]))).map((i) => text.slice(Math.max(0, i - 12), i) + "|" + text.slice(i, i + 12));
}
// rows of the path bar: its visible steps grouped by top (4 px apart or more = a new row)
export function pathRowsOf(tops) {
  let n = 0, last = -Infinity;
  for (const t of [...tops].sort((a, b) => a - b)) { if (t > last + 4) n++; last = t; }
  return n;
}
// the newest Chromium already on disk, for a playwright-core that wants another revision: the folders
// chromium_headless_shell-<rev> and chromium-<rev> under each root, newest revision first, headless shell first
export function findChromium(roots) {
  const NAMES = new Set(["chrome-headless-shell", "headless_shell", "chrome", "Chromium", "chrome-headless-shell.exe", "chrome.exe"]);
  const find = (d, depth) => {
    let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return null; }
    for (const e of es) if (!e.isDirectory() && NAMES.has(e.name)) return path.join(d, e.name);
    if (depth) for (const e of es) if (e.isDirectory()) { const f = find(path.join(d, e.name), depth - 1); if (f) return f; }
    return null;
  };
  const dirs = [];
  for (const root of roots.filter(Boolean)) { let es = []; try { es = fs.readdirSync(root); } catch { continue; }
    for (const n of es) { const m = n.match(/^chromium(_headless_shell)?-(\d+)$/); if (m) dirs.push({ dir: path.join(root, n), rev: +m[2], shell: !!m[1] }); } }
  dirs.sort((a, b) => b.rev - a.rev || b.shell - a.shell);
  for (const d of dirs) { const f = find(d.dir, 4); if (f) return f; }
  return null;
}
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(path.resolve(process.argv[1]));
if (isMain) await main();
async function main() {
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const outArg = opt("--out"), rtArg = opt("--runtime"), only = opt("--only");
const sample = args.includes("--sample");
if (sample) args.splice(args.indexOf("--sample"), 1);
const skip = (msg) => { console.log("NOT RENDERED (skipped, not passed): " + msg); process.exit(2); };
const setDir = args[0] ? path.resolve(args[0]) : null;
if (!setDir || !fs.existsSync(setDir)) { console.log("Usage: node render-set.mjs <set folder> [--out <folder>] [--runtime <folder>] [--only <page name>] [--sample]"); process.exit(2); }
let pages = fs.readdirSync(setDir).filter((f) => f.endsWith(".view.html") && (!only || f === only || f === only + ".view.html")).sort();
if (sample && pages.length > 15) {
  const typeOf = (f) => (fs.readFileSync(path.join(setDir, f), "utf8").match(/<main\b[^>]*\bdata-page-type="([a-z]+)"/) || [])[1] || "?";
  const size = (f) => fs.statSync(path.join(setDir, f)).size, longest = new Map(), pick = [];
  for (const f of pages) {
    const t = typeOf(f);
    if (f === "index.view.html" || t === "home" || t === "find") pick.push(f);
    else if (!longest.has(t) || size(f) > size(longest.get(t))) longest.set(t, f);
  }
  pages = [...pick, ...longest.values()].sort();
}
if (!pages.length) skip("no .view.html page in " + setDir);

const runtime = path.resolve(rtArg || process.env.CONTEXT_ROOM_RUNTIME || path.join(os.homedir(), ".local/share/context-room/current/runtime"));
for (const f of ["src/context_room.mjs", "src/context_hub.mjs"]) if (!fs.existsSync(path.join(runtime, f))) skip("no Context Room runtime at " + runtime + " (" + f + " is missing). Give --runtime <folder>.");

// order: PLAYWRIGHT_CORE, the script's own folder upward, the current folder upward, the runtime, the global npm root
function findPlaywright() {
  const tries = [], up = (from) => { for (let d = path.resolve(from); ; d = path.dirname(d)) { tries.push(path.join(d, "node_modules", "playwright-core")); if (d === path.dirname(d)) break; } };
  const env = process.env.PLAYWRIGHT_CORE;
  if (env) {
    const d = path.resolve(env.replace(/^~(?=$|\/)/, os.homedir()));
    if (fs.existsSync(path.join(d, "index.mjs"))) return { dir: d, tries: [d] };
    skip("PLAYWRIGHT_CORE=" + env + " has no index.mjs: give the playwright-core folder itself, e.g. PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core");
  }
  up(path.dirname(fileURLToPath(import.meta.url)));
  up(process.cwd());
  tries.push(path.join(runtime, "node_modules", "playwright-core"));
  try { tries.push(path.join(execFileSync("npm", ["root", "-g"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(), "playwright-core")); } catch { /* no npm: one place less */ }
  const uniq = [...new Set(tries)];
  return { dir: uniq.find((d) => fs.existsSync(path.join(d, "index.mjs"))), tries: uniq };
}
const pw = findPlaywright(), pwDir = pw.dir;
if (!pwDir) skip("playwright-core not found. Tried:\n  " + pw.tries.join("\n  ") + "\nSet PLAYWRIGHT_CORE=/path/to/node_modules/playwright-core (a folder with index.mjs), or run the script from a folder that has it.");
// playwright-core reads the browser folder from the real home: import it before the home changes
const { chromium } = await import(pathToFileURL(path.join(pwDir, "index.mjs")).href);
let browser;
try { browser = await chromium.launch({ headless: true }); } catch (e) {
  // the pinned revision is missing: take the newest Chromium already on disk (PLAYWRIGHT_BROWSERS_PATH, then the usual caches)
  const exe = findChromium([process.env.PLAYWRIGHT_BROWSERS_PATH, path.join(os.homedir(), "Library/Caches/ms-playwright"), path.join(os.homedir(), ".cache/ms-playwright"), process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "ms-playwright")]);
  if (exe) { try { browser = await chromium.launch({ headless: true, executablePath: exe }); console.log("Chromium: " + exe); } catch { /* fall through */ } }
}
if (!browser) try { browser = await chromium.launch({ headless: true }); } catch (e) {
  const msg = String(e.message || e), first = msg.split("\n")[0];
  let ver = "?"; try { ver = JSON.parse(fs.readFileSync(path.join(pwDir, "package.json"), "utf8")).version; } catch { /* none */ }
  // a missing or wrong-revision browser: give the one command that installs the revision this playwright-core wants
  if (/Executable doesn.t exist|browserType\.launch: .*(not found|install)|playwright install/i.test(msg)) {
    const pre = process.env.PLAYWRIGHT_BROWSERS_PATH ? "PLAYWRIGHT_BROWSERS_PATH=" + process.env.PLAYWRIGHT_BROWSERS_PATH + " " : "";
    skip("playwright-core " + ver + " at " + pwDir + " has no Chromium of its revision (" + first + ").\nRun this, then render again:\n  " + pre + "node " + path.join(pwDir, "cli.js") + " install chromium-headless-shell");
  }
  skip("playwright-core " + ver + " at " + pwDir + " cannot start Chromium: " + first);
}

const out = path.resolve(outArg || path.join(os.tmpdir(), "cr-set-images-" + path.basename(setDir)));
fs.mkdirSync(out, { recursive: true });
const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cr-set-render-")));
for (const key of ["HOME", "CONTEXT_ROOM_HUB_HOME", "CONTEXT_ROOM_SHARED_HOME", "CONTEXT_ROOM_REVIEW_AUTHORITY_HOME"]) process.env[key] = path.join(base, key);
process.env.GIT_CONFIG_GLOBAL = os.devNull;
fs.mkdirSync(process.env.HOME, { recursive: true });
const cr = await import(pathToFileURL(path.join(runtime, "src/context_room.mjs")).href);
const hub = await import(pathToFileURL(path.join(runtime, "src/context_hub.mjs")).href);

const root = path.join(base, "Set"), docs = path.join(root, "docs", "guide");
fs.cpSync(setDir, docs, { recursive: true });
for (const f of fs.readdirSync(docs)) if (/\.(html|css)$/.test(f)) fs.writeFileSync(path.join(docs, f), fs.readFileSync(path.join(docs, f), "utf8").replace(/\{\{\s*([^}]+?)\s*\}\}/g, "$1"));
cr.initializeContextRoomProject(root, { title: "Set", allowedPaths: ["docs/"], watchAllow: ["docs/"] });
const pid = hub.registerContextHubProject(root, { title: "Set" }).id;
const hostRoot = hub.contextHubHostRoot();
fs.mkdirSync(hostRoot, { recursive: true });
cr.initializeContextRoomProject(hostRoot, { title: "Context Room Hub", allowedPaths: [], watchAllow: [] });
hub.registerContextHubProject(hostRoot, { title: "Context Room Hub" });
const reader = cr.createMemoryServer({ root: hostRoot, registerInHub: false });
await new Promise((r) => reader.server.listen(0, "127.0.0.1", r));
const origin = "http://127.0.0.1:" + reader.server.address().port;

const VARIANTS = [["1280", 1280, "light", false], ["480", 480, "light", false], ["grey", 1280, "light", true], ["dark", 1280, "dark", false]];
const report = {};
let failed = 0;
// the models: 4 moments of each case on one sheet; at each moment, in the first font and in a wider spare one, a text that
// leaves the drawing, touches another text or ends under the thing that moves is a problem
async function renderModels() {
  const withModels = pages.map((f) => [f, [...fs.readFileSync(path.join(setDir, f), "utf8").matchAll(/<!--\s*model\s+([a-z0-9-]+)\s*-->/g)].map((m) => m[1])]).filter(([, l]) => l.length);
  if (!withModels.length) return;
  const ctx = await browser.newContext({ viewport: { width: 480, height: 1400 }, colorScheme: "light", serviceWorkers: "block", reducedMotion: "no-preference" });
  const page = await ctx.newPage(), sheet = await ctx.newPage(), MOMENTS = [.3, .55, .8, 1];
  for (const [f, ids] of withModels) {
    const name = f.replace(/\.view\.html$/, ""), models = {};
    report[name] = { ...(report[name] || {}), models };
    try {
      await page.goto(origin + "/?ui=classic&hub=1&project=" + encodeURIComponent(pid) + "&view=file&file=" + encodeURIComponent("docs/guide/" + f));
      await page.waitForSelector("iframe.html-preview-frame", { timeout: 30000 });
      await page.waitForTimeout(1200);
      const frame = page.frameLocator("iframe.html-preview-frame"), body = frame.locator("body");
      for (const id of ids) {
        const cases = await body.evaluate((_, id) => [...document.querySelectorAll("#m-" + id + ">input")].map((i) => i.id), id), problems = new Set(), shots = [];
        models[id] = { cases: cases.length, problems: [] };
        for (const c of cases) for (const at of MOMENTS) {
          for (const spare of [true, false]) for (const x of await body.evaluate((_, [id, c, at, spare]) => {
            const fig = document.getElementById("m-" + id), svg = fig.querySelector("svg"), out = [];
            fig.style.setProperty("--m-din", spare ? "Verdana,Arial,sans-serif" : ""); if (!spare) fig.style.removeProperty("--m-din");
            document.getElementById(c).checked = true; void fig.offsetWidth;
            for (const a of fig.getAnimations({ subtree: true })) { a.pause(); a.currentTime = at * a.effect.getComputedTiming().endTime; }
            const seen = (e) => { let o = 1; for (let n = e; n && n !== svg.parentElement; n = n.parentElement) { const s = getComputedStyle(n); if (s.display === "none") return 0; o *= +s.opacity; } return o; };
            const box = svg.getBoundingClientRect(), texts = [...svg.querySelectorAll("text")].filter((t) => t.textContent.trim() && seen(t) > .5).map((t) => ({ s: t.textContent.trim(), r: t.getBoundingClientRect() }));
            const over = (a, b, m) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > m && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > m, font = spare ? " (spare font)" : "";
            for (const t of texts) if (t.r.left < box.left - 1 || t.r.right > box.right + 1 || t.r.top < box.top - 1 || t.r.bottom > box.bottom + 1) out.push("\"" + t.s + "\" leaves the drawing" + font);
            texts.forEach((t, i) => { for (const u of texts.slice(i + 1)) if (over(t.r, u.r, 3) && t.s !== u.s) out.push("\"" + t.s + "\" touches \"" + u.s + "\"" + font); });
            const tok = svg.querySelector(".tok"); if (at === 1 && !spare && tok && seen(tok) > .5) for (const t of texts) if (over(t.r, tok.getBoundingClientRect(), 5)) out.push("\"" + t.s + "\" ends under the thing that moves");
            return out;
          }, [id, c, at, spare])) problems.add(c + ": " + x);
          shots.push((await frame.locator("#m-" + id).screenshot()).toString("base64"));
        }
        models[id].problems = [...problems]; if (problems.size) failed++;
        await sheet.setViewportSize({ width: 1960, height: 600 });
        await sheet.setContent('<body style="margin:0;background:#fff;display:grid;grid-template-columns:repeat(4,1fr);gap:18px 20px;padding:12px;align-items:start">' + shots.map((s) => '<img style="width:100%" src="data:image/png;base64,' + s + '">').join(""));
        await sheet.screenshot({ path: path.join(out, name + "-model-" + id + ".png"), fullPage: true });
      }
    } catch (e) { models.error = String(e.message || e).split("\n")[0].slice(0, 300); failed++; }
  }
  await ctx.close();
}
try {
  for (const [tag, width, scheme, grey] of VARIANTS) {
    const ctx = await browser.newContext({ viewport: { width, height: 1400 }, colorScheme: scheme, serviceWorkers: "block", reducedMotion: "reduce" });
    const page = await ctx.newPage();
    for (const f of pages) {
      const name = f.replace(/\.view\.html$/, "");
      report[name] = report[name] || {};
      try {
        await page.setViewportSize({ width, height: 1400 });
        await page.goto(origin + "/?ui=classic&hub=1&project=" + encodeURIComponent(pid) + "&view=file&file=" + encodeURIComponent("docs/guide/" + f));
        await page.waitForSelector("iframe.html-preview-frame", { timeout: 30000 });
        await page.waitForFunction(() => typeof state === "undefined" || !state.openingFilePath, null, { timeout: 30000 }).catch(() => {});
        await page.waitForTimeout(1200);
        const body = page.frameLocator("iframe.html-preview-frame").locator("body");
        // the frame must show the whole page: the window grows until nothing scrolls inside the frame
        for (let i = 0; i < 3; i++) {
          const extra = await body.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
          if (extra <= 0) break;
          await page.setViewportSize({ width, height: page.viewportSize().height + extra + 40 });
          await page.waitForTimeout(400);
        }
        if (grey) await page.addStyleTag({ content: "html{filter:grayscale(1)!important}" });
        await body.screenshot({ path: path.join(out, name + "-" + tag + ".png") });
        const info = await body.evaluate(() => {
          const de = document.documentElement, w = de.clientWidth;
          // closed <details> are opened for the measure, then closed again: what they hide must fit too
          const closed = [...document.querySelectorAll("details:not([open])")];
          for (const d of closed) d.open = true;
          const lab = (e) => (e.className && typeof e.className === "string" ? "." + e.className.split(" ")[0] : e.tagName.toLowerCase()) + ":" + e.textContent.trim().replace(/\s+/g, " ").slice(0, 28);
          // a block spills when its right edge passes the page column (or the window), or the frame it sits in; blocks inside a scroller scroll by design
          const main = document.querySelector("main"), lim = Math.min(w, main ? main.getBoundingClientRect().right : w) + 1;
          const scrolls = (e) => { for (let p = e.parentElement; p && p !== main; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return true; return false; };
          const wide = [...document.querySelectorAll("main *")].filter((e) => { const b = e.getBoundingClientRect(); if (!(b.width > 0) || e.closest("pre,.cr-diagram-scroll,.cr-table-wrap") || scrolls(e)) return false; if (b.right > lim) return true;
            const st = getComputedStyle(e); if (/absolute|fixed/.test(st.position) || st.display === "contents") return false;
            const f = e.parentElement && e.parentElement.closest("td,th,li,.set-rule,.set-node,.set-band,.set-val,.set-link,.set-note,.set-change,details,section,main"); return !!f && f !== e && b.right > f.getBoundingClientRect().right + 1; }).slice(0, 5).map(lab);
          const pathTops = [...document.querySelectorAll(".set-path li")].filter((li) => li.getClientRects().length).map((li) => li.getBoundingClientRect().top);
          // cut text: a labelled block that overflows, or any block in main that hides what spills (overflow hidden/clip, ellipsis, line clamp); pre and diagram scrollers scroll by design
          const named = new Set(document.querySelectorAll(".set-node,.set-val,.set-state,.set-band,.set-link,.set-if,.set-key,.set-rule>[data-key],.set-change li,.set-legend"));
          const hides = (e) => { const s = getComputedStyle(e); return /hidden|clip/.test(s.overflowX + s.overflowY) || s.textOverflow === "ellipsis" || (s.webkitLineClamp && s.webkitLineClamp !== "none"); };
          const clipped = [...document.querySelectorAll("main *, .set-path *")].filter((e) => (named.has(e) || hides(e)) && !e.closest("pre,.cr-diagram-scroll,[hidden],details:not([open]) > :not(summary)") && e.clientWidth > 1 && e.textContent.trim() && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1)).slice(0, 5).map(lab);
          // each wrapped code, path tab name, heading, strong or summary: the index of the first character of every new line
          // (a character's top moves down, inside one text node); a break between two letters is a word cut
          const codes = [...document.querySelectorAll("main :is(code,a), .set-path li>*>span, main :is(h1,h2,h3,strong,summary)")].filter((c) => c.getClientRects().length > 1 || c.getBoundingClientRect().height > 1.6 * parseFloat(getComputedStyle(c).lineHeight || 0)).slice(0, 200).map((c) => {
            const text = c.textContent, breaks = [], r = document.createRange();
            let top = null, i = 0;
            const walk = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
            for (let n = walk.nextNode(); n; n = walk.nextNode()) for (let k = 0; k < n.data.length; k++, i++) {
              if (k === 0) top = null;
              r.setStart(n, k); r.setEnd(n, k + 1);
              const b = r.getBoundingClientRect();
              if (!b.height || /\s/.test(n.data[k])) continue;
              if (top !== null && b.top > top + 2) breaks.push(i);
              top = b.top;
            }
            let whole = false;
            if (c.tagName === "CODE" && breaks.length) {
              let blk = c.parentElement; while (blk && /^inline/.test(getComputedStyle(blk).display)) blk = blk.parentElement;
              const k = c.cloneNode(true); k.style.cssText = "position:absolute;visibility:hidden;white-space:nowrap;left:0;top:0"; c.parentElement.appendChild(k);
              const bs = blk && getComputedStyle(blk), room = blk ? blk.clientWidth - parseFloat(bs.paddingLeft) - parseFloat(bs.paddingRight) : 0;
              whole = room > 0 && k.getBoundingClientRect().width <= room; k.remove();
            }
            return { text, breaks, whole, code: c.tagName === "CODE", link: c.tagName === "A" };
          });
          const cur = document.querySelector(".set-path [aria-current] span"), pathLabel = !cur || (cur.getClientRects().length > 0 && cur.getBoundingClientRect().width >= 24 && cur.scrollWidth <= cur.clientWidth + 1);
          const overflowX = de.scrollWidth > w || wide.length > 0;
          for (const d of closed) d.open = false;
          return { width: w, height: de.scrollHeight, overflowX, wide, clipped, codes, pathTops, pathLabel, background: getComputedStyle(de).getPropertyValue("--cr-bg").trim() || getComputedStyle(document.body).backgroundColor };
        });
        info.cuts = info.codes.flatMap(cutsOf).slice(0, 5);
        delete info.codes;
        info.pathRows = pathRowsOf(info.pathTops);
        delete info.pathTops;
        report[name][tag] = info;
        if (info.overflowX || info.cuts.length || (tag === "480" && (info.pathRows > 2 || info.pathLabel === false))) failed++;
      } catch (e) { report[name][tag] = { error: String(e.message || e).split("\n")[0].slice(0, 300) }; failed++; }
    }
    await ctx.close();
  }
  await renderModels();
} finally {
  await browser.close();
  await new Promise((r) => { reader.server.closeAllConnections?.(); reader.server.close(r); });
  await reader.waitForShutdown?.();
  fs.rmSync(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
}
// --only and --sample render a part of the set: keep the images of the other pages in render.json
const reportFile = path.join(out, "render.json");
let merged = report;
if ((only || sample) && fs.existsSync(reportFile)) { try { merged = { ...JSON.parse(fs.readFileSync(reportFile, "utf8")), ...report }; } catch { /* unreadable: written anew */ } }
fs.writeFileSync(reportFile, JSON.stringify(merged, null, 1));
for (const [name, v] of Object.entries(report)) console.log(name.padEnd(18) + VARIANTS.map(([tag]) => tag + " " + (v[tag] ? v[tag].error ? "FAILED" : v[tag].width + "x" + v[tag].height + (v[tag].overflowX ? " OVERFLOW" : "") + (v[tag].clipped.length ? " clipped:" + v[tag].clipped.length : "") + (v[tag].cuts.length ? " cut:" + v[tag].cuts.length : "") + (tag === "480" && v[tag].pathRows ? " path:" + v[tag].pathRows + (v[tag].pathRows > 2 ? " PATH-ROWS" : "") : "") : "-")).join("  "));
for (const [name, v] of Object.entries(report)) for (const [tag, x] of Object.entries(v)) for (const c of (x && x.cuts) || []) console.log("cut     " + name + "-" + tag + ": " + c);
for (const [name, v] of Object.entries(report)) for (const [id, x] of Object.entries(v.models || {})) { if (id === "error") console.log("model   " + name + ": FAILED " + x); else { console.log("model   " + name + "-model-" + id + ".png: " + x.cases + " cases" + (x.problems.length ? ", " + x.problems.length + " problems" : "")); for (const p of x.problems) console.log("cut     " + name + " " + p); } }
console.log("\nImages: " + out + " (" + pages.length + " pages x " + VARIANTS.length + "). Look at each image: the script cannot judge order, contrast or sense.");
process.exit(failed ? 1 : 0);
}

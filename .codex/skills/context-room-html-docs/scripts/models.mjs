// models.mjs: one mechanism drawn as a machine cut in half. models/<id>.model.json in, inline SVG and CSS out, no script:
// each case is a radio button, each movement a CSS animation, so it runs in the reader and in the review.
// Format, parts and limits: references/models.md. check-set.mjs --write-nav writes the blocks; it also runs alone:
//   node models.mjs <set folder>            write each <!-- model <id> --> ... <!-- /model --> block
//   node models.mjs --parts                 the parts, their fields and their states
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const REGION = /<!--\s*model\s+([a-z0-9-]+)\s*-->([\s\S]*?)<!--\s*\/model\s*-->/g;
const W = 480, BORE = 30, WORDS = { en: { again: "Play again", cases: "Cases" }, fr: { again: "Revoir", cases: "Cas" } };
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const r2 = (n) => String(Math.round(n * 100) / 100), pt = (p) => p.map(r2).join(" ");
const PHONE = "M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1C10.6 21 3 13.4 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1z";
const ICON = {
  phone: PHONE, person: "M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM3.5 21c0-4.5 3.8-7 8.5-7s8.5 2.5 8.5 7z",
  file: "M6 2h8l5 5v15H6zM14 2v5h5", screen: "M3 4h18v12H3zM9 20h6v-2H9z", dot: "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z",
  coin: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 3a6 6 0 1 1 0 12 6 6 0 0 1 0-12z", check: "M4 12.5l5 5L20 6.5l-2.5-2.5-8.5 8.5-2.5-2.5z",
  speech: "M3 4h18v12H11l-6 5v-5H3z", cog: "M10 2h4l.6 3 2.6 1.5 2.9-1 2 3.5-2.3 2v3l2.3 2-2 3.5-2.9-1-2.6 1.5-.6 3h-4l-.6-3-2.6-1.5-2.9 1-2-3.5 2.3-2v-3l-2.3-2 2-3.5 2.9 1 2.6-1.5zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  key: "M8 7a5 5 0 1 0 4.7 6.7H15V17h3v-3.3h3V10h-8.3A5 5 0 0 0 8 7zm0 3.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6z", mail: "M2 5h20v14H2zM2 5l10 8 10-8", box: "M3 7l9-4 9 4v10l-9 4-9-4z",
};
const icon = (name, x, y, k = 1, cls = "i") => '<path class="' + cls + '" d="' + (ICON[name] || ICON.dot) + '" transform="translate(' + pt([x - 12 * k, y - 12 * k]) + ")" + (k === 1 ? "" : " scale(" + k + ")") + '"/>';
const TURN = { right: 0, down: 90, left: 180, up: -90 }, STEP = { right: [1, 0], down: [0, 1], left: [-1, 0], up: [0, -1] };
const circle = (x, y, r, cls) => '<circle class="' + cls + '" cx="' + r2(x) + '" cy="' + r2(y) + '" r="' + r + '"/>';
const rect = (x, y, w, h, r, cls, more = "") => '<rect class="' + cls + '" x="' + r2(x) + '" y="' + r2(y) + '" width="' + r2(w) + '" height="' + r2(h) + '" rx="' + r + '"' + more + "/>";
const text = (x, y, s, cls = "t", anchor = "middle") => '<text class="' + cls + '" x="' + r2(x) + '" y="' + r2(y) + '"' + (anchor === "start" ? "" : ' text-anchor="' + anchor + '"') + ">" + esc(s) + "</text>";
// where a label goes around a thing of half-size hw x hh
function beside(x, y, side, hw, hh) {
  return side === "above" ? [x, y - hh - 9, "middle"] : side === "left" ? [x - hw - 9, y + 5.5, "end"] : side === "right" ? [x + hw + 9, y + 5.5, "start"] : [x, y + hh + 20, "middle"];
}

/** Each part: draw(p, name) gives { hollow, back, front, states, start }. A state sets CSS properties on the sub-elements .<name>-<sub>. */
export const PARTS = {
  end: { fields: "at, icon, label, side (above, below, left, right)", about: "where the thing starts or leaves", draw(p, n) {
    const [x, y] = p.at, l = beside(x, y, p.side || "below", 22, 22);
    return { hollow: circle(x, y, 21, "sm-r"), front: (p.icon ? icon(p.icon, x, y, 1.05) : "") + (p.label ? text(l[0], l[1], p.label, "t b " + n + "-l", l[2]) : ""), start: "off", states: { off: { l: { fill: "var(--m-ink)" } }, lit: { l: { fill: "var(--m-call)" } } } };
  } },
  valve: { fields: "at, dir (right, down, left, up)", about: "lets the thing pass, or stays shut", draw(p, n) {
    const leaf = (s) => '<path class="leaf ' + n + (s > 0 ? "-a" : "-b") + '" style="transform-origin:-10px ' + -20 * s + 'px" d="M-12 ' + -22 * s + "C2 " + -23 * s + " 14 " + -13 * s + " 15 0C6 " + -4 * s + " -7 " + -10 * s + " -12 " + -22 * s + 'z"/>';
    const s = (a, f) => ({ a: { transform: "rotate(" + -a + "deg)", fill: f }, b: { transform: "rotate(" + a + "deg)", fill: f } });
    return { hollow: circle(...p.at, 24, "sm-r"), front: '<g transform="translate(' + pt(p.at) + ") rotate(" + (TURN[p.dir] ?? 0) + ')">' + leaf(1) + leaf(-1) + "</g>", start: "shut", states: { shut: s(0, "var(--m-ink)"), open: s(34, "var(--m-ink)"), stuck: s(0, "var(--m-call)") } };
  } },
  cell: { fields: "at, size, label, side", about: "one place: free, taken by another, or mine", draw(p, n) {
    const [x, y] = p.at, [w, h] = p.size || [92, 46], l = beside(x, y, p.side || "right", w / 2, h / 2), inner = (c) => rect(x - w / 2 + 6, y - h / 2 + 6, w - 12, h - 12, 11, c);
    const s = (o, m) => ({ o: { opacity: o }, m: { opacity: m } });
    return { hollow: rect(x - w / 2, y - h / 2, w, h, 16, "sm-r"), front: '<g class="' + n + '-o">' + inner("other") + (p.icon === false ? "" : icon(p.icon || "phone", x, y, .9, "i inv")) + "</g>" + '<g class="' + n + '-m">' + inner("mine") + "</g>" + (p.label ? text(l[0], l[1], p.label, "t s", l[2]) : ""), start: "free", states: { free: s(0, 0), taken: s(1, 0), mine: s(0, 1) } };
  } },
  tap: { fields: "at, in (the side it enters by), a, b (the two ways out)", about: "sends the thing one way or the other", draw(p, n) {
    const [x, y] = p.at, [ix, iy] = STEP[p.in || "left"], way = (d) => "M" + ix * 24 + " " + iy * 24 + "L0 0L" + STEP[d][0] * 24 + " " + STEP[d][1] * 24;
    return { front: '<g transform="translate(' + pt(p.at) + ')">' + circle(0, 0, 25, "brass") + '<path class="bore ' + n + '-a" d="' + way(p.a || "right") + '"/><path class="bore ' + n + '-b" d="' + way(p.b || "down") + '"/></g>', start: "a", states: { a: { a: { opacity: 1 }, b: { opacity: 0 } }, b: { a: { opacity: 0 }, b: { opacity: 1 } } } };
  } },
  dial: { fields: "at, r, max (one turn), limit, unit; op sweep", about: "a delay with its limit; the hatched part is too late", draw(p, n) {
    const [x, y] = p.at, r = p.r || 66, max = +p.max || 60, lim = +p.limit, on = (v, q) => { const a = v / max * 2 * Math.PI; return [x + Math.sin(a) * q, y - Math.cos(a) * q]; };
    const pie = (a, b, q) => "M" + pt([x, y]) + "L" + pt(on(a, q)) + "A" + [q, q, 0, b - a > max / 2 ? 1 : 0, 1].join(" ") + " " + pt(on(b, q)) + "Z";
    let ticks = ""; for (let i = 0; i < 12; i++) ticks += "M" + pt(on(max / 12 * i, r - 1)) + "L" + pt(on(max / 12 * i, r - (i % 3 ? 6 : 10)));
    const m = on(lim + (max - lim) / 2, r * .62), nine = Math.abs(lim / max - .75) < .02;
    return { hollow: circle(x, y, r, "sm-r"), back: '<path class="late" d="' + pie(lim, max - .001, r - 1) + '"/><circle class="sweep ' + n + '-s" cx="' + x + '" cy="' + y + '" r="' + r / 2 + '" stroke-width="' + r + '" pathLength="' + max + '" transform="rotate(-90 ' + pt([x, y]) + ')"/><path class="tick" d="' + ticks + '"/><path class="limit" d="M' + pt([x, y]) + "L" + pt(on(lim, r)) + '"/>',
      front: '<g class="' + n + '-k">' + circle(x, y - r, 16, "knob") + "</g>" + text(m[0], m[1] + (nine ? 9 : 5), lim + (p.unit ? " " + p.unit : ""), "t b halo"), dial: { x, y, r, max }, start: "zero", states: { zero: { s: { "stroke-dasharray": "0 " + max }, k: { opacity: 0 } } } };
  } },
  room: { fields: "at, size, states { name: [line, line] }, good (the state in green, or a list), bad (the state in red)", about: "a record or a screen: its text changes with its state", draw(p, n) {
    const [x, y] = p.at, [w, h] = p.size || [150, 64], names = Object.keys(p.states || {}), states = {}, good = [].concat(p.good || []);
    let front = p.good || p.bad ? rect(x - w / 2 + 1.5, y - h / 2 + 1.5, w - 3, h - 3, 11, "fill " + n + "-f") : "";
    names.forEach((s, i) => {
      const lines = [].concat(p.states[s]), top = y + 6 - (lines.length - 1) * 10.5;
      front += '<g class="' + n + "-" + i + (good.includes(s) || s === p.bad ? " on" : "") + '">' + lines.map((t, j) => text(x, top + j * 21, t, j ? "t s" : "t b")).join("") + "</g>";
      states[s] = { f: { opacity: good.includes(s) || s === p.bad ? 1 : 0, fill: s === p.bad ? "var(--m-call)" : "var(--m-yes)" } };
      names.forEach((_, j) => { states[s][j] = { opacity: +(i === j) }; });
      if (!p.good && !p.bad) delete states[s].f;
    });
    return { hollow: rect(x - w / 2, y - h / 2, w, h, 12, "sm-r"), front, start: names[0], states };
  } },
  door: { fields: "at, dir (the way it blocks)", about: "a lock: only the key opens it", draw(p, n) {
    const s = (o, t, f) => ({ d: { opacity: o, transform: "translateY(" + t + "px)" }, h: { fill: f } });
    return { front: '<g transform="translate(' + pt(p.at) + ") rotate(" + (TURN[p.dir] ?? 0) + ')"><g class="' + n + '-d">' + rect(-13, -21, 26, 42, 4, "leaf") + '<path class="' + n + '-h" d="M0 -8a5 5 0 0 1 2.8 9.1L4.5 9h-9l1.7-7.9A5 5 0 0 1 0 -8z"/></g></g>', start: "shut", states: { shut: s(1, 0, "var(--m-hollow)"), open: s(0, 26, "var(--m-hollow)"), stuck: s(1, 0, "var(--m-call)") } };
  } },
  key: { fields: "from, to", about: "the proof that opens a door; states: none, cut, sent, used", draw(p, n) {
    const at = (q) => "translate(" + q.map((v) => r2(v) + "px").join(",") + ")", d = "M-9 0a7 7 0 1 1 -14 0a7 7 0 1 1 14 0M-9 0H16M8 0v8M14 0v8";
    const s = (o, q) => ({ k: { opacity: o, transform: at(q) } });
    return { top: '<g class="' + n + '-k"><path class="keyw" d="' + d + '"/><path class="keyl" d="' + d + '"/></g>', start: "none", states: { none: s(0, p.from), cut: s(1, p.from), sent: s(1, p.to), used: s(0, p.to) } };
  } },
  tank: { fields: "at (top centre), size, label; op fill", about: "a quantity that counts by whole units", draw(p, n, id) {
    const [x, y] = p.at, [w, h] = p.size || [56, 82], c = id + "-" + n;
    return { hollow: rect(x - w / 2, y - 8, w, h + 8, 20, "sm-r"), back: '<clipPath id="' + c + '">' + rect(x - w / 2 + 1, y - 7, w - 2, h + 6, 19, "c") + '</clipPath><g clip-path="url(#' + c + ')">' + rect(x - w / 2, y - 8, w, h + 8, 0, "liquid " + n + "-f", ' style="transform-origin:0 ' + r2(y + h) + 'px"') + "</g>", front: p.label ? text(x, y + h / 2 + 6, p.label, "t b halo " + n + "-l") : "", start: "empty", states: { empty: { f: { transform: "scaleY(0)" }, l: { opacity: .3 } }, full: { f: { transform: "scaleY(1)" }, l: { opacity: 1 } } } };
  } },
  gate: { fields: "at, dir (the way of the thing), label, side", about: "one check: it slides away, or it stops the thing", draw(p, n) {
    const flat = p.dir === "right" || p.dir === "left", [x, y] = p.at, [w, h] = flat ? [24, 46] : [46, 24], l = beside(x, y, p.side || (flat ? "below" : "right"), w / 2 + 2, h / 2 + 2), out = flat ? "translate(0,-42px)" : "translate(-42px,0)";
    const s = (t, f, o, k, c) => ({ g: { transform: t }, f: { fill: f }, y: { opacity: o }, n: { opacity: k }, l: { fill: c } });
    return { front: '<g class="' + n + '-g">' + rect(x - w / 2, y - h / 2, w, h, 5, "leaf " + n + "-f") + icon("check", x, y, .8, "i inv " + n + "-y") + '<path class="no ' + n + '-n" d="M-5 -5L5 5M5 -5L-5 5" transform="translate(' + pt(p.at) + ')"/></g>' + (p.label ? text(l[0], l[1], p.label, "t s " + n + "-l", l[2]) : ""), start: "shut", states: { shut: s("translate(0,0)", "var(--m-ink)", 0, 0, "var(--m-ink)"), open: s(out, "var(--m-yes)", 1, 0, "var(--m-ink)"), stuck: s("translate(0,0)", "var(--m-call)", 0, 1, "var(--m-call)") } };
  } },
  plug: { fields: "at (the tip), dir (where the head is), label, size", about: "a link between two things: in or out", draw(p, n) {
    const [x, y] = p.at, [dx, dy] = STEP[p.dir || "up"], w = p.size || 124, L = 74, hx = x + dx * (L + (dx ? w / 2 - 18 : 0)), hy = y + dy * L;
    return { hollow: '<path class="sm-c" style="--d:26px" d="M' + pt([x, y]) + "L" + pt([x + dx * (L - 12), y + dy * (L - 12)]) + '"/>', front: '<g class="' + n + '-p">' + (dx ? rect(Math.min(x, hx), y - 9, Math.abs(hx - x), 18, 4, "brass") : rect(x - 9, Math.min(y, hy), 18, Math.abs(hy - y), 4, "brass")) + rect(hx - w / 2, hy - 18, w, 36, 8, "brass") + text(hx, hy + 5.5, p.label || "", "t s on-brass") + "</g>", start: "in", states: { in: { p: { transform: "translate(0,0)" } }, out: { p: { transform: "translate(" + dx * 44 + "px," + dy * 44 + "px)" } } } };
  } },
  lamp: { fields: "at, label", about: "what a screen says, true or not", draw(p, n) {
    const [x, y] = p.at;
    return { front: circle(x, y, 7, "lamp " + n + "-l") + text(x + 14, y + 5.5, p.label || "", "t s", "start"), start: "on", states: { on: { l: { fill: "var(--m-yes)" } }, off: { l: { fill: "var(--m-hollow)" } } } };
  } },
  shape: { fields: "at, svg (paths and rects around 0,0, with the classes of model.css: leaf, brass, i, other, mine), states { name: { css property: value } }", about: "a part you draw yourself, when no other part has the right form", draw(p, n) {
    const names = Object.keys(p.states || {}), svg = String(p.svg || "");
    if (/<(?:script|style|image|use|foreignObject)|\son\w+=|#[0-9a-f]{3,8}\b|rgb/i.test(svg)) throw new Error("shape " + n + ": paths, rects and circles only, and no fixed colour");
    return { front: '<g transform="translate(' + pt(p.at) + ')"><g class="' + n + '-g">' + svg + "</g></g>", start: names[0], states: Object.fromEntries(names.map((s) => [s, { g: p.states[s] }])) };
  } },
  text: { fields: "at, text, anchor (start, middle, end), strong, states { name: text }", about: "a name on the drawing", draw(p, n) {
    const [x, y] = p.at, cls = p.strong === false ? "t s" : "t b", names = Object.keys(p.states || {});
    if (!names.length) return { front: text(x, y, p.text, cls, p.anchor || "middle"), states: {} };
    return { front: names.map((s, i) => text(x, y, p.states[s], cls + " " + n + "-" + i, p.anchor || "middle")).join(""), start: names[0], states: Object.fromEntries(names.map((s, i) => [s, Object.fromEntries(names.map((_, j) => [j, { opacity: +(i === j) }]))])) };
  } },
};

// a polyline with round corners: its path, its length, and the distance of each of its points
function route(points, r = 22) {
  const p = points.filter((q, i) => !i || q[0] !== points[i - 1][0] || q[1] !== points[i - 1][1]), at = [0];
  let d = "M" + pt(p[0]), len = 0, from = p[0];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  for (let i = 1; i < p.length; i++) {
    const [a, b, c] = [p[i - 1], p[i], p[i + 1]];
    if (!c || Math.abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) < .01) { d += "L" + pt(b); len += dist(from, b); at.push(len); from = b; continue; }
    const u = dist(a, b), v = dist(b, c), k = Math.min(r, u / 2, v / 2), s = [b[0] + (a[0] - b[0]) / u * k, b[1] + (a[1] - b[1]) / u * k], e = [b[0] + (c[0] - b[0]) / v * k, b[1] + (c[1] - b[1]) / v * k];
    len += dist(from, s); let q = s, arc = 0;
    for (let j = 1; j <= 24; j++) { const t = j / 24, n = [0, 1].map((o) => (1 - t) ** 2 * s[o] + 2 * t * (1 - t) * b[o] + t * t * e[o]); arc += dist(q, n); q = n; }
    d += "L" + pt(s) + "Q" + pt(b) + " " + pt(e); at.push(len + arc / 2); len += arc; from = e;
  }
  return { d, len, of: (q) => at[p.findIndex((o) => o[0] === q[0] && o[1] === q[1])] };
}

/** The numbers of a model come from its facts: "{max}", "{price*2}" or "{max+1}" in any text or field. */
function withFacts(spec) {
  const facts = spec.facts || {}, fill = (v) => typeof v === "string" ? v.replace(/\{([a-z]\w*)(?:([*+-])(\d+))?\}/gi, (whole, k, op, n) => !(k in facts) ? whole : !op ? facts[k].value : op === "*" ? facts[k].value * n : +facts[k].value + (op === "+" ? 1 : -1) * n) : Array.isArray(v) ? v.map(fill) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)])) : v;
  return { ...fill({ ...spec, facts: undefined }), facts };
}

/** One model: { html, errors, warnings, spec }. home(id) gives the address of a rule ID from the page that shows the model. */
export function buildModel(raw, lang = "en", home = (id) => "#" + id.toLowerCase()) {
  const errors = [], warnings = [], spec = withFacts(raw), id = spec.id, T9 = WORDS[lang] || WORDS.en, points = spec.points || {}, H = +spec.height || 320;
  const bad = (m) => errors.push(m), point = (q, where) => { if (Array.isArray(q)) return q; if (points[q]) return points[q]; if (spec.parts?.[q]?.at) return spec.parts[q].at; bad(where + ": no point or part \"" + q + "\""); return [0, 0]; };
  if (!/^[a-z][a-z0-9-]*$/.test(id || "")) return { html: "", errors: ["id: lower-case letters, digits and hyphens"], warnings };
  const cases = spec.cases || [], parts = {}, layers = { hollow: "", back: "", front: "", top: "" };
  if (!spec.question) bad("question: the one question this model answers");
  if (cases.length < 2) bad("cases: 2 at least. With one case, write steps");
  if (cases.length > 4) bad("cases: 4 at most. Make a second model");
  for (const [n, p] of Object.entries(spec.parts || {})) {
    const kind = PARTS[p.is]; if (!kind) { bad("part " + n + ": no kind \"" + p.is + "\" (node models.mjs --parts)"); continue; }
    const q = { ...p }; for (const k of ["at", "from", "to"]) if (k in q) q[k] = point(q[k], "part " + n);
    if (!q.at && p.is !== "key") { bad("part " + n + ": no \"at\""); continue; }
    try { parts[n] = { ...kind.draw(q, n, id), is: p.is }; } catch (e) { bad("part " + n + ": " + e.message); continue; }
    if (p.start && !parts[n].states[p.start]) bad("part " + n + ": no state \"" + p.start + "\"");
    if (p.start) parts[n].start = p.start;
    for (const k in layers) layers[k] += parts[n][k] || "";
  }
  const rooms = Object.values(spec.parts || {}).filter((p) => p.is === "room").map((p) => point(p.at, "room")); // a room takes the thing in
  const moving = Object.values(spec.parts || {}).filter((p) => !["text", "end", "lamp"].includes(p.is)).length;
  if (moving > 8) warnings.push("model-size: " + moving + " working parts: more than 8 is two mechanisms. Split the model");
  layers.hollow = (spec.canals || []).map((c) => '<path class="sm-c" d="' + route(c.map((q) => point(q, "canals"))).d + '"/>').join("") + layers.hollow;
  // ---- the cases
  const css = [], sel = (c, s) => "#" + id + "-" + c + ":checked~.set-stage " + s, tell = [], flows = [], radios = [];
  const prop = (o) => Object.entries(o).map(([k, v]) => k + ":" + v).join(";");
  for (const [n, p] of Object.entries(parts)) for (const [s, o] of Object.entries(p.states[p.start] || {})) css.push("#m-" + id + " ." + n + "-" + s + "{" + prop(o) + "}");
  for (const [ci, c] of cases.entries()) {
    const where = "case " + (c.id || ci + 1); if (!/^[a-z][a-z0-9-]*$/.test(c.id || "")) { bad(where + ": id"); continue; }
    if (!c.label) bad(where + ": label"); if (!c.end) bad(where + ": end, the sentence that says what happened");
    const names = c.path || [], way = names.length > 1 ? route(names.map((q) => point(q, where))) : null, dist = (q) => way.of(point(q, where)) / way.len * 100;
    const tracks = {}, state = {}, says = []; let t = .3, here = 0;
    const put = (key, k, time, v, ease) => { const l = ((tracks[key] ??= {})[k] ??= []); l.push([time, v, ease]); };
    const now = {}; for (const n in parts) { state[n] = c.start?.[n] || parts[n].start; now[n] = structuredClone(parts[n].states[state[n]] || {}); if (c.start?.[n] && !parts[n].states[c.start[n]]) bad(where + ": " + n + " has no state \"" + c.start[n] + "\""); }
    for (const n in c.start || {}) if (!parts[n]) bad(where + ": no part \"" + n + "\"");
    const first = structuredClone(now), change = (n, next, d, ease) => { for (const s in next) for (const k in next[s]) { const was = now[n][s]?.[k]; if (was === next[s][k]) continue; const l = tracks["." + n + "-" + s]?.[k]; if (!l) put("." + n + "-" + s, k, 0, was); put("." + n + "-" + s, k, t, was, ease); put("." + n + "-" + s, k, t + d, next[s][k]); (now[n][s] ??= {})[k] = next[s][k]; } };
    if (way) { put(".tok", "offset-distance", 0, "0%"); put(".flow-" + c.id, "stroke-dashoffset", 0, 100); }
    const run = (op) => {
      const [verb, a, b, d] = op;
      if (verb === "go") { if (!way) { bad(where + ": go needs a path"); return; } const to = dist(a); if (!(to >= here)) { bad(where + ": \"" + a + "\" is not further on the path"); return; } const s = +b || Math.max(.35, (to - here) / 100 * way.len / 210); put(".tok", "offset-distance", t, r2(here) + "%"); put(".flow-" + c.id, "stroke-dashoffset", t, r2(100 - here)); t += s; put(".tok", "offset-distance", t, r2(to) + "%"); put(".flow-" + c.id, "stroke-dashoffset", t, r2(100 - to)); here = to;
        const end = point(a, where); if (rooms.some((q) => q[0] === end[0] && q[1] === end[1])) { put(".tok", "opacity", 0, 1); put(".tok", "opacity", Math.max(0, t - .2), 1); put(".tok", "opacity", t, 0); } }
      else if (verb === "wait") t += +a || .5;
      else if (verb === "say") says.push([t, a]);
      else if (verb === "set") { if (!parts[a]?.states[b]) { bad(where + ": set " + a + " " + b + ": no such state" + (parts[a] ? " (" + Object.keys(parts[a].states).join(", ") + ")" : "")); return; } change(a, parts[a].states[b], d || .25); t += d || .25; }
      else if (verb === "sweep") { const D = parts[a]?.dial, v = +b; if (!D || !(v >= 0 && v <= D.max)) { bad(where + ": sweep needs a dial and a value from 0 to its max"); return; } const s = +d || .6 + v / D.max * 2.2, x = v / D.max * 2 * Math.PI;
        css.push(sel(c.id, "." + a + "-k") + "{opacity:1;transform:translate(" + r2(Math.sin(x) * D.r) + "px," + r2((1 - Math.cos(x)) * D.r) + "px)}"); (parts[a].knobs ??= []).push([c.id, v, D]);
        change(a, { s: { "stroke-dasharray": r2(v) + " " + D.max } }, s, "linear"); t += s; }
      else if (verb === "fill") { if (parts[a]?.is !== "tank") { bad(where + ": fill needs a tank"); return; } const s = +d || .3 + b * .9; change(a, { l: { opacity: 1 } }, .15); change(a, { f: { transform: "scaleY(" + (b > 0 ? Math.max(.1, +b) : 0) + ")" } }, s, "linear"); t += s; }
      else if (verb === "with") { const t0 = t; let z = t; for (const o of op.slice(1)) { t = t0; run(o); z = Math.max(z, t); } t = z; }
      else if (verb === "seq") op.slice(1).forEach(run);
      else bad(where + ": no action \"" + verb + "\" (go, wait, say, set, sweep, fill, with, seq)");
    };
    for (const op of c.play || []) run(op);
    const stop = t + .15, T = t + .6; if (T > 12) warnings.push("model-size: " + where + ": " + r2(T) + " s. Over 12 s the reader leaves");
    if (way) { put(".flow-" + c.id, "opacity", 0, 1); put(".flow-" + c.id, "opacity", stop, 1); put(".flow-" + c.id, "opacity", T, c.keep ? 1 : .28); }
    // captions: one at a time, then the end sentence
    const list = [...says.map(([, s]) => s), c.end || ""];
    list.forEach((s, i) => { const k = ".say-" + c.id + "-" + i, a = i < says.length ? says[i][0] : stop, z = i + 1 < says.length ? says[i + 1][0] : i < says.length ? stop : null; if (i || a > 0) { put(k, "opacity", 0, 0); put(k, "opacity", Math.max(0, a - .01), 0); } put(k, "opacity", a, 1); if (z != null) { put(k, "opacity", z - .01, 1); put(k, "opacity", z, 0); } });
    // to CSS
    for (const n in first) for (const s in first[n]) { const o = {}; for (const k in first[n][s]) if (first[n][s][k] !== parts[n].states[parts[n].start]?.[s]?.[k]) o[k] = first[n][s][k]; if (Object.keys(o).length) css.push(sel(c.id, "." + n + "-" + s) + "{" + prop(o) + "}"); }
    let i = 0;
    for (const [key, props] of Object.entries(tracks)) {
      const stops = new Map(); for (const [k, l] of Object.entries(props)) for (const [time, v, ease] of [...l, [T, l.at(-1)[1]]]) { const at = r2(Math.min(100, time / T * 100)); if (!stops.has(+at)) stops.set(+at, {}); stops.get(+at)[k] = v; if (ease) stops.get(+at)["animation-timing-function"] = ease; }
      const name = id + "-" + c.id + "-" + i++; css.push("@keyframes " + name + "{" + [...stops].sort((a, b) => a[0] - b[0]).map(([at, o]) => at + "%{" + prop(o) + "}").join("") + "}");
      css.push((key.startsWith(".say") ? "#" + id + "-" + c.id + ":checked~.set-tell " : "#" + id + "-" + c.id + ":checked~.set-stage ") + key + "{animation:" + name + " " + r2(T) + "s ease-in-out both}");
    }
    if (way) { css.push(sel(c.id, ".tok") + '{offset-path:path("' + way.d + '");opacity:1}', sel(c.id, ".way-" + c.id) + "{display:inline}"); flows.push('<g class="way way-' + c.id + '"><path class="flow flow-' + c.id + '" d="' + way.d + '" pathLength="100"/></g>'); }
    css.push("#" + id + "-" + c.id + ":checked~.set-tell .tell-" + c.id + "{display:grid}");
    tell.push('<div class="tell-' + c.id + '"><p class="set-case-name">' + esc(c.label) + "</p>" + list.map((s, i) => '<p class="' + (i < says.length ? "" : "set-end ") + "say-" + c.id + "-" + i + '">' + esc(s) + (i < says.length || !c.rule ? "" : ' <a class="set-nobr" href="' + esc(home(c.rule)) + '">' + esc(c.rule) + "</a>") + "</p>").join("") + "</div>");
    radios.push('<input type="radio" name="' + id + '" id="' + id + "-" + c.id + '"' + (ci ? "" : " checked") + '><label for="' + id + "-" + c.id + '">' + esc(c.label) + "</label>");
  }
  // the knob of a dial shows the value of the case
  for (const [n, p] of Object.entries(parts)) for (const [c, v, D] of p.knobs || []) { layers.front += '<g class="way way-' + c + '">' + text(D.x + Math.sin(v / D.max * 2 * Math.PI) * D.r, D.y - Math.cos(v / D.max * 2 * Math.PI) * D.r + 5.5, v, "t s on-brass") + "</g>"; css.push(sel(c, ".way-" + c) + "{display:inline}"); }
  const bodies = (spec.blocks || []).map((b) => { const [x, y, w, h] = b.at; return rect(x, y, w, h, 26, "steel") + rect(x, y, w, h, 26, "", ' fill="url(#' + id + '-h)"') + rect(x, y, w, h, 26, "rim") + (b.name ? text(b.name_at?.[0] ?? x + 18, b.name_at?.[1] ?? y + h - 14, b.name, "t plate", b.anchor || "start") : ""); }).join("");
  const touches = (spec.touch || []).map((o) => { const p = spec.parts?.[o.part], q = p ? point(p.at, "touch") : [0, 0], [w, h] = o.size || p?.size || [60, 60], [dx, dy] = o.shift || [0, 0]; if (!p) bad("touch: no part \"" + o.part + "\""); for (const c of [o.from, o.to]) if (!cases.some((k) => k.id === c)) bad("touch: no case \"" + c + "\""); css.push(sel(o.from, ".on-" + o.from) + "{display:block}"); const c = cases.find((k) => k.id === o.to);
    return '<label class="set-touch on-' + o.from + (w === h ? " set-round" : "") + '" for="' + id + "-" + o.to + '" style="left:' + r2((q[0] + dx - w / 2 - 5) / W * 100) + "%;top:" + r2((q[1] + dy - h / 2 - 5) / H * 100) + "%;width:" + r2((w + 10) / W * 100) + "%;height:" + r2((h + 10) / H * 100) + '%"><span>' + esc(c?.label || "") + "</span></label>"; }).join("");
  const mover = cases.some((c) => (c.path || []).length > 1) ? '<g class="tok">' + circle(0, 0, 17, "ball") + icon(spec.token || "phone", 0, 0, .9, "i inv") + "</g>" : "";
  const svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(spec.question || "") + '"><defs><pattern id="' + id + '-h" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path class="hatch" d="M0 0V9"/></pattern><g id="' + id + '-c">' + layers.hollow + '</g><mask id="' + id + '-m" maskUnits="userSpaceOnUse" x="0" y="0" width="' + W + '" height="' + H + '"><use href="#' + id + '-c" class="white"/></mask></defs>'
    + bodies + '<use href="#' + id + '-c" class="edge"/><use href="#' + id + '-c" class="cut"/><g mask="url(#' + id + '-m)"><use href="#' + id + '-c" class="lit" x="2.5" y="4"/></g>' + layers.back + flows.join("") + layers.front + mover + layers.top + "</svg>";
  const html = '<figure class="set-model" id="m-' + id + '">\n<figcaption>' + esc(spec.question || "") + "</figcaption>\n" + radios.join("\n") + '\n<button type="button" class="set-again">' + T9.again + '</button>\n<div class="set-stage">' + svg + touches + '</div>\n<div class="set-tell">' + tell.join("\n") + "</div>\n<style>" + css.join("\n") + "</style>\n</figure>";
  // what the reader reads: short captions, and no number that nobody owns
  const count = (s) => (String(s || "").match(/\S*[\p{L}\p{N}]\S*/gu) || []).length, texts = [raw.question, ...Object.values(raw.parts || {}).flatMap((p) => [p.label, p.text, ...Object.values(p.states || {}).flat()])];
  for (const c of raw.cases || []) { const says = (c.play || []).flat(9).flatMap((x, i, l) => l[i - 1] === "say" ? [x] : []); texts.push(c.label, c.end, ...says);
    for (const s of says) if (count(s) > 14) warnings.push("model-size: caption of " + count(s) + " words (14 at most): \"" + s.slice(0, 50) + "\"");
    if (count(c.end) > 16) warnings.push("model-size: end of case " + c.id + " has " + count(c.end) + " words (16 at most)");
    if (!c.rule) warnings.push("model-rule: case " + c.id + " names no rule: \"rule\": \"BIL-R03\" gives the link and the watch on its changes"); }
  const known = new Set((raw.examples || []).map(String)), loose = [...new Set(texts.filter(Boolean).flatMap((s) => String(s).replace(/\{[^}]*\}/g, " ").match(/(?<![\p{L}\d-])\d+(?:[.,:]\d+)*/gu) || []))].filter((n) => !known.has(n));
  if (loose.length) warnings.push("model-number: " + loose.join(", ") + " typed by hand: a value of a rule goes in \"facts\" and is written {name}; a value of the example goes in \"examples\"");
  for (const [n, p] of Object.entries(spec.parts || {})) for (const s of p.is === "room" ? Object.values(p.states || {}).flat() : p.is === "plug" ? [p.label || ""] : []) if (s.length * 8.4 > (p.size?.[0] || p.size || (p.is === "plug" ? 124 : 150)) - 8) warnings.push("model-size: \"" + s + "\" is wider than " + n + ": widen the part or shorten the text");
  // the name of a block that a part or a canal hides
  const boxes = Object.entries(spec.parts || {}).filter(([, p]) => p.is !== "text" && p.is !== "lamp").map(([n, p]) => { const [x, y] = point(p.at || p.from, "part " + n), s = p.is === "dial" ? [1.4 * (p.r || 66), 1.4 * (p.r || 66)] : Array.isArray(p.size) ? p.size : [44, 44]; return [n, x - s[0] / 2, p.is === "tank" ? y : y - s[1] / 2, ...s]; });
  for (const c of spec.canals || []) c.slice(1).forEach((q, i) => { const [a, b] = [point(c[i], "canals"), point(q, "canals")]; boxes.push(["a canal", Math.min(a[0], b[0]) - 15, Math.min(a[1], b[1]) - 15, Math.abs(a[0] - b[0]) + 30, Math.abs(a[1] - b[1]) + 30]); });
  for (const b of spec.blocks || []) if (b.name) { const x = b.name_at?.[0] ?? b.at[0] + 18, y = (b.name_at?.[1] ?? b.at[1] + b.at[3] - 14) - 12, w = b.name.length * 7; const hit = boxes.find(([, X, Y, A, B]) => x < X + A && X < x + w && y < Y + B && Y < y + 15); if (hit) warnings.push("model-size: " + hit[0] + " hides the name \"" + b.name + "\": give the block a \"name_at\": [x, y]"); }
  if (Object.values(raw.facts || {}).some((f) => !f || f.value === undefined || !f.rule)) bad("facts: each one is { \"value\": 3, \"rule\": \"BIL-R03\" }");
  return { html, errors, warnings, spec, rules: [...new Set([...Object.values(raw.facts || {}).map((f) => f?.rule), ...(raw.cases || []).map((c) => c.rule)].filter(Boolean))] };
}

/** The model files of a set: { id: { file, raw, error } }. */
export function readModels(dir) {
  const folder = join(dir, "models"), out = {};
  if (!existsSync(folder)) return out;
  for (const f of readdirSync(folder).filter((x) => x.endsWith(".model.json")).sort()) {
    const id = f.slice(0, -11), m = out[id] = { file: "models/" + f };
    try { m.raw = JSON.parse(readFileSync(join(folder, f), "utf8")); if (m.raw.id !== id) m.error = "id is \"" + m.raw.id + "\", the file says \"" + id + "\""; } catch (e) { m.error = "not JSON: " + e.message; }
  }
  return out;
}
/** Where each rule ID has its heading: { "BIL-R03": "bil-refunds.view.html" }. */
export function ruleHomes(dir) {
  const out = {};
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".view.html")).sort()) for (const m of readFileSync(join(dir, f), "utf8").matchAll(/<h[1-4]\b[^>]*\bid="([a-z]{3}-[rsdf]\d\d)"/g)) out[m[1].toUpperCase()] ??= f;
  return out;
}
/** The model as page f shows it: { html, errors, warnings, spec, rules }. */
export const drawModel = (m, f, lang, homes) => m.error ? { html: "", errors: [m.error], warnings: [], rules: [] } : buildModel(m.raw, lang, (id) => (homes[id] && homes[id] !== f ? homes[id] : "") + "#" + id.toLowerCase());
export const block = (id, html) => "<!-- model " + id + " -->\n" + html + "\n<!-- /model -->";
export const langOf = (raw) => /<html[^>]*lang="fr/i.test(raw) ? "fr" : "en";
/** The page with each of its model blocks written; a model with an error keeps its old block. */
export function fillModels(raw, f, models, homes, lang = langOf(raw)) {
  return raw.replace(REGION, (whole, id) => { const m = models[id] && drawModel(models[id], f, lang, homes); return m && !m.errors.length ? block(id, m.html) : whole; });
}

if (process.argv[1] && existsSync(process.argv[1]) && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  const dir = process.argv[2];
  if (dir === "--parts") for (const [n, p] of Object.entries(PARTS)) { const s = p.draw({ at: [0, 0], from: [0, 0], to: [0, 0], states: { before: "", after: "" } }, "x", "x").states; console.log(n.padEnd(6) + " " + p.about + "\n       fields: " + p.fields + "\n       states: " + (/states \{/.test(p.fields) ? "yours" : Object.keys(s).join(", "))); }
  else if (!dir) { console.error("Usage: models.mjs <set folder> | --parts"); process.exit(2); }
  else {
    const models = readModels(dir), homes = ruleHomes(dir), changed = []; let bad = 0;
    for (const [id, m] of Object.entries(models)) for (const e of drawModel(m, "", "en", homes).errors) { bad++; console.error("ERROR   " + m.file + ": " + e); }
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".view.html")).sort()) { const raw = readFileSync(join(dir, f), "utf8"), next = fillModels(raw, f, models, homes); if (next !== raw) { writeFileSync(join(dir, f), next); changed.push(f); } }
    console.log(changed.length ? "models written in " + changed.join(", ") : "models: nothing to change"); process.exit(bad ? 1 : 0);
  }
}

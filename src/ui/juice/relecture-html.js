/** Juice — a changed HTML page inside the review screen (relecture.js holds the bar, the decision and the series).
 * The page shows as a page: cleaned, in the closed frame of the reading screen, in its two versions. No script runs, nothing
 * comes from the Internet. What changed is framed by the module of the classic page (html-review.mjs). A frame can only show
 * what is seen: the rest of the file (script, style, attribute, comment, spaces) is compared here and always named. */
import contextRoomVisualDocumentStyles, { inlineLinkedStyles } from '/assets/ui/visual-document-styles.mjs';
import { htmlAnchorTarget, htmlPreviewDocument, htmlPreviewFrame, normalizedDocumentLinkPath, showHtmlTarget, wireHtmlFrame } from '/assets/ui/html-preview.mjs';
import { mount as wireInteractions, opens, reveal } from '/assets/ui/html-interactions.mjs';
import { LABEL, diffBlocks, drawFrames, extractBlocks, goTo, markAfter, placeOf, stepTo, toggleOld } from '/assets/ui/html-review.mjs';
import { buildExternalReviewBlocks } from '/assets/ui/review-core.mjs';
import { act, api, closeMenu, docUrl, esc, go, keepClicks, plural, toast } from './socle.js';

const fold = value => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const letters = value => fold(value).replace(/[^\p{L}\p{N}]+/gu, '');
const root = document.documentElement, wide = matchMedia('(min-width: 1181px)');
const parse = text => new DOMParser().parseFromString(text, 'text/html');

// ---------- What a frame cannot show ----------
/** In the order of what matters most. */
const NOUNS = { script: 'script', embed: 'embedded frame', hidden: 'hidden block', unseen: 'hidden text', setting: 'page setting', link: 'link', media: 'image', style: 'style', attribute: 'attribute', title: 'page title', comment: 'comment', text: 'unmarked text', tag: 'structure change', space: 'space change' };
const LOUD = new Set(['script', 'embed', 'hidden', 'comment']), CUT = 'script, iframe, frame, object, embed, base, meta[http-equiv=refresh i]';
/** An address outside the project, where an attribute goes and in a style; and a sentence in an attribute. */
const GOES = /^(?:(?:xlink:)?href|src|srcset|poster|action|formaction|data|ping|background|cite)$/i, CALLS = /["'(]\s*(?:(?:https?|wss?|ftp|file):|[\\/]{2})/i, TALK = /(?:\p{L}{2,}[^\p{L}]+){5}\p{L}{2}/u;
/** The name of a heading made of its own words, and the hint of an empty field: they are read on the page. */
const onPage = (el, name, value) => name === 'id' ? letters(el.textContent).startsWith(letters(value)) : name === 'placeholder' && el.localName === 'input' && el.type !== 'hidden' && !el.getAttribute('value');
const bare = text => text.replace(/data:(?:image|font|audio|video)\/[^\s"'()<>]*|https?:\/\/www\.w3\.org\/[^\s"'()<>]*/gi, '');
const far = value => bare(value).replace(/[\0-\x08\x0e-\x1f]/g, '').split(/[,\s]+/).some(part => /^(?!cr:)(?:[a-z][a-z0-9+.-]*:|[\\/]{2})/i.test(part));
/** Every piece of a page that is not a block: { kind, text, el, loud }. It is read before anything is taken out. `loud`: it is
 * named even in a new page or a new block, where all the rest is simply new. */
function pieces(doc) {
  const out = [], add = (kind, text, el, loud) => out.push({ kind, text, el, loud: loud || LOUD.has(kind) });
  const walk = node => {
    for (const one of node.childNodes) {
      if (one.nodeType === 3) add(one.data.trim() ? 'text' : 'space', one.data, node);
      else if (one.nodeType === 8) add('comment', '<!--' + one.data + '-->', node);
      else if (one.nodeType === 10) add('setting', '<!doctype ' + [one.name, one.publicId, one.systemId].filter(Boolean).join(' ') + '>', node);
      if (one.nodeType !== 1) continue;
      const tag = one.localName, head = one.parentNode === doc.head;
      const whole = tag === 'script' ? 'script' : /^(?:iframe|frame|object|embed)$/.test(tag) ? 'embed' : tag === 'style' || tag === 'link' && /stylesheet/i.test(one.rel) ? 'style' : /^(?:link|meta|base)$/.test(tag) ? 'setting' : tag === 'title' && head ? 'title' : /^(?:template|noscript)$/.test(tag) ? 'hidden' : '';
      if (whole) { add(whole, one.outerHTML, node, tag === 'base' || (tag === 'meta' ? /^refresh$/i.test(one.httpEquiv) : tag !== 'title' && CALLS.test(bare(one.outerHTML)))); continue; }
      const page = /^(?:html|head|body)$/.test(tag);
      if (!page) add('tag', '<' + tag + '>', one);
      for (const { name, value } of one.attributes) {
        const kind = /^on/i.test(name) ? 'script' : page ? 'setting' : /^(?:style|class)$/.test(name) ? 'style' : /href$/.test(name) ? 'link' : /^(?:src|srcset|poster)$/.test(name) ? 'media' : 'attribute';
        add(kind, '<' + tag + ' ' + name + '="' + value + '">', one, GOES.test(name) ? far(value) : /(?:url|image-set)\(/i.test(value) && CALLS.test(bare(value)) || kind === 'attribute' && TALK.test(value) && !onPage(one, name, value));
      }
      walk(one);
      if (!page) add('tag', '</' + tag + '>', one);
    }
  };
  walk(doc);
  return out;
}
/** What the app reads itself (the place of a menu, the card of the document) and a hidden sign without a word: nothing to tell a reader.
 * Only a mark of one word and a card of single values: a sentence in one of them is told. */
const MARK = /^<!--(?: \/?nav(?: [\w-]{1,24})? |\s*context_room:(?:\n[ \t]+(?:[\w-]+:|-)[ \t]*(?:\[\]|[\w./:-]*))*\s*)-->$/;
const plain = ({ kind, old, now }) => [old, now].every(text => !text || (kind === 'comment' ? MARK.test(text) : kind === 'unseen' && !/\p{L}{2}/u.test(text)));
const byKind = (x, y) => Object.keys(NOUNS).indexOf(x.kind) - Object.keys(NOUNS).indexOf(y.kind);
/** Adds to `rows` what two lists of pieces have not in common: { kind, old, now }. True: something changed. */
function differ(was, is, rows, order = true) {
  const counts = new Map(), key = p => p.kind + '\0' + p.text, from = rows.length;
  for (const p of was) counts.set(key(p), (counts.get(key(p)) || 0) + 1);
  const extra = is.filter(p => { const n = counts.get(key(p)); if (n) counts.set(key(p), n - 1); return !n; });
  const lost = was.toReversed().filter(p => { const n = counts.get(key(p)); if (n) counts.set(key(p), n - 1); return n; }).reverse();
  for (const kind of Object.keys(NOUNS)) {
    const one = lost.filter(p => p.kind === kind), two = extra.filter(p => p.kind === kind);
    for (let i = 0; i < Math.max(one.length, two.length); i++) rows.push({ kind, old: one[i]?.text || '', now: two[i]?.text || '', loud: one[i]?.loud || two[i]?.loud });
  }
  // The same pieces in another order.
  const at = order && rows.length === from ? was.findIndex((p, i) => key(p) !== key(is[i])) : -1;
  if (at >= 0) { const kind = was[at].kind === 'mark' ? is[at].kind : was[at].kind; rows.push({ kind: NOUNS[kind] ? kind : 'tag', old: was[at].text, now: is[at].text }); }
  return rows.length > from;
}
/** The rows of what changed outside the marks, and the marks: { ops, units, rows }. */
function compare(before, after, drawn) {
  const sides = [before, after].map((text, n) => {
    const doc = parse(text), all = pieces(doc);
    doc.querySelectorAll(CUT).forEach(node => node.remove());
    const seen = extractBlocks(parse(drawn[n]));
    let blocks = extractBlocks(doc);
    // The page on screen has not the blocks of its source: it is marked as shown, and its whole source is compared.
    const known = blocks.length === seen.length;
    if (!known) blocks = seen;
    const owner = new Map(known ? blocks.map((block, i) => [block.el, i]) : []);
    const of = el => { if (!el || el.nodeType !== 1) return -1; if (!owner.has(el)) owner.set(el, of(el.parentNode)); return owner.get(el); };
    const inside = blocks.map(() => []), outside = [];
    for (const piece of all) { const i = of(piece.el); (i < 0 ? outside : inside[i]).push(piece); if (i >= 0 && outside.at(-1)?.block !== i) outside.push({ kind: 'mark', block: i }); }
    return { blocks, inside, outside, known };
  });
  const [a, b] = sides, { ops, units } = diffBlocks(a.blocks, b.blocks), rows = [];
  const row = (kind, old, now) => rows.push({ kind, old, now });
  ops.forEach(op => {
    const was = a.inside[op.a] || [], is = b.inside[op.b] || [];
    if (op.type !== 'same' && op.type !== 'changed') { differ(was.filter(p => LOUD.has(p.kind)), is.filter(p => p.loud), rows); return; }
    const same = op.type === 'same', named = p => !(same ? /^(?:text|space)$/ : /^(?:text|space|tag)$/).test(p.kind);
    const found = differ(was.filter(named), is.filter(named), rows);
    if (!same) return;
    const one = a.blocks[op.a].el, two = b.blocks[op.b].el;
    if (a.known && b.known && one.textContent !== two.textContent) row('space', one.textContent, two.textContent);
    else if (a.known && b.known && !found && one.outerHTML !== two.outerHTML) row('tag', one.outerHTML, two.outerHTML);
  });
  // Around the blocks. What only holds added or removed blocks came or left with them.
  const streams = [[a, 'a'], [b, 'b']].map(([side, name]) => {
    const paired = new Map(ops.flatMap((op, i) => 'a' in op && 'b' in op ? [[op[name], i]] : [])), kept = new Set(), near = new Set();
    side.blocks.forEach(({ el }, i) => { for (let up = el.parentNode; up?.nodeType === 1; up = up.parentNode) (paired.has(i) ? kept : near).add(up); });
    return side.outside.flatMap(p => p.kind === 'mark' ? [{ kind: 'mark', text: paired.has(p.block) ? '#' + paired.get(p.block) : '!' }] : side.known && near.has(p.el) && !kept.has(p.el) && !p.loud ? p.kind === 'space' ? [] : [{ kind: 'mark', text: '!' }] : [p]);
  });
  differ(...streams.map(list => list.filter(p => p.kind !== 'space' && p.text !== '!')), rows);
  const [gapsA, gapsB] = streams.map(list => {
    const gaps = new Map();
    let last = '^', blank = '';
    for (const p of [...list, { kind: 'mark', text: '$' }]) {
      if (p.kind === 'space') { blank += p.text; continue; }
      if (last !== '!' && p.text !== '!') { const key = last + '\0' + p.text; gaps.set(key, (gaps.has(key) ? gaps.get(key) + '\0' : '') + blank); }
      last = p.text; blank = '';
    }
    return gaps;
  });
  for (const [key, was] of gapsA) if (gapsB.has(key) && gapsB.get(key) !== was) row('space', was, gapsB.get(key));
  if (before.includes('\r') !== after.includes('\r')) row('space', before.includes('\r') ? '\r\n' : '\n', after.includes('\r') ? '\r\n' : '\n');
  return { ops, units, rows };
}
const capital = text => text[0].toUpperCase() + text.slice(1);
/** Two texts, cut around the place where they differ. */
function around(old, now, room = 30, most = 160) {
  let from = 0;
  if (old && now) while (from < old.length && old[from] === now[from]) from++;
  from = Math.max(0, from - room);
  return [old, now].map(text => text && (from ? '…' : '') + text.slice(from, from + most) + (text.length > from + most ? '…' : ''));
}
/** A long line: from the first to the last place where it differs, and never cut in silence. */
function part(text, other = '') {
  if (text.length <= 400) return text;
  const most = Math.min(text.length, other.length);
  let from = 0, to = 0;
  while (from < most && text[from] === other[from]) from++;
  while (to < most - from && text.at(-1 - to) === other.at(-1 - to)) to++;
  from = Math.max(0, from - 80);
  const end = text.length - to + 80;
  return (from ? '…' : '') + capped(text.slice(from, end), 4000) + (end < text.length ? '…' : '');
}
const capped = (text, most) => text.length > most ? text.slice(0, most) + '… (' + (text.length - most) + ' more characters)' : text;
/** A page written on a few long lines, cut at its tags and at the end of its sentences. */
const spread = text => text.replace(/>(?=[^\n])/g, '>\n').replace(/([^\n])</g, '$1\n<').replace(/[.;!?}] (?=[^\n])/g, '$&\n');
const changedLines = (before, after) => buildExternalReviewBlocks(before, after).filter(block => block.kind === 'change').map(block => ['del', 'add'].map(type => block.rows.filter(row => row.type === type).map(row => row.line)));
/** The same for thousands of lines: after a difference, up to the nearest place where two lines in a row are the same again. */
function manyLines(a, b) {
  const out = [];
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (a[i] === b[j]) { i++; j++; continue; }
    let x = a.length - i, y = b.length - j;
    seek: for (let far = 1; far < Math.min(x + y, 600); far++) for (let n = 0; n <= far; n++) if (i + n < a.length && a[i + n] === b[j + far - n] && a[i + n + 1] === b[j + far - n + 1]) { x = n; y = far - n; break seek; }
    out.push([a.slice(i, i += x), b.slice(j, j += y)]);
  }
  return out;
}
const signed = changes => changes.flatMap(([one, two]) => [...one.map((text, i) => ({ sign: '− ', kind: 'is-del', text, other: two[i] })), ...two.map((text, i) => ({ sign: '+ ', kind: 'is-add', text, other: one[i] }))]);
const blanks = text => text.replace(/\r/g, '␍').replace(/ /g, '·').replace(/\t/g, '→').replace(/\n/g, '↵').replaceAll('\0', ' ');

// ---------- What the page hides ----------
const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true }), inks = new Map();
/** A colour as the browser draws it: [red, green, blue, alpha], each up to 255. */
function rgba(ink) {
  if (!inks.has(ink)) {
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = '#0000'; pen.fillStyle = ink;
    pen.fillRect(0, 0, 1, 1);
    inks.set(ink, [...pen.getImageData(0, 0, 1, 1).data]);
  }
  return inks.get(ink);
}
/** Of a box, what is in the room is nothing, or less than its `share`. */
function thin(box, room, share = 0) {
  const wide = Math.min(box.right, room[2]) - Math.max(box.left, room[0]), high = Math.min(box.bottom, room[3]) - Math.max(box.top, room[1]);
  return wide < 1.5 || high < 2 || wide * high < share * box.width * box.height;
}
/** The texts that nobody sees when the page opens: { kind, text, r }, `r` the change (`rows`: block → change) that holds them.
 * Not displayed, transparent, of the colour of its background, cut, too small, out of the page. What is one click away (a closed
 * detail, another tab) or comes with an animation is read as it will be. A text over another box can be named too: better than not at all. */
function unseen(doc, rows, paper, skip) {
  const win = doc.defaultView, all = selector => [...doc.querySelectorAll(selector)], undo = [], known = new Map(), found = new Map(), range = doc.createRange();
  const seen = el => !el || el.checkVisibility?.({ visibilityProperty: true, checkVisibilityCSS: true }) !== false;
  for (const el of all('details[name]')) { const name = el.getAttribute('name'); el.removeAttribute('name'); undo.push(() => el.setAttribute('name', name)); }
  // The outer ones come first: a detail in a tab, a tab in a detail.
  for (const el of all('details:not([open]), [hidden]')) {
    if (el.hidden && opens(el) && seen(doc.getElementById(el.getAttribute('aria-labelledby')))) { el.hidden = false; undo.push(() => { el.hidden = true; }); }
    if (el.localName !== 'details' || el.open) continue;
    const head = el.querySelector(':scope > summary');
    if (!head || head.textContent.trim() && seen(head)) { el.open = true; undo.push(() => { el.open = false; }); }
  }
  for (const one of doc.getAnimations?.() || []) if (one.playState === 'running' && one.effect?.getComputedTiming().endTime < 10_000) { const at = one.currentTime; one.finish(); undo.push(() => { one.currentTime = at; one.play(); }); }
  /** The title of a column and the same words in its cells, for the narrow screens: one of the two is read. */
  const headed = (el, text) => { const name = letters(text); return name && [...el.closest('th, td')?.closest('table')?.querySelectorAll('th, td *') || []].some(one => letters(one.textContent) === name && seen(one)); };
  /** What an element gives to the texts inside it: how opaque they are, the colour behind them, the room where they can show. */
  const of = el => {
    if (!el) return { ink: 1, back: paper, room: [-win.scrollX, -win.scrollY, win.innerWidth - win.scrollX + 3000, 1e9] };
    if (known.has(el)) return known.get(el);
    const up = of(el.parentElement), it = { ...up }, look = win.getComputedStyle(el), fill = rgba(look.backgroundColor), page = el === doc.body || el === doc.documentElement;
    known.set(el, it);
    it.ink *= look.opacity;
    if (/^rect\((\S+), \1, \1, \1\)/.test(look.clip) || /^(?:inset\((?:[5-9]\d|100)%|circle\(0)/.test(look.clipPath) || /opacity\(0(?:\.0\d*)?\)/.test(look.filter)) it.ink = 0;
    if (look.backgroundImage !== 'none') it.back = null;
    else if (fill[3] > 250) it.back = fill;
    else if (fill[3] && up.back) it.back = up.back.map((v, i) => v + (fill[i] - v) * fill[3] / 255);
    if (/text/.test(look.webkitBackgroundClip || look.backgroundClip)) it.painted = true;
    const ways = [look.overflowX, look.overflowY];
    if (ways.some(way => way !== 'visible')) {
      const box = page ? { left: -win.scrollX, top: -win.scrollY, right: win.innerWidth - win.scrollX, bottom: win.innerHeight - win.scrollY } : el.getBoundingClientRect();
      if (!page && thin(box, up.room)) it.ink = 0;
      const from = [box.left, box.top], to = [box.right, box.bottom], cut = (i, end) => /auto|scroll/.test(ways[i]) ? end * 1e9 : ways[i] === 'visible' ? up.room[end < 0 ? i : i + 2] : end < 0 ? Math.max(up.room[i], from[i]) : Math.min(up.room[i + 2], to[i]);
      it.room = [cut(0, -1), cut(1, -1), cut(0, 1), cut(1, 1)];
    }
    return it;
  };
  const texts = [];
  for (const walk = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT); walk.nextNode();) texts.push(walk.currentNode);
  const unread = nodes => nodes.filter(node => {
    const el = node.parentElement;
    if (!/[^\s\u00ad\u200b-\u200f\u2060\ufeff]/.test(node.data) || el.closest('style, script, noscript') || skip(el)) return false;
    const it = of(el), look = win.getComputedStyle(el), field = el.closest('select, textarea, text'), drawn = el.closest('svg') && !el.closest('foreignObject'), ink = drawn ? look.fill : look.webkitTextFillColor || look.color, tone = rgba(ink), force = it.ink * tone[3] / 255;
    if (!field) range.selectNodeContents(node);
    const faint = force < 0.06 || !drawn && it.back && Math.max(...[0, 1, 2].map(i => Math.abs(tone[i] - it.back[i]))) * force < 20;
    if (it.ink >= 0.06 && seen(field || el) && !thin((field || range).getBoundingClientRect(), it.room, 0.5) && (!faint || it.painted || /^url/.test(ink))) return false;
    return !headed(el, node.data);
  });
  let lost = unread(texts);
  // A page keeps a few labels for the wide screens: on a narrow one they are not a secret. A sentence is told.
  const short = lost.filter(node => !TALK.test(node.data)), frame = win.frameElement;
  if (short.length && win.innerWidth < 1200) {
    const at = [win.scrollX, win.scrollY], again = () => { known.clear(); return frame.offsetWidth; };
    frame.style.setProperty('min-width', '1280px', 'important'); again();
    const still = new Set(unread(short));
    frame.style.removeProperty('min-width'); again(); win.scrollTo(...at);
    lost = lost.filter(node => still.has(node) || !short.includes(node));
  }
  for (const node of lost) {
    const el = node.parentElement;
    let block = el;
    while (block && !rows.has(block)) block = block.parentElement;
    const one = found.get(block || el) || { kind: 'unseen', text: '', r: rows.get(block) };
    one.text = (one.text + ' ' + node.data).replace(/\s+/g, ' ').trim();
    found.set(block || el, one);
  }
  for (const el of all('input[placeholder]')) if (!seen(el)) found.set(el, { kind: 'unseen', text: el.placeholder });
  undo.reverse().forEach(back => back());
  return [...found.values()];
}

// ---------- The two versions ----------
/** For each page, while the app is open: the side, the change and the place that were on screen. */
const prefs = new Map();

/** The tokens of the app, with their values: the page in the frame has its own. */
const frameCss = colour => {
  const box = (line, more = '') => '{border:1px solid ' + line + ';border-radius:8px;' + more + '}', tag = (ink, line, back) => '{color:' + ink + ';border-color:' + line + ';background:linear-gradient(' + back + ',' + back + '),' + colour('--bg-canvas') + '}';
  const green = colour('--state-green'), red = colour('--state-red'), all = '.cr-layer .cr-box';
  return all + box(colour('--tag-changed-line')) + all + '.rewritten{border-width:1px}' + all + '.added' + box(colour('--state-green-line')) + all + '.removed{border:0}' + all + '.was' + box(colour('--line-panel'), 'border-style:dashed;') + all + '.cur{box-shadow:none}'
    + '.cr-layer.flash .cr-box.cur{box-shadow:0 0 0 2px ' + colour('--state-yellow') + '}.cr-was{outline:0}'
    + '.cr-layer .cr-tag{display:inline-flex;align-items:center;box-sizing:border-box;left:auto;right:10px;top:-11px;height:20px;padding:0 8px;border:1px solid;border-radius:999px;font:500 11px/1 system-ui,sans-serif;letter-spacing:0;text-transform:none;cursor:pointer;pointer-events:auto}'
    + '.cr-layer .cr-tag::after{content:"";position:absolute;inset:-11px -10px}.cr-layer .cr-tag:focus-visible{outline:2px solid ' + colour('--state-yellow') + ';outline-offset:2px}'
    + all + ' .cr-tag' + tag(colour('--tag-changed-ink'), colour('--tag-changed-line'), colour('--tag-changed-bg')) + all + '.added .cr-tag' + tag(green, colour('--state-green-line'), colour('--state-green-bg'))
    + all + '.removed .cr-tag' + tag(red, colour('--state-red-line'), colour('--state-red-bg')) + all + '.removed .cr-tag{right:20px;top:calc(50% - 10px)}' + all + '.was .cr-tag{right:10px;top:-11px}' + all + '.was .cr-tag' + tag(colour('--ink-primary'), colour('--line-panel'), colour('--bg-selected'))
    + '.cr-gone{margin:10px 0;padding:10px 100px 10px 14px;border:1px dashed ' + colour('--state-red-line') + ';border-radius:8px;font:400 12px/1.5 system-ui,sans-serif;color:' + colour('--ink-secondary') + ';background:' + colour('--bg-canvas') + '}';
};

/** `shown`: the version to decide is on screen. `changed`: what the bar or the notice says is not the same any more. */
export function openReview(host, { id, file, d, staged, key, read = null, shown, changed }) {
  const { away, after } = d, added = d.kind === 'added' && d.changes, before = d.compared ? d.before : after;
  const single = away || added || before === after, fresh = added || !d.compared && d.changes, sig = key;
  let pref = prefs.get(id + '\n' + file);
  if (pref?.sig !== sig) prefs.set(id + '\n' + file, pref = { sig, mode: pref?.mode || 'after', cur: -1, open: [], place: null });
  host.innerHTML = '<div class="page-sides">' + (single ? ['after'] : ['before', 'after']).map(name => '<section class="page-side" data-version="' + name + '" aria-label="' + (name === 'before' || away ? 'Accepted' : 'Proposed') + ' version"><div class="sbs-head">' + (name === 'before' ? 'Accepted' : 'Proposed') + '</div><div class="page-stage"></div></section>').join('') + '</div>';
  const box = host.firstChild, pane = name => box.querySelector('[data-version="' + name + '"]');
  const make = (name, source) => ({ name, source, node: pane(name), stage: pane(name).lastChild, drawn: '', frame: null, doc: null, opening: {} });
  const now = make('after', away ? before : after), old = single ? null : make('before', before), both = old ? [old, now] : [now];
  let gone = false, theme = '', told = false, leader = null, freed = 0, flash = 0, owed = 0, painted = null, hidden = '', dark = '', visible = new Set();
  const colour = name => getComputedStyle(host).getPropertyValue(name).trim();
  const mode = () => single || pref.mode === 'both' && !wide.matches ? 'after' : pref.mode, front = () => mode() === 'before' ? old : now;

  const view = {
    root: host, main: null, old: null, oldSrc: '', units: [], ops: [], pref, total: 0, css: '',
    tag(unit, u) {
      visible.add(u);
      const word = unit.shown ? 'Before' : LABEL[unit.kind], does = unit.shown ? 'Back to the proposed version' : 'Show the accepted version';
      return '<span class="cr-tag" role="button" tabindex="0" data-cr-u="' + u + '" aria-label="' + word + '. ' + does + '" title="' + does + '">' + word + '</span>';
    },
    paint(boxes) {
      const { layer } = view, html = boxes.join(''), held = layer.contains(view.doc.activeElement) && view.doc.activeElement.dataset.crU;
      if (html !== painted) {
        layer.innerHTML = painted = html;
        if (held) layer.querySelector('[data-cr-u="' + held + '"]')?.focus({ preventScroll: true });
      }
      const unseen = view.units.flatMap((unit, u) => visible.has(u) ? [] : [u]).join();
      visible = new Set();
      if (unseen !== hidden) { hidden = unseen; if (told) changed(); }
    },
  };

  // `read`: a proposal gives the files of the page in its own two versions, never those of the project.
  const from = side => read ? key + '\n' + side.name : id;
  const textOf = side => htmlPreviewDocument(side.source, { theme: 'context-room', styles: contextRoomVisualDocumentStyles(getComputedStyle(host)), links: parsed => inlineLinkedStyles(parsed, file, {
    hosted: false, project: from(side), resolve: normalizedDocumentLinkPath, read: (query, project) => read ? read(new URLSearchParams(query).get('path'), side === old || away ? 'before' : 'after') : api('/api/file?' + query, { project }), shows: (path, project) => !gone && path === file && project === from(side), redraw: () => draw(side),
  }) });
  function draw(side, text = textOf(side)) {
    if (gone || text === side.drawn) return;
    side.drawn = text; side.doc = null;
    if (side === old) view.oldSrc = text;
    side.stage.innerHTML = htmlPreviewFrame(file, text, esc);
    side.frame = side.stage.firstChild;
    side.frame.title = single ? (away ? 'Accepted' : 'Proposed') + ' version: ' + file : (side === old ? 'Accepted' : 'Proposed') + ' version: ' + file;
    wireHtmlFrame(side.frame, { path: () => file, ready: doc => ready(side, doc), moved: closeMenu, openId, openPath: (path, fragment, fresh) => {
      if (path !== file || !fragment || fresh) { if (path) leave(docUrl(id, path) + fragment, fresh); return; }
      const { node } = htmlAnchorTarget(side.doc, fragment);
      if (!node) { toast('This section is not in the document.'); return; }
      reveal(node); showHtmlTarget(node);
    } });
  }
  const leave = (url, fresh) => { if (fresh) open(url, '_blank', 'noopener'); else go(url); };
  async function openId(selector, fresh) {
    try {
      const found = await api('/api/context-hub/document-resolve?' + new URLSearchParams({ selector, projectId: id, locationId: id }), { project: id }), anchor = found.anchor || selector.split('#')[1] || '';
      if (found.path && !gone) leave(docUrl(id, found.path) + (anchor ? '#' + anchor : ''), fresh);
    } catch { toast('This document was not found in the project.'); }
  }

  function ready(side, doc) {
    if (gone) return;
    side.doc = doc;
    const blocks = extractBlocks(doc), rows = new Map(view.ops.flatMap((op, i) => { const el = blocks[side === old ? op.a : op.b]?.el; return el ? [[el, i]] : []; }));
    wireInteractions(doc, [id, file], () => drawFrames(view), { fold, say: toast, read: side.opening, hash: side.source });
    doc.addEventListener('keydown', forward);
    if (side === now) {
      view.main = side.frame; view.layer = null; view.css = frameCss(colour); painted = null;
      markAfter(view, doc);
      if (view.layer) for (const name of ['display:block', 'visibility:visible', 'opacity:1']) view.layer.style.setProperty(...name.split(':'), 'important');
    } else for (const [el, i] of rows) el.dataset.crR = i;
    const marks = side === now ? [view.layer, ...view.units.flatMap(unit => unit.kind === 'removed' ? unit.els || [] : [])] : [];
    side.dark = away ? [] : unseen(doc, rows, rgba(colour('--bg-canvas')), el => marks.some(mark => mark?.contains(el)));
    if (side === now) for (const u of [...pref.open]) toggleOld(view, u);
    else {
      // An earlier version that is open was a copy of the page before its pictures came.
      if (now.doc) for (const u of [...pref.open]) { toggleOld(view, u); toggleOld(view, u); }
    }
    goTo(side.frame, pref.place);
    const late = side === now ? owed : 0;
    if (side === now) { keepClicks(doc, 'crU'); owed = 0; }
    for (let n = Math.abs(late); n; n -= 1) step(Math.sign(late));
    if (late && told) changed();
    doc.addEventListener('scroll', () => follow(side), { passive: true });
    // The notice says what each version hides: the page is ready to be decided once both are there.
    if (!both.every(one => one.doc)) return;
    const now1 = both.map(one => one.dark.map(p => p.text).join('\0')).join('\n'), other = now1 !== dark;
    dark = now1;
    if (!told) { told = true; shown(); } else if (other) changed();
  }
  /** The place is the one of the version that is read; side by side, the other goes with it. */
  function follow(side) {
    if (!side.doc || leader && leader !== side || mode() !== 'both' && side !== front()) return;
    leader = side;
    clearTimeout(freed);
    freed = setTimeout(() => { leader = null; }, 120);
    cancelAnimationFrame(side.asked);
    side.asked = requestAnimationFrame(() => {
      if (gone || !side.doc) return;
      pref.place = placeOf(side.doc) || pref.place;
      const other = side === old ? now : old;
      if (mode() === 'both' && other?.doc) goTo(other.frame, pref.place);
    });
  }

  // ---------- Keys and gestures ----------
  const own = target => target.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT|VIDEO|AUDIO)$/.test(target.tagName);
  /** The keys of the review work while the page has the focus. */
  function forward(event) {
    const { target, key: name } = event, command = event.metaKey || event.ctrlKey;
    if (event.defaultPrevented || event.isComposing || event.altKey) return;
    if (!command && /^(?:Enter| )$/.test(name) && target.closest?.('.cr-tag')) { event.preventDefault(); if (!event.repeat) target.click(); return; }
    if (command ? !/^[kb]$/i.test(name) || event.shiftKey || /b/i.test(name) && own(target) : name !== 'Escape' && (own(target) || !/^(?:Arrow(?:Up|Down|Left|Right)|\/|[arlpbn])$/i.test(name) || target.closest?.('[role=tab]'))) return;
    const same = new KeyboardEvent('keydown', { key: name, metaKey: event.metaKey, ctrlKey: event.ctrlKey, shiftKey: event.shiftKey, repeat: event.repeat, bubbles: true, cancelable: true });
    document.body.dispatchEvent(same);
    if (same.defaultPrevented) event.preventDefault();
  }
  /** Nothing has the focus: the keys that scroll a page scroll this one. */
  function scroll(event) {
    const win = front().frame?.contentWindow, high = win?.innerHeight * 0.9, by = { ' ': event.shiftKey ? -high : high, PageDown: high, PageUp: -high, Home: -1e9, End: 1e9 }[event.key];
    if (!by || event.target !== document.body || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || document.querySelector('.app').inert) return;
    event.preventDefault();
    win.scrollBy(0, by);
  }
  function apply() {
    box.dataset.mode = single ? 'one' : mode();
    for (const side of both) side.node.inert = mode() !== 'both' && side !== front();
  }
  function side(next) {
    if (single || next === mode()) return;
    const from = front(), held = from.frame === document.activeElement;
    if (from.doc) pref.place = placeOf(from.doc) || pref.place;
    pref.mode = next;
    apply();
    const to = front();
    for (const one of both) if (one !== from && one.frame) goTo(one.frame, pref.place);
    if (held && to !== from) to.frame.contentWindow.focus();
  }
  function step(dir) {
    if (!view.total) return;
    // The page is being drawn again: the step waits for it.
    if (!now.doc) { owed += dir; return; }
    if (mode() === 'before') side('after');
    stepTo(view, dir, node => node && reveal(node));
    view.layer.classList.add('flash');
    clearTimeout(flash);
    flash = setTimeout(() => view.layer?.classList.remove('flash'), 900);
  }

  // ---------- Opening ----------
  theme = root.dataset.theme;
  const texts = both.map(textOf);
  let rows = [];
  if (single) {
    view.ops = extractBlocks(parse(texts[0])).map((_, i) => ({ type: 'same', a: i, b: i }));
    // A new page: what runs, hides or goes outside in it is named before it is accepted.
    if (fresh) rows = pieces(parse(after)).filter(p => p.loud).map(p => ({ kind: p.kind, old: '', now: p.text }));
  } else {
    const found = compare(before, after, texts);
    Object.assign(view, { ops: found.ops, units: found.units, total: found.units.length });
    rows = found.rows;
  }
  if (pref.cur >= view.total) pref.cur = -1;
  apply();
  both.forEach((one, i) => draw(one, texts[i]));
  const colours = new MutationObserver(() => { if (root.dataset.theme !== theme) { theme = root.dataset.theme; both.forEach(one => draw(one)); } });
  colours.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  wide.addEventListener('change', resized);
  addEventListener('keydown', scroll);
  function resized() { apply(); changed(); }

  const count = list => Object.keys(NOUNS).map(kind => [kind, list.filter(r => r.kind === kind).length]).filter(([, n]) => n);
  const names = count(rows).map(([kind]) => kind === 'tag' ? 'structure' : kind === 'space' ? 'spaces' : NOUNS[kind]);
  const word = view.total ? plural(view.total, 'change') : single ? '' : !names.length ? 'Source changed' : names.join() === 'spaces' ? 'Only spaces changed' : capital(names.length > 2 ? names.slice(0, 2).join(', ') + ' and more changed' : names.join(' and ') + ' changed');
  const notes = [away && 'This page is removed from the folder. This was its accepted version.', d.locked && 'Read only.', staged && 'Reject is not possible here: this change is staged in Git. Unstage it, then come back.', !d.compared && d.changes && 'The accepted version is not available: nothing can be compared.'].filter(Boolean).join(' ');
  return {
    key, total: view.total, words: word, said: notes && '<div class="page-note">' + notes + '</div>',
    /** The choice of the version, in the bar or (`low`) under it on a phone. */
    buttons: low => single ? '' : '<span class="segmented" role="group" aria-label="Version">' + [['before', 'Before'], ['after', 'After'], ['both', 'Side by side']].map(([one, name]) => '<button type="button" class="seg-btn' + (mode() === one ? ' is-active' : '') + '" data-act="side" data-side="' + one + '" data-key="side-' + one + low + '" aria-pressed="' + (mode() === one) + '"' + (one === 'both' ? '' : ' title="The other version (B)"') + '>' + name + '</button>').join('') + '</span>',
    get at() { return pref.cur; }, get side() { return mode(); }, step, show: side,
    /** The page comes first: what it does not show is one closed line, except when nothing else changed. */
    calm: view.total > 0 || single,
    /** What is not visible on the page: { title, summary, rows }, or nothing. */
    notice() {
      const lost = hidden ? hidden.split(',').map(u => view.units[u]) : [], whole = new Set(lost.flatMap(unit => unit.ops));
      let all = [...rows];
      // What one version hides and not the other. A change that is not visible is already there with its whole text.
      if (!single || fresh) differ(...[old, now].map(one => (one?.dark || []).filter(p => !whole.has(p.r))), all, false);
      const told = all.filter(row => !plain(row) && (!view.total || row.loud || !/^(?:style|setting|attribute|tag|space)$/.test(row.kind)));
      if (told.length || view.total || single) all = told;
      if (!all.length && !lost.length && (view.total || single)) return null;
      const blocks = lost.length ? [view.oldSrc, now.drawn].map(text => extractBlocks(parse(text))) : [];
      const line = (name, texts) => '<div class="check-item-row"><span>' + name + '</span>' + texts.filter(([, text]) => text).map(([sign, text]) => '<span class="check-code ' + (sign === '−' ? 'is-minus' : 'is-plus') + '">' + sign + ' ' + esc(text) + '</span>').join('') + '</div>';
      const list = [
        ...lost.map(unit => {
          const ops = unit.ops.map(i => view.ops[i]), text = (list, side, at) => capped(list.map(op => blocks[side][op[at]]?.el.textContent.replace(/\s+/g, ' ').trim() || '').join(' '), 400);
          return line(LABEL[unit.kind] + ', not visible now', [['−', text(ops.filter(op => !('b' in op)), 0, 'a')], ['+', text(ops.filter(op => 'b' in op), 1, 'b')]]);
        }),
        ...all.sort(byKind).map(({ kind, old: was, now: is }) => { const [one, two] = around(was, is).map(text => kind === 'space' ? blanks(text) : text); return line(capital(NOUNS[kind]), [['−', one], ['+', two]]); }),
      ];
      return { title: added ? 'In the source of this page' : 'Changes in the source', summary: [lost.length && plural(lost.length, 'change') + ' not visible on the page', ...count(all).map(([kind, n]) => plural(n, NOUNS[kind])), !all.length && !view.total && 'writing of the file'].filter(Boolean).join(' · '), rows: list.slice(0, 12).join('') + (list.length > 12 ? '<div class="check-item-row"><span class="check-line-num">' + (list.length - 12) + ' more in the changed lines</span></div>' : '') };
    },
    source() {
      let lines = signed(changedLines(before, after));
      if (lines.some(one => one.text.length > 400)) { const short = signed(manyLines(...[before, after].map(text => spread(text).split('\n')))); if (short.length) lines = short; }
      void act('ask', { title: 'Changed lines', cancel: 'Close', large: true, html: '<div class="commit-lines" tabindex="0" role="region" aria-label="Changed lines">' + (lines.slice(0, 400).map(one => '<div class="commit-line ' + one.kind + '">' + esc(one.sign + part(one.text, one.other)) + '</div>').join('') || '<p class="diff-note">Only the ends of the lines change.</p>') + (lines.length > 400 ? '<p class="diff-note">The first 400 lines are shown, of ' + lines.length + '.</p>' : '') + '</div>' });
    },
    close() {
      gone = true;
      clearTimeout(freed); clearTimeout(flash);
      colours.disconnect();
      wide.removeEventListener('change', resized);
      removeEventListener('keydown', scroll);
      host.replaceChildren();
    },
  };
}

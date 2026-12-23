/** Juice — a changed HTML page inside the review screen (relecture.js holds the bar, the decision and the series).
 * The page shows as a page: cleaned, in the closed frame of the reading screen, in its two versions. No script runs, nothing
 * comes from the Internet. What changed is framed by the module of the classic page (html-review.mjs). A frame can only show
 * what is seen: the rest of the file (script, style, attribute, comment, spaces) is compared here and always named. */
import contextRoomVisualDocumentStyles, { inlineLinkedStyles } from '/assets/ui/visual-document-styles.mjs';
import { htmlAnchorTarget, htmlPreviewDocument, htmlPreviewFrame, normalizedDocumentLinkPath, showHtmlTarget, wireHtmlFrame } from '/assets/ui/html-preview.mjs';
import { mount as wireInteractions, reveal } from '/assets/ui/html-interactions.mjs';
import { LABEL, diffBlocks, drawFrames, extractBlocks, goTo, markAfter, placeOf, stepTo, toggleOld } from '/assets/ui/html-review.mjs';
import { buildExternalReviewBlocks } from '/assets/ui/review-core.mjs';
import { act, api, closeMenu, docUrl, esc, go, plural, toast } from './socle.js';

const fold = value => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const root = document.documentElement, wide = matchMedia('(min-width: 1181px)');
const parse = text => new DOMParser().parseFromString(text, 'text/html');

// ---------- What a frame cannot show ----------
/** In the order of what matters most. */
const NOUNS = { script: 'script', embed: 'embedded frame', hidden: 'hidden block', setting: 'page setting', link: 'link', media: 'image', style: 'style', attribute: 'attribute', title: 'page title', comment: 'comment', text: 'unmarked text', tag: 'structure change', space: 'space change' };
const LOUD = new Set(['script', 'embed', 'hidden', 'comment']), CUT = 'script, iframe, frame, object, embed, base, meta[http-equiv=refresh i]';
/** Every piece of a page that is not a block: { kind, text, el }. It is read before anything is taken out. */
function pieces(doc) {
  const out = [], add = (kind, text, el) => out.push({ kind, text, el });
  const walk = node => {
    for (const one of node.childNodes) {
      if (one.nodeType === 3) add(one.data.trim() ? 'text' : 'space', one.data, node);
      else if (one.nodeType === 8) add('comment', '<!--' + one.data + '-->', node);
      else if (one.nodeType === 10) add('setting', '<!doctype ' + [one.name, one.publicId, one.systemId].filter(Boolean).join(' ') + '>', node);
      if (one.nodeType !== 1) continue;
      const tag = one.localName, head = one.parentNode === doc.head;
      const whole = tag === 'script' ? 'script' : /^(?:iframe|frame|object|embed)$/.test(tag) ? 'embed' : tag === 'style' || tag === 'link' && /stylesheet/i.test(one.rel) ? 'style' : /^(?:link|meta|base)$/.test(tag) ? 'setting' : tag === 'title' && head ? 'title' : /^(?:template|noscript)$/.test(tag) ? 'hidden' : '';
      if (whole) { add(whole, one.outerHTML, node); continue; }
      const page = /^(?:html|head|body)$/.test(tag);
      if (!page) add('tag', '<' + tag + '>', one);
      for (const { name, value } of one.attributes) add(/^on/i.test(name) ? 'script' : page ? 'setting' : /^(?:style|class)$/.test(name) ? 'style' : /href$/.test(name) ? 'link' : /^(?:src|srcset|poster)$/.test(name) ? 'media' : 'attribute', '<' + tag + ' ' + name + '="' + value + '">', one);
      walk(one);
      if (!page) add('tag', '</' + tag + '>', one);
    }
  };
  walk(doc);
  return out;
}
/** The rows { kind, old, now } of what changed outside the marks, and the marks: { ops, units, rows }. */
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
  const differ = (was, is) => {
    const counts = new Map(), key = p => p.kind + '\0' + p.text, from = rows.length;
    for (const p of was) counts.set(key(p), (counts.get(key(p)) || 0) + 1);
    const extra = is.filter(p => { const n = counts.get(key(p)); if (n) counts.set(key(p), n - 1); return !n; });
    const lost = was.toReversed().filter(p => { const n = counts.get(key(p)); if (n) counts.set(key(p), n - 1); return n; }).reverse();
    for (const kind of Object.keys(NOUNS)) {
      const one = lost.filter(p => p.kind === kind), two = extra.filter(p => p.kind === kind);
      for (let i = 0; i < Math.max(one.length, two.length); i++) row(kind, one[i]?.text || '', two[i]?.text || '');
    }
    // The same pieces in another order.
    const at = rows.length === from ? was.findIndex((p, i) => key(p) !== key(is[i])) : -1;
    if (at >= 0) { const kind = was[at].kind === 'mark' ? is[at].kind : was[at].kind; row(NOUNS[kind] ? kind : 'tag', was[at].text, is[at].text); }
    return rows.length > from;
  };
  const only = (list, kinds) => list.filter(p => kinds(p.kind)), loud = kind => LOUD.has(kind);
  ops.forEach(op => {
    const was = a.inside[op.a] || [], is = b.inside[op.b] || [];
    if (op.type !== 'same' && op.type !== 'changed') { differ(only(was, loud), only(is, loud)); return; }
    const same = op.type === 'same', kinds = same ? kind => kind !== 'text' && kind !== 'space' : kind => !/^(?:text|space|tag)$/.test(kind);
    const found = differ(only(was, kinds), only(is, kinds));
    if (!same) return;
    const one = a.blocks[op.a].el, two = b.blocks[op.b].el;
    if (a.known && b.known && one.textContent !== two.textContent) row('space', one.textContent, two.textContent);
    else if (a.known && b.known && !found && one.outerHTML !== two.outerHTML) row('tag', one.outerHTML, two.outerHTML);
  });
  // Around the blocks. What only holds added or removed blocks came or left with them.
  const streams = [[a, 'a'], [b, 'b']].map(([side, name]) => {
    const paired = new Map(ops.flatMap((op, i) => 'a' in op && 'b' in op ? [[op[name], i]] : [])), kept = new Set(), near = new Set();
    side.blocks.forEach(({ el }, i) => { for (let up = el.parentNode; up?.nodeType === 1; up = up.parentNode) (paired.has(i) ? kept : near).add(up); });
    return side.outside.flatMap(p => p.kind === 'mark' ? [{ kind: 'mark', text: paired.has(p.block) ? '#' + paired.get(p.block) : '!' }] : side.known && near.has(p.el) && !kept.has(p.el) && !LOUD.has(p.kind) ? p.kind === 'space' ? [] : [{ kind: 'mark', text: '!' }] : [p]);
  });
  differ(...streams.map(list => list.filter(p => p.kind !== 'space' && p.text !== '!')));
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
  return { ops, units, rows: rows.sort((x, y) => Object.keys(NOUNS).indexOf(x.kind) - Object.keys(NOUNS).indexOf(y.kind)) };
}
const capital = text => text[0].toUpperCase() + text.slice(1);
/** Two texts, cut around the place where they differ. */
function around(old, now, room = 30, most = 160) {
  let from = 0;
  if (old && now) while (from < old.length && old[from] === now[from]) from++;
  from = Math.max(0, from - room);
  return [old, now].map(text => text && (from ? '…' : '') + text.slice(from, from + most) + (text.length > from + most ? '…' : ''));
}
const blanks = text => text.replace(/\r/g, '␍').replace(/ /g, '·').replace(/\t/g, '→').replace(/\n/g, '↵').replaceAll('\0', ' ');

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
export function openReview(host, { id, file, d, staged, key, shown, changed }) {
  const { away, after } = d, added = d.kind === 'added' && d.changes, before = d.compared ? d.before : after;
  const single = away || added || before === after, sig = key;
  let pref = prefs.get(id + '\n' + file);
  if (pref?.sig !== sig) prefs.set(id + '\n' + file, pref = { sig, mode: pref?.mode || 'after', cur: -1, open: [], place: null });
  host.innerHTML = '<div class="page-sides">' + (single ? ['after'] : ['before', 'after']).map(name => '<section class="page-side" data-version="' + name + '" aria-label="' + (name === 'before' || away ? 'Accepted' : 'Proposed') + ' version"><div class="sbs-head">' + (name === 'before' ? 'Accepted' : 'Proposed') + '</div><div class="page-stage"></div></section>').join('') + '</div>';
  const box = host.firstChild, part = name => box.querySelector('[data-version="' + name + '"]');
  const make = (name, source) => ({ name, source, node: part(name), stage: part(name).lastChild, drawn: '', frame: null, doc: null, opening: {} });
  const now = make('after', away ? before : after), old = single ? null : make('before', before), both = old ? [old, now] : [now];
  let gone = false, theme = '', told = false, leader = null, freed = 0, flash = 0, painted = null, hidden = '', visible = new Set();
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

  const textOf = side => htmlPreviewDocument(side.source, { theme: 'context-room', styles: contextRoomVisualDocumentStyles(getComputedStyle(host)), links: parsed => inlineLinkedStyles(parsed, file, {
    hosted: false, project: id, resolve: normalizedDocumentLinkPath, read: (query, project) => api('/api/file?' + query, { project }), shows: (path, project) => !gone && path === file && project === id, redraw: () => draw(side),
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
    wireInteractions(doc, [id, file], () => drawFrames(view), { fold, say: toast, read: side.opening, hash: side.source });
    doc.addEventListener('keydown', forward);
    if (side === now) {
      view.main = side.frame; view.layer = null; view.css = frameCss(colour); painted = null;
      markAfter(view, doc);
      if (view.layer) for (const name of ['display:block', 'visibility:visible', 'opacity:1']) view.layer.style.setProperty(...name.split(':'), 'important');
      for (const u of [...pref.open]) toggleOld(view, u);
    } else {
      const rows = new Map(view.ops.map((op, i) => [op.a, i]));
      extractBlocks(doc).forEach((block, i) => { if (rows.has(i)) block.el.dataset.crR = rows.get(i); });
      // An earlier version that is open was a copy of the page before its pictures came.
      if (now.doc) for (const u of [...pref.open]) { toggleOld(view, u); toggleOld(view, u); }
    }
    goTo(side.frame, pref.place);
    doc.addEventListener('scroll', () => follow(side), { passive: true });
    if (side === front() && !told) { told = true; shown(); }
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
    if (command ? name.toLowerCase() !== 'k' || event.shiftKey : name !== 'Escape' && (own(target) || !/^(?:Arrow(?:Up|Down|Left|Right)|\/|[arlpbn])$/i.test(name) || target.closest?.('[role=tab]'))) return;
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
    if (!view.total || !now.doc) return;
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
    // A new page: what runs or hides in it is named before it is accepted.
    if (added) rows = pieces(parse(after)).filter(p => LOUD.has(p.kind)).map(p => ({ kind: p.kind, old: '', now: p.text }));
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

  const counts = Object.keys(NOUNS).map(kind => [kind, rows.filter(r => r.kind === kind).length]).filter(([, n]) => n);
  const names = counts.map(([kind]) => kind === 'tag' ? 'structure' : kind === 'space' ? 'spaces' : NOUNS[kind]);
  const word = view.total ? plural(view.total, 'change') : single ? '' : !names.length ? 'Source changed' : names.join() === 'spaces' ? 'Only spaces changed' : capital(names.length > 2 ? names.slice(0, 2).join(', ') + ' and more changed' : names.join(' and ') + ' changed');
  const notes = [away && 'This page is removed from the folder. This was its accepted version.', added && 'This page is new.', d.locked && 'Read only.', staged && 'Reject is not possible here: this change is staged in Git. Unstage it, then come back.', !d.compared && d.changes && 'The accepted version is not available: nothing can be compared.'].filter(Boolean).join(' ');
  return {
    key, total: view.total, words: word, said: notes && '<div class="page-note">' + notes + '</div>',
    /** The choice of the version, in the bar or (`low`) under it on a phone. */
    buttons: low => single ? '' : '<span class="segmented" role="group" aria-label="Version">' + [['before', 'Before'], ['after', 'After'], ['both', 'Side by side']].map(([one, name]) => '<button type="button" class="seg-btn' + (mode() === one ? ' is-active' : '') + '" data-act="side" data-side="' + one + '" data-key="side-' + one + low + '" aria-pressed="' + (mode() === one) + '"' + (one === 'both' ? '' : ' title="The other version (B)"') + '>' + name + '</button>').join('') + '</span>',
    get at() { return pref.cur; }, get side() { return mode(); }, step, show: side,
    /** What is not visible on the page: { title, summary, rows }, or nothing. */
    notice() {
      const lost = hidden ? hidden.split(',').map(u => view.units[u]) : [];
      if (!rows.length && !lost.length && (view.total || single)) return null;
      const line = (name, texts) => '<div class="check-item-row"><span>' + name + '</span>' + texts.filter(([, text]) => text).map(([sign, text]) => '<span class="check-code ' + (sign === '−' ? 'is-minus' : 'is-plus') + '">' + sign + ' ' + esc(text) + '</span>').join('') + '</div>';
      const list = [
        ...lost.map(unit => { const op = view.ops[unit.ops[0]], el = 'b' in op ? extractBlocks(parse(now.drawn))[op.b]?.el : extractBlocks(parse(view.oldSrc))[op.a]?.el; return line(LABEL[unit.kind] + ', not visible now', [['b' in op ? '+' : '−', (el?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160)]]); }),
        ...rows.map(({ kind, old: was, now: is }) => { const [one, two] = around(was, is).map(text => kind === 'space' ? blanks(text) : text); return line(capital(NOUNS[kind]), [['−', one], ['+', two]]); }),
      ];
      return { title: added ? 'In the source of this page' : 'Changes in the source', summary: [lost.length && plural(lost.length, 'change') + ' not visible on the page', ...counts.map(([kind, n]) => plural(n, NOUNS[kind])), !rows.length && !view.total && 'writing of the file'].filter(Boolean).join(' · '), rows: list.slice(0, 12).join('') + (list.length > 12 ? '<div class="check-item-row"><span class="check-line-num">' + (list.length - 12) + ' more in the changed lines</span></div>' : '') };
    },
    source() {
      const lines = [];
      for (const block of buildExternalReviewBlocks(before, after)) {
        if (block.kind !== 'change') continue;
        const of = type => block.rows.filter(row => row.type === type).map(row => row.line), one = of('del'), two = of('add');
        const cut = (text, other) => text.length > 400 ? around(text, other ?? '', 80, 400)[0] : text;
        one.forEach((text, i) => lines.push(['is-del', '− ' + cut(text, two[i])]));
        two.forEach((text, i) => lines.push(['is-add', '+ ' + cut(text, one[i])]));
      }
      void act('ask', { title: 'Changed lines', cancel: 'Close', large: true, html: '<div class="commit-lines" tabindex="0" role="region" aria-label="Changed lines">' + (lines.slice(0, 400).map(([kind, text]) => '<div class="commit-line ' + kind + '">' + esc(text) + '</div>').join('') || '<p class="diff-note">Only the ends of the lines change.</p>') + (lines.length > 400 ? '<p class="diff-note">The first 400 lines are shown, of ' + lines.length + '.</p>' : '') + '</div>' });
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

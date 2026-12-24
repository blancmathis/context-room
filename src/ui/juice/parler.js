/** Juice — talking with the agent about the document that is open: the Discuss menu, the « Conversation » pill, the bar over a selection and « @ Codex ».
 * This file is light and comes with the page. The panel (conversation.js), the dictation bar (dictee.js) and the marks (marquer.js) come on the first use. */
import { formatShortcutForPlatform, keyboardShortcutFromEvent } from '/assets/ui/shortcuts.mjs';
import { $, api, closeMenu, copy, esc, hubId, menuOpen, notLoaded, openMenu, paint, place, prefs, sheet, stay, subject, toast } from './socle.js';

const WORKING = ['queued', 'starting', 'running', 'stopping'], LOST = 'Not loaded. Check the connection and try again.';
const failed = error => { if (!error.status) console.error(error); if (/import/i.test(error.message)) notLoaded(); else toast(error.status ? error.message : LOST); };
const app = $('.app'), main = $('#main'), touch = matchMedia('(pointer: coarse)');
const add = (tag, id, cls) => { const node = document.createElement(tag); node.id = id; node.className = cls; node.hidden = true; app.append(node); return node; };
const pill = add('button', 'talkPill', 'reopen-btn'), menu = add('div', 'talkMenu', 'menu-popover is-fixed'), bar = add('div', 'selectionBar', 'selection-bar talk');
pill.type = 'button';
menu.hidden = false; menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', 'Discuss');
bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Selection actions');

/** `now`: what the page shows; `key`: its document, the same for its text, its review and its proposals. `open`: the panel follows the person from one document to the next. */
let now = null, key = '', open = false, ready = false;
/** `talk`: the conversation of this document; `leaving`: the one before, on screen until the next one is there; `coming`: the one being read. */
let talk = null, leaving = null, coming = null, panel = null;
/** `facts`: what the pill says when the conversation is not loaded. `tool`: the dictation bar or the marks, one at a time. */
let facts = null, looked = '', lookedAt = 0, again = 0, tool = null;
/** The objects of a notebook the next conversation is about. */
let picked = [];
sheet('parler').then(() => { ready = true; draw(); drawBar(); }, () => {});

const load = () => import('./conversation.js').then(module => { panel = module; return module; });
export const scopeOf = project => JSON.stringify([location.origin, hubId(), project === hubId() ? '' : project, '']);
export const linesOf = ({ startLine, endLine }) => startLine === endLine ? 'line ' + startLine : 'lines ' + startLine + '–' + endLine;

// ---------- The page changes ----------
/** After each drawing of the page. */
export function sync() {
  const at = place(), next = at.view === 'file' || at.view === 'proposal' ? subject() : null;
  if (next === undefined) {
    // Another document is on its way: nothing here is about it yet.
    if (at.file !== now?.file) { for (const one of [talk, leaving]) if (one) one.panel.inert = true; pill.hidden = true; hideBar(); }
    return;
  }
  now = next?.file ? next : null;
  const wanted = now ? now.project + '\n' + now.file : '', other = wanted !== key;
  if (other) {
    key = wanted; facts = null; looked = ''; picked = [];
    hideBar();
    const ending = tool?.close(); tool = null;
    const old = talk; talk = null;
    // Words that were being dictated are written down first.
    if (old) { if (open && now) { away(); leaving = old; old.panel.inert = true; } else void Promise.resolve(ending).finally(() => old.dispose()).catch(() => {}); }
  }
  if (!now) away();
  if (talk) { talk.panel.inert = false; talk.render(); }
  lay();
  if (now && !talk && open) void show({ focus: false }); else if (now && !talk && !coming) void look();
  // Words can be chosen before the page knows its document.
  if (other || !bar.hidden) drawBar();
}
function away() { const old = leaving; leaving = null; if (old) void old.dispose().catch(() => {}); }
/** The panel takes its place beside the text: the line being read stays under the eye. */
function lay(more = () => {}) {
  const on = open && Boolean(now) && Boolean(talk?.shown || leaving);
  if (app.classList.contains('has-talk') !== on) stay(() => { app.classList.toggle('has-talk', on); more(); }); else more();
  draw();
}

// ---------- The panel ----------
/** The conversation of the document on screen, shown or not. */
function reach() {
  if (talk) return Promise.resolve(talk);
  if (coming?.key === key) return coming.work;
  const one = coming = { key, work: null }, { project, file, title } = now;
  const note = now.note ? () => { const at = subject(); return at?.project === project && at.file === file ? at.note : null; } : null, selection = picked;
  picked = [];
  one.work = load().then(module => module.openTalk({ box: app, project, file, title, scopeKey: scopeOf(project), subject, changed, hide, note, selection })).then(made => {
    if (coming !== one || key !== one.key) { void made.dispose().catch(() => {}); return null; }
    talk = made; return made;
  }).finally(() => { if (coming === one) { coming = null; away(); } });
  return one.work;
}
async function show({ focus = true } = {}) {
  open = true; hideBar();
  const mine = key;
  try {
    const made = await reach();
    if (!made || mine !== key || !open || !now) return null;
    // Both at once: the width of the text changes one time.
    if (!made.shown) { made.show({ focus }); lay(); } else if (focus) made.show({ focus });
    return made;
  } catch (error) {
    if (mine === key) { open = false; lay(); failed(error); }
    return null;
  }
}
/** `objects`: the chosen objects of a notebook. */
export async function talkAbout(objects = []) {
  closeMenu();
  if (!now) return;
  picked = objects;
  const had = talk || leaving, made = await show();
  if (made && made === had && objects.length) await made.run(made.about(objects));
}
function hide(focus = false) {
  open = false;
  const had = talk;
  if (had) void had.hide().finally(rest);
  lay();
  if (focus) main.focus({ preventScroll: true });
}
/** A closed conversation lives until Codex has answered; then only its pill stays. */
function rest() {
  if (open || tool || !talk || talk.live) { draw(); return; }
  facts = { shown: talk.opened, working: false, pending: talk.pending };
  const old = talk; talk = null;
  void old.dispose().catch(() => {});
  draw();
}
let resting = 0;
function changed() {
  draw(); tool?.draw?.();
  if (!open && !tool && talk && !talk.live) { clearTimeout(resting); resting = setTimeout(rest); }
}

// ---------- The pill ----------
/** Is there a conversation about this document, and does it wait for something? */
async function look() {
  const about = key + '\n' + now.kind;
  if (about === looked && !(facts?.pending && Date.now() - lookedAt > 3000) && !(facts?.working && Date.now() - lookedAt > 4000)) return;
  looked = about; lookedAt = Date.now(); clearTimeout(again);
  const mine = key, { project, file } = now, ask = path => api(path, { project });
  let found = null;
  try {
    const list = (await ask('/api/assistant/conversations?' + new URLSearchParams({ kind: now.note ? 'notebook' : 'document', path: file, limit: 50 }))).conversations || [];
    let one = null;
    // The same one as the panel opens: the last with a message, or with a draft that was never sent.
    for (const item of list) if (item.messageCount > 0 || await (await import('/assets/ui/assistant-drafts.mjs')).holdsDraft(scopeOf(project), item.id)) { one = item; break; }
    if (one) {
      found = { shown: true, working: WORKING.includes(one.operation?.status), pending: false };
      if (one.proposed) found.pending = await waits(project, (await ask('/api/assistant/conversations/' + one.id)).proposals);
    }
  } catch { /* the pill says nothing it does not know */ }
  if (mine !== key || talk) return;
  facts = found; draw();
  if (found?.working) again = setTimeout(() => { if (mine === key && !talk && now) void look(); }, 5000);
}
async function waits(project, proposals = []) {
  const { open: local } = await import('./proposition-locale.js');
  for (const { id } of [...proposals].reverse()) {
    const list = await local(project, id).list().catch(() => null);
    if (list?.files?.some(file => !file.decision)) return true;
  }
  return false;
}
function draw() {
  const said = talk ? { shown: talk.opened, working: talk.engine.busy, pending: talk.pending } : facts, had = document.activeElement === pill;
  pill.hidden = !(ready && now && !open && !tool && said?.shown);
  if (pill.hidden) { if (had) main.focus({ preventScroll: true }); return; }
  pill.dataset.on = now.kind;
  paint(pill, '<span>' + (said.working ? 'Codex is working' : 'Conversation') + '</span>' + (said.pending ? '<span class="pending-dot" role="img" aria-label="Proposal waiting"></span>' : ''));
}
pill.addEventListener('click', () => void show());

// ---------- Discuss ----------
const entry = (act, text) => '<button type="button" class="menu-item" role="menuitem" data-talk="' + act + '"><span>' + text + '</span></button>';
export function discuss(target) {
  if (!now) return;
  // The sound of a voice conversation must start in the click itself: the module is there before it.
  void load().catch(() => {});
  menu.innerHTML = entry('type', 'Type to the agent') + (now.append ? entry('dictate', 'Dictate text') : '') + entry('voice', 'Talk with the agent') + (now.exact && !$('.plain-part', $(now.prose)) ? entry('mark', 'Mark a passage') : '');
  openMenu(target, menu);
  const at = target.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(at.right, innerWidth - 8) - menu.offsetWidth) + 'px';
  menu.style.top = Math.max(8, Math.min(at.bottom + 6, innerHeight - menu.offsetHeight - 8)) + 'px';
}
const DOES = {
  type: () => show(),
  async voice(sound) { const made = await show({ focus: false }); if (made) { made.panel.focus({ preventScroll: true }); await made.talk(sound?.context); } else await sound?.context.close(); },
  dictate: () => use(() => import('./dictee.js')),
  mark: () => use(() => import('./marquer.js')),
};
menu.addEventListener('click', event => {
  const act = event.target.closest('[data-talk]')?.dataset.talk;
  if (!act) return;
  const sound = act === 'voice' ? panel?.prepareVoiceAudio() : null;
  closeMenu({ focus: true });
  void DOES[act](sound);
});
/** The dictation bar and the marks take the place of the pill until they are closed. */
async function use(read) {
  tool?.close(); hideBar();
  const mine = key, one = tool = { close() {}, escape() { tool = null; rest(); return true; } };
  draw();
  /** `stays`: the conversation is shown at once, so it is not put away. */
  const close = stays => { if (tool === one || tool?.of === one) tool = null; if (stays !== true) rest(); };
  try {
    const module = await read();
    if (tool !== one || mine !== key || !now) return;
    const made = module.open({ about: now, main, reach, subject, close, show });
    made.of = one; tool = made;
    await made.started;
  } catch (error) { if (tool === one || tool?.of === one) { tool.close(); tool = null; } failed(error); draw(); }
}

// ---------- A selection ----------
/** The words without their Markdown signs and spaces, and where each letter is in the text. */
function plain(text) {
  let flat = ''; const at = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === ']' && text[i + 1] === '(') { const end = text.indexOf(')', i); if (end > 0 && !text.slice(i, end).includes('\n')) { i = end; continue; } }
    if (/[\s*_`~#>|\\[\]!-]/.test(text[i])) continue;
    flat += text[i]; at.push(i);
  }
  return { flat, at };
}
/** The only place of these words in the text; two places, or none, and nobody knows which one was meant. */
function locate(text, words) {
  const { flat, at } = plain(text), wanted = plain(words).flat, first = wanted ? flat.indexOf(wanted) : -1;
  return first < 0 || flat.indexOf(wanted, first + 1) >= 0 ? null : { start: at[first], end: at[first + wanted.length - 1] + 1 };
}
const lineAt = (text, offset) => text.slice(0, offset).split('\n').length;
function passage(text, start, end) {
  const words = text.slice(start, end), flat = words.replace(/\s+/g, ' ').trim();
  return { start, end, text: words, startLine: lineAt(text, start), endLine: lineAt(text, Math.max(start, end - 1)), snippet: flat.length > 90 ? flat.slice(0, 90).trimEnd() + '…' : flat };
}
/** A place counted with one sign for each line end, in a text where a line end can be two. */
function placeOf(text, at) {
  for (let i = text.indexOf('\r\n'); i >= 0 && i < at; i = text.indexOf('\r\n', i + 2)) at++;
  return at;
}
/** Whole lines of the source, from their numbers. */
export function slice(text, first, last) {
  const rows = text.split('\n'), start = rows.slice(0, first - 1).reduce((sum, row) => sum + row.length + 1, 0);
  return { start, end: start + rows.slice(first - 1, last).join('\n').length };
}
function chosen() {
  if (!now || tool) return null;
  const area = document.activeElement?.id === 'docEditor' ? document.activeElement : null;
  if (area) {
    const { selectionStart: from, selectionEnd: to, value } = area, words = value.slice(from, to), start = from + words.length - words.trimStart().length, end = to - (words.length - words.trimEnd().length);
    if (words.trim().length < 4) return null;
    const range = [...globalThis.CSS?.highlights?.get('markdown-editor-selection') || []][0], text = now.live();
    // Codex reads the file: a passage that is not saved yet is not in it.
    return { ...passage(value, start, end), box: (range?.getBoundingClientRect?.().height ? range : area).getBoundingClientRect(), dirty: text !== now.text, asks: text === now.text && value === text };
  }
  const selection = getSelection(), prose = now.prose && $(now.prose);
  if (!prose || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0), words = String(selection).trim();
  if (words.length < 4 || !prose.contains(range.commonAncestorContainer) || typeof now.text !== 'string') return null;
  let found = null;
  const parts = now.exact ? [...prose.querySelectorAll('.plain-part')].filter(part => range.intersectsNode(part)) : [];
  if (parts.length) {
    // A part of a plain text holds many lines: the place is counted from its start.
    const inside = (part, node, offset, none) => { if (!part.contains(node)) return none; const before = document.createRange(); before.setStart(part, 0); before.setEnd(node, offset); return String(before).length; };
    const first = parts[0], last = parts.at(-1), start = placeOf(now.text, Number(first.dataset.from) + inside(first, range.startContainer, range.startOffset, 0)), end = placeOf(now.text, Number(last.dataset.from) + inside(last, range.endContainer, range.endOffset, last.textContent.length)), whole = now.text.slice(start, end);
    found = { start: start + whole.length - whole.trimStart().length, end: end - (whole.length - whole.trimEnd().length) };
  } else if (now.exact) {
    const lines = [...prose.querySelectorAll('[data-line-number]')].filter(node => {
      if (!range.intersectsNode(node)) return false;
      const part = document.createRange(); part.selectNodeContents(node);
      if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset);
      if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset);
      return String(part).trim();
    }).map(node => Number(node.dataset.lineNumber));
    if (lines.length) {
      const whole = slice(now.text, Math.min(...lines), Math.max(...lines)), inside = locate(now.text.slice(whole.start, whole.end), words);
      found = inside ? { start: whole.start + inside.start, end: whole.start + inside.end } : whole;
    }
  } else found = locate(now.text, words);
  return found && { ...passage(now.text, found.start, found.end), box: range.getBoundingClientRect(), dirty: false, asks: true };
}
const wanted = () => prefs.value?.shortcuts?.codexReference ?? 'Mod+Shift+L';
function drawBar() {
  const at = ready && !held && !menuOpen() ? chosen() : null, sight = $('.main-scroll').getBoundingClientRect();
  if (at && at.start + '-' + at.end === refused) return;
  refused = '';
  if (!at || at.box.bottom < sight.top || at.box.top > sight.bottom) { hideBar(Boolean(at)); return; }
  paint(bar, (at.asks ? '<button type="button" class="quiet-btn" data-bar="discuss">Discuss</button><span class="sel-sep" aria-hidden="true"></span>' : '')
    + '<button type="button" class="quiet-btn" data-bar="codex">@ Codex' + (wanted() ? '<span class="kbd">' + esc(formatShortcutForPlatform(wanted())) + '</span>' : '') + '</button>');
  bar.hidden = false; drawn = at.start + '-' + at.end;
  const { left, right, top, bottom } = at.box, high = bar.offsetHeight, wide = bar.offsetWidth;
  const over = Math.max(top, sight.top) - high - 8, under = Math.min(bottom, sight.bottom) + (touch.matches ? 14 : 8);
  bar.style.left = Math.max(8, Math.min((left + right - wide) / 2, innerWidth - wide - 8)) + 'px';
  // On a tablet, its own menu is above the selection.
  bar.style.top = Math.max(8, Math.min(touch.matches || over < 44 ? under : over, innerHeight - high - 8)) + 'px';
}
/** `scrolled`: it comes back with its text; anywhere else the person is done with it. */
function hideBar(scrolled) { clearTimeout(soon); bar.hidden = true; back = scrolled === true; }
let soon = 0, held = false, back = false;
/** The passage of the bar, and the one that Escape closed: nothing brings it back before a new gesture. */
let drawn = '', refused = '';
const later = (ms = 150) => { clearTimeout(soon); soon = setTimeout(drawBar, ms); };
const choose = () => { if (!held) later(touch.matches ? 300 : 150); };
document.addEventListener('selectionchange', choose);
addEventListener('juice-select', choose);
addEventListener('pointerdown', event => { if (bar.contains(event.target)) return; held = event.pointerType === 'mouse'; refused = ''; hideBar(); }, true);
for (const name of ['pointerup', 'pointercancel']) addEventListener(name, () => { if (held) { held = false; later(20); } }, true);
$('.main-scroll').addEventListener('scroll', () => { if (menu.classList.contains('is-open')) closeMenu(); if (touch.matches && !bar.hidden) drawBar(); else moved(); }, { passive: true });
const moved = () => { if (back || !bar.hidden) { hideBar(true); later(); } };
addEventListener('resize', moved);
// The selection stays while its bar is pressed.
bar.addEventListener('pointerdown', event => event.preventDefault());
bar.addEventListener('mousedown', event => event.preventDefault());
bar.addEventListener('click', event => {
  const act = event.target.closest('[data-bar]')?.dataset.bar, at = act && chosen();
  if (at) void (act === 'codex' ? mention(at) : ask(at));
});
async function ask({ start, end, text, startLine, endLine, snippet }) {
  hideBar(); getSelection().removeAllRanges();
  const made = await show({ focus: false });
  if (!made?.point({ start, end, text, startLine, endLine, snippet })) return;
  made.show();
}
/** The passage goes to the message being written in Codex. Nothing is sent. */
async function mention({ text, startLine, endLine, dirty }) {
  const { project, file: path } = now, spot = 'L' + startLine + (endLine === startLine ? '' : '–' + endLine);
  hideBar();
  try {
    await api('/api/codex/reference', { method: 'POST', project, body: { path, startLine, endLine, dirty, selectedText: dirty ? text : '' } });
    toast('Added ' + linesOf({ startLine, endLine }) + ' to @ Codex message');
  } catch { await copy('@' + path + ' ' + spot + (dirty ? ' · unsaved\n' + text.split('\n').map(row => '> ' + row).join('\n') + '\n' : ' '), 'Codex did not take it. Reference copied.'); }
}

// ---------- Keys: before those of the page ----------
addEventListener('keydown', event => {
  if (event.isComposing || event.defaultPrevented) return;
  if (event.key === 'Escape') {
    if (menuOpen() || $('dialog[open]:not(.talk), .modal-backdrop.is-open')) return;
    const took = !bar.hidden ? (hideBar(), refused = drawn, true) : tool?.escape?.() || talk?.escape();
    if (took) { event.preventDefault(); event.stopImmediatePropagation(); }
    return;
  }
  if (event.repeat || !wanted() || keyboardShortcutFromEvent(event) !== wanted()) return;
  const at = chosen();
  if (at) { event.preventDefault(); event.stopImmediatePropagation(); void mention(at); }
}, true);

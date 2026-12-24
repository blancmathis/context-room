/** Juice — what an agent points to in a file: the place of a request, and the notes it leaves. Loaded with the first one. */
import { $, api, esc, toast } from './socle.js';
import { engine, plainLine } from './texte.js';

const plain = text => String(text ?? '').replace(/^#+\s*/, '').replace(/\s*#+$/, '').trim().toLowerCase();
const lines = text => String(text || '').split(/\r\n?|\n/);
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function light(node) {
  if (node.startContainer) {
    // One line of a long plain text: the text itself is not cut for it.
    const line = node.cloneRange(), end = line.startContainer.data.indexOf('\n', line.startOffset);
    line.setEnd(line.startContainer, end < 0 ? line.startContainer.length : end);
    if (!globalThis.Highlight || !globalThis.CSS?.highlights) return;
    CSS.highlights.set('juice-find-now', new Highlight(line));
    setTimeout(() => CSS.highlights.delete('juice-find-now'), 1800);
    return;
  }
  node.classList.add('is-highlighted');
  setTimeout(() => node.classList.remove('is-highlighted'), 1800);
}
/** A third from the top, like the classic page. What is above takes its real height when it comes on screen: the second call lands. */
function land(place, scroller, flash) {
  const go = () => { if ((place.startContainer || place).isConnected) scroller.scrollTop += place.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientHeight * 0.34; };
  go(); requestAnimationFrame(go);
  if (flash) light(place);
  return true;
}
const share = value => Math.max(0, Math.min(100, Number(value) || 0)) / 100;
const scrollShare = (node, value) => { node.scrollTo({ top: (node.scrollHeight - node.clientHeight) * share(value), behavior: calm() ? 'auto' : 'smooth' }); return true; };

/** Undefined: the page is not drawn yet. False: this place is not in the text. */
export function show({ target, flash = true }, { box, scroller, content, pen, surface, title }) {
  const { type, value } = target || {}, wanted = type === 'heading' ? plain(value) : String(value ?? '').trim().toLowerCase();
  if (surface) return inPage(type, value, wanted, flash, box, surface);
  if (type === 'percent') return scrollShare(scroller, value);
  const name = $('.doc-title', box);
  if (!type) { if (flash && name) light(name); return true; }
  if (!wanted) return false;
  const source = lines(content);
  const at = type === 'heading' ? engine.markdownOutline(content).find(h => plain(h.text) === wanted)?.index ?? -1 : source.findIndex(line => line.toLowerCase().includes(wanted));
  if (pen) { if (at >= 0) pen.jump(at); return at >= 0; }
  const text = $('#docProse', box), seen = node => node?.getClientRects().length;
  const line = type === 'heading' ? [...text.querySelectorAll('[data-heading-text]')].find(node => plain(node.dataset.headingText) === wanted)
    : [...text.querySelectorAll('.markdown-line:not(.md-row), .md-cell')].find(node => seen(node) && node.textContent.toLowerCase().includes(wanted));
  if (seen(line)) return land(line, scroller, flash);
  // The first title of a file is the title of the page.
  if (type === 'heading' && (line || plain(title) === wanted) && name) return land(name, scroller, flash);
  if (at < 0) return false;
  const near = $('.plain-part', text) ? plainLine(text, at + 1) : $('[data-line-number="' + (at + 1) + '"]', text);
  return Boolean(near && land(near, scroller, flash));
}
function inPage(type, value, wanted, flash, box, surface) {
  const doc = $('.page-surface iframe', box)?.contentDocument;
  // An image or a PDF has no place to show.
  if (surface.where() === null) return true;
  if (surface.where()?.frame === undefined || !doc?.scrollingElement) return undefined;
  if (type === 'percent') return scrollShare(doc.scrollingElement, value);
  if (!type) return true;
  if (type === 'heading') {
    const head = surface.heads().find(h => plain(h.text) === wanted);
    if (head) surface.jump(head.slug);
    return Boolean(head);
  }
  const hits = surface.search(wanted, false);
  if (!hits.length) return false;
  hits[0].startContainer.parentElement.scrollIntoView({ block: 'center' });
  if (flash) { surface.mark([hits[0]], hits[0]); setTimeout(() => surface.unmark(), 1800); }
  return true;
}

// ---------- Notes ----------
const what = note => note.targetType === 'percent' ? note.target + '%' : note.target;
export const notesHtml = notes => '<section class="agent-notes" aria-label="Notes of the agent">' + notes.map(note => '<div class="agent-note"><div class="agent-note-text"><div class="agent-note-title">Agent note</div><div class="agent-note-said">' + esc(note.note) + '</div>'
  + (note.target && note.targetType !== 'file' ? '<div class="agent-note-where">' + esc(what(note)) + '</div>' : '') + '</div><div class="agent-note-actions">'
  + (note.target && note.targetType !== 'file' ? '<button type="button" class="btn-secondary" data-act="note-go" data-id="' + esc(note.id) + '" data-key="note-go ' + esc(note.id) + '" aria-label="Go to ' + esc(what(note)) + '">Go</button>' : '')
  + '<button type="button" class="btn-secondary" data-act="note-resolve" data-id="' + esc(note.id) + '" data-key="note-resolve ' + esc(note.id) + '" aria-label="Resolve the note: ' + esc(note.note.slice(0, 80)) + '">Resolve</button></div></div>').join('') + '</section>';
/** The note goes from the page only when the Hub has written it. */
export async function resolve(project, path, id) {
  try { await api('/api/agent/annotations/resolve', { method: 'POST', project, body: { id, path } }); toast('Note resolved'); return true; }
  catch (error) { toast('Not resolved: ' + error.message); return false; }
}

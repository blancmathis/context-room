/** Juice — the screen of a notebook: its address, its sheet in the whole window, the way back. The sheet itself is feuille.js. */
import { NOTEBOOK, api, docUrl, esc, go, href, hub, place, projectAt, settle, talking, toast } from './socle.js';
import { brought } from './carnets.js';
import { openSheet } from './feuille.js';

let box = null, shown = '', id = '', file = '', spot = null, sheet = null, asked = 0, wrong = null, told = 0;

const url = () => docUrl(id, file);
const name = () => file.split('/').pop().replace(NOTEBOOK, '');
const CROSS = '<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>';
/** The same page without a sheet: while it is looked for, or when there is none. */
function message(text, more = '') {
  box.innerHTML = '<div class="note-app is-page"><header class="top-bar"><div class="top-left"><button type="button" class="close-btn" data-act="leave" aria-label="Close notebook" title="Close notebook">' + CROSS + '</button><div class="doc-title-wrap"><h1 class="doc-title">' + esc(name()) + '</h1></div></div></header>'
    + '<div class="sheet-area"><div class="sheet-center-msg is-visible" role="status"><span>' + esc(text) + '</span>' + more + '</div></div></div>';
}

export function mount(target) {
  box = target;
  box.addEventListener('click', event => {
    const act = event.target.closest('[data-act]')?.dataset.act;
    if (act === 'leave') out(); else if (act === 'again') { shown = ''; update(); }
  });
}
export function unmount() { shown = ''; asked++; drop(); box = null; spot = null; wrong = null; }
/** The sheet goes away with its last strokes written. What the device refused to keep leaves as a file. */
function drop() {
  const old = sheet;
  sheet = null;
  if (!old) return;
  if (old.atRisk) void old.recover().then(() => toast('Your last strokes were not kept here. They are saved as a file.'), () => {});
  void old.unmount();
}

export function update() {
  const at = place();
  // The address has already left for another screen, still on its way.
  if (!NOTEBOOK.test(at.file) || at.review) return;
  file = at.file; id = at.project;
  if (!hub.value && !hub.error) { if (!shown) { shown = 'waiting'; message('Opening ' + name() + '…'); } return; }
  spot = projectAt(at.project);
  if (spot) id = spot.tree.id;
  const key = id + '\n' + file;
  if (key === shown) return;
  shown = key;
  drop();
  void open(++asked);
}

/** The identity of the notebook. A dead address never makes a new notebook; without the Mac, the copy of this device opens. */
async function identity() {
  if (brought.value?.project === id && brought.value.path === file) return brought.value;
  try {
    const { notebooks = [] } = await api('/api/notebooks', { project: id }), known = notebooks.find(one => one.path === file);
    if (known) return { resourceId: known.id, title: known.title };
    const { listed } = await api('/api/context-hub/project-explorer?' + new URLSearchParams({ projectId: id, file }));
    return listed ? {} : null;
  } catch (error) { if (error.name === 'TypeError' || error.status >= 500 || !error.status) return { unsure: true }; throw error; }
}
async function open(mine) {
  wrong = null;
  const again = '<button type="button" class="btn-secondary" data-act="again">Try again</button>';
  message('Opening ' + name() + '…');
  try {
    const found = await identity();
    if (mine !== asked) return;
    if (!found) { wrong = true; message('This notebook no longer exists. It may have been moved or deleted.', again); settle(true); return; }
    box.innerHTML = '';
    const space = spot?.project.space === 'notebooks', host = box;
    const made = await openSheet(host, { project: id, projectName: space ? 'No project' : spot?.project.title || '', path: file, resourceId: found.resourceId, unsure: found.unsure, title: found.title || name(),
      // The picture goes on the sheet once, even if the notebook is opened again.
      image() { const { image } = found; found.image = null; return image; } },
      { close: leave, discuss: ids => talking().then(talk => talk.talkAbout(ids)), changed: () => { if (!told) told = requestAnimationFrame(changed); } });
    if (mine !== asked) { void made.unmount(); return; }
    if (found === brought.value) brought.value = null;
    sheet = made;
    changed();
  } catch (error) {
    if (mine !== asked) return;
    wrong = true;
    message(/while connected|cached|fetch|network|load failed/i.test(error.message) ? 'The Mac does not answer, and this notebook was never opened on this device.' : 'Could not open this notebook. ' + error.message, again);
    settle(true);
  }
}
function changed() {
  told = 0;
  if (!sheet || !box) return;
  document.title = sheet.title + ' — ' + (spot?.project.space === 'notebooks' ? 'No project' : spot?.project.title || 'Notebook') + ' — Context Room';
  // The file was renamed or moved in its project: the address follows, the sheet stays.
  const path = sheet.view?.locator.path;
  if (path && path !== file) { file = path; shown = id + '\n' + file; go(url(), { replace: true }); return; }
  settle(true);
}

/** × : back where one came from; an address opened directly goes to the project of the notebook. */
function out() { if (history.state?.came) history.back(); else go(href(spot && spot.project.space !== 'notebooks' ? { project: id } : {})); }
async function leave() {
  if (!sheet?.atRisk) { out(); return; }
  const { ask } = await import('./actions.js'), kept = sheet;
  ask({ title: 'Save your last strokes first?', text: 'This device could not keep them. Save them as a file, then close the notebook.', ok: 'Save as a file', busy: 'Saving…', yellow: true,
    run: async () => { await kept.recover(); return () => { void kept.unmount(); if (sheet === kept) sheet = null; out(); }; } });
}

/** What the conversation is about. */
export const subject = () => sheet ? { project: id, file, title: sheet.title, kind: 'note', note: sheet, text: null } : wrong ? null : undefined;

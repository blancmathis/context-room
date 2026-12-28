/** Juice — the notebooks of a project, and the notes without a project: their list, a new one, its first image. */
import { NOTEBOOK, api, docUrl, emit, go, hub, isLocal, known as lastOf, learn, place, problemOf, projectAt, projects, refreshHub, spaceOf, toast, when } from './socle.js';

/** What a new note brings to its screen, once: { project, path, resourceId, title, image }. */
export const brought = { value: null };

const kept = new Map();
/** The notebooks of one folder, the last changed first; read again when the Hub has said something new. */
export function notesOf(id) {
  let entry = kept.get(id);
  if (!entry) {
    let asked = null;
    // The names of the last visit, until the folder is read again.
    let last = lastOf('notes ' + id);
    entry = { list: last, error: null, of: null, load: () => asked ||= api('/api/notebooks', { project: id }).then(({ notebooks = [] }) => {
      const list = notebooks.filter(one => NOTEBOOK.test(one.path)).sort((a, b) => String(b.changedAt).localeCompare(String(a.changedAt))), same = JSON.stringify(list) === JSON.stringify(entry.list);
      entry.error = null; entry.list = list; last = null;
      if (!same) learn('notes ' + id, list.map(({ path, title, changedAt, resourceId }) => ({ path, title, changedAt, resourceId })));
      if (!same) emit();
    }, error => { entry.error = error; if (last) entry.list = last = null; }).finally(() => { asked = null; }) };
    kept.set(id, entry);
  }
  if (!hub.known && entry.of !== hub.value) { entry.of = hub.value; void entry.load(); }
  return entry;
}
/** Known without a question to the server. */
const known = id => kept.get(id)?.list || [];
const canHold = spot => Boolean(spot) && isLocal(spot.project, spot.tree) && !problemOf(spot.project, spot.tree);
const places = () => [...projects().map(p => projectAt(p.id)).filter(canHold).map(({ project, tree }) => ({ id: tree.id, name: project.title })), ...(spaceOf() ? [{ id: spaceOf().id, name: 'No project' }] : [])];
let readOf = null;
/** Every notebook, for « Go to »: one folder after the other, never all at once; again when the Hub has said something new. */
async function readAll() { if (readOf === hub.value) return; readOf = hub.value; for (const { id } of places()) await notesOf(id).load(); }
const allNotes = () => places().flatMap(({ id, name }) => known(id).map(note => ({ ...note, name, url: docUrl(id, note.path) })));
/** For « Go to »: the notebooks that answer, then « New note », in the project on screen or without a project. */
export function hits(pick) {
  void readAll();
  const spot = place().project && projectAt(place().project), here = canHold(spot) && spot.project.space !== 'notebooks' ? spot : null;
  const fresh = { title: 'New note', sub: here ? 'In ' + here.project.title : 'No project', url: '#new-note', run: () => make(here?.tree.id || '').catch(error => toast(error.name === 'TypeError' ? 'The Mac does not answer. A new note needs it.' : error.message)) };
  return [...pick(allNotes().map(note => ({ title: note.title, sub: [note.name, when(note.changedAt)].filter(Boolean).join(' · '), url: note.url }))), ...(pick([{ title: 'New note notebook', sub: '' }]).length ? [fresh] : [])];
}
export const waits = (id, path) => (hub.value?.items || []).some(item => item.type === 'local-asset' && item.projectId === id && item.assetPath === path);

/** A new notebook, then its screen. Without a project it goes with the notes. The server never replaces a file. */
export async function make(project = '', { path = '', title = '', image = null } = {}) {
  const [{ newSpaceNotebook, notebookFileName }, { NOTEBOOK_VERSION }] = await Promise.all([import('/assets/ui/notebook-names.mjs'), import('/assets/notebook_protocol.mjs')]);
  const fresh = newSpaceNotebook();
  let id = project, name = title || fresh.title;
  if (!id) {
    const answer = await api('/api/context-hub/notebook-space', { method: 'POST', body: {} });
    id = answer.project.id;
    if (answer.created) await refreshHub();
  }
  if (!title) {
    await notesOf(id).load();
    for (let n = 2; known(id).some(note => note.title === name); n++) name = fresh.title + ' (' + n + ')';
  }
  if (!path) path = !project ? fresh.path : (await api('/api/context-hub/notebooks/move', { method: 'POST', body: { suggest: true, fromProjectId: id, toProjectId: id, fileName: notebookFileName(name) } })).suggestedPath;
  const made = await api('/api/notebooks/open', { method: 'POST', project: id, body: { protocolVersion: NOTEBOOK_VERSION, id: fresh.id, path, title: name, createOnly: true } }).catch(error => { throw error.code === 'notebook_path_scope' ? new Error('Context Room watches no folder of this project where a notebook can go. Watch a folder first, in the settings of the project.') : error; });
  void notesOf(id).load();
  brought.value = { project: id, path: made.locator.path, resourceId: made.resourceId, title: name, image };
  go(docUrl(id, made.locator.path));
}

/** Juice — what a human reviews in a project: the rules shared by the settings and by the menus of a document or of a folder.
 * More review is written at once. Less review is always a question that names every file that leaves, and nothing else leaves. */
import { act, api, docsOf, esc, follow, prefs, toast } from './socle.js';
import { glob, isWatched, reviewScopePathKey, scopeFolder, scopeState, scopeWithMode, scopeWithout } from '/assets/ui/review-scope.mjs';

export const PROJECT = '/api/context-hub/project-settings';
export const MODES = [['recursive-live', 'All files, and new ones'], ['recursive-current', 'Files that exist today'], ['direct-live', 'This folder only, and new ones'], ['direct-current', 'This folder only, files that exist today']];
export const FIRST = 'Something was taken out of review outside this screen. Decide about it first, in « What to review ».';
export const final = message => Object.assign(new Error(message), { final: true });
/** The server reviews every AGENTS.md, whatever the list says. */
export const always = path => path.slice(path.lastIndexOf('/') + 1) === 'AGENTS.md';
export const scopeOf = ({ watchAllow = [], watchRules = [] }) => ({ watchAllow, watchRules });
export const pathsOf = id => (docsOf(id).files || []).map(file => file.path);
/** What is reviewed before and not after: known documents, and files the list names one by one. */
export function lost(id, before, after) {
  const all = new Set([...pathsOf(id), ...before.watchAllow.filter(line => !line.endsWith('/') && !glob(line)).map(reviewScopePathKey), ...before.watchRules.flatMap(rule => rule.files || []).map(reviewScopePathKey)]);
  return [...all].filter(path => !always(path) && isWatched(before, path) && !isWatched(after, path)).sort((a, b) => a.localeCompare(b, 'en'));
}
export const named = (paths, most = 8) => paths.length ? '<ul class="set-box lost-list">' + paths.slice(0, most).map(path => '<li class="mono">' + esc(path) + '</li>').join('') + (paths.length > most ? '<li>and ' + (paths.length - most) + ' more</li>' : '') + '</ul>' : '';

export const reason = error => error.name === 'TypeError' ? 'Context Room does not answer. Check that it is running, then try again.' : error.message;
/** Less review: always a question that names what is no longer reviewed, and a write that refuses anything it did not name.
 * `make`: the scope that comes out of a scope. `save(check)`: writes what `check(settings)` answers. */
export async function lessReview(id, { title, ok, make, save, before, after = [], still = () => true, open = options => act('ask', options), done = () => {} }) {
  let next;
  try { await docsOf(id).load(); if (docsOf(id).error) throw docsOf(id).error; next = await make(before); } catch (error) { toast(reason(error)); return; }
  if (!still()) return;
  const gone = lost(id, before, next), split = next.split || [], agreed = new Set(gone);
  open({
    title, ok, html: named(gone),
    text: [gone.length === 1 ? 'Agents can change this file without your review.' : gone.length ? 'Agents can change these ' + gone.length + ' files without your review.' : 'No document is reviewed there today. Files added later will not be either.',
      split.length ? 'The other files stay in review one by one. New files in ' + split.map(dir => dir + '/').join(', ') + ' will not join by themselves.' : '', ...after,
      split.length && prefs.value?.appearance?.showHiddenFiles === false ? 'Hidden files are not shown today: those beside it leave review too.' : ''],
    run: async () => {
      // A file may have come while the question was open: it was not named, so it does not leave.
      await docsOf(id).load();
      if (docsOf(id).error) throw docsOf(id).error;
      await save(async settings => {
        const now = scopeOf(settings), then = await make(now), more = lost(id, now, then).filter(path => !agreed.has(path));
        if (more.length) throw final('Something changed meanwhile: ' + more.slice(0, 3).join(', ') + (more.length > 3 ? '…' : '') + ' would leave review too. Close and start again.');
        return then;
      });
      done();
      return 'Saved';
    },
  });
}

const fetched = (id, signal) => api(PROJECT + '?projectId=' + encodeURIComponent(id), { signal });
/** Reads the project and writes on that state; starts again when somebody else wrote in between. */
async function onFresh(id, write, signal) {
  for (let tried = 1; ; tried++) {
    const fresh = await fetched(id, signal);
    try { return await write(fresh); } catch (error) { if (tried >= 4 || error.code !== 'context_hub_project_settings_stale') throw error; }
  }
}
export const writeSettings = (id, make, { signal, deciding = false, took = () => {} } = {}) => onFresh(id, async fresh => {
  took(fresh);
  if (fresh.settings.reviewScopeNotice && !deciding) throw final(FIRST);
  const answer = await api(PROJECT, { method: 'POST', signal, body: { projectId: id, expectedRevision: fresh.revision, ...await make(fresh.settings) } });
  took(answer);
  return answer;
}, signal);

// ---------- From a menu: the page of the project, or a document ----------
const read = async id => (await fetched(id)).settings;
const explorer = (id, body) => api('/api/context-hub/project-explorer/action', { method: 'POST', body: { projectId: id, ...body } });
const again = id => { void docsOf(id).load(); void follow(); };
/** One more file in review: nothing can be lost, so it is written at once. */
export async function watchFile(id, path, name) {
  try { await explorer(id, { action: 'watch-file', path }); } catch (error) { toast('Not saved: ' + reason(error)); return; }
  again(id);
  toast('Changes in ' + name + ' now wait for you');
}
export async function stopWatching(id, path, name, dir = false, still) {
  if (!dir && always(path)) { toast('AGENTS.md files always stay in review.'); return; }
  let settings;
  try { settings = await read(id); if (settings.reviewScopeNotice) throw final(FIRST); } catch (error) { toast(reason(error)); return; }
  await lessReview(id, {
    still, title: 'Stop reviewing ' + name + '?', ok: 'Stop reviewing', before: scopeOf(settings), make: scope => scopeWithout(scope, path, dir, folder => scopeFolder(api, id, folder)),
    after: [dir && pathsOf(id).some(file => file.startsWith(path + '/') && always(file)) ? 'AGENTS.md files there stay in review: they always are.' : ''], done: () => again(id),
    save: check => writeSettings(id, async now => { const { watchAllow, watchRules } = await check(now); return { settings: { watchAllow, watchRules } }; }),
  });
}
/** A folder: which of its files, then the same write as in the settings. */
export async function watchFolder(id, path, name, still = () => true) {
  let scope;
  try {
    const [settings] = await Promise.all([read(id), docsOf(id).load()]);
    if (docsOf(id).error) throw docsOf(id).error;
    if (settings.reviewScopeNotice) throw final(FIRST);
    scope = scopeOf(settings);
  } catch (error) { toast(reason(error)); return; }
  if (!still()) return;
  const mode = scopeState(scope, path, true, pathsOf(id)).mode;
  let choice = Math.max(0, MODES.findIndex(([value]) => value === mode));
  const save = async (value, check) => {
    await onFresh(id, async ({ settings, revision }) => {
      if (settings.reviewScopeNotice) throw final(FIRST);
      await check(settings);
      await explorer(id, { action: 'watch-folder', path, mode: value, expectedRevision: revision });
    });
    again(id);
  };
  void act('ask', {
    title: 'Watch ' + name, text: 'Changes in these files wait for you.', ok: 'Watch', yellow: true,
    html: '<div class="choice-row is-list" role="radiogroup" aria-label="What to review in ' + esc(name) + '"></div>',
    look(mine) {
      const group = mine.box.querySelector('.choice-row');
      group.innerHTML = MODES.map(([, text]) => '<button type="button" class="choice" role="radio">' + text + '</button>').join('');
      const draw = () => [...group.children].forEach((b, i) => { const on = i === choice; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; });
      group.addEventListener('click', event => { const at = [...group.children].indexOf(event.target.closest('.choice')); if (at >= 0) { choice = at; draw(); } });
      draw();
      group.children[choice].focus();
    },
    async run() {
      const value = MODES[choice][0], next = s => scopeWithMode(s, path, value, pathsOf(id)), less = mode.endsWith('-live') && value.endsWith('-current') || mode[0] === 'r' && value[0] === 'd';
      // Fewer files than now: the question that names them comes first.
      if (less || lost(id, scope, next(scope)).length) return () => void lessReview(id, { title: 'Review less of ' + name + '?', ok: 'Change', before: scope, make: next, save: check => save(value, check), after: [value.endsWith('-current') ? 'Files added later will not be reviewed.' : 'Its folders are left out.'] });
      let more = 0;
      await save(value, now => { more = lost(id, scopeOf(now), next(scopeOf(now))).length; if (more) throw final('Something changed meanwhile. Close and start again.'); });
      return 'Changes in ' + name + ' now wait for you';
    },
  });
}

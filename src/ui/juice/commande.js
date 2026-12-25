/** Juice — an agent asks this window to open something: a page, a file, a place in it. Loaded with the first request.
 * It never takes the page away from someone who writes, reviews or has a window open: then it asks first. A request is played once,
 * also when two tabs share the name of this window: the one that holds the lock plays it or asks, the others leave it. */
import { $, activeAt, api, classic, docUrl, esc, go, href, hub, nameWindow, place, projectAt, refreshHub, screenArrive, sheet, toast, workspaceId } from './socle.js';

const NAME = 'context-room:last-agent-command-id:' + workspaceId + ':', FRESH = 60_000;
const wait = ms => new Promise(done => setTimeout(done, ms));
const seen = new Set();
let last = null, bar = null, free = null;

// ---------- Once ----------
/** The same record as the classic page, which keeps one for each folder. */
const played = id => { try { return Object.keys(localStorage).some(key => key.startsWith(NAME) && localStorage.getItem(key) === id); } catch { return false; } };
function record(command) { try { localStorage.setItem(NAME + (projectAt(command.projectId)?.tree.root || ''), command.id); } catch { /* private window */ } }
/** True when this tab answers for the window; it stays so until `release`. */
const hold = () => free || !navigator.locks ? true : new Promise(answer => {
  navigator.locks.request(NAME, { ifAvailable: true }, lock => lock ? new Promise(done => { free = done; answer(true); }) : answer(false)).catch(() => answer(true));
});
function release() { free?.(); free = null; }

// ---------- What must not be interrupted ----------
const typing = node => Boolean(node?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(node?.tagName || ''));
const windowOpen = () => Boolean($('dialog[open], .modal-backdrop.is-open, .menu-popover.is-open') || $('#goto')?.shadowRoot?.querySelector('.modal-backdrop.is-open'));
const isHere = command => { const at = place(); return command.path && at.view === 'file' && at.file === command.path && projectAt(at.project)?.tree.id === projectAt(command.projectId)?.tree.id; };
/** Why the owner is asked first; '' when nothing is lost by opening it now. */
function reason(command, waited) {
  const at = place(), here = isHere(command);
  if (here && !at.review && !command.target && command.view !== 'diff') return '';
  if ($('.markdown-editor-shell')) return 'You are writing here. Your text is kept.';
  if ($('.dictate-row')) return 'You are dictating here.';
  if (typing(document.activeElement)) return 'You are typing here.';
  if ($('.is-selecting')) return 'You are choosing files here.';
  if (at.review && at.review !== 'end' && !(here && command.view === 'diff')) return 'You are in a review. Leaving it decides nothing.';
  if (at.view === 'proposal' && at.proposal !== command.proposal) return 'You are in a proposal. Leaving it decides nothing.';
  return waited || Date.now() - activeAt < 1200 && !(here && !at.review) ? 'Back brings you here again.' : '';
}

// ---------- The agent and this window ----------
/** The address carries the name and the session of the agent, or a token to exchange once for them. */
export async function pair() {
  const asked = new URLSearchParams(location.hash.slice(1)), token = asked.get('pair');
  history.replaceState(history.state, '', location.pathname + location.search);
  let label = asked.get('label'), sessionId = asked.get('session');
  if (token) {
    try {
      const { workspace } = await api('/api/workspaces/pair', { method: 'POST', body: { workspaceId, token } });
      label = workspace?.label || label; sessionId = workspace?.sessionId || sessionId;
    } catch (error) { toast('Pairing did not work: ' + error.message); return; }
    toast('This window is paired with ' + (label || 'the agent') + '.');
  }
  await nameWindow(label, sessionId);
}

// ---------- A request ----------
/** `project`: the one this window showed when the request came, for a request that names none. */
export async function receive(asked, project) {
  if (!asked?.id || seen.has(asked.id) || played(asked.id) || Date.now() - Date.parse(asked.createdAt) > FRESH) return;
  seen.add(asked.id);
  // Of two tabs with the same name, the one on screen goes first.
  if (document.hidden) await wait(600);
  if (played(asked.id) || !await hold()) return;
  if (played(asked.id)) { if (!last) release(); return; }
  const at = place(), still = ['scroll', 'highlight'].includes(asked.action) && !asked.path && at.view === 'file';
  const command = last = { ...asked, projectId: asked.projectId || (still ? at.project : project) || '', path: asked.path || (still ? at.file : ''), view: still ? 'file' : asked.view === 'home' ? 'hub' : asked.view || (asked.path ? 'file' : 'hub') };
  close();
  let waited = false;
  while (windowOpen()) { waited = true; await wait(500); if (last !== command) return; }
  if (!hub.value) await refreshHub();
  if (last !== command) return;
  const why = reason(command, waited);
  if (why) ask(command, why); else play(command);
}
const SETTINGS = { project: 'shared', 'shared-contexts': 'shared', hub: 'projects', 'review-trust': 'review', 'agent-environment': 'agents', startup: 'agents', 'shared-skills': 'agents', preferences: 'appearance' };
/** Where it leads. The graph and the Codex Prompt Center are still in the classic page. */
function addressOf({ view, path, projectId, proposal, settingsSection }) {
  const found = projectId ? projectAt(projectId) : null, project = found?.tree.id || '';
  if (projectId && !found && view !== 'proposal') throw new Error('The agent asked for a project that is not in Context Room.');
  if (view === 'graph' || view === 'codex-prompts' || /^(?:codex-prompts|advanced-extensions)$/.test(settingsSection)) return classic(view === 'graph' ? { project, view, graphScope: path ? 'local' : project && 'project', file: path } : { project, view: 'settings', settings: 'codex-prompts' });
  if (view === 'proposal') return href({ project: project || projectId, view, proposal });
  if (view === 'settings') return href({ project, view, settings: SETTINGS[settingsSection] || settingsSection });
  if (view === 'project-manager') return href({ project, view: 'settings', settings: 'projects' });
  if (path && ['file', 'diff'].includes(view)) {
    if (!project) throw new Error('The agent asked for ' + path + ', but this window shows no project.');
    return docUrl(project, path);
  }
  return href(project ? { project } : {});
}
const labelOf = command => command.path || (command.view === 'settings' || command.view === 'project-manager' ? 'Settings' : command.view === 'proposal' ? 'a proposal' : command.view === 'graph' ? 'the graph' : projectAt(command.projectId)?.project.title || 'Home');
function play(command) {
  const at = place();
  last = null;
  close();
  try {
    const url = addressOf(command);
    record(command);
    if (command.label) nameWindow(command.label).catch(() => {});
    // In the review of this very file, its changes are already on screen.
    if (command.view === 'diff' && at.review && isHere(command)) return;
    const moved = new URL(url, location.href).search !== location.search && !(isHere(command) && !at.review);
    if (moved) go(url);
    if (moved) toast('The agent opened ' + labelOf(command) + '.');
    void arrive(command);
  } catch (error) { toast(error.message); } finally { release(); }
}
/** The page is drawn a little later. Someone who moves in it meanwhile keeps their place. */
export async function arrive({ view, path, projectId, target, highlight, search, filters }) {
  const want = path ? { target, flash: highlight !== false, lines: view === 'diff' } : { search, folder: filters?.[0] || '' };
  if (!path && !want.search && !want.folder) return;
  const from = Date.now(), project = projectAt(projectId)?.tree.id || '';
  while (Date.now() - from < 20_000) {
    await wait(120);
    const at = place();
    if (activeAt > from || at.file !== path && path || projectAt(at.project)?.tree.id !== project) return;
    const found = screenArrive(want);
    if (found === undefined) continue;
    if (!found) toast('The agent showed a place that is not in this text.');
    return;
  }
}

// ---------- The question ----------
function ask(command, why) {
  void sheet('commande');
  bar = document.createElement('div');
  bar.className = 'agent-ask';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'Request of the agent');
  bar.innerHTML = '<div class="agent-ask-text" role="status"></div><div class="agent-ask-actions"><button type="button" class="agent-ask-btn">Later</button><button type="button" class="agent-ask-btn is-main">Go</button></div>';
  const [later, now] = bar.querySelectorAll('button');
  later.onclick = () => { record(command); last = null; close(); release(); };
  now.onclick = () => play(command);
  bar.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); later.click(); } });
  // Before the page: Tab reaches it first, and nothing takes the focus of who is writing.
  document.body.prepend(bar);
  requestAnimationFrame(() => { const text = $('.agent-ask-text', bar || document); if (text) text.innerHTML = '<strong>The agent wants to open <span class="agent-ask-what">' + esc(labelOf(command)) + '</span></strong><span>' + why + '</span>'; });
}
function close() {
  if (!bar) return;
  const back = bar.contains(document.activeElement);
  bar.remove();
  bar = null;
  if (back) $('#main')?.focus({ preventScroll: true });
}

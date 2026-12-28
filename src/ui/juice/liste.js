/** Juice — how the lists of reviews are drawn: the start page and the full list. The other screens only read the queue (revue.js).
 * At the end, the lists kept from one visit to the next and what is read in advance: every page loads this file once it is complete. */
import { $, HERE, KNOWN, activeAt, api, asking, docsOf, early, esc, firstHub, hub, isJuice, isLocal, keyOf, known, learn, learned, orderIn, partsOf, plural, problemOf, projectAt, projects, spaceOf, sumOf, sure } from './socle.js';
import { agentsOf } from './barre.js';
import { isDone, series, svg } from './revue.js';

export const LOUPE = svg(15, 1.75, '<circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/>');
export const enter = (url, label, text = 'Enter review') => '<a class="enter-review-btn" href="' + esc(url) + '" aria-label="' + esc(text + ': ' + label) + '"><span>' + text + '</span><span class="arrow" aria-hidden="true">→</span></a>';
export const pill = n => '<span class="pending-count-pill">' + n + '</span>';
const subOf = r => (r.under || r.projectName) + ' · ' + (r.left ? plural(r.left, 'file') + ' left' : plural(r.files, 'file')) + ' · ' + r.from + (r.flag ? ' · ' + r.flag : '');
/** When the list of a team was not confirmed just now: when the computer last heard from it, and « Offline » when it does not answer. */
function seenAt(list) {
  const { sharedRepositories: all = [], freshness } = hub.value || {}, off = all.filter(r => r.status?.online === false), from = off.length ? off : all;
  if (!list.some(r => r.shared) || !off.length && sure() && freshness?.fresh !== false) return '';
  const at = new Date(from.map(r => r.status?.syncedAt).filter(Boolean).sort()[0] || NaN), day = at.toDateString() === new Date().toDateString() ? '' : at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ', ';
  return (off.length ? ' · Offline' : '') + (isNaN(at) ? '' : ' · Seen at ' + day + at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
}
export const proposalBlock = list => !list.length ? '' : '<div class="proposal-block"><div class="section-head"><h2 class="section-label">Proposals</h2><span class="section-meta">' + list.length + ' awaiting review' + seenAt(list) + '</span></div><div class="review-group">'
  + list.map(r => '<div class="review-group-head is-collapsed proposal-row" data-item="' + esc(r.id) + '"><a class="review-group-left" href="' + esc(r.url) + '">' + pill(r.files) + '<span class="project-main"><span class="review-group-name">' + esc(r.title) + '</span><span class="proposal-sub">' + esc(subOf(r)) + '</span></span></a>' + enter(r.url, r.title, r.begun ? 'Continue' : 'Enter review') + '</div>').join('') + '</div></div>';
export const optionsMenu = snoozed => '<button type="button" class="more-btn" data-act="options" data-key="options" aria-label="Review options" aria-haspopup="menu" aria-expanded="false">⋯</button><div class="menu-popover align-right" id="reviewMenu" role="menu" aria-label="Review options">'
  + '<button type="button" class="menu-item" role="menuitem" data-act="decisions">Recent decisions</button><button type="button" class="menu-item" role="menuitem" data-act="snoozed"><span>Snoozed</span><span class="menu-check" style="width:auto;color:var(--ink-muted)">' + (snoozed || '') + '</span></button><button type="button" class="menu-item" role="menuitem" data-act="cleanup">Clean up older changes</button></div>';
/** Said only when the Hub has just said it: until then these words keep their place, and are not seen. */
export const surely = (html, tag = 'div') => sure() ? html : '<' + tag + ' style="visibility:hidden">' + html + '</' + tag + '>';
export const ALL_CLEAR = '<div class="all-clear-card">' + svg(18, 2.2, '<polyline points="20 6 9 17 4 12"/>', 'all-clear-icon') + '<div><div class="all-clear-title">All changes reviewed</div><div class="all-clear-sub">New changes will appear here.</div></div></div>';
export const waitingCard = text => '<div class="loading-card" role="status"><div class="loading-head"><span class="spinner"></span><span>' + text + '</span></div>' + [[46, 16], [36, 12], [52, 14]].map(([a, b]) => '<div class="skeleton-row"><div class="skeleton-bar" style="width:' + a + '%"></div><div class="skeleton-bar" style="width:' + b + '%"></div></div>').join('') + '</div>';
export const notice = (title, sub, actions = '') => '<div class="notice" role="status"><div><div class="notice-title">' + title + '</div>' + (sub ? '<div class="notice-sub">' + sub + '</div>' : '') + '</div>' + (actions ? '<div class="notice-actions">' + actions + '</div>' : '') + '</div>';
export const unreachable = () => notice('Context Room could not be read', esc(hub.error.message), '<button type="button" class="quiet-btn" data-act="again" data-key="again">Try again</button>');
export const incomplete = unread => unread.length ? notice('This list may be incomplete', esc(unread.slice(0, 3).join(', ') + (unread.length > 3 ? ' and ' + (unread.length - 3) + ' more' : '')) + ' could not be checked.', '<button type="button" class="quiet-btn" data-act="check" data-key="check">Check again</button>') : '';

/** Where « Enter review » of a project leads: its first file, or the place where the review was left. */
export function entry(group, text = 'Enter review') {
  const kept = series.read(), flow = kept?.alone ? null : kept, done = flow?.project === group.key ? Object.values(flow.results).filter(isDone).length : 0;
  const waits = flow?.project === group.key && Object.keys(flow.results).length ? flow.items.map(i => group.rows.find(r => r.id === i.id && !isDone(flow.results[i.id]))).filter(Boolean) : [];
  const first = waits.find(r => flow.results[r.id] !== 'later') || waits[0], total = Math.max(flow?.total || 0, done + group.rows.length);
  return enter((first || group.rows[0]).url, group.name, first ? 'Continue · ' + Math.min(done + 1, total) + ' of ' + total : text);
}

// ---------- The lists kept for the next visit: names and states only ----------
const ROOM = 1_500_000;
let keeping = 0;
export function keep() { keeping ||= setTimeout(write, 1500); }
/** What the lists show, without the identities of the folders, without the people and without the words of a proposal. */
const LEFT_OUT = /^(?:hubSections|author|description|localReviewFiles|reviewId|createdAt|(?!confirm).*Identity)$/;
const brief = value => JSON.parse(JSON.stringify(value, (key, one) => LEFT_OUT.test(key) ? undefined : one));
/** After a restart the counts come a little later: the last ones stay on screen meanwhile. */
export function fill(value, last) {
  let short = false;
  for (const p of value.projects || []) {
    if (!p.available || p.localReviewCount !== null || p.localReviewError) continue;
    const was = last?.projects?.find(one => one.id === p.id);
    if (!Number.isInteger(was?.localReviewCount)) continue;
    short = true;
    p.localReviewCount = was.localReviewCount; p.localReviews = was.localReviews;
    for (const tree of p.worktrees || []) if (tree.localReviewCount === null) tree.localReviewCount = was.worktrees?.find(one => one.id === tree.id)?.localReviewCount ?? null;
    const there = new Set((value.items || []).map(item => item.id));
    value.items = [...(value.items || []), ...(last.items || []).filter(item => item.type === 'local' && item.projectId === p.id && !there.has(item.id))];
  }
  return short;
}
function write() {
  clearTimeout(keeping); keeping = 0;
  if (!learned.size) return;
  try {
    let sizes = {};
    try { sizes = { ...JSON.parse(localStorage.getItem(KNOWN)) }; } catch { /* damaged: counted again from here */ }
    // A project that is hidden, or that is not in the Hub any more, leaves nothing here.
    const here = new Set(['', spaceOf()?.id, ...projects().flatMap(p => [p.id, keyOf(p), ...(p.worktrees || []).map(tree => tree.id)])]), left = name => name && !['hub', 'of'].includes(name) && !here.has(name.split(' ')[1]);
    if (sure()) for (const key of Object.keys(localStorage)) if (key.startsWith(KNOWN) && key !== KNOWN && (left(key.slice(KNOWN.length)) || !known(key.slice(KNOWN.length)))) { localStorage.removeItem(key); delete sizes[key.slice(KNOWN.length)]; }
    for (const [name, value] of learned) {
      if (left(name)) continue;
      const text = JSON.stringify(name === 'hub' ? brief(value) : value);
      delete sizes[name];
      if (text.length > ROOM / 2) { localStorage.removeItem(KNOWN + name); continue; }
      localStorage.setItem(KNOWN + name, sumOf(text) + text);
      sizes[name] = text.length;
    }
    // The oldest ones leave first: the drafts of the documents need this place too.
    let all = Object.values(sizes).reduce((n, size) => n + size, 0);
    for (const name of Object.keys(sizes)) { if (all <= ROOM) break; all -= sizes[name]; delete sizes[name]; localStorage.removeItem(KNOWN + name); }
    localStorage.setItem(KNOWN, JSON.stringify(sizes));
  } catch { try { for (const key of Object.keys(localStorage)) if (key.startsWith(KNOWN)) localStorage.removeItem(key); } catch { /* storage refused */ } }
  learned.clear();
}

// ---------- In advance: the project under the pointer or the focus, two requests at most; a real click stops the others ----------
let waiting = [], aimed = 0, turn = 0;
const wait = ms => new Promise(done => setTimeout(done, ms)), under = () => [...early.values()].filter(one => !one.done).length;
const canRead = spot => Boolean(spot) && isLocal(spot.project, spot.tree) && !problemOf(spot.project, spot.tree);
export function drop(project = '') {
  clearTimeout(aimed);
  turn++;
  waiting = [];
  for (const [key, one] of early) if (!one.done && one.project !== project) { early.delete(key); one.stop.abort(); }
}
function pump() {
  while (waiting.length && under() < 2) {
    const { project, path } = waiting.shift(), key = ' ' + path, stop = new AbortController();
    if (asking.has(key) || early.has(key) && Date.now() - early.get(key).at < 10_000) continue;
    const one = { project, stop, at: Date.now(), done: false, answer: api(path, { signal: stop.signal }) };
    early.set(key, one);
    one.answer.then(() => { one.at = Date.now(); }, () => { if (early.get(key) === one) early.delete(key); }).finally(() => { one.done = true; pump(); });
  }
}
/** The Hub answers one question after the other: where the agent files take long to read, a click would wait behind them. */
const slow = () => performance.getEntriesByType('resource').some(one => one.duration > 300 && one.name.includes('/project-agents?'));
/** The four lists of a project, then a moment when none of them is on its way. */
async function bring(project) {
  const at = '?projectId=' + encodeURIComponent(project);
  waiting = ['docs' + at, 'tools' + at, ...slow() ? [] : ['agents' + at + '&provider=claude-code', 'agents' + at + '&provider=codex']].map(path => ({ project, path: '/api/context-hub/project-' + path }));
  pump();
  while (waiting.length || under()) await wait(100);
}
/** A project that was open once, here or in an earlier visit, is on screen at once: nothing is asked for it. */
const seen = id => known('agents ' + id) && known('docs ' + id);
function onAim(event) {
  const link = event.composedPath().find(node => node.tagName === 'A' && node.href), url = link && new URL(link.href), project = url?.searchParams.get('project');
  clearTimeout(aimed);
  if (!project || !isJuice(url) || !['', 'hub'].includes(url.searchParams.get('view') || '')) return;
  const spot = projectAt(project);
  if (canRead(spot) && !seen(spot.tree.id)) aimed = setTimeout(() => void bring(spot.tree.id), 60);
}
/** Nobody has touched the page for a moment, and it is on screen. */
const quiet = async () => { do await wait(400); while (document.hidden || Date.now() - activeAt < 1500 || under()); };
export async function begin() {
  // From one link of the side bar to the next, the event does not leave its shadow tree: it is heard there too.
  if (HERE) for (const node of [window, $('#sidebar > .cr-side').shadowRoot]) for (const type of ['pointerover', 'focusin']) node.addEventListener(type, onAim, { passive: true });
  addEventListener('pagehide', write);
  keep();
  // The code of the screens, one after the other.
  for (const name of ['projet', 'lecture', 'relecture', 'agents', 'changements', 'accueil']) { await quiet(); await Promise.all(partsOf(name)); }
  await firstHub;
  // The lists of the projects never opened here, one at a time: their first page opens on them, like the next ones.
  for (const { id } of HERE ? projects() : []) {
    const spot = projectAt(id);
    if (!canRead(spot) || seen(spot.tree.id)) continue;
    await quiet();
    if (slow()) return;
    const mine = ++turn, began = Date.now();
    await bring(spot.tree.id);
    // A click came meanwhile: this project waits for its own.
    if (mine !== turn) continue;
    docsOf(spot.tree.id); agentsOf(spot.tree.id);
    await api('/api/docs/navigation', { project: spot.tree.id }).then(value => learn('order ' + spot.tree.id, orderIn(value)), () => {});
    // The Hub is slow here, and a click would wait behind it: the others come with a next visit.
    if (Date.now() - began > 2500) return;
  }
}

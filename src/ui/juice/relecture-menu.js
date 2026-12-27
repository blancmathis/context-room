/** Juice — the ⋯ menu of the review: what it opens is asked when it is asked for (relecture.js draws the menu itself). */
import { act, api, docUrl, esc, nameOf, sheet, when } from './socle.js';
import { banner, docChecks, risks } from './passages.js';

const link = (url, text) => '<a href="' + esc(url) + '">' + text + '</a>';
const WHY = {
  provider: ['Provider', 'This file sets how the agent runs.', 'Accepting marks this configuration as reviewed.'], memory: ['Memory', 'Agents may recall this in later sessions.', 'Accepting marks this memory as checked.'],
  instructions: ['Instructions and hooks', 'Agents load this when a session starts.', 'Accepting marks this version as the instructions you approved.'], docs: ['Docs', 'Agents read this doc when a task needs it.', 'Accepting lets Context Room serve this version to agents.'],
};
function whyOf(path, startup) {
  const p = path.toLowerCase();
  return WHY[/(^|\/)(\.claude\/settings[^/]*\.json|\.codex\/config\.toml|\.mcp\.json|opencode\.jsonc?|\.cursor\/mcp\.json)$/.test(p) ? 'provider' : /(^|\/)(memory\.md|claude\.local\.md)$|(^|\/)memory\//.test(p) ? 'memory'
    : startup?.kind || /(^|\/)(agents|claude|gemini)\.md$|(^|\/)skills\/|(^|\/)\.claude\/(rules|hooks|commands|agents)\//.test(p) ? 'instructions' : 'docs'];
}
export function why(i, d) {
  const [name, reads, effect] = whyOf(i.path, d?.startup);
  void act('ask', { title: 'Why review this file', cancel: 'Close', text: [name + ' — ' + reads, effect, 'An agent never decides a review.'] });
}
const fact = ([name, value]) => '<div><span>' + name + '</span><span>' + value + '</span></div>';
const facts = rows => '<div class="review-facts">' + rows.filter(([, value]) => value).map(fact).join('') + '</div>';
/** The window opens at once with what the page knows; a slow Hub only delays the documents linked with this one. */
export async function context(i, d) {
  const asked = api('/api/context-hub/document-inspect?' + new URLSearchParams({ path: i.path, projectId: i.projectId, locationId: i.projectId }), { project: i.projectId }).catch(() => null);
  const mine = await act('ask', { title: 'Context', cancel: 'Close', html: facts([
    ['Project', esc(i.projectTitle)], ['File', '<code>' + esc(i.path).replaceAll('/', '/<wbr>') + '</code>'], ['Type', whyOf(i.path, d?.startup)[0]],
    ['Accepted version', d?.record?.review?.reviewedAt ? 'Accepted ' + esc(when(d.record.review.reviewedAt)) : d?.kind === 'added' ? 'None: nobody has accepted this file' : ''],
    ['Depends on', Object.keys(d?.record?.dependencyVersions || {}).map(name => esc(nameOf(name))).join(', ')],
  ]) });
  void asked.then(more => {
    const nodes = more?.connections?.nodes || [], me = nodes.find(n => n.path === i.path), near = me ? nodes.filter(n => n.path && n !== me && more.connections.edges.some(e => e.from === me.id && e.to === n.id || e.to === me.id && e.from === n.id)) : [];
    if (near.length) mine?.box.querySelector('.review-facts')?.insertAdjacentHTML('beforeend', fact(['Linked with', near.slice(0, 8).map(n => link(docUrl(i.projectId, n.path), esc(n.label || nameOf(n.path)))).join(', ')]));
  });
}
export async function changes(i, d) {
  const mine = await act('ask', { title: 'Changes since last commit', cancel: 'Close', large: true, text: d.diff ? ' ' : 'Reading the changes…', html: '<div class="commit-lines" tabindex="0" role="region" aria-label="Changed lines" hidden></div>' }), said = mine?.box.querySelector('.modal-copy'), box = mine?.box.querySelector('.commit-lines');
  if (!box) return;
  let diff;
  try { diff = d.diff || (d.diff = await api('/api/file/diff?path=' + encodeURIComponent(i.path), { project: i.projectId })); } catch (error) { said.textContent = 'Not available now. ' + error.message; return; }
  const lines = (diff.patch || '').split('\n'), from = lines.findIndex(line => line.startsWith('@@')), marks = from < 0 ? [] : lines.slice(from).filter(line => /^[+-]/.test(line) && line.length > 1);
  said.textContent = marks.length ? '+' + diff.additions + ' −' + diff.deletions : diff.available === false || !diff.patch && diff.reason ? 'This project has no commit to compare with.' : 'No change since the last commit.';
  box.innerHTML = marks.slice(0, 400).map(line => '<div class="commit-line ' + (line[0] === '+' ? 'is-add' : 'is-del') + '">' + (line[0] === '+' ? '+ ' : '− ') + esc(line.slice(1)) + '</div>').join('') + (marks.length > 400 ? '<p class="diff-note">The first 400 lines are shown.</p>' : '');
  box.hidden = !marks.length;
}
/** An HTML page is alone on screen: what it does not show (`seen`) and the checks of its text are here. */
export function hides(i, d, done, seen) {
  const html = (seen ? banner('', seen.title, seen.summary, seen.rows) : '') + risks(d.signals || []) + docChecks(d.checks);
  void act('ask', { title: 'What the page does not show', cancel: 'Close', large: true, ...(html ? { html: '<div class="page-hides" tabindex="0" role="region" aria-label="What the page does not show">' + html + '</div>' } : { text: 'Nothing: all of it is on the page.' }) });
}
/** `done`: the file is gone. */
export async function erase(i, d, done) {
  const [pen] = await Promise.all([import('./edition.js'), sheet('edition')]);
  await pen.remove({ project: i.projectId, file: i.path, done });
}

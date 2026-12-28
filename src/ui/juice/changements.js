/** Juice — every change that waits, across projects: read one, or select several and decide them together. */
import { $, act, api, closeMenu, esc, hub, href, openMenu, paint, plural, problemOf, projects, refreshHub, remember, settle, toast, when, titled } from './socle.js';
import { doubts, queue, tick } from './revue.js';
import { ALL_CLEAR, entry, incomplete, notice, optionsMenu, pill, proposalBlock, surely, unreachable, waitingCard } from './liste.js';

const PAGE = 80;
let box = null, page = null, bar = null, model = null, selecting = false, drafts = false, more = new Map(), folds = {}, allNotices = false;
/** What is ticked: id → version seen when it was ticked. A new version has to be looked at again. */
const picked = new Map();
/** Files removed together, one set per worktree: the list comes when the set is opened. */
const sets = new Map();

export function mount(target) {
  box = document.createElement('div');
  box.className = 'home-inner';
  box.innerHTML = '<div class="queue-page"></div><div class="menu-popover row-menu" id="changeMenu" role="menu" aria-label="Change options"></div>';
  target.append(box);
  page = box.firstChild;
  bar = document.createElement('div');
  bar.hidden = true;
  $('#main').append(bar);
  selecting = false; drafts = false; allNotices = false; more = new Map(); folds = remember('queue folds') || {};
  picked.clear(); sets.clear();
  box.addEventListener('click', onClick);
  bar.addEventListener('click', onClick);
  box.addEventListener('contextmenu', event => {
    const row = event.target.closest('.review-item-row[data-item], .proposal-row[data-item]');
    if (row) { event.preventDefault(); rowMenu(row, event.clientX, event.clientY); }
  });
}
export function unmount() { $('#main').classList.remove('is-selecting'); bar.remove(); box = null; }

const isPicked = r => picked.get(r.id) === r.token, isStale = r => picked.has(r.id) && !isPicked(r);
const chosen = () => model.rows.filter(isPicked);
const flags = r => [isStale(r) ? 'Changed since selected' : '', r.flag].filter(Boolean).map(f => '<span class="review-item-flag">' + f + '</span>').join('');
const box3 = list => { const n = list.filter(isPicked).length; return n === list.length ? true : n ? 'part' : false; };
const aria = state => state === 'part' ? 'mixed' : String(state);

function rowOf(r) {
  const title = '<span class="review-item-title" title="' + esc(r.path || r.title) + '">' + esc(r.title) + '</span>', meta = '<span class="review-item-meta">' + flags(r) + '<span>' + esc(r.kind === 'file' ? r.place : (r.under || r.projectName) + ' · ' + plural(r.files, 'file')) + '</span></span>', on = isPicked(r);
  return selecting ? '<button type="button" class="review-item-row' + (on ? ' is-selected' : '') + '" role="checkbox" aria-checked="' + on + '" data-item="' + esc(r.id) + '" data-key="' + esc(r.id) + '"><span class="review-item-left">' + tick(on) + title + '</span>' + meta + '</button>'
    : '<a class="review-item-row" href="' + esc(r.url) + '" data-item="' + esc(r.id) + '" data-key="' + esc(r.id) + '">' + title + meta + '</a>';
}
function setOf(tree, list) {
  const places = new Set(list.map(r => r.place)), place = places.size === 1 ? list[0].place : plural(places.size, 'folder'), title = list.length + ' files removed together', meta = '<span class="review-item-meta"><span class="review-item-flag">Deleted</span><span>' + esc(place) + '</span></span>';
  if (selecting) {
    const on = box3(list);
    return '<button type="button" class="review-item-row' + (on ? ' is-selected' : '') + '" role="checkbox" aria-checked="' + aria(on) + '" data-pickset="' + esc(tree) + '" data-key="set ' + esc(tree) + '"><span class="review-item-left">' + tick(on) + '<span class="review-item-title">' + title + '</span></span>' + meta + '</button>';
  }
  const set = sets.get(tree), url = new Map(list.map(r => [r.path, r.url]));
  let body = '';
  if (set?.open) {
    const n = set.items ? set.ticks.size : 0;
    body = '<div class="set-body">' + (set.error ? '<div class="set-foot"><span>' + esc(set.error) + '</span><button type="button" class="quiet-btn" data-reread="' + esc(tree) + '">Try again</button></div>' : !set.items ? '<div class="set-foot"><span>Reading the removed files…</span></div>'
      : set.items.map(i => '<div class="set-line"><button type="button" class="set-row" role="checkbox" aria-checked="' + set.ticks.has(i.path) + '" data-removed="' + esc(i.path) + '" data-tree="' + esc(tree) + '" data-key="removed ' + esc(i.path) + '">' + tick(set.ticks.has(i.path)) + '<span class="set-path">' + esc(i.path) + '</span></button>' + (i.protected ? '<span class="set-tag">Protected</span>' : '') + (url.has(i.path) ? '<a href="' + esc(url.get(i.path)) + '" aria-label="Review ' + esc(i.path) + '">Review</a>' : '') + '</div>').join('')
        + '<div class="set-foot"><span>These files are already gone. This only says it was intended.</span><button type="button" class="quiet-btn" id="confirmRemoved" data-confirm="' + esc(tree) + '" data-key="confirm ' + esc(tree) + '"' + (n ? '' : ' disabled') + '>Confirm ' + plural(n, 'removal') + '</button></div>') + '</div>';
  }
  return '<button type="button" class="review-item-row" data-set="' + esc(tree) + '" data-key="set ' + esc(tree) + '" aria-expanded="' + Boolean(set?.open) + '"><span class="review-item-left"><span class="caret' + (set?.open ? ' is-open' : '') + '" aria-hidden="true">▸</span><span class="review-item-title">' + title + '</span></span>' + meta + '</button>' + body;
}
/** The rows of one project; two files or more removed in one folder make one line. */
function lines(group) {
  const removed = new Map(), out = [];
  for (const r of group.rows) if (r.removed) removed.set(r.tree, [...(removed.get(r.tree) || []), r]);
  for (const r of group.rows) {
    const set = r.removed && removed.get(r.tree);
    if (!set || set.length < 2) out.push(rowOf(r));
    else if (set[0] === r) out.push(setOf(r.tree, set));
  }
  return out;
}
function groupOf(group) {
  const shut = Boolean(folds[group.key]), on = box3(group.rows), all = lines(group), most = more.get(group.key) || PAGE;
  return '<div class="review-group"><div class="review-group-head' + (shut ? ' is-collapsed' : '') + '"><button type="button" class="review-group-left" data-key="group ' + esc(group.key) + '" ' + (selecting ? 'data-pick="' + esc(group.key) + '" role="checkbox" aria-checked="' + aria(on) + '" aria-label="Select all of ' + esc(group.name) + '">' + tick(on) : 'data-fold="' + esc(group.key) + '" aria-expanded="' + !shut + '">')
    + pill(group.rows.length) + '<span class="review-group-name">' + esc(group.name) + '</span></button>' + (selecting ? '' : entry(group)) + '</div>'
    + (shut ? '' : all.slice(0, most).join('') + (all.length > most ? '<button type="button" class="show-all-row" data-more="' + esc(group.key) + '" data-key="more ' + esc(group.key) + '">Show ' + Math.min(PAGE, all.length - most) + ' more of ' + (all.length - most) + '</button>' : '')) + '</div>';
}
const actor = who => !who ? '' : /agent|claude|codex/i.test(who) ? ' · an agent' : ' · ' + esc(who);
function removals() {
  const list = projects().filter(p => !problemOf(p)).flatMap(p => (p.worktrees?.length ? p.worktrees : [p]).flatMap(t => (t.watchRemovals || []).filter(r => r.waiting !== false).map(r => ({ ...r, project: p, tree: t.id }))));
  return (allNotices ? list : list.slice(0, 3)).map(r => {
    const path = r.path.replace(/ #\w+$/, ''), name = path.split('/').filter(Boolean).pop(), n = Number(r.waiting) || 0;
    return notice('<strong title="' + esc(path) + '">' + esc(name) + '</strong> left review in ' + esc(r.project.title) + actor(r.actor) + (when(r.at) ? ' · ' + when(r.at) : ''), 'Agents can change it without your review.' + (n ? ' ' + plural(n, 'change') + ' still wait' + (n === 1 ? 's' : '') + '.' : ''),
      '<button type="button" class="text-btn" data-removal="dismiss" data-id="' + esc(r.id) + '" data-tree="' + esc(r.tree) + '" data-key="keep ' + esc(r.id) + '">Keep it out</button><button type="button" class="quiet-btn" data-removal="restore" data-id="' + esc(r.id) + '" data-tree="' + esc(r.tree) + '" data-key="restore ' + esc(r.id) + '">Put back in review</button>');
  }).join('') + (list.length > 3 && !allNotices ? notice(plural(list.length - 3, 'more path') + ' left review', '', '<button type="button" class="quiet-btn" data-act="notices" data-key="notices">See them</button>') : '');
}
function draftBlock() {
  const away = new Set(hub.value.attention?.hiddenProjects || []), list = (hub.value.workingDrafts || []).filter(d => !away.has(d.projectKey));
  return !list.length || selecting ? '' : '<div class="review-group drafts"><button type="button" class="show-all-row" id="draftsBtn" data-act="drafts" data-key="drafts" aria-expanded="' + drafts + '"><span class="caret' + (drafts ? ' is-open' : '') + '" aria-hidden="true">▸</span>&nbsp; Working drafts · ' + list.length + '</button>'
    + (drafts ? list.map(d => '<button type="button" class="review-item-row" data-draft="' + esc(d.id) + '" data-tree="' + esc(d.projectId) + '" data-key="draft ' + esc(d.projectId + ' ' + d.id) + '"><span class="review-item-title">' + esc(d.title || 'Draft') + '</span><span class="review-item-meta"><span class="review-item-flag">Not sent for review yet</span><span>' + esc(d.projectTitle || '') + '</span></span></button>').join('') : '') + '</div>';
}
/** The window of one draft, the same as in the classic page: its text is sent only with « Submit for review ». */
let asking = false;
async function openDraft(id, tree) {
  const item = hub.value.workingDrafts?.find(d => d.id === id && d.projectId === tree);
  if (asking || !item) return;
  asking = true;
  try {
    const { openLocalDraftEditor } = await import('/assets/local-draft-editor.mjs');
    if (!box) return;
    // It waits for its first read, so the way back is set before.
    void openLocalDraftEditor({ item, api: (path, options) => api(path, { ...options, project: tree }), onChange: () => refreshHub() }).catch(error => toast(error.message));
  } catch { toast('Not loaded. Check the connection and try again.'); } finally { asking = false; }
}

export function update() {
  if (!box) return;
  titled('Awaiting review — Context Room');
  const back = '<a class="back-link" id="backHome" href="' + esc(href()) + '">← Home</a>', top = menu => back + '<div class="queue-head"><h1 class="queue-title">Awaiting review</h1><div class="section-head-right">' + menu + '</div></div>';
  model = queue();
  if (!hub.value) { paint(page, top('') + '<p class="queue-sub">' + (hub.error ? 'Not available now' : 'Loading changes…') + '</p>' + (hub.error ? unreachable() : waitingCard('Loading projects…'))); drawBar(); settle(Boolean(hub.error)); return; }
  const { rows, proposals, groups, snoozed } = model, files = rows.length - proposals.length, state = doubts(), here = new Set(rows.map(r => r.id));
  for (const id of picked.keys()) if (!here.has(id)) picked.delete(id);
  if (!rows.length) selecting = false;
  for (const [tree, set] of sets) if (set.open && set.versions !== versionsOf(tree)) void readSet(tree);
  const later = snoozed.length ? ' · <button type="button" id="snoozedLink" data-act="snoozed" data-key="later">' + snoozed.length + ' snoozed</button>' : '', notes = (hub.error ? unreachable() : '') + removals() + incomplete(state.unread);
  const sub = rows.length ? [proposals.length ? plural(proposals.length, 'proposal') : '', files ? plural(files, 'change') + ' across ' + plural(groups.length, 'project') : ''].filter(Boolean).join(' · ') : state.checking ? 'Loading changes…' : surely(state.unread.length ? 'Nothing waits in the projects that could be checked' : 'Nothing waits for you', 'span');
  paint(page, top((rows.length ? '<button type="button" class="quiet-btn" id="selectBtn" data-act="select" data-key="select"' + (selecting ? ' hidden' : '') + '>Select</button>' : '') + optionsMenu(snoozed.length)) + '<p class="queue-sub">' + sub + later + '</p>' + notes
    + (selecting ? (proposals.length ? '<div class="proposal-block"><div class="section-head"><h2 class="section-label">Proposals</h2></div><div class="review-group">' + proposals.map(rowOf).join('') + '</div></div>' : '') : proposalBlock(proposals))
    + (groups.length ? '<div class="section-head"><h2 class="section-label">Changes</h2></div><div class="review-queue">' + groups.map(groupOf).join('') + '</div>' : rows.length ? '' : state.checking ? waitingCard('Checking ' + plural(projects().length, 'project') + '…') : state.unread.length ? '' : surely(ALL_CLEAR))
    + draftBlock());
  drawBar();
  settle(!state.checking);
}
function drawBar() {
  const n = selecting ? chosen().length : 0, off = n ? '' : ' disabled', all = selecting && n === model.rows.length, count = n ? ' ' + n : '';
  $('#main').classList.toggle('is-selecting', selecting);
  bar.hidden = !selecting;
  paint(bar, !selecting ? '' : '<div class="select-bar" id="selectBar" role="toolbar" aria-label="Selected changes"><div class="select-left"><button type="button" class="select-x" data-act="stop" data-key="stop" aria-label="Stop selecting">×</button><span class="select-count" aria-live="polite">' + n + ' selected</span><button type="button" class="text-btn" data-act="all" data-key="all">' + (all ? 'Select none' : 'Select all ' + model.rows.length) + '</button></div><div class="select-right"><button type="button" class="text-btn" data-act="snooze" data-key="bar snooze"' + off + '>Snooze…</button><button type="button" class="quiet-btn" data-act="reject" data-key="bar reject"' + off + '>Reject' + count + '</button><button type="button" class="yellow-btn" data-act="accept" data-key="bar accept"' + off + '>Accept' + count + '</button></div></div>');
}
function select(on, focus = true) {
  selecting = on;
  if (!on) picked.clear();
  update();
  if (focus) $(on ? '.select-x' : '#selectBtn', on ? bar : page)?.focus({ preventScroll: true });
}
export function escape() { if (selecting) select(false); }
const pick = (list, on) => list.forEach(r => on ? picked.set(r.id, r.token) : picked.delete(r.id));
/** After a decision: what was decided leaves the selection; the rest stays ticked. */
function decided(done) { done.forEach(r => picked.delete(r.id)); if (!picked.size) select(false, false); else update(); }

// ---------- Files removed together ----------
const versionsOf = tree => model.rows.filter(r => r.tree === tree && r.removed).map(r => r.token + r.path).join();
async function readSet(tree) {
  const old = sets.get(tree), set = { open: true, versions: versionsOf(tree), items: null, ticks: new Set(), error: '' };
  sets.set(tree, set);
  try {
    const answer = await api('/api/docqa/review-deletions', { project: tree }), here = new Set(model.rows.filter(r => r.tree === tree && r.removed).map(r => r.path));
    set.key = answer.key;
    set.items = (answer.items || []).filter(i => here.has(i.path));
    set.ticks = new Set(set.items.filter(i => !i.protected && !(old?.items && !old.ticks.has(i.path) && old.items.some(o => o.path === i.path))).map(i => i.path));
  } catch (error) { set.error = error.message; }
  if (sets.get(tree) === set) update();
}

// ---------- Menu of one change ----------
function rowMenu(row, x, y) {
  const r = model.rows.find(one => one.id === row.dataset.item), menu = $('#changeMenu', box);
  if (!r) return;
  closeMenu();
  menu.dataset.item = r.id;
  menu.innerHTML = '<a class="menu-item" role="menuitem" href="' + esc(r.url) + '">Open</a><button type="button" class="menu-item" role="menuitem" data-act="pick">' + (isPicked(r) ? 'Unselect' : 'Select') + '</button><button type="button" class="menu-item" role="menuitem" data-act="snooze-one">Snooze…</button>';
  openMenu(row.matches('a, button') ? row : $('a', row), menu);
  menu.style.left = Math.max(8, Math.min(x, innerWidth - 190)) + 'px';
  menu.style.top = Math.max(8, Math.min(y, innerHeight - 150)) + 'px';
}

function onClick(event) {
  const button = event.target.closest('button');
  if (!button) return;
  const d = button.dataset, name = d.act, inMenu = button.closest('#changeMenu');
  if (name === 'options') { openMenu(button, $('#reviewMenu', box)); return; }
  const one = inMenu && model.rows.find(r => r.id === inMenu.dataset.item);
  if (button.matches('.menu-item')) closeMenu({ focus: true });
  if (name === 'select') select(true);
  else if (name === 'stop') select(false);
  else if (name === 'all') { const all = chosen().length === model.rows.length; pick(model.rows, !all); update(); }
  else if (name === 'accept' || name === 'reject' || name === 'snooze') void act(name, chosen(), decided);
  else if (name === 'pick') { if (one) { pick([one], !isPicked(one)); select(selecting || picked.size > 0, false); $('[data-key="' + CSS.escape(one.id) + '"]', page)?.focus({ preventScroll: true }); } }
  else if (name === 'snooze-one') { if (one) void act('snooze', [one], decided); }
  else if (name === 'decisions') void act('decisions');
  else if (name === 'snoozed') void act('snoozedWindow');
  else if (name === 'cleanup') void act('cleanup');
  else if (name === 'again') { button.disabled = true; void refreshHub().then(() => { button.disabled = false; }); }
  else if (name === 'check') { button.disabled = true; void act('checkAgain').then(() => { button.disabled = false; }); }
  else if (name === 'notices') { allNotices = true; update(); }
  else if (name === 'drafts') { drafts = !drafts; update(); }
  else if (d.draft) void openDraft(d.draft, d.tree);
  else if (d.removal) { button.disabled = true; void act('watchRemoval', d.tree, d.id, d.removal).finally(() => { button.disabled = false; }); }
  else if (d.fold) { folds[d.fold] = !folds[d.fold]; remember('queue folds', folds); update(); }
  else if (d.more) { more.set(d.more, (more.get(d.more) || PAGE) + PAGE); update(); }
  else if (d.pick) { const { rows } = model.groups.find(g => g.key === d.pick); pick(rows, box3(rows) !== true); update(); }
  else if (d.pickset) { const list = model.rows.filter(r => r.tree === d.pickset && r.removed); pick(list, box3(list) !== true); update(); }
  else if (d.item) { const r = model.rows.find(x => x.id === d.item); pick([r], !isPicked(r)); update(); }
  else if (d.set) { const set = sets.get(d.set); if (set?.open) { set.open = false; update(); } else { void readSet(d.set); update(); } }
  else if (d.reread) { void readSet(d.reread); update(); }
  else if (d.removed) { const { ticks } = sets.get(d.tree); ticks.has(d.removed) ? ticks.delete(d.removed) : ticks.add(d.removed); update(); }
  else if (d.confirm) {
    const set = sets.get(d.confirm), paths = [...set.ticks];
    void act('confirmRemovals', { tree: d.confirm, key: set.key, paths, guarded: set.items.some(i => i.protected && set.ticks.has(i.path)) }, () => sets.delete(d.confirm));
  }
}

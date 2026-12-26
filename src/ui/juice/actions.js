/** Juice — the decisions a human takes on what waits for review, each one in a small window. The server stays the only judge. */
import { $, api, closeMenu, cue, emit, esc, folderOf, follow, hub, keyOf, nameOf, notLoaded, place, plural, pressed, projects, refreshHub, sheet, sidebar, toast, when } from './socle.js';
import { doubts, hide, partsOf, queue, tick } from './revue.js';

const MOST = 200; // items of one batch, as on the server
const OWN = 'I am deciding this myself. An agent never decides a review.';
const items = rows => rows.flatMap(partsOf).map(p => ({ id: p.id, revisionToken: p.token }));
/** The rows of one batch: the proposal of a folder counts for each of its subjects, and is never cut in two. */
const first = rows => { let n = 0; return rows.filter((r, i) => (n += partsOf(r).length) <= MOST || !i); };
const count = (n, word = 'change') => n === 1 ? 'the ' + word : n + ' ' + word + 's';
const listed = (names, most = 3) => names.slice(0, most).join(', ') + (names.length > most ? ' and ' + (names.length - most) + ' more' : '');

// ---------- One window at a time ----------
let win = null;
/** Opens a window on top of the page, or replaces the one that is open. */
function open({ label, html, wide = false, back = null, focus = '' }) {
  let from = win ? win.from : document.activeElement;
  while (from?.shadowRoot?.activeElement) from = from.shadowRoot.activeElement;
  if (!win && pressed && (from === document.body || from === $('#main'))) {
    const again = pressed.isConnected ? pressed : pressed.dataset.key && $('[data-key="' + CSS.escape(pressed.dataset.key) + '"]');
    if (again?.offsetParent) from = again;
  }
  // From the sidebar of a phone: it closes, and its button is where one comes back.
  if (!win && $('#sidebar').classList.contains('is-open')) { sidebar(false); from = $('#mobileMenuBtn'); }
  win?.box.remove();
  if (!win) { closeMenu(); addEventListener('keydown', onKey, true); }
  $('.app').inert = true;
  const box = document.createElement('div');
  box.className = 'modal-backdrop is-open';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', label);
  box.innerHTML = '<div class="modal-window' + (wide ? '' : ' is-small') + '" tabindex="-1">' + html + '</div>';
  document.body.append(box);
  const mine = win = { box, from, back, busy: false };
  let down = null;
  box.addEventListener('pointerdown', event => { down = event.target; });
  box.addEventListener('click', event => { if (event.target.closest('[data-close]') || (event.target === box && down === box)) leave(); });
  (focus && $(focus, box) || $('.modal-window', box)).focus({ preventScroll: true });
  return mine;
}
export function close() {
  if (!win) return;
  const { box, from } = win, key = from?.dataset?.key;
  win = null;
  box.remove();
  removeEventListener('keydown', onKey, true);
  $('.app').inert = false;
  const target = from?.isConnected && from !== document.body ? from : key && $('[data-key="' + CSS.escape(key) + '"]');
  (target || $('#main')).focus({ preventScroll: true });
}
/** For the windows of another module: the same single window. */
export { open };
/** Back or Forward: the window belongs to the screen that goes away. One that saves stays: its answer is still to come. */
export const away = () => { if (win && !win.busy) close(); };
/** Escape, Cancel or a tap outside: back to the list it came from, when there is one. */
function leave() {
  if (!win || win.busy) return;
  const { back } = win;
  if (back) back(); else close();
}
function onKey(event) {
  event.stopPropagation();
  if (event.key === 'Escape') { event.preventDefault(); if (!event.isComposing) leave(); return; }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); return; }
  const group = event.target.closest?.('[role="radiogroup"]'), step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  if (!group || !step) return;
  event.preventDefault();
  const all = [...group.children], next = all[(all.indexOf(event.target) + step + all.length) % all.length];
  next.focus();
  next.click();
}
export const reason = error => error.name === 'TypeError' ? 'Context Room does not answer. Check that it is running, then try again.' : error.message;
/** A question: Cancel, and one button that acts. `run` throws to keep the window open with the reason; `error.final` closes the door for good. */
export function ask({ title, text = [], html = '', own = false, check = own ? OWN : '', ok, busy = 'Saving…', yellow = false, cancel = 'Cancel', run, back, large = false, ready = () => true, look }) {
  const [heading, copy, actions, quiet, strong] = large ? ['modal-heading', 'modal-copy', 'modal-actions', 'secondary-btn', 'primary-yellow-btn'] : ['ask-title', 'ask-text', 'ask-actions', 'text-btn', yellow ? 'yellow-btn' : 'quiet-btn'];
  const mine = open({
    label: title, back, wide: large, focus: check ? '.ask-check' : '.' + actions + ' [data-close]',
    html: '<div class="modal-body"><h2 class="' + heading + '">' + esc(title) + '</h2>' + [text].flat().filter(Boolean).map(t => '<p class="' + copy + '">' + esc(t) + '</p>').join('') + html
      + (check ? '<button type="button" class="ask-check" role="checkbox" aria-checked="false">' + tick(false) + '<span>' + esc(check) + '</span></button>' : '')
      + '<p class="ask-error" role="alert"></p><div class="' + actions + '"><button type="button" class="' + quiet + '" data-close>' + cancel + '</button>' + (ok ? '<button type="button" class="' + strong + '" data-ok>' + esc(ok) + '</button>' : '') + '</div></div>',
  });
  const box = mine.box, button = $('[data-ok]', box), tickBox = $('.ask-check', box);
  let sure = !check, final = false;
  mine.refresh = () => { if (button) button.disabled = mine.busy || final || !sure || !ready(); };
  mine.refresh();
  tickBox?.addEventListener('click', () => {
    sure = !sure;
    tickBox.setAttribute('aria-checked', String(sure));
    $('.check', tickBox).outerHTML = tick(sure);
    mine.refresh();
  });
  button?.addEventListener('click', async () => {
    if (mine.busy) return;
    mine.busy = true;
    button.textContent = busy;
    $('[data-close]', box).disabled = true;
    $('.ask-error', box).textContent = '';
    mine.refresh();
    try {
      const said = await run();
      if (win === mine) { mine.busy = false; if (back) back(); else close(); }
      if (typeof said === 'string') toast(said); else said?.();
    } catch (error) {
      final = Boolean(error.final);
      $('.ask-error', box).textContent = reason(error);
    }
    mine.busy = false;
    button.textContent = ok;
    $('[data-close]', box).disabled = false;
    mine.refresh();
    if (win === mine && document.activeElement === document.body) $('[data-close]', box).focus();
  });
  look?.(mine);
  return mine;
}
/** A window with one list. */
const board = (title, back) => open({ label: title, back, wide: true, focus: '[data-close]', html: '<div class="modal-header"><h2 class="modal-title">' + title + '</h2><button type="button" class="kbd" data-close aria-label="Close">Esc</button></div><div class="decisions-list"></div>' });
const empty = text => '<div class="search-empty" role="status">' + esc(text) + '</div>';
const stop = (message, error) => Object.assign(error || new Error(message), { message, final: true });

/** The server took the decision: the rows leave now, the Hub is asked again behind. The sound is another one when nothing waits any more. */
function settled(rows, heard = true) {
  rows.flatMap(partsOf).forEach(p => hide(p.id, p.token));
  if (heard) cue(queue().rows.length ? 'review-complete' : 'all-clear');
  emit();
  follow();
}
function attention(value) {
  if (hub.value && value) hub.value.attention = value;
  emit();
  void refreshHub();
}
/** What the server kept back, with its own reason for each one. */
function report(title, errors, rows, again) {
  const why = new Map(errors.map(e => [e.id, e])), of = r => why.get(partsOf(r).find(p => why.has(p.id))?.id), left = rows.filter(of), retry = left.filter(r => !/stale|changed|conflict/.test(of(r).code || ''));
  ask({
    title, cancel: 'Close', ok: again && retry.length ? 'Try again' : '', run: () => () => again(retry),
    html: '<div class="clean-list">' + left.slice(0, 20).map(r => '<div class="clean-row is-tall"><span>' + esc(r.title) + '</span><span>' + esc(of(r).message || 'Not accepted by the server') + '</span></div>').join('') + (left.length > 20 ? '<div class="clean-row"><span>+ ' + (left.length - 20) + ' more</span></div>' : '') + '</div>',
  });
}
const staleText = (details, what) => {
  const n = details?.stale?.length || 0;
  return (n ? plural(n, 'change') + ' got a new version' : 'A change got a new version') + ' since this window opened. ' + what + ' Close, look at the new version, then decide again.';
};
const overflow = n => n > 0 ? 'One batch holds ' + MOST + ' at most: the other ' + n + ' stay selected.' : '';

// ---------- Accept and reject ----------
export function accept(rows, done) {
  const files = rows.filter(r => r.kind === 'file'), batch = first(files), others = rows.length - files.length, requestId = crypto.randomUUID();
  const stay = others ? (others === 1 ? 'The proposal stays in the list: open it to accept it.' : 'The ' + others + ' proposals stay in the list: open them to accept them.') : '';
  if (!batch.length) { ask({ title: 'Open a proposal to accept it', text: stay, cancel: 'Close' }); return; }
  ask({
    title: 'Accept ' + count(batch.length) + '?', text: [batch.length === 1 ? 'Its current version becomes the accepted one.' : 'Their current version becomes the accepted one.', stay, overflow(files.length - batch.length)],
    own: true, ok: 'Accept ' + batch.length, busy: 'Accepting…', yellow: true,
    async run() {
      let answer;
      try { answer = await api('/api/context-hub/accept', { method: 'POST', body: { items: items(batch), requestId } }); }
      catch (error) { if (error.status === 409) { follow(); stop(staleText(error.details, 'Nothing was accepted.'), error); } throw error; }
      return finish(batch, answer.errors || [], 'accepted', done, accept);
    },
  });
}
function finish(batch, errors, verb, done, again) {
  // A proposal of several subjects can be refused in part: it stays, with the subjects that are left.
  const kept = new Set(errors.map(e => e.id)), left = batch.map(r => r.parts ? { ...r, parts: r.parts.filter(p => kept.has(p.id)) } : r).filter(r => partsOf(r).some(p => kept.has(p.id))), ok = batch.filter(r => !left.some(l => l.id === r.id));
  settled(batch.flatMap(partsOf).filter(p => !kept.has(p.id)), ok.length > 0);
  done?.(ok);
  if (!errors.length) return plural(ok.length, 'change') + ' ' + verb;
  return () => { if (ok.length) toast(plural(ok.length, 'change') + ' ' + verb); report(plural(left.length, 'change') + ' not ' + verb, errors, left, rows => again(rows, done)); };
}
export async function reject(rows, done) {
  const can = rows.filter(r => !r.shared && !r.stuck), batch = first(can), files = batch.filter(r => r.kind === 'file').length, proposals = batch.length - files;
  const shared = rows.filter(r => r.shared).length, stuck = rows.filter(r => r.stuck && !r.shared).length;
  const notes = [shared ? (shared === 1 ? 'The shared proposal is' : 'The ' + shared + ' shared proposals are') + ' decided on ' + (shared === 1 ? 'its' : 'their') + ' own page.' : '', stuck ? (stuck === 1 ? 'One change already waits' : stuck + ' changes already wait') + ' for a new version: not rejected again.' : '', overflow(can.length - batch.length)];
  if (!batch.length) { ask({ title: 'Nothing to reject here', text: notes, cancel: 'Close' }); return; }
  let challenge = null;
  if (batch.length > 1 || !files) {
    try { challenge = await api('/api/context-hub/reject-challenge', { method: 'POST', body: { items: items(batch) } }); }
    catch (error) { follow(); toast(error.status === 409 ? 'A change got a new version. Look at it, then select again.' : 'Not possible now: ' + reason(error)); return; }
  }
  ask({
    title: 'Reject ' + count(batch.length) + '?', own: true, ok: 'Reject ' + batch.length, busy: 'Rejecting…',
    text: [
      files === 1 ? 'The file goes back to its last accepted version. A copy of the change is kept.' : files ? 'The files go back to their last accepted version. A copy of each change is kept.' : '',
      files ? 'A file that was never accepted leaves the folder.' : '',
      proposals === 1 ? 'The proposal leaves the list. Its text stays in Git.' : proposals ? 'The ' + proposals + ' proposals leave the list. Their text stays in Git.' : '', ...notes,
    ],
    async run() {
      let answer;
      try { answer = await api('/api/context-hub/reject', { method: 'POST', body: { items: items(batch), ...(challenge ? { challengeId: challenge.challengeId } : {}) } }); }
      catch (error) {
        if (error.status === 409) { follow(); stop(staleText(error.details, 'Nothing was rejected.'), error); }
        throw error;
      }
      return finish(batch, answer.errors || [], 'rejected', done, reject);
    },
  });
}

// ---------- Snooze ----------
const HOUR = 3_600_000, CHOICES = [['1 hour', HOUR, 'in 1 hour'], ['4 hours', 4 * HOUR, 'in 4 hours'], ['1 day', 24 * HOUR, 'tomorrow'], ['1 week', 168 * HOUR, 'in 1 week']];
const hourOf = at => String(at.getHours()).padStart(2, '0') + ':' + String(at.getMinutes()).padStart(2, '0');
/** « tomorrow », « at 16:00 », « on 3 Jan at 09:00 ». */
function back(until) {
  const at = new Date(until), days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
  return days === 0 ? 'at ' + hourOf(at) : days === 1 ? 'tomorrow' : 'on ' + at.getDate() + ' ' + at.toLocaleString('en', { month: 'short' }) + ' at ' + hourOf(at);
}
const snoozeCall = async (path, body) => {
  try { return await api('/api/context-hub/reviews/' + path, { method: 'POST', body: { ...body, expectedRevision: hub.value?.attention?.revision } }); }
  catch (error) {
    if (error.status !== 409) throw error;
    await refreshHub();
    if (error.code === 'attention_revision_conflict') throw Object.assign(error, { message: 'The list changed in another window. It is up to date now: try again.' });
    throw stop(staleText(null, 'Nothing was snoozed.'), error);
  }
};
const nameIn = part => part.title || 'Proposal';
export function snooze(rows, done) {
  const batch = first(rows), parts = batch.length === 1 ? partsOf(batch[0]) : [], teams = parts.length > 1 ? parts.filter(p => p.token.startsWith('shared:')) : [];
  let choice = 2, exact = '', only = null;
  const deadline = () => exact ? new Date(exact) : new Date(Date.now() + CHOICES[choice][1]);
  if (!batch.length) return;
  ask({
    title: 'Snooze ' + (batch.length === 1 ? '“' + batch[0].title + '”' : plural(batch.length, 'change')), text: ['Hidden until then, or until a new version arrives. Nothing is accepted.', overflow(rows.length - batch.length)],
    html: (teams.length ? '<div class="choice-row is-list" role="radiogroup" aria-label="What to snooze">' + ['The whole proposal', ...teams.map(nameIn)].map((name, i) => '<button type="button" class="choice' + (i ? '' : ' is-on') + '" role="radio" aria-checked="' + !i + '" tabindex="' + (i ? -1 : 0) + '">' + esc(name) + '</button>').join('') + '</div>' : '')
      + '<div class="choice-row" role="radiogroup" aria-label="For how long"></div><label class="field-label" for="snoozeAt">Or an exact time</label><input class="field" id="snoozeAt" type="datetime-local">',
    ok: 'Snooze', busy: 'Snoozing…', yellow: true, ready: () => !exact || new Date(exact) > new Date(),
    look(mine) {
      const group = $('.choice-row:not(.is-list)', mine.box), field = $('#snoozeAt', mine.box);
      $('.is-list', mine.box)?.addEventListener('click', event => {
        const all = [...event.currentTarget.children], at = all.indexOf(event.target.closest('.choice'));
        if (at < 0) return;
        only = teams[at - 1] || null;
        all.forEach((b, i) => { b.classList.toggle('is-on', i === at); b.setAttribute('aria-checked', String(i === at)); b.tabIndex = i === at ? 0 : -1; });
      });
      group.innerHTML = CHOICES.map(([name]) => '<button type="button" class="choice" role="radio">' + name + '</button>').join('');
      const draw = () => { [...group.children].forEach((b, i) => { const on = !exact && i === choice; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', String(on)); b.tabIndex = i === choice ? 0 : -1; }); mine.refresh(); };
      group.addEventListener('click', event => { const at = [...group.children].indexOf(event.target.closest('.choice')); if (at >= 0) { choice = at; exact = field.value = ''; draw(); } });
      field.addEventListener('input', () => { exact = field.value; draw(); });
      draw();
      group.children[choice].focus();
    },
    async run() {
      const until = deadline().toISOString(), answer = await snoozeCall('snooze', { until, items: items(only ? [only] : batch) });
      attention(answer.attention);
      done?.(batch);
      return (only ? '“' + nameIn(only) + '”' : plural(batch.length, 'change')) + ' come' + (batch.length === 1 ? 's' : '') + ' back ' + (exact ? back(until) : CHOICES[choice][2]);
    },
  });
}
export function snoozedWindow() {
  const mine = board('Snoozed'), list = $('.decisions-list', mine.box);
  const draw = () => {
    const rows = queue().snoozed.sort((a, b) => Date.parse(a.until) - Date.parse(b.until));
    list.innerHTML = rows.map(r => '<div class="decision-row"><div class="decision-text"><strong>' + esc(r.title) + '</strong> <span class="decision-time">· ' + esc(r.under || r.projectName) + ' · comes back ' + back(r.until) + '</span></div><button type="button" class="undo-btn" data-id="' + esc(r.id) + '" aria-label="Return now: ' + esc(r.title) + '">Return now</button></div>').join('') || empty('Nothing is snoozed.');
  };
  draw();
  list.addEventListener('click', async event => {
    const button = event.target.closest('[data-id]'), row = button && queue().snoozed.find(r => r.id === button.dataset.id);
    if (!row) return;
    button.disabled = true;
    try {
      const answer = await snoozeCall('unsnooze', { reviewIds: partsOf(row).map(p => p.id) });
      attention(answer.attention);
      toast('“' + row.title + '” is back in the list');
    } catch (error) { toast(reason(error)); }
    if (win === mine) { draw(); ($('[data-id]', list) || $('[data-close]', mine.box)).focus(); }
  });
}

// ---------- Recent decisions and Undo ----------
const WHY = { superseded: 'A newer decision replaced it.', expired: 'Older than 30 days.', file_changed: 'The file changed since.', source_not_undoable: 'Not undoable from here.', prior_evidence_untrusted: 'The earlier review could not be verified.', prior_baseline_unavailable: 'The earlier accepted version was not kept.' };
export async function decisions() {
  const mine = board('Recent decisions'), list = $('.decisions-list', mine.box);
  list.innerHTML = empty('Reading the decisions…');
  let receipts;
  try { receipts = (await api('/api/context-hub/review-history?limit=50')).receipts || []; }
  catch (error) { list.innerHTML = empty('Not available now. ' + reason(error)); return; }
  if (win !== mine) return;
  const text = r => r.action === 'undo' ? 'You undid ' + (r.count ? 'the trust of <strong>' + plural(r.count, 'file') + '</strong>' : 'the acceptance of <strong>' + esc(nameOf(r.path)) + '</strong>') : r.action === 'trust-current' ? 'You trusted <strong>' + plural(r.count || 0, 'file') + '</strong>' : 'You accepted <strong>' + esc(nameOf(r.path || '')) + '</strong>';
  list.innerHTML = receipts.map((r, i) => '<div class="decision-row"><div class="decision-text"' + (r.path ? ' title="' + esc(r.path) + '"' : '') + '>' + text(r) + ' <span class="decision-time">· ' + esc([r.projectTitle, when(r.committedAt)].filter(Boolean).join(' · ')) + '</span></div>'
    + (r.undo?.available ? '<button type="button" class="undo-btn" data-at="' + i + '" aria-label="Undo: ' + esc(r.path || r.projectTitle || '') + '">Undo</button>' : r.action !== 'undo' && WHY[r.undo?.reason] ? '<span class="decision-old">' + WHY[r.undo.reason] + '</span>' : '') + '</div>').join('') || empty('No decision yet.');
  list.addEventListener('click', event => { const at = event.target.closest('[data-at]')?.dataset.at; if (at) undo(receipts[at], decisions); });
}
export function undo(receipt, from) {
  const trust = receipt.action === 'trust-current', where = receipt.projectTitle || 'this project', n = receipt.count || 0, requestId = crypto.randomUUID();
  ask({
    title: trust ? 'Undo this trust?' : 'Undo this acceptance?', back: from, ok: trust ? 'Undo trust' : 'Undo acceptance', busy: 'Undoing…', yellow: true,
    text: trust ? (n === 1 ? 'The file trusted in ' + where + ' loses its' : 'The ' + n + ' files trusted in ' + where + ' lose their') + ' accepted version. ' + (n === 1 ? 'The file is not changed: it goes back to review, and agents stop getting it.' : 'The files are not changed: they go back to review, and agents stop getting them.')
      : 'The acceptance of ' + receipt.path + ' in ' + where + ' is removed. The file is not restored: it goes back to review against the previous accepted version.',
    async run() {
      let done;
      try { done = await api('/api/context-hub/review-undo', { method: 'POST', body: { projectId: receipt.projectId, receiptId: receipt.id, requestId } }); }
      catch (error) { if (error.status === 409) stop('This decision can no longer be undone. ' + (WHY[error.details?.reason] || error.message), error); throw error; }
      if (trust) trusted.delete(receipt.projectId);
      settled([], false);
      return trust ? 'Trust undone · ' + plural(n, 'file') + (n === 1 ? ' is' : ' are') + ' back in review' : 'Acceptance undone · ' + receipt.path + (done.inReview === false ? ' holds its accepted text, nothing waits' : ' is back in review');
    },
  });
}

// ---------- Clean up older changes ----------
export function cleanup() {
  let days = 30, project = '', plan = null, policy = null, trees = [], turn = 0, timer = 0;
  const ids = () => project ? [project] : [], saved = () => Boolean(policy?.enabled && policy.days === days && (policy.projectIds || []).join() === ids().join());
  const url = '/api/review-cleanup';
  const mine = open({
    label: 'Clean up older changes', wide: true, focus: '#cleanDays',
    html: '<div class="modal-header"><h2 class="modal-title">Clean up older changes</h2><button type="button" class="kbd" data-close aria-label="Close">Esc</button></div><div class="modal-body"><div class="field-pair"><div><label class="field-label is-first" for="cleanDays">Older than (days)</label><input class="field" id="cleanDays" type="number" inputmode="numeric" min="1" max="36500" value="30"></div><div><label class="field-label is-first" for="cleanProject">Project</label><select class="field" id="cleanProject"><option value="">All projects</option></select></div></div><div class="clean-list" role="status"></div>'
      + '<button type="button" class="switch-line" role="switch" aria-checked="false" disabled><span>Do this by itself from now on</span><span class="toggle"></span></button><p class="ask-error" role="alert"></p><div class="ask-actions"><button type="button" class="text-btn" data-close>Close</button><button type="button" class="quiet-btn" data-ok disabled>Reject changes</button></div></div>',
  });
  const box = mine.box, list = $('.clean-list', box), ok = $('[data-ok]', box), auto = $('.switch-line', box), said = text => { $('.ask-error', box).textContent = text; };
  const nameOfTree = id => trees.find(t => t.id === id)?.title || 'All projects';
  function draw() {
    const all = plan ? plan.items : [], total = all.length + (plan?.remaining || 0);
    list.innerHTML = !plan ? '<div class="clean-head">Looking…</div>' : !total ? '<div class="clean-head">No change is that old.</div>'
      : '<div class="clean-head">' + plural(total, 'change') + ' older than ' + plural(days, 'day') + '</div>' + all.slice(0, 5).map(i => '<div class="clean-row"><span>' + esc(i.title || nameOf(i.path || '')) + '</span><span>' + esc(i.projectTitle || (project ? nameOfTree(project) : i.kind || '')) + '</span></div>').join('') + (total > 5 ? '<div class="clean-row"><span>+ ' + (total - 5) + ' more</span><span></span></div>' : '');
    ok.disabled = !all.length;
    ok.textContent = all.length ? 'Reject ' + plural(all.length, 'change') : 'Reject changes';
    auto.disabled = !policy || !plan;
    auto.setAttribute('aria-checked', String(saved()));
    $('.toggle', auto).classList.toggle('is-on', saved());
  }
  async function preview() {
    const now = ++turn;
    plan = null; said(''); draw();
    if (!Number.isInteger(days) || days < 1 || days > 36500) { list.innerHTML = '<div class="clean-head">Give a number of days between 1 and 36500.</div>'; return; }
    try { const answer = await api(url + '/preview', { method: 'POST', body: { days, projectIds: ids() } }); if (now === turn) plan = answer; }
    catch (error) { if (now === turn) { list.innerHTML = '<div class="clean-head">Not available now.</div>'; said(reason(error)); } return; }
    if (now === turn) draw();
  }
  $('#cleanDays', box).addEventListener('input', event => { days = Number(event.target.value); turn++; plan = null; draw(); clearTimeout(timer); timer = setTimeout(preview, 300); });
  $('#cleanProject', box).addEventListener('change', event => { project = event.target.value; void preview(); });
  auto.addEventListener('click', async () => {
    const enabled = !saved();
    auto.disabled = true; said('');
    try {
      const answer = await api(url + '/policy', { method: 'POST', body: { days, projectIds: ids(), enabled } });
      policy = answer.policy || answer;
      toast(enabled ? 'Older changes are rejected by themselves · ' + nameOfTree(project) : 'Older changes stay until you decide');
    } catch (error) { said(reason(error)); }
    draw();
    auto.focus();
  });
  ok.addEventListener('click', () => {
    const n = plan.items.length, { revision, remaining } = plan, body = { days, projectIds: ids(), expectedRevision: revision };
    ask({
      title: 'Reject ' + (n === 1 ? 'the older change' : n + ' older changes') + '?', own: true, ok: 'Reject ' + n, busy: 'Rejecting…', back: cleanup,
      text: [n === 1 ? 'The file goes back to its last accepted version. A copy of the change is kept.' : 'The files go back to their last accepted version. A copy of each change is kept.', remaining ? 'The other ' + remaining + ' come in the next round.' : ''],
      async run() {
        let answer;
        try { answer = await api(url + '/apply', { method: 'POST', body }); }
        catch (error) {
          // The server answers 500 to an old revision: only a new look at the list tells it from a failure.
          const now = error.status >= 500 ? await api(url + '/preview', { method: 'POST', body: { days: body.days, projectIds: body.projectIds } }).catch(() => null) : null;
          if (error.status === 409 || now && now.revision !== revision) { follow(); stop('The older changes are not the same any more. Cancel, then look at the new list.', error); }
          throw error;
        }
        const failed = answer.errors?.length || 0, done = Array.isArray(answer.applied) ? answer.applied.length : answer.applied ?? n - failed;
        settled([]);
        return plural(done, 'older change') + ' rejected' + (failed ? ' · ' + failed + ' not possible' : '');
      },
    });
  });
  draw();
  api(url).then(answer => {
    policy = answer.policy || {}; trees = answer.projects || [];
    if (win !== mine) return;
    $('#cleanProject', box).insertAdjacentHTML('beforeend', trees.map(t => '<option value="' + esc(t.id) + '">' + esc(t.title) + '</option>').join(''));
    if (policy.enabled && policy.days) { days = policy.days; project = policy.projectIds?.length === 1 ? policy.projectIds[0] : ''; $('#cleanDays', box).value = days; $('#cleanProject', box).value = project; }
    return preview();
  }).catch(error => said(reason(error)));
}

// ---------- Files removed together ----------
export function confirmRemovals({ tree, key, paths, guarded }, done) {
  ask({
    title: 'Confirm ' + (paths.length === 1 ? 'the removal' : paths.length + ' removals') + '?', text: ['These files are already absent. This records that their removal was intentional; it does not delete files.', guarded ? 'Protected files are among them: read them again first.' : ''],
    check: guarded ? 'I am deciding this myself, and I also reviewed the protected paths.' : OWN, ok: 'Confirm ' + plural(paths.length, 'removal'), busy: 'Confirming…', yellow: true,
    async run() {
      let answer;
      try { answer = await api('/api/docqa/review-deletions', { method: 'POST', project: tree, body: { key, paths, protectedAcknowledged: guarded } }); }
      catch (error) { if (error.status === 409) { follow(); stop('The removed files are not the same any more. Nothing was confirmed. Close, then open the set again.', error); } throw error; }
      const ok = new Set((answer.confirmed || []).map(c => c.path || c)), kept = (answer.skipped || []).length;
      settled(queue().rows.filter(r => r.tree === tree && ok.has(r.path)));
      done?.();
      return plural(ok.size, 'removal') + ' confirmed' + (kept ? ' · ' + kept + ' kept in review' : '');
    },
  });
}

// ---------- Trust, location, watch removals, hidden projects ----------
/** Trusted from this page: worktree → receipt, so that the page can offer Undo. */
export const trusted = new Map();
const LEFT = { staged_content_differs: 'its staged content differs from the file on disk', unreadable: 'it cannot be read', accepted_at_git_top_level: 'it is already accepted from the top folder of its Git repository' };
/** `added`: right after a project was added, the question comes only when there is something to trust and nothing else is open. */
export async function trust({ project, tree }, { added = false } = {}) {
  let value;
  const where = '/api/context-hub/trust-current';
  try { value = await api(where + '?projectId=' + encodeURIComponent(tree.id)); }
  catch (error) { if (!added) toast('Not available now: ' + reason(error)); return; }
  if (added && (!value.offered || !value.items?.length || win || ![tree.id, project.id].includes(place().project))) return;
  const files = value.items || [], out = value.excluded || [], n = files.length, requestId = crypto.randomUUID();
  const outside = out.length ? plural(out.length, 'file') + (out.length === 1 ? ' stays' : ' stay') + ' in review: ' + listed(out.map(f => f.path + ' (' + (LEFT[f.reason] || 'not possible') + ')')) + '.' : '';
  if (!value.offered || !n) {
    const text = value.reason === 'too_many_files' ? 'This project has ' + value.count + ' files waiting, more than the ' + value.maxFiles + ' one trust can take. Shorten Documents to review in Settings, or review the files one by one.'
      : value.reason === 'has_accepted_versions' ? 'This project already has accepted versions. Review its files one by one.' : 'No file is waiting for a first acceptance.';
    ask({ title: 'Nothing to trust in one step', text: [text, outside], cancel: 'Close', large: true });
    follow();
    return;
  }
  ask({
    title: 'Trust the current versions?', large: true, own: true, cancel: 'Not now', ok: 'Trust ' + plural(n, 'file'), busy: 'Trusting…',
    text: [(n === 1 ? '1 file in ' + project.title + ' has no accepted version yet, so agents do not get it. Trusting accepts the file below exactly as it is now.' : n + ' files in ' + project.title + ' have no accepted version yet, so agents get none of them. Trusting accepts each file below exactly as it is now.') + ' You can undo it for 30 days. Later changes still go to review.', outside],
    html: '<div class="trust-list" tabindex="0" role="group" aria-label="Files to trust">' + files.map(f => '<div class="trust-item"><span title="' + esc(f.path) + '">' + esc(nameOf(f.path)) + '</span><span class="trust-item-folder">' + esc(folderOf(f.path)) + '</span></div>').join('') + '</div>',
    async run() {
      let answer;
      try { answer = await api(where, { method: 'POST', body: { projectId: tree.id, items: files, requestId } }); }
      catch (error) {
        if (error.status === 409) { follow(); stop(error.code === 'trust_current_stale' ? 'Files changed since this list was shown. Nothing was trusted. Cancel, then open it again to see the new list.' : error.message, error); }
        throw error;
      }
      trusted.set(tree.id, { ...answer.receipt, count: answer.count, projectId: tree.id, projectTitle: project.title });
      settled([]);
      return 'Trusted ' + plural(answer.count, 'file') + ' in ' + project.title;
    },
  });
}
/** The disk answers again under a new number: only the server can say so, and only the owner can confirm it. */
export function confirmLocation({ project, tree }) {
  const body = { projectId: tree.id, expectedRoot: tree.root, expectedRootIdentity: tree.confirmRootIdentity };
  ask({
    title: 'Is this still the folder you registered?', large: true, text: 'After a restart, this disk got a new number. Context Room cannot prove alone that it is the same folder. Files stay unchanged. Drawing tablets must be paired again.',
    html: '<div class="path-box"><div class="path-box-label">' + esc(project.title) + '</div><div class="mono">' + esc(tree.root) + '</div></div>', check: 'This is the same folder, not a copy or a replacement.', ok: 'Confirm location', busy: 'Checking…',
    async run() {
      try { await api('/api/context-hub/confirm-location', { method: 'POST', body }); }
      catch (error) { if (error.status === 409) { follow(); stop(error.message, error); } throw error; }
      await refreshHub();
      return project.title + ' location confirmed';
    },
  });
}
export async function watchRemoval(tree, id, action) {
  const removal = projects({ hidden: true }).flatMap(p => [p, ...(p.worktrees || [])]).flatMap(t => t.watchRemovals || []).find(r => r.id === id), name = (removal?.path || 'This path').replace(/ #\w+$/, '').split('/').filter(Boolean).pop();
  try {
    await api('/api/context-hub/watch-removal', { method: 'POST', body: { projectId: tree, id, action } });
    toast(name + (action === 'restore' ? ' is under review again' : ' stays out of review'));
  } catch (error) { toast(error.status === 409 ? 'Already decided in another window.' : 'Not saved: ' + reason(error)); }
  await follow();
}
export async function hideProject(project, hidden) {
  try {
    const answer = await api('/api/context-hub/hidden-projects', { method: 'POST', body: { projectKeys: [keyOf(project)], hidden } });
    attention(answer.attention || answer);
    toast(project.title + (hidden ? ' is hidden from the Projects list · search or ⌘K still finds it' : ' is back in the Projects list'));
  } catch (error) { toast('Not saved: ' + reason(error)); }
}
/** The « create » windows, loaded on the first use. */
export async function create(name, about = {}) {
  let windows;
  try { [windows] = await Promise.all([import('./creer.js'), sheet('creer')]); } catch { notLoaded(); return; }
  return windows[name](about);
}

/** The list was not complete: the Hub reads every project again. */
export async function checkAgain() {
  try { await api('/api/context-hub/refresh', { method: 'POST', body: {} }); await refreshHub(); toast(doubts().unread.length ? 'Still not complete' : 'The list is complete'); } catch (error) { toast('Not possible now: ' + error.message); }
}

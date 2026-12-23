/** Juice — settings: nine sections in two levels, one at a time. Every choice applies at once: a write carries only what
 * changed, on the state read just before, one after the other for one place; a refusal puts the old value back and says why. */
import { $, api, began, classic, copy, docsOf, emit, esc, follow, go, href, hub, isLocal, keyOf, leaveSettings, nameOf, openMenu, paint, place, plural, prefs, problemOf, projectAt, projects, readSettings, refreshHub, settle, showColour, takePrefs, toast } from './socle.js';
import { ask, close as closeWindow, reason } from './actions.js';
import { describeReviewScopeSetting, glob, isWatched, reviewScopeDecision, reviewScopePathKey, scopeFolder, scopeState, scopeWith, scopeWithMode, scopeWithout } from '/assets/ui/review-scope.mjs';
import { formatShortcutForPlatform, keyboardShortcutFromEvent } from '/assets/ui/shortcuts.mjs';

const MAC = { appearance: 'Appearance', devices: 'Devices', projects: 'Projects', repos: 'Shared repositories' };
const ONE = { review: 'What to review', agents: 'Agents', templates: 'Templates', git: 'Git protection', shared: 'Shared docs' };
/** The names the classic page gives to its own sections. */
const OLD = { preferences: 'appearance', 'advanced-extensions': 'appearance', 'codex-prompts': 'appearance', hub: 'projects', 'review-trust': 'review', 'agent-environment': 'agents', startup: 'agents', 'shared-skills': 'agents', project: 'shared' };
const phone = matchMedia('(max-width: 820px)');
let box = null, top = null, body = null, where = null, visit = 0;

function section() {
  const asked = place().settings, id = OLD[asked] || asked;
  return id in MAC || id in ONE ? id : phone.matches ? '' : 'appearance';
}
const spot = () => projectAt(place().project);
const link = (settings, project = spot()?.tree.id || '') => href({ project, view: 'settings', settings });
const enc = encodeURIComponent;
const byName = (a, b) => a.localeCompare(b, 'en');

// ---------- What the Hub says: an answer older than the one on screen is dropped ----------
const store = new Map();
function entry(key) { if (!store.has(key)) store.set(key, { value: null, error: null, at: 0 }); return store.get(key); }
function take(key, value, at = began()) {
  const own = entry(key);
  if (at < own.at) return;
  Object.assign(own, { at, value, error: null });
}
async function load(key, read) {
  const at = began(), own = entry(key);
  own.asked = true;
  try { take(key, await read(), at); } catch (error) { if (at >= own.at) own.error = error; }
  if (box) emit();
}
const PROJECT = '/api/context-hub/project-settings';
const loadProject = id => load('p:' + id, () => api(PROJECT + '?projectId=' + enc(id)));
const loadFolder = (id, dir) => load('f:' + id + ':' + dir, () => scopeFolder(api, id, dir));
const loadDevices = () => load('devices', () => api('/api/devices'));

// ---------- Writes ----------
const lines = new Map(), wanted = new Map(), failures = new Map();
let running = 0, wrote = false;
/** One write at a time for one place. */
function serial(scope, work) {
  const next = (lines.get(scope) || Promise.resolve()).then(work);
  lines.set(scope, next.catch(() => {}));
  return next;
}
const shown = (scope, id, saved) => wanted.has(scope + '|' + id) ? wanted.get(scope + '|' + id).value : saved;
/** On screen at once, then written. A newer choice of the same setting replaces one that has not left yet, unless every step counts. */
function change(scope, id, value, write, { every = false } = {}) {
  const key = scope + '|' + id, mine = { value }, from = where, screen = visit;
  wanted.set(key, mine);
  failures.delete(key);
  running++;
  emit();
  return serial(scope, () => every || wanted.get(key) === mine ? write(AbortSignal.timeout(60_000)) : null).then(() => { if (from === where) wrote = true; }, error => {
    if (wanted.get(key) !== mine) return;
    failures.set(key, { from, error, again: () => change(scope, id, value, write, { every }) });
    if (screen !== visit || from !== where) toast('Not saved. ' + why(error));
    // No answer does not mean that nothing was written: ask again.
    if (box && !error.status && !error.final) refresh();
  }).finally(() => {
    if (wanted.get(key) === mine) wanted.delete(key);
    running--;
    emit();
  });
}
const why = error => error.name === 'TimeoutError' ? 'Context Room did not answer in time. The old choice is back on screen; check it.' : reason(error);
const final = message => Object.assign(new Error(message), { final: true });
const FIRST = 'Something was taken out of review outside this screen. Decide about it first, in « What to review ».';
/** Reads the project, changes that state, writes it with its revision; starts again when somebody else wrote in between. */
async function writeProject(id, make, { signal, deciding = false } = {}) {
  for (let tried = 1; ; tried++) {
    const fresh = await api(PROJECT + '?projectId=' + enc(id), { signal });
    take('p:' + id, fresh);
    if (fresh.settings.reviewScopeNotice && !deciding) throw final(FIRST);
    try {
      const answer = await api(PROJECT, { method: 'POST', signal, body: { projectId: id, expectedRevision: fresh.revision, ...await make(fresh.settings) } });
      take('p:' + id, answer);
      return answer;
    } catch (error) { if (tried >= 4 || error.code !== 'context_hub_project_settings_stale') throw error; }
  }
}
const pref = (group, name) => shown('mac', group + '.' + name, prefs.value?.[group]?.[name]);
const setPref = (group, name, value) => change('mac', group + '.' + name, value, async signal => {
  takePrefs((await api('/api/context-hub/preferences', { method: 'POST', signal, body: { [group]: { [name]: value } } })).preferences, began());
});

// ---------- Small parts ----------
const acts = new Map(), fields = new Map(), drafts = new Map();
const press = (key, work) => { acts.set(key, work); return ' data-do="' + esc(key) + '" data-key="' + esc(key) + '"'; };
const button = (key, text, work, { kind = 'quiet-btn', label = '', off = false, more = '' } = {}) => '<button type="button" class="' + kind + '"' + press(key, work) + (label ? ' aria-label="' + esc(label) + '"' : '') + (off ? ' disabled' : '') + more + '>' + text + '</button>';
const door = (text, url) => '<a class="quiet-btn" href="' + esc(url) + '">' + text + '</a>';
const toggle = (key, label, on, set, off = false) => button(key, '', () => set(!on), { kind: 'switch', label, off, more: ' role="switch" aria-checked="' + Boolean(on) + '"' });
const name = text => '<span class="row-name">' + esc(text) + '</span>', note = (text, mono = false) => '<span class="row-note' + (mono ? ' mono' : '') + '">' + esc(text) + '</span>';
const words = (title, ...notes) => '<div class="row-text">' + name(title) + notes.filter(Boolean).join('') + '</div>';
const row = (left, right = '') => '<div class="item-row">' + left + right + '</div>';
const tall = html => '<div class="item-row is-column">' + html + '</div>';
const list = html => '<div class="rows-list">' + html + '</div>';
const intro = (text, right = '') => '<div class="section-intro"><span>' + esc(text) + '</span>' + right + '</div>';
const SPACE = '<div class="section-spacer"></div>', BONES = '<div role="status" aria-label="Loading">' + '<div class="skeleton-row"></div>'.repeat(4) + '</div>';
const waiting = (error, again) => error ? tall('<span class="row-note" role="alert">' + esc(why(error)) + '</span><div>' + button('again', 'Try again', again, { kind: 'btn-secondary' }) + '</div>') : BONES;
/** A text: applied when one leaves it or stops writing, never while it is not valid. "hold": only when one leaves it. */
function field(key, { label, value, check = () => '', apply, area = false, mono = false, hold = false, hint = '', side = '' }) {
  const draft = drafts.get(key), text = draft ? draft.text : value, wrong = draft?.wrong || '', id = 'set-' + key.replace(/[^\w-]/g, '_');
  fields.set(key, { value, check, apply, hold });
  const same = ' id="' + id + '" data-field="' + esc(key) + '" data-key="' + esc('field ' + key) + '" autocomplete="off" spellcheck="' + !mono + '" aria-describedby="' + id + '-why"' + (wrong ? ' aria-invalid="true"' : '') + (hint ? ' placeholder="' + esc(hint) + '"' : '');
  const input = area ? '<textarea class="textarea-input' + (mono ? ' mono' : '') + '"' + same + '>\n' + esc(text) + '</textarea>' : '<input type="text" class="text-input' + (mono ? ' mono' : '') + '"' + same + ' value="' + esc(text) + '">';
  return '<div><label class="field-label" for="' + id + '">' + esc(label) + '</label>' + (side ? '<div class="input-row">' + input + side + '</div>' : input) + '<p class="field-why" id="' + id + '-why" role="alert">' + esc(wrong) + '</p></div>';
}
const inputOf = key => $('[data-field="' + CSS.escape(key) + '"]', body);
function commit(key) {
  const own = fields.get(key), draft = drafts.get(key);
  clearTimeout(draft?.timer);
  if (!own || !draft) return;
  draft.wrong = draft.text === own.value ? '' : own.check(draft.text);
  const input = inputOf(key), line = input && $('#' + input.id + '-why', body);
  if (line) { line.textContent = draft.wrong; input.toggleAttribute('aria-invalid', Boolean(draft.wrong)); }
  if (draft.wrong) { emit(); return; }
  drafts.delete(key);
  if (draft.text === own.value) return;
  own.value = draft.text;
  own.apply(draft.text);
}
/** Leaving the section: what is valid is saved, the rest is said. */
function flush() {
  for (const key of [...drafts.keys()]) {
    commit(key);
    const left = drafts.get(key);
    if (left) toast('Not saved. ' + left.wrong);
  }
  drafts.clear();
}

// ---------- This Mac ----------
const THEMES = [['context-room', 'Context Room', '#141414 #1a1a19 #e8e8e6 #f8d51c'], ['vscode-dark', 'VS Code Dark', '#1e1e1e #252526 #d4d4d4 #569cd6'], ['github-dark', 'GitHub Dark', '#0d1117 #161b22 #c9d1d9 #58a6ff'],
  ['dracula', 'Dracula', '#282a36 #44475a #f8f8f2 #bd93f9'], ['solarized-dark', 'Solarized Dark', '#002b36 #073642 #93a1a1 #b58900'], ['light-plus', 'Light Plus', '#ffffff #f3f3f3 #333333 #007acc']];
const CUES = [['interaction', 'Button click'], ['review-complete', 'Review complete'], ['all-clear', 'All clear'], ['proposal-accepted', 'Proposal accepted'], ['attention', 'Conflict attention']];
let recording = '';
const choice = (key, on, html, kind, work) => button(key, html, work, { kind: kind + (on ? kind === 'seg-btn' ? ' is-active' : ' is-selected' : ''), more: ' role="radio" aria-checked="' + on + '" tabindex="' + (on ? 0 : -1) + '"' });
function appearance() {
  if (!prefs.value) return waiting(prefs.error, () => readSettings().then(emit));
  const mode = pref('appearance', 'colorMode') || 'system', theme = pref('appearance', 'fileTheme'), sounds = pref('sounds', 'enabled'), volume = Math.round(100 * (pref('sounds', 'volume') ?? 0)), keys = pref('shortcuts', 'codexReference');
  const setMode = value => {
    showColour(value);
    setPref('appearance', 'colorMode', value).then(() => { if (!wanted.has('mac|appearance.colorMode')) showColour(''); });
  };
  return list(row(name('Light or dark'), '<div class="segment" role="radiogroup" aria-label="Light or dark">' + [['system', 'Follow system'], ['light', 'Light'], ['dark', 'Dark']].map(([id, text]) => choice('mode ' + id, mode === id, text, 'seg-btn', () => setMode(id))).join('') + '</div>')
    + tall(words('Theme', note('For the classic view. This one has a single drawing, light and dark.')) + '<div class="theme-grid" role="radiogroup" aria-label="Theme">' + THEMES.map(([id, text, dots]) => choice('theme ' + id, theme === id, '<span class="theme-card-name">' + text + '</span><span class="theme-dots">' + dots.split(' ').map(dot => '<span class="theme-dot" style="background:' + dot + '"></span>').join('') + '</span>', 'theme-card', () => setPref('appearance', 'fileTheme', id))).join('') + '</div>')
    + tall('<div class="row-head">' + name('Sounds') + toggle('sounds', 'Sounds', sounds, on => setPref('sounds', 'enabled', on)) + '</div><div class="slider-row"><input class="range-input" type="range" min="0" max="100" value="' + volume + '" data-pick="volume" data-key="volume" aria-label="Volume"><span class="row-note mono">' + volume + '%</span></div>'
      + '<div class="sound-btns">' + CUES.map(([cue, text]) => button('cue ' + cue, text, () => import('/assets/ui/sounds.mjs').then(sound => sound.playCue(cue, (pref('sounds', 'volume') ?? 0))).catch(() => toast('The sound did not load.')), { more: ' data-sound' })).join('') + '</div>')
    + row(name('Show hidden files'), toggle('hidden', 'Show hidden files', pref('appearance', 'showHiddenFiles'), on => setPref('appearance', 'showHiddenFiles', on).then(readAgain)))
    + row(recording ? words('Send a selection to Codex', note(recording)) : name('Send a selection to Codex'), '<div class="row-right">' + (recording ? button('record', 'Press the keys…', stopRecording, { kind: 'btn-secondary', more: ' data-recording' })
      : keys ? '<span class="kbd">' + esc(formatShortcutForPlatform(keys).replace(/[⌘⌃⌥⇧]/g, '$& ')) + '</span>' + button('clear keys', 'Clear', () => setPref('shortcuts', 'codexReference', ''), { label: 'Clear the shortcut' }) : button('record', 'Record shortcut', record, { kind: 'btn-secondary' })) + '</div>')
    + row(name('Codex Prompt Center'), door('Open', classic({ view: 'codex-prompts' }))));
}
const RECORD = 'Hold ⌘, Ctrl or Alt and press a key. Escape stops.';
function record() { recording = RECORD; emit(); $('[data-recording]', body)?.focus(); }
function stopRecording() { recording = ''; emit(); }

const owners = () => (entry('devices').value?.devices || []).filter(d => !d.revokedAt && d.grants?.some(g => g.mode === 'owner'));
let stopPairing = null, dialog = null;
const window_ = options => { dialog = ask(options); return dialog; };
function devices() {
  const { value, error } = entry('devices');
  const offline = SPACE + list(row(name('Notebooks without a connection'), door('Install', classic({ view: 'settings', settings: 'preferences' }))));
  if (!value) return waiting(error, loadDevices) + offline;
  const open = value.enabled && value.ownerAvailable !== false;
  return intro('Read and review from a tablet or a phone. This Mac stays connected and keeps the files.', open ? button('connect', '+ Connect a device', connectDevice, { kind: 'btn-secondary' }) : '')
    + list((open ? '' : row(note(value.enabled ? 'Create new pairing codes from Context Room on the Mac.' : 'Device connections are disabled. Start Context Room on the Mac with an explicit device address before pairing.')))
      + (owners().map(d => row(words(d.label || 'Device', note('Can read, review and change settings')), button('revoke ' + d.id, 'Disconnect', () => window_({
        title: 'Disconnect ' + (d.label || 'this device') + '?', text: 'It can no longer read, review or change anything. To use it again, connect it with a new code.', ok: 'Disconnect', busy: 'Disconnecting…',
        run: async () => { await serial('devices', () => api('/api/devices/revoke', { method: 'POST', body: { deviceId: d.id } })); await loadDevices(); return (d.label || 'The device') + ' is disconnected.'; },
      }), { label: 'Disconnect ' + (d.label || 'this device') }))).join('') || row(note('No connected devices.')))) + offline;
}
const cancelCode = ticket => api('/api/devices/cancel-pairing', { method: 'POST', keepalive: true, body: { pairingId: ticket.pairingId } }).catch(() => {});
function connectDevice() {
  const mine = where, screen = visit;
  window_({
    title: 'Connect a device', check: 'This device can read everything, review changes and change settings', ok: 'Create code', busy: 'Creating…', yellow: true,
    html: '<div class="set-box"><label class="field-label" for="pairName">Device name</label><input type="text" class="text-input" id="pairName" maxlength="100" placeholder="e.g. Work iPad" autocomplete="off"></div>',
    look: win => $('#pairName', win.box).focus(),
    run: async () => {
      const label = $('#pairName').value.trim() || 'My device', share = await import('/assets/ui/pairing-share.mjs'), known = new Set(owners().map(d => d.id));
      const ticket = await api('/api/devices/pair-owner', { method: 'POST', body: { mode: 'owner', label } });
      // The screen was left while the code was made: nobody can see it, so it must not work.
      if (mine !== where || screen !== visit) { void cancelCode(ticket); return null; }
      return () => showCode(ticket, label, share, known);
    },
  });
}
/** The code works once, for two minutes, and only while its window is open. */
function showCode(ticket, label, share, known) {
  let over = false, tick = 0, timer = 0;
  const end = used => {
    if (over) return;
    over = true; stopPairing = null;
    removeEventListener('pagehide', gone);
    clearInterval(timer);
    closeWindow();
    if (!used) void cancelCode(ticket);
  };
  const gone = () => end(false);
  addEventListener('pagehide', gone);
  const win = window_({ title: 'Connect ' + label, cancel: 'Done', back: () => end(false), html: '<div class="set-box pair-box"><p class="row-note">Scan it with the device, or paste the code there. It works once, for 2 minutes.</p><p class="row-note mono" role="timer"></p><div class="pair-actions"><button type="button" class="btn-secondary" id="pairCopy">Copy code</button></div></div>' });
  stopPairing = end;
  const own = $('.pair-box', win.box), [code, save] = share.pairingShareNodes(ticket, label), clock = $('[role="timer"]', own);
  own.prepend(code);
  save.className = 'btn-secondary'; save.textContent = 'Save as a file';
  $('.pair-actions', own).append(save);
  $('#pairCopy', own).onclick = () => copy(JSON.stringify(ticket), 'Code copied');
  const step = () => {
    const left = Math.max(0, Math.ceil((ticket.expiresAt - Date.now()) / 1000));
    clock.textContent = 'Expires in ' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
    if (!left) {
      clearInterval(timer);
      own.innerHTML = '<p class="row-note" role="status">This code has expired.</p><div class="pair-actions"><button type="button" class="btn-secondary">Create a new code</button></div>';
      $('button', own).onclick = () => { end(true); connectDevice(); };
      $('button', own).focus();
    } else if (++tick % 3 === 0) void loadDevices().then(() => {
      const fresh = !over && owners().find(d => !known.has(d.id));
      if (fresh) { end(true); toast((fresh.label || label) + ' is connected.'); }
    });
  };
  timer = setInterval(step, 1000);
  step();
}

const rankId = p => p.priorityId || keyOf(p);
let held = null, dragged = '';
/** Every project, in the order asked for, even before the Hub has read its list again. */
function ordered() {
  const all = projects({ hidden: true });
  if (held && Date.parse(hub.value?.freshness?.generatedAt || '') >= held.since) held = null;
  const ids = shown('order', 'order', held?.ids);
  if (!ids) return all;
  const rank = p => ids.includes(rankId(p)) ? ids.indexOf(rankId(p)) : 1e9;
  return all.sort((a, b) => rank(a) - rank(b) || byName(a.title || a.id, b.title || b.id));
}
/** Moves one name beside another: "after" or before it. */
function shift(ids, id, anchor, after) {
  const out = ids.filter(item => item !== id), at = anchor ? out.indexOf(anchor) : after ? out.length - 1 : 0;
  if (at < 0 && anchor) return ids;
  out.splice(at + (after ? 1 : 0), 0, id);
  return out;
}
function reorder(value, make) {
  return change('order', 'order', value, async signal => {
    for (let tried = 1; ; tried++) {
      const fresh = await api('/api/context-hub/attention', { signal }), known = new Set((hub.value?.projects || []).map(rankId)), first = (fresh.projectOrder || []).filter(id => known.has(id));
      const rest = projects({ hidden: true }).sort((a, b) => byName(a.title || a.id, b.title || b.id)).map(rankId).filter(id => !first.includes(id)), next = make([...first, ...rest]);
      try {
        const answer = await api('/api/context-hub/project-order', { method: 'POST', signal, body: { projectOrder: next, expectedRevision: fresh.revision } });
        held = { ids: next, since: Date.now() };
        if (hub.value) hub.value.attention = { ...hub.value.attention, ...answer };
        void follow(held.since);
        return;
      } catch (error) { if (tried >= 4 || error.code !== 'attention_revision_conflict') throw error; }
    }
  }, { every: true });
}
const move = (id, anchor, after) => reorder(shift(ordered().map(rankId), id, anchor, after), ids => shift(ids, id, anchor, after));
function projectList() {
  if (!hub.value) return waiting(hub.error, refreshHub);
  const all = ordered(), ids = all.map(rankId), away = new Set(hub.value.attention?.hiddenProjects || []), auto = !(shown('order', 'order', held?.ids) || hub.value.attention?.projectOrder || []).length;
  return intro('The order of the projects on the home and in the review list.', button('auto', 'Use the automatic order', () => reorder([], () => []), { off: auto }))
    + list(all.map((p, i) => {
      const id = ids[i], at = (sign, label, edge, anchor, after) => button(label + ' ' + id, sign, () => { if (!edge) move(id, anchor, after); }, { label: 'Move ' + p.title + ' ' + label, more: edge ? ' aria-disabled="true"' : '' });
      return '<div class="item-row drag-row" draggable="true" data-drag="' + esc(id) + '"><div class="row-right"><span class="drag-handle" aria-hidden="true">⋮⋮</span>' + name(p.title) + (p.shared || p.mode === 'shared' ? '<span class="quiet-tag">Shared</span>' : '') + (away.has(keyOf(p)) ? '<span class="quiet-tag">Hidden</span>' : '') + '</div><div class="order-actions">'
        + at('↑', 'up', !i, ids[i - 1], false) + at('↓', 'down', i === all.length - 1, ids[i + 1], true) + at('Top', 'to the top', !i, '', false) + at('Bottom', 'to the bottom', i === all.length - 1, '', true) + '</div></div>';
    }).join('') || row(note('No project yet.'))) + SPACE
    + list(tall(prefs.value ? field('root', { label: 'Folder you can browse to add projects', value: pref('explorer', 'computerRoot') || '~/', mono: true, hold: true, check: text => /^(?:\/|~\/|~$)/.test(text.trim()) ? '' : 'Write a full path: it starts with / or ~/', apply: text => setPref('explorer', 'computerRoot', text.trim()), side: button('browse', 'Choose folder…', chooseFolder, { kind: 'btn-secondary' }) }) : waiting(prefs.error, () => readSettings().then(emit))));
}
function chooseFolder() {
  let view = null, turn = 0;
  const win = window_({
    title: 'Choose a folder', text: 'Inside the folder you can browse today. To go higher, write the path in the field.', ok: 'Use this folder', html: '<div class="set-box folder-box"></div>', ready: () => Boolean(view),
    run: () => { void setPref('explorer', 'computerRoot', view.current); return null; },
  });
  const own = $('.folder-box', win.box);
  const open = async path => {
    const mine = ++turn;
    own.setAttribute('aria-busy', 'true');
    try {
      const next = await api('/api/context-hub/computer-explorer?foldersOnly=1&path=' + enc(path));
      if (mine !== turn) return;
      view = next;
      own.innerHTML = '<p class="row-note mono">' + esc(next.current) + '</p><div class="folder-list">' + (next.parent ? '<button type="button" class="fold-line" data-path="' + esc(next.parent) + '">← Folder above</button>' : '') + next.entries.map(e => '<button type="button" class="fold-line" data-path="' + esc(e.path) + '">' + esc(e.name) + '<span class="fold-chev" aria-hidden="true">▸</span></button>').join('') + (next.entries.length ? '' : '<p class="row-note">No folder inside.</p>') + '</div>';
      if (path) ($('.fold-line', own) || $('[data-ok]', win.box)).focus();
    } catch (error) { if (mine === turn) own.innerHTML = '<p class="ask-error" role="alert">' + esc(why(error)) + '</p>'; }
    own.removeAttribute('aria-busy');
    win.refresh();
  };
  own.addEventListener('click', event => { const to = event.target.closest('[data-path]'); if (to) void open(to.dataset.path); });
  void open('');
}

let adding = null;
const ONLINE = { online: 'Online', 'cached-offline': 'Offline, last copy shown' };
const repoList = () => hub.value?.sharedRepositories || [];
const linked = repository => projects({ hidden: true }).filter(p => p.mode !== 'shared' && p.shared?.repository === repository);
const repoName = r => r.name || r.repository.replace(/\.git$/, '').split(/[/:]/).pop();
async function addRepository() {
  const own = adding, repository = own.text.trim();
  if (own.busy) return;
  // The list is not drawn again while one writes in it.
  const input = () => $('#repoUrl', body);
  input()?.blur();
  own.wrong = repository ? '' : 'Write an address or a folder first.';
  if (own.wrong) { emit(); input()?.focus(); return; }
  own.busy = true; emit();
  try {
    await serial('repos', () => api('/api/context-hub/shared-repositories', { method: 'POST', body: { repository } }));
    if (adding === own) adding = null;
    toast('Repository added.');
    await refreshHub();
  } catch (error) {
    own.busy = false; own.wrong = why(error);
    if (adding !== own) toast('Repository not added. ' + own.wrong);
  }
  if (box) emit();
  if (box && adding === own) input()?.focus();
}
function repos() {
  if (!hub.value) return waiting(hub.error, refreshHub);
  return intro('Git repositories where a team keeps its accepted docs.', adding ? '' : button('add repo', '+ Add repository', () => { adding = { text: '', wrong: '', busy: false }; emit(); $('#repoUrl', body)?.focus(); }, { kind: 'btn-secondary' }))
    + list((adding ? tall('<div><label class="field-label" for="repoUrl">Git repository</label><input type="text" class="text-input mono" id="repoUrl" data-key="repo url" placeholder="git@github.com:org/docs.git" autocomplete="off" spellcheck="false" aria-describedby="repoWhy" value="' + esc(adding.text) + '"' + (adding.busy ? ' readonly' : '') + '><p class="field-why" id="repoWhy" role="alert">' + esc(adding.wrong) + '</p></div><div class="row-head">' + note('An SSH or HTTPS address, or a folder on this Mac') + '<div class="row-right">' + button('repo cancel', 'Cancel', () => { adding = null; emit(); }, { off: adding.busy }) + button('repo add', adding.busy ? 'Adding…' : 'Add', addRepository, { kind: 'btn-secondary', off: adding.busy }) + '</div></div>') : '')
      + (repoList().map(r => {
        const title = repoName(r), used = linked(r.repository).length;
        return row(words(title, note(r.repository, true), note((r.availability ? (ONLINE[r.availability] || 'Unavailable') + ' · ' + plural(r.projects?.length || 0, 'shared project') + (used ? ' · ' + used + ' connected here' : '') : 'Checking…'))), '<div class="menu-wrap">' + button('repo menu ' + r.repository, '⋯', () => {}, { kind: 'quiet-icon-btn', label: 'Actions for ' + title, more: ' data-menu aria-haspopup="menu" aria-expanded="false"' })
          + '<div class="menu-popover" role="menu">' + button('repo remove ' + r.repository, '<span>Remove…' + (used ? '<span class="menu-item-note">Disconnect its projects first</span>' : '') + '</span>', () => window_({
            title: 'Remove ' + title + '?', text: 'Its local copy stays on this Mac until you delete it.', ok: 'Remove', busy: 'Removing…',
            run: async () => { await serial('repos', () => api('/api/context-hub/shared-repositories', { method: 'DELETE', body: { repository: r.repository } })); await refreshHub(); return title + ' removed.'; },
          }), { kind: 'menu-item', off: used > 0, more: ' role="menuitem"' }) + '</div></div>');
      }).join('') || (adding ? '' : row(note('No shared repository yet.')))));
}

// ---------- One project ----------
/** The project of a section, or what to do when there is none. */
function inProject(draw, { settings = true } = {}) {
  if (!hub.value) return waiting(hub.error, refreshHub);
  const found = spot();
  if (!found) {
    const all = projects({ hidden: true }).filter(p => isLocal(p, p));
    return intro(place().project ? 'This project is no longer in Context Room. Choose another one.' : 'These settings belong to one project. Choose it first.') + list(all.map(p => '<a class="item-row is-interactive" href="' + esc(link(section(), p.id)) + '">' + name(p.title) + '<span class="row-note" aria-hidden="true">›</span></a>').join('') || row(note('No project on this Mac yet.')));
  }
  const problem = problemOf(found.project, found.tree), id = found.tree.id;
  if (problem) return list(row(words(problem, note('The settings of ' + found.project.title + ' come back with its folder.'))));
  if (!isLocal(found.project, found.tree)) return list(row(words(found.project.title + ' has no copy on this Mac', note('Its documents are read from the shared repository: there is nothing to set here.'))));
  if (!settings) return draw(id, null, found);
  const own = entry('p:' + id);
  if (!own.value) return waiting(own.error, () => loadProject(id));
  const notice = own.value.settings.reviewScopeNotice;
  return (notice && section() !== 'review' ? '<div class="decision-notice"><div class="decision-notice-text">Something was taken out of review outside this screen. Decide about it first: nothing else can change before.</div><div class="decision-actions"><a class="btn-secondary" href="' + esc(link('review')) + '">Decide</a></div></div>' : '') + draw(id, own.value.settings, found, Boolean(notice));
}
/** A part of the project settings, changed on what the project says at that moment. */
const setProject = (id, key, value, make, options) => change('p:' + id, key, value, signal => writeProject(id, make, { signal }), options);

// What to review
const MODES = [['recursive-live', 'All files, and new ones'], ['recursive-current', 'Files that exist today'], ['direct-live', 'This folder only, and new ones'], ['direct-current', 'This folder only, files that exist today']];
const unfolded = new Set(), whole = new Set(), seen = new Set();
/** The server reviews every AGENTS.md, whatever the list says. */
const always = path => path.slice(path.lastIndexOf('/') + 1) === 'AGENTS.md';
const scopeOf = ({ watchAllow = [], watchRules = [] }) => ({ watchAllow, watchRules });
const pathsOf = id => (docsOf(id).files || []).map(file => file.path);
/** What is reviewed before and not after: known documents, and files the list names one by one. */
function lost(id, before, after) {
  const all = new Set([...pathsOf(id), ...before.watchAllow.filter(line => !line.endsWith('/') && !glob(line)).map(reviewScopePathKey), ...before.watchRules.flatMap(rule => rule.files || []).map(reviewScopePathKey)]);
  return [...all].filter(path => !always(path) && isWatched(before, path) && !isWatched(after, path)).sort(byName);
}
const named = (paths, most = 8) => paths.length ? '<ul class="set-box lost-list">' + paths.slice(0, most).map(path => '<li class="mono">' + esc(path) + '</li>').join('') + (paths.length > most ? '<li>and ' + (paths.length - most) + ' more</li>' : '') + '</ul>' : '';
/** Less review: always a question that names what is no longer reviewed, and a write that refuses anything it did not name. */
async function reduce(id, { title, ok, make, write, after = [] }) {
  const mine = where, before = scopeOf(shown('p:' + id, 'scope', entry('p:' + id).value.settings));
  let next;
  try { await docsOf(id).load(); if (docsOf(id).error) throw docsOf(id).error; next = await make(before); } catch (error) { toast(why(error)); return; }
  if (mine !== where) return;
  const gone = lost(id, before, next), split = next.split || [];
  window_({
    title, ok, html: named(gone),
    text: [gone.length === 1 ? 'Agents can change this file without your review.' : gone.length ? 'Agents can change these ' + gone.length + ' files without your review.' : 'No document is reviewed there today. Files added later will not be either.',
      split.length ? 'The other files stay in review one by one. New files in ' + split.map(dir => dir + '/').join(', ') + ' will not join by themselves.' : '', ...after,
      split.length && pref('appearance', 'showHiddenFiles') === false ? 'Hidden files are not shown today: those beside it leave review too.' : ''],
    run: async () => {
      const agreed = new Set(gone);
      await serial('p:' + id, async () => {
        await docsOf(id).load();
        const check = async settings => {
          const now = scopeOf(settings), then = await make(now), more = lost(id, now, then).filter(path => !agreed.has(path));
          if (more.length) throw final('Something changed meanwhile: ' + more.slice(0, 3).join(', ') + (more.length > 3 ? '…' : '') + ' would leave review too. Close and start again.');
          return then;
        };
        if (write) await write(check);
        else await writeProject(id, async settings => { const { watchAllow, watchRules } = await check(settings); return { settings: { watchAllow, watchRules } }; });
      });
      emit();
      return 'Saved';
    },
  });
}
async function setMode(id, path, mode, check) {
  const fresh = await api(PROJECT + '?projectId=' + enc(id));
  take('p:' + id, fresh);
  if (fresh.settings.reviewScopeNotice) throw final(FIRST);
  await check?.(fresh.settings);
  await api('/api/context-hub/project-explorer/action', { method: 'POST', body: { projectId: id, action: 'watch-folder', path, mode } });
  const at = began();
  take('p:' + id, await api(PROJECT + '?projectId=' + enc(id)), at);
}
function review(id, settings, found, locked) {
  const scope = shown('p:' + id, 'scope', scopeOf(settings)), docs = pathsOf(id), known = new Set(docs), missing = [];
  const without = path => async s => scopeWithout(s, path, false, dir => scopeFolder(api, id, dir));
  const line = (item, depth) => {
    const { path, dir } = item, fixed = !dir && always(path), { state, mode } = fixed ? { state: 'on', mode: '' } : item, open = dir && unfolded.has(id + ':' + path), key = id + ':' + path;
    const press_ = () => {
      if (state !== 'on') return setProject(id, 'scope', scopeWith(scope, path, dir), s => { const { watchAllow, watchRules } = scopeWith(scopeOf(s), path, dir); return { settings: { watchAllow, watchRules } }; }, { every: true });
      return reduce(id, { title: 'Stop reviewing ' + item.name + '?', ok: 'Stop reviewing', make: s => scopeWithout(s, path, dir, folder => scopeFolder(api, id, folder)), after: [dir && docs.some(file => file.startsWith(path + '/') && always(file)) ? 'AGENTS.md files there stay in review: they always are.' : ''] });
    };
    const pick = (value, select) => {
      select.value = mode || 'some';
      const next = s => scopeWithMode(s, path, value, pathsOf(id)), less = mode.endsWith('-live') && value.endsWith('-current') || mode[0] === 'r' && value[0] === 'd';
      if (less || lost(id, scope, next(scope)).length) return reduce(id, { title: 'Review less of ' + item.name + '?', ok: 'Change', make: next, write: check => setMode(id, path, value, check), after: [value.endsWith('-current') ? 'Files added later will not be reviewed.' : 'Its folders are left out.'] });
      return change('p:' + id, 'scope', next(scope), () => setMode(id, path, value), { every: true });
    };
    if (dir) acts.set('mode ' + key, pick);
    return '<div class="tree-row" style="--deep:' + depth + '"><div class="tree-left">' + (dir ? button('open ' + key, open ? '▾' : '▸', () => { if (!unfolded.delete(key)) { unfolded.add(key); void loadFolder(id, path); } emit(); }, { kind: 'tree-expand-btn', label: item.name + ': what is inside', more: ' aria-expanded="' + open + '"' }) : '<span class="tree-expand-btn" aria-hidden="true"></span>')
      + button('check ' + key, state === 'on' ? '✓' : state ? '−' : '', press_, { kind: 'check-btn' + (state === 'on' ? ' is-checked' : state ? ' is-indeterminate' : ''), label: 'Review ' + item.name, off: locked || fixed, more: ' role="checkbox" aria-checked="' + (state === 'some' ? 'mixed' : state === 'on') + '"' }) + '<span class="row-name">' + esc(item.name) + '</span>' + (fixed ? note('Always reviewed') : dir ? '<span class="row-note" title="' + plural(item.count, 'document') + '">' + item.count + '</span>' : '') + '</div>'
      + (dir && state ? '<select class="select-quiet" data-pick="' + esc('mode ' + key) + '" data-key="' + esc('mode ' + key) + '" aria-label="' + esc('What to review in ' + item.name) + '"' + (locked ? ' disabled' : '') + '>' + (mode ? '' : '<option value="some" disabled selected>Some files</option>') + MODES.map(([value, text]) => '<option value="' + value + '"' + (value === mode ? ' selected' : '') + '>' + text + '</option>').join('') + '</select>' : '') + '</div>' + (open ? inside(path, depth + 1) : '');
  };
  const inside = (dir, depth) => {
    const own = entry('f:' + id + ':' + dir);
    if (!own.value) return '<div class="tree-row" style="--deep:' + depth + '">' + (own.error ? '<span class="row-note" role="alert">' + esc(why(own.error)) + '</span>' + button('again ' + dir, 'Try again', () => loadFolder(id, dir)) : note('Loading…')) + '</div>';
    const items = own.value.map(item => ({ ...item, count: item.dir ? docs.filter(file => file.startsWith(item.path + '/')).length : known.has(item.path) ? 1 : 0, ...scopeState(scope, item.path, item.dir, docs) })).sort((a, b) => b.dir - a.dir || byName(a.name, b.name));
    const all = whole.has(id + ':' + dir), first = items.filter(item => all || item.count || item.state), rest = items.length - first.length;
    return first.map(item => line(item, depth)).join('') + (rest || all ? '<div class="tree-row" style="--deep:' + depth + '">' + button('rest ' + dir, rest ? '+ ' + rest + ' without a document' : 'Show fewer', () => { const key = id + ':' + dir; whole.delete(key) || whole.add(key); emit(); }) + '</div>' : items.length ? '' : '<div class="tree-row" style="--deep:' + depth + '">' + note('Empty folder') + '</div>');
  };
  // Lines of the list that the folders on screen do not show: patterns, and files that are gone.
  for (const raw of [...scope.watchAllow, ...scope.watchRules.map(rule => rule.path)]) {
    const path = reviewScopePathKey(raw), parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '', up = entry('f:' + id + ':' + parent).value;
    if (glob(raw) || up && !up.some(item => item.path === path)) missing.push(path);
  }
  return (locked ? decision(id, settings.reviewScopeNotice) : '') + intro('Changes in these files wait for you. Agents change everything else directly.') + '<div class="tree-card">' + inside('', 0) + '</div>'
    + (missing.length ? SPACE + '<div class="sub-head">In the list, but not in the folder today</div>' + list([...new Set(missing)].map(path => row('<span class="row-name mono">' + esc(path) + '</span>', button('gone ' + path, 'Remove…', () => reduce(id, { title: 'Stop reviewing ' + path + '?', ok: 'Stop reviewing', make: without(path) }), { off: locked, label: 'Remove ' + path }))).join('')) : '');
}
/** Somebody else made the list smaller. The old list still counts until the owner decides here. */
function decision(id, notice) {
  const paths = notice.paths || [], other = notice.settings || [], one = paths.length === 1;
  const decide = (accept, sure = false) => writeProject(id, settings => {
    const fresh = settings.reviewScopeNotice;
    if (!fresh) throw final('It was decided somewhere else.');
    if (fresh.token !== notice.token) throw final('It changed meanwhile. Read it again before you decide.');
    return { reviewScopeDecision: reviewScopeDecision(fresh, accept, sure) };
  }, { deciding: true });
  const sign = (title, text, accept, sure, ok) => window_({ title, text, html: named(accept), own: true, ok, run: async () => { await serial('p:' + id, () => decide(accept, sure)); emit(); return 'Saved'; } });
  const keep = () => change('p:' + id, 'notice', null, () => decide([])), lead = notice.missing ? 'The signed copy of what you review is missing. Read the list below, then confirm it.' : !paths.length && !other.length ? 'The signed copy of what you review is damaged. Sign the list below again.'
    : (one ? paths[0] : paths.length ? paths.length + ' files or folders' : 'A setting') + (paths.length > 1 ? ' were' : ' was') + (paths.length ? ' taken out of review outside this screen. ' + (one ? 'It is' : 'They are') + ' still reviewed until you decide.' : ' changed outside this screen so that less is reviewed. The old one still counts until you decide.');
  const extra = other.map(item => '<li>' + describeReviewScopeSetting(item) + '</li>').join('');
  return '<div class="decision-notice" role="status"><div class="decision-notice-text">' + esc(lead) + (paths.length > 1 ? named(paths, 5) : '') + (extra ? '<ul class="lost-list">' + extra + '</ul>' : '') + '</div><div class="decision-actions">'
    + (notice.missing ? button('notice confirm', 'Confirm this list', () => sign('Confirm what you review?', 'The list on this screen becomes the one that counts.', paths, true, 'Confirm'), { kind: 'btn-secondary' })
      : button('notice keep', !paths.length && !other.length ? 'Sign again' : 'Keep reviewing', keep, { kind: 'btn-secondary' }) + (paths.length ? button('notice stop', 'Stop reviewing', () => sign('Stop reviewing ' + (one ? paths[0] : 'these ' + paths.length) + '?', 'Agents can change ' + (one ? 'it' : 'them') + ' without your review.', paths, false, 'Stop reviewing')) : '')) + '</div></div>';
}

// Agents
let names = false;
function agents(id, settings, found, locked) {
  const part = (group, item) => shown('p:' + id, group + '.' + item, settings[group]?.[item]);
  const set = (group, item, value) => setProject(id, group + '.' + item, value, s => ({ settings: { [group]: { ...s[group], [item]: value } } }));
  const off = (group, title, text) => on => on ? set(group, 'enabled', true) : window_({ title, text, ok: 'Turn off', run: () => { void set(group, 'enabled', false); return null; } });
  const split = text => [...new Set(text.split(/[,\n]/).map(item => item.trim()).filter(Boolean))];
  /** Adds and removes on the list of that moment: a name somebody else added stays. */
  const nameField = (group, item, label) => {
    const value = part(group, item) || [];
    return field(id + group, { label, value: value.join(', '), mono: true, hold: true, check: text => split(text).length ? '' : 'Write at least one name.', apply: text => {
      const next = split(text), more = next.filter(x => !value.includes(x)), less = value.filter(x => !next.includes(x));
      const write = () => setProject(id, group + '.' + item, next, s => ({ settings: { [group]: { ...s[group], [item]: [...(s[group]?.[item] || []).filter(x => !less.includes(x)), ...more.filter(x => !(s[group]?.[item] || []).includes(x))] } } }));
      if (!less.length) { void write(); return; }
      window_({ title: 'Leave out ' + less.join(', ') + '?', text: 'Context Room no longer shows or reviews what has this name.', ok: 'Leave out', run: () => { void write(); return null; } });
      emit();
    } });
  };
  const files = part('startupContext', 'fileNames') || [];
  return intro('What Context Room shows on the Agents screen.', door('Open Agents →', href({ project: id, view: 'agents' })))
    + list(row(words('Instruction files', note(files.join(', '), true)), toggle('a context', 'Instruction files', part('startupContext', 'enabled') !== false, off('startupContext', 'Turn off instruction files?', 'Context Room no longer shows or reviews the instructions that agents read outside the list of this project.'), locked))
      + row(name('Skills'), toggle('a skills', 'Skills', part('startupSkills', 'enabled') !== false, off('startupSkills', 'Turn off skills?', 'Context Room no longer shows or reviews the skills of this project.'), locked))
      + row(name('Startup hooks'), toggle('a hooks', 'Startup hooks', part('startupHooks', 'enabled') === true, on => set('startupHooks', 'enabled', on), locked))
      + row(words('Edit hooks', note('A hook can run code on this Mac. Off until you turn it on.')), toggle('a edit', 'Edit hooks', part('startupHooks', 'editable') === true, on => set('startupHooks', 'editable', on), locked))
      + button('names', '<span>File and folder names</span><span class="fold-chev" aria-hidden="true">▸</span>', () => { names = !names; emit(); }, { kind: 'fold-line' + (names ? ' is-open' : ''), more: ' aria-expanded="' + names + '"' })
      + (names && !locked ? tall(nameField('startupContext', 'fileNames', 'Instruction files') + nameField('startupSkills', 'folderNames', 'Skill folders')) : '')) + SPACE
    + list(row(name('Shared skills'), door('Open', classic({ project: id, view: 'settings', settings: 'agent-environment' }))) + row(words('Agent CLI guide', note('In the classic view')), door('Open', classic({ project: id, view: 'settings', settings: 'review-trust' }))));
}

// Templates
let edited = '';
function templates(id, settings, found, locked) {
  const all = settings.markdownTemplates || [];
  const write = (tid, item, value) => setProject(id, 'template ' + tid + ' ' + item, value, s => {
    if (!s.markdownTemplates?.some(t => t.id === tid)) throw final('This template was deleted somewhere else.');
    return { settings: { markdownTemplates: s.markdownTemplates.map(t => t.id === tid ? { ...t, [item]: value } : t) } };
  });
  const create = async () => {
    const tid = 'template-' + crypto.randomUUID().slice(0, 8);
    await change('p:' + id, 'new template', tid, signal => writeProject(id, s => ({ settings: { markdownTemplates: [...(s.markdownTemplates || []), { id: tid, title: 'Untitled template', description: '', content: '# Title\n', enabled: true }] } }), { signal }), { every: true });
    if (!entry('p:' + id).value.settings.markdownTemplates?.some(t => t.id === tid)) return;
    edited = tid; emit();
    const input = inputOf(id + tid + 'title'); input?.focus(); input?.select();
  };
  return intro('Starting points for a new document.', button('new template', '+ New template', create, { kind: 'btn-secondary', off: locked || shown('p:' + id, 'new template', '') !== '' }))
    + list(all.map(saved => {
      const tid = saved.id, t = Object.fromEntries(Object.entries(saved).map(([item, value]) => [item, shown('p:' + id, 'template ' + tid + ' ' + item, value)]));
      if (edited !== tid || locked) return '<button type="button" class="item-row is-interactive"' + (locked ? ' disabled' : '') + press('template ' + tid, () => { edited = tid; emit(); inputOf(id + tid + 'title')?.focus(); }) + '>' + words(t.title, t.description ? note(t.description) : '', t.enabled === false ? note('Not offered for a new document') : '') + '<span class="row-note" aria-hidden="true">›</span></button>';
      const text = (item, label, more) => field(id + tid + item, { label, value: t[item] || '', apply: value => write(tid, item, value), ...more });
      return tall('<div class="row-head">' + name(t.title) + button('done', 'Done', () => { edited = ''; emit(); $('[data-key="template ' + CSS.escape(tid) + '"]', body)?.focus(); }) + '</div>'
        + text('title', 'Name', { check: value => value.trim() ? '' : 'A template needs a name.' }) + text('description', 'Description') + text('content', 'Content', { area: true, mono: true, check: value => value.trim() ? '' : 'A template needs some text.' })
        + '<div class="row-head"><span class="row-note is-strong">Offer it for a new document</span>' + toggle('offer', 'Offer it for a new document', t.enabled !== false, on => write(tid, 'enabled', on)) + '</div><div class="row-end">' + button('delete', 'Delete…', () => window_({
          title: 'Delete ' + t.title + '?', text: 'Existing documents created from it are not affected.', ok: 'Delete', busy: 'Deleting…',
          run: async () => { await serial('p:' + id, () => writeProject(id, s => ({ settings: { markdownTemplates: (s.markdownTemplates || []).filter(x => x.id !== tid) } }))); for (const item of ['title', 'description', 'content']) drafts.delete(id + tid + item); edited = ''; emit(); return t.title + ' deleted.'; },
        })) + '</div>');
    }).join('') || row(note('No template yet.')));
}

// Git protection
const GATES = [['commit', 'Commit', 'Stops before the commit is made'], ['push', 'Push', 'Commits stay possible, nothing leaves this Mac'], ['pull-request', 'Pull request', 'Needs a check on GitHub or GitLab'], ['merge', 'Merge', 'Stops local merges. On GitHub or GitLab, needs a check']];
const hookNotes = new Map();
function git(id, settings, found, locked) {
  const saved = settings.reviewGate?.operations || [], told = hookNotes.get(id);
  const set = (gate, on) => change('p:' + id, 'gate ' + gate, on, async signal => {
    const { hooks } = await writeProject(id, s => { const now = (s.reviewGate?.operations || []).filter(x => x !== gate); return { reviewGate: { operations: on ? [...now, gate] : now } }; }, { signal });
    const said = item => typeof item === 'string' ? item : item?.name || item?.hook || item?.path || item?.reason || '', kept = [hooks?.conflicts || []].flat().map(said).filter(Boolean);
    hookNotes.set(id, kept.length ? 'This project already has its own Git hook (' + kept.join(', ') + '). Context Room left it as it is, so this action is not stopped there.' : hooks?.unavailable ? 'Git hooks could not be installed here' + (said(hooks.unavailable) ? ': ' + said(hooks.unavailable) : '.') : '');
  });
  return intro('Stop these actions while a document waits for review.') + (told ? '<p class="set-why" role="alert">' + esc(told) + '</p>' : '') + list(GATES.map(([gate, title, text]) => {
    const on = shown('p:' + id, 'gate ' + gate, saved.includes(gate)), command = 'context-room guard --operation ' + gate + ' --profile strict', part = toggle('gate ' + gate, title, on, next => set(gate, next), locked);
    if (gate === 'commit' || gate === 'push' || !on) return row(words(title, note(text)), part);
    return tall('<div class="row-head">' + words(title, note(text)) + part + '</div><div class="code-copy-bar"><span>' + command + '</span>' + button('copy ' + gate, 'Copy', () => copy(command, 'Copied guard command'), { label: 'Copy the command for ' + title.toLowerCase() }) + '</div>');
  }).join(''));
}

// Shared docs
let choose = { repository: '', project: '', busy: false, wrong: '' };
function shared(id, settings, { project }) {
  const title = project.title, now = project.shared, all = repoList(), mine = '/api/context-hub/project-shared-context';
  // The first answer of the Hub does not say yet what is connected.
  if (!project.mode) return BONES;
  if (now?.repository) {
    const r = all.find(x => x.repository === now.repository), repository = r ? repoName(r) : now.repository, there = r?.projects?.find(p => p.id === now.projectId)?.title || now.projectTitle || now.projectId || '';
    return list(row(name(title + ' is connected to ' + repository + (there ? ' / ' + there : '')), button('disconnect', 'Disconnect…', () => window_({
      title: 'Disconnect ' + title + '?', text: 'Local files stay on this Mac, but changes will no longer sync with ' + repository + '.', ok: 'Disconnect', busy: 'Disconnecting…',
      run: async () => { await serial('p:' + id, () => api(mine, { method: 'DELETE', body: { projectId: id } })); await refreshHub(); return title + ' is disconnected.'; },
    }))));
  }
  if (!all.length) return intro('Share the accepted docs of ' + title + ' with a team.') + list(row(words('No shared repository yet', note('Add one first.')), '<a class="btn-secondary" href="' + esc(link('repos')) + '">Shared repositories</a>'));
  const repo = all.find(r => r.repository === choose.repository) || all[0], option = (value, text, on) => '<option value="' + esc(value) + '"' + (on ? ' selected' : '') + '>' + esc(text) + '</option>';
  acts.set('repo', value => { choose = { repository: value, project: '', busy: false, wrong: '' }; emit(); });
  acts.set('there', value => { choose.project = value; choose.wrong = ''; emit(); });
  const connect = async () => {
    const own = choose, mineNow = where;
    own.busy = true; own.wrong = ''; emit();
    try {
      await serial('p:' + id, () => api(mine, { method: 'POST', body: { projectId: id, repository: repo.repository, sharedProjectId: own.project } }));
      toast(title + ' is connected.');
      await refreshHub();
    } catch (error) { own.wrong = why(error); if (mineNow !== where) toast('Not connected. ' + own.wrong); }
    own.busy = false;
    if (box) emit();
  };
  return list(tall('<div><label class="field-label" for="sharedRepo">Shared repository</label><select class="select-input" id="sharedRepo" data-pick="repo" data-key="repo">' + all.map(r => option(r.repository, repoName(r), r === repo)).join('') + '</select></div>'
    + '<div><label class="field-label" for="sharedProject">Shared project</label><select class="select-input" id="sharedProject" data-pick="there" data-key="there">' + option('', 'Find it automatically', !choose.project) + (repo.projects || []).map(p => option(p.id, p.title || p.id, p.id === choose.project)).join('') + '</select></div>'
    + (choose.wrong ? '<p class="field-why" role="alert">' + esc(choose.wrong) + '</p>' : '') + '<div class="row-end">' + button('connect', choose.busy ? 'Connecting…' : 'Connect ' + esc(title), connect, { kind: 'btn-secondary', off: choose.busy }) + '</div>'));
}

// ---------- The page and its list ----------
const DRAW = { appearance, devices, projects: projectList, repos, review: () => inProject(review), agents: () => inProject(agents), templates: () => inProject(templates), git: () => inProject(git), shared: () => inProject(shared, { settings: false }) };
const pending = () => Boolean(entry('p:' + (spot()?.tree.id || '')).value?.settings.reviewScopeNotice);
const count = id => id === 'devices' ? entry('devices').value ? owners().length : '' : id === 'templates' ? entry('p:' + (spot()?.tree.id || '')).value?.settings.markdownTemplates?.length ?? '' : !hub.value ? '' : id === 'projects' ? projects({ hidden: true }).length : id === 'repos' ? repoList().length : '';
/** The name of the place one came from. */
function origin() {
  const q = new URLSearchParams((history.state?.from || '').split('?')[1] || ''), project = projectAt(q.get('project') || (history.state?.from ? '' : place().project));
  return q.get('view') === 'changes' ? 'Awaiting review' : q.get('view') === 'file' ? nameOf(q.get('file') || '') : project ? project.project.title : 'Home';
}
export function side() {
  const at = section(), found = spot(), locals = projects({ hidden: true }).filter(p => isLocal(p, p));
  const item = ([id, title]) => '<a class="tree-item' + (at === id ? ' is-active" aria-current="page' : '') + '" href="' + esc(link(id)) + '" data-key="set ' + id + '"><span class="tree-item-label">' + title + '</span>' + (id === 'review' && pending() ? '<span class="pending-dot" role="img" aria-label="A decision waits"></span>' : count(id) !== '' ? '<span class="tree-item-meta">' + count(id) + '</span>' : '') + '</a>';
  return {
    head: '<button type="button" class="back-link" data-leave data-key="leave">← ' + esc(origin()) + '</button><div class="sidebar-title">Settings</div>',
    html: '<div class="sidebar-group"><div class="sidebar-section-head">This Mac</div>' + Object.entries(MAC).map(item).join('') + '</div><div class="sidebar-group"><div class="project-picker-wrap"><button type="button" class="project-picker-btn" data-key="picker" aria-haspopup="menu" aria-expanded="false" aria-label="' + esc('Project: ' + (found?.project.title || 'none')) + '"><span>' + esc(found?.project.title || 'Choose a project') + '</span><span class="project-picker-chev" aria-hidden="true">▾</span></button><div class="menu-popover is-left" role="menu">'
      + locals.map(p => '<a class="menu-item" role="menuitem" href="' + esc(link(at in ONE ? at : 'review', p.id)) + '"><span>' + esc(p.title) + '</span>' + (p === found?.project ? '<span aria-label="current">✓</span>' : '') + '</a>').join('') + '</div></div>' + Object.entries(ONE).map(item).join('') + '</div>',
  };
}
function phoneList() {
  const found = spot(), locals = projects({ hidden: true }).filter(p => isLocal(p, p));
  const item = ([id, title]) => '<a class="item-row is-interactive" href="' + esc(link(id)) + '" data-key="set ' + id + '">' + name(title) + '<span class="row-right">' + (id === 'review' && pending() ? '<span class="pending-dot" role="img" aria-label="A decision waits"></span>' : '') + '<span class="row-note">' + (count(id) === '' ? '' : count(id) + ' ') + '<span aria-hidden="true">›</span></span></span></a>';
  acts.set('project', value => go(href({ project: value, view: 'settings' }), { replace: true }));
  return '<div class="sub-head">This Mac</div>' + list(Object.entries(MAC).map(item).join('')) + '<div class="sub-head is-next"><label for="setProject">One project</label><select class="select-quiet" id="setProject" data-pick="project" data-key="project">' + (found ? '' : '<option value="" selected disabled>Choose a project</option>') + locals.map(p => '<option value="' + esc(p.id) + '"' + (p === found?.project ? ' selected' : '') + '>' + esc(p.title) + '</option>').join('') + '</select></div>' + list(Object.entries(ONE).map(item).join(''));
}
function header(at) {
  const back = text => '<button type="button" class="mobile-only-back"' + press('back', goBack) + '>← ' + esc(text) + '</button>';
  if (!at) return back(origin()) + '<div class="page-header"><h1 class="page-title">Settings</h1></div>';
  const project = spot()?.project, bad = [...failures.values()].filter(f => f.from === where), wrong = [...drafts.values()].some(d => d.wrong), again = bad.filter(f => !f.error.final), ready = at in MAC || project;
  const state = bad.length || wrong ? '<div class="save-indicator is-error"><span>Not saved</span>' + (again.length ? button('retry', 'Retry', () => again.forEach(f => f.again())) : '') + '</div>' : ready ? '<div class="save-indicator' + (running ? ' is-saving' : '') + '" role="status"><span>' + (running ? 'Saving…' : wrote ? 'Saved' : '') + '</span></div>' : '';
  return back('Settings') + '<div class="page-header"><div><h1 class="page-title">' + (MAC[at] || ONE[at]) + '</h1><div class="page-subtitle">' + (at in MAC ? 'This Mac · every project' : project ? esc(project.title) + ' · this project only' : 'One project at a time') + '</div></div>' + state + '</div>'
    + (bad.length ? '<p class="set-why" role="alert">' + esc([...new Set(bad.map(f => why(f.error)))].join(' ')) + '</p>' : '');
}
/** On a phone a section goes back to the list; the list and the wide page go back to where one came from. */
function goBack() {
  if (!phone.matches || !section()) leaveSettings();
  else if (history.state?.list) history.back();
  else go(link(''), { replace: true });
}

// ---------- Drawing waits for the hand: a text being written, a list being chosen, a button being pressed ----------
let pointer = false, picking = false, late = false, painting = false, before = '';
const writes = node => Boolean(node?.matches?.('input[type="text"], textarea'));
const busy = () => pointer || picking || Boolean(dragged) || writes(document.activeElement) && body.contains(document.activeElement);
const relax = () => { if (late && box && !busy()) update(); };
function read() {
  const at = section(), id = spot()?.tree.id;
  if (!entry('devices').asked) void loadDevices();
  if (!id || problemOf(spot().project, spot().tree) || !isLocal(spot().project, spot().tree)) return;
  if (!entry('p:' + id).asked) void loadProject(id);
  if (at !== 'review') return;
  const docs = docsOf(id).files, root = entry('f:' + id + ':');
  if (!root.asked) void loadFolder(id, '');
  // One folder holds every document: it is open from the start.
  if (!docs || !root.value || seen.has(id)) return;
  seen.add(id);
  const full = root.value.filter(item => item.dir && docs.some(file => file.path.startsWith(item.path + '/')));
  if (full.length === 1) { unfolded.add(id + ':' + full[0].path); void loadFolder(id, full[0].path); }
}
export function update() {
  if (!box) return;
  const at = section(), key = at + '|' + (spot()?.tree.id || '');
  if (key !== where) {
    if (where !== null) leave();
    where = key; wrote = false; recording = ''; edited = ''; adding = null;
    choose = { repository: '', project: '', busy: false, wrong: '' };
    late = false; pointer = false; picking = false;
    if (writes(document.activeElement)) document.activeElement.blur();
  }
  read();
  document.title = 'Settings — Context Room';
  // The header has its own box: "Not saved" never waits.
  late = busy();
  painting = true;
  if (!late) { acts.clear(); fields.clear(); }
  paint(top, header(at));
  if (!late) {
    paint(body, at ? DRAW[at]() : phoneList());
    // Same drawing, but a choice was refused or cancelled: the control goes back to what is drawn.
    body.querySelectorAll('input, textarea').forEach(own => { if (own.value !== own.defaultValue) own.value = own.defaultValue; });
    body.querySelectorAll('select').forEach(own => { const drawn = [...own.options].find(item => item.defaultSelected) || own.options[0]; if (drawn && !drawn.selected) drawn.selected = true; });
  }
  painting = false;
  settle(Boolean(hub.value && prefs.value));
}
function leave() {
  flush();
  stopPairing?.(false);
  if (dialog?.box.isConnected) closeWindow();
  dialog = null;
}
/** What another tab, the classic page or an agent changed. */
export function refresh() {
  void readSettings().then(() => { if (box) emit(); });
  void loadDevices();
  const found = spot(), id = found?.tree.id;
  if (!id || problemOf(found.project, found.tree) || !isLocal(found.project, found.tree)) return;
  void loadProject(id);
  for (const key of store.keys()) {
    if (!key.startsWith('f:')) continue;
    const dir = key.slice(('f:' + id + ':').length);
    if (section() === 'review' && key.startsWith('f:' + id + ':') && (!dir || unfolded.has(id + ':' + dir))) void loadFolder(id, dir); else store.delete(key);
  }
}
const readAgain = () => { for (const key of store.keys()) if (key.startsWith('f:')) store.delete(key); if (box) refresh(); };
export function escape() {
  const active = document.activeElement;
  if (recording) { stopRecording(); return; }
  if (writes(active) && body.contains(active)) {
    const key = active.dataset.field;
    if (key) {
      clearTimeout(drafts.get(key)?.timer);
      drafts.delete(key);
      active.value = before;
      const own = fields.get(key);
      if (own && own.value !== before && !own.hold) { own.value = before; own.apply(before); }
    }
    active.blur();
    emit();
    return;
  }
  if (adding && !adding.busy) { adding = null; emit(); return; }
  if (edited) { edited = ''; emit(); return; }
  goBack();
}

function onClick(event) {
  const hit = event.target.closest('[data-do]');
  if (!hit || hit.disabled) return;
  // The press is over: what the action draws must show at once, before it moves the focus.
  pointer = false;
  if (hit.matches('[data-menu]')) { openMenu(hit, hit.nextElementSibling); return; }
  if (hit.matches('.menu-item')) document.body.click();
  acts.get(hit.dataset.do)?.();
}
function onInput({ target }) {
  if (target.id === 'repoUrl' && adding) adding.text = target.value;
  if (target.matches('[data-pick="volume"]')) target.nextElementSibling.textContent = target.value + '%';
  const key = target.dataset.field;
  if (!key) return;
  const old = drafts.get(key), draft = { text: target.value, wrong: old?.wrong || '', timer: 0 };
  clearTimeout(old?.timer);
  if (!fields.get(key)?.hold) draft.timer = setTimeout(() => { if (box && !fields.get(key)?.check(target.value)) commit(key); }, 900);
  drafts.set(key, draft);
}
function onChange({ target }) {
  const key = target.dataset.pick;
  picking = false;
  if (key === 'volume') void setPref('sounds', 'volume', Number(target.value) / 100);
  else if (key) acts.get(key)?.(target.value, target);
  setTimeout(relax);
}
function onFocus({ target }) { if (target.dataset.field) before = fields.get(target.dataset.field)?.value ?? target.value; }
function onBlur({ target }) {
  if (painting || !box) return;
  picking = false;
  if (target.dataset.field) commit(target.dataset.field);
  if (recording && target.matches('[data-recording]') && !pointer) stopRecording();
  setTimeout(relax);
}
function onKeys(event) {
  const { target, key } = event;
  if (recording && key !== 'Tab') {
    event.preventDefault(); event.stopPropagation();
    if (key === 'Escape') { stopRecording(); return; }
    if (event.repeat || ['Meta', 'Control', 'Alt', 'Shift'].includes(key)) return;
    const keys = keyboardShortcutFromEvent(event);
    if (!keys) { recording = 'This one cannot be used. ' + RECORD; emit(); return; }
    recording = '';
    void setPref('shortcuts', 'codexReference', keys);
    return;
  }
  if (target.matches('select')) { picking = key !== 'Tab' && key !== 'Escape'; return; }
  if (key === 'Enter' && target.matches('input') && !event.isComposing) { /* or this same press answers the question it opens */ event.preventDefault(); if (target.id === 'repoUrl') void addRepository(); else if (target.dataset.field) commit(target.dataset.field); return; }
  const group = target.closest('[role="radiogroup"]'), step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[key];
  if (!group || !step || event.metaKey || event.ctrlKey || event.altKey) return;
  event.preventDefault(); event.stopPropagation();
  const all = [...group.children], next = all[(all.indexOf(target) + step + all.length) % all.length];
  next.focus(); next.click();
}
function onPointer(event) {
  pointer = true;
  if (event.target.matches('select')) picking = true;
}
const onRelease = () => { if (pointer) setTimeout(() => { pointer = false; relax(); }); };
const onMove = () => { if (picking && !pointer) { picking = false; relax(); } };
function onDrag(event) {
  const line = event.target.closest?.('[data-drag]');
  if (event.type === 'dragstart' && line) { dragged = line.dataset.drag; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', $('.row-name', line).textContent); line.classList.add('is-dragging'); return; }
  if (!dragged) return;
  body.querySelectorAll('.is-over, .is-under').forEach(item => item.classList.remove('is-over', 'is-under'));
  if (event.type === 'dragend') { dragged = ''; pointer = false; $('.is-dragging', body)?.classList.remove('is-dragging'); relax(); return; }
  if (!line) return;
  event.preventDefault();
  const spotAt = line.getBoundingClientRect(), after = event.clientY > spotAt.top + spotAt.height / 2, id = dragged, anchor = line.dataset.drag;
  if (event.type === 'dragover') { if (anchor !== id) line.classList.add(after ? 'is-under' : 'is-over'); return; }
  $('.is-dragging', body)?.classList.remove('is-dragging');
  dragged = ''; pointer = false;
  if (anchor !== id) void move(id, anchor, after); else relax();
}
const onUnload = event => { if (running || drafts.size) event.preventDefault(); };
const onReturn = () => { if (box && !document.hidden) refresh(); };

export function mount(target) {
  visit++;
  box = document.createElement('div');
  box.className = 'settings-page';
  box.innerHTML = '<div class="set-head"></div><div class="set-body"></div>';
  target.append(box);
  top = $('.set-head', box); body = $('.set-body', box);
  where = null; names = false; late = false; dragged = '';
  // What was read during an earlier visit may be old: it stays on screen while it is read again.
  for (const own of store.values()) own.asked = false;
  failures.clear();
  for (const [type, work] of [['click', onClick], ['input', onInput], ['change', onChange], ['focusin', onFocus], ['focusout', onBlur], ['keydown', onKeys], ['pointerdown', onPointer], ['pointermove', onMove], ['dragstart', onDrag], ['dragover', onDrag], ['drop', onDrag], ['dragend', onDrag]]) box.addEventListener(type, work);
  addEventListener('pointerup', onRelease); addEventListener('pointercancel', onRelease);
  addEventListener('beforeunload', onUnload); addEventListener('focus', onReturn);
  phone.addEventListener('change', emit);
  void readSettings().then(() => { if (box) emit(); });
}
export function unmount() {
  leave();
  visit++;
  removeEventListener('pointerup', onRelease); removeEventListener('pointercancel', onRelease);
  removeEventListener('beforeunload', onUnload); removeEventListener('focus', onReturn);
  phone.removeEventListener('change', emit);
  showColour('');
  box = null; where = null; recording = '';
}

/** Juice — the « create » windows: a document, a folder, a project, and the update that stopped halfway.
 * The server creates and refuses. A refusal stays in the window, with what was typed; a file that exists is never replaced. */
import { contextHubProjectSharedRecovery, contextHubSharedRecoveryOperationLabel } from '/assets/ui/shared-recovery.mjs';
import { documentIdForUiPath, documentIdProblem, markdownCreateBody, markdownFileNameFromName, slugifyUiId } from '/assets/ui/create.mjs';
import { $, act, api, docList, docsOf, docUrl, esc, folderOf, foldersIn, fresh, go, href, hub, hubId, onData, place, projectAt, projects, refreshHub, remember, spaceOf, toast, when } from './socle.js';
import { close, open, reason } from './actions.js';
import { make, notesOf, waits } from './carnets.js';

// ---------- One form in the window ----------
const copy = text => '<p class="modal-copy">' + text + '</p>';
const field = (label, control, note = '') => '<div class="create-field"><label class="field-label" for="' + control.match(/id="(\w+)"/)[1] + '">' + label + '</label>' + control + (note ? '<p class="row-note" id="' + control.match(/id="(\w+)"/)[1] + '_note">' + note + '</p>' : '') + '</div>';
const text = (name, { mono = false, value = '', hint = '', noted = false } = {}) => '<input class="text-input' + (mono ? ' mono' : '') + '" id="w_' + name + '" name="' + name + '" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc(value) + '" placeholder="' + esc(hint) + '"' + (noted ? ' aria-describedby="w_' + name + '_note"' : '') + '>';
const area = (name, hint, mono = false) => '<textarea class="textarea-input' + (mono ? ' mono' : '') + '" id="w_' + name + '" name="' + name + '" rows="2" placeholder="' + esc(hint) + '"' + (mono ? ' autocapitalize="off" spellcheck="false" aria-describedby="w_' + name + '_note"' : '') + '></textarea>';
const options = (list, on) => list.map(([value, label, off]) => '<option value="' + esc(value) + '"' + (value === on ? ' selected' : '') + (off ? ' disabled' : '') + '>' + esc(label) + '</option>').join('');
const pick = (name, list, on) => '<select class="select-input" id="w_' + name + '" name="' + name + '">' + options(list, on) + '</select>';
const saves = word => '<p class="save-as">' + word + ' <span class="mono"></span></p>';
/** Refuses to send: the reason, and the field to look at. */
const refuse = (message, name) => { throw Object.assign(new Error(message), { field: name }); };
const taken = error => /already exists/i.test(error.message) || error.code === 'file_revision_conflict', waiting = error => error.code === 'shared_proposal_open';
/** What a person typed, kept until the server has it: a window closed by mistake opens again with the same text. */
const drafts = new Map();
/** Keeps in mind what was sent when no answer came: the next press may meet its own work. */
const answered = (w, error, what) => { if (error.name === 'TypeError' || error.status >= 500) w.lost = what; return placed(error); };
/** The server refuses a place outside the project, or behind a link: say what to do. */
const placed = error => error.code === 'create_path_not_writable' ? Object.assign(error, { field: 'folder' }) : /symlink|symbolic link|outside/i.test(error.message) ? Object.assign(error, { message: error.message.replace(/\.?$/, '. Choose another folder.') }) : error;

function show({ title, about = '', html, ok, busy, other = '', cancel = 'Cancel', calm = false, send }) {
  const mine = open({
    label: title, wide: true,
    html: '<form class="modal-body" novalidate><h2 class="modal-heading">' + esc(title) + '</h2>' + html + '<p class="win-error" id="w_error" role="alert" hidden></p><div class="modal-footer">'
      + (other ? '<button type="button" class="quiet-btn win-other">' + other + '</button>' : '') + '<button type="button" class="secondary-btn" data-close>' + cancel + '</button><button type="submit" class="' + (calm ? 'secondary-btn is-strong' : 'primary-yellow-btn') + '">' + ok + '</button></div></form>',
  });
  const { box } = mine, form = $('form', box), button = $('[type=submit]', box), error = $('.win-error', box), key = title + ' ' + about;
  let bad = null;
  /** The refused field says so, and names its reason, until something is typed. */
  const mark = field => {
    if (bad) { bad.removeAttribute('aria-invalid'); if (bad.dataset.note) bad.setAttribute('aria-describedby', bad.dataset.note); else bad.removeAttribute('aria-describedby'); }
    bad = field;
    if (!bad) return;
    bad.dataset.note = bad.getAttribute('aria-describedby') || '';
    bad.setAttribute('aria-invalid', 'true');
    bad.setAttribute('aria-describedby', (bad.dataset.note + ' w_error').trim());
  };
  const w = {
    box, off: false, draft: drafts.get(key) || {},
    /** What was sent when the answer got lost: the server may have it. */
    lost: '',
    here: () => box.isConnected,
    el: name => form.elements.namedItem(name),
    val: name => w.el(name)?.value.trim() || '',
    say(message) { if (error.textContent !== message) error.textContent = message; error.hidden = !message; },
    label(value) { ok = value; if (!mine.busy) button.textContent = value; },
    lock(off) { w.off = off; button.disabled = off || mine.busy; },
    /** « to » follows « from » until a person writes in it. */
    follow(from, to, make) {
      const target = w.el(to);
      let own = false;
      target.addEventListener('input', () => { own = Boolean(target.value); });
      w.el(from).addEventListener('input', () => { if (!own) target.value = make(w.val(from)); });
    },
    /** Once the fields follow each other: what was typed comes back, as if typed again. */
    restore() {
      for (const [name, value] of Object.entries(w.draft)) {
        const at = w.el(name), was = at?.value;
        if (!at || was === value) continue;
        at.value = value;
        if (at.value === value) at.dispatchEvent(new Event('input', { bubbles: true })); else at.value = was;
      }
      if (document.activeElement === first) first.select?.();
    },
  };
  box.classList.add('is-create');
  form.addEventListener('input', event => {
    w.say('');
    mark(null);
    const { name, type, value } = event.target;
    if (name && type !== 'checkbox') { w.draft[name] = value; drafts.set(key, w.draft); }
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (mine.busy || w.off) return;
    const rest = [$('[data-close]', box), $('.win-other', box)].filter(Boolean), hold = on => { mine.busy = on; button.disabled = on || w.off; button.textContent = on ? busy : ok; rest.forEach(b => { b.disabled = on; }); };
    w.say('');
    hold(true);
    let then;
    try { then = await send(w); } catch (problem) {
      hold(false);
      w.say(reason(problem));
      const at = problem.field && w.el(problem.field);
      mark(at || null);
      if (at) { const fold = at.closest('details'); if (fold) fold.open = true; at.focus(); } else if (document.activeElement === document.body) (button.disabled ? rest[0] : button).focus();
      return;
    }
    mine.busy = false;
    drafts.delete(key);
    close();
    then?.();
  });
  const first = $('input:not([type=checkbox]), select', box) || $('[data-close]', box);
  first.focus({ preventScroll: true });
  first.select?.();
  return w;
}

// ---------- A document ----------
const OUT = /(?:^|\/)[.~]/;
const spotOf = id => { const spot = projectAt(id); if (!spot) toast('This project is not in Context Room any more.'); return spot; };
/** Folders that hold documents, then those of docs/ on the disk: a folder without a document counts too. */
async function docFolders(id) {
  if (!(await foldersIn(id)).includes('docs')) return [];
  return ['docs', ...await foldersIn(id, 'docs')].filter(path => !OUT.test(path));
}
export function document_({ id, folder }) {
  const spot = spotOf(id);
  if (!spot) return;
  const { project, tree } = spot, away = project.mode === 'shared', files = away ? [] : docList(spot) || [];
  const places = new Map(files.filter(d => d.folder && !OUT.test(d.folder)).map(d => [d.folder, d.place]));
  if (away) places.set('docs', folderOf('docs/x'));
  if (folder && !places.has(folder)) places.set(folder, folderOf(folder + '/x'));
  const known = [...places.keys()].sort(), start = folder ?? (known.find(path => places.get(path) === 'Overview') || known.find(path => /^docs(\/|$)/.test(path)) || known[0] || '');
  const list = () => [...[...places].sort((a, b) => a[1].localeCompare(b[1], 'en')), ...(away ? [] : [['', 'Project root']]), ['+', 'New folder…']];
  let templates = [], on = '';
  const where = () => {
    // « research » where docs/Research exists: a Mac has one folder for both names, so the document goes under the name that is there.
    const at = w.val('folder'), made = 'docs/' + (slugifyUiId(w.val('newFolder')) || '…'), dir = at === '+' ? [...places.keys()].find(path => path.toLowerCase() === made) || made : at;
    return (dir ? dir + '/' : '') + (w.val('file') || 'new-document.md');
  };
  const w = show({
    title: 'New document', about: tree.id + ' ' + (folder || ''), ok: away ? 'Create proposal' : 'Create file', busy: 'Creating…',
    html: (away ? copy('Your team reviews the new file first. Nothing goes on main before that.') : '') + field('Title', text('title', { hint: 'e.g. Release plan' }))
      + '<div class="field-pair">' + field('Folder', pick('folder', list(), start)) + field('File', text('file', { mono: true, value: 'new-document.md' })) + '</div>'
      + '<div class="new-folder" hidden>' + field('New folder', text('newFolder', { hint: 'e.g. Research' })) + '</div>' + saves('Saves as')
      + (away ? field('Why this document is needed', area('why', 'One sentence for your team.'))
        : '<details class="win-more"><summary><span class="win-chev" aria-hidden="true">›</span>Template and dependencies</summary><div class="win-more-in"><div class="field-label" id="w_template">Template</div><div class="choice-row" role="group" aria-labelledby="w_template"></div>'
          + field('Document ID', text('id', { mono: true, noted: true }), 'It stays the same when the file moves.') + field('Depends on', area('deps', 'one document ID per line', true), 'When one of them changes, this document goes back to review.') + '</div></details>'),
    async send() {
      await listed;
      const title = w.val('title'), path = where(), file = w.val('file');
      if (!title) refuse('Give the document a title.', 'title');
      if (w.val('folder') === '+' && !slugifyUiId(w.val('newFolder'))) refuse(w.val('newFolder') ? 'The folder name needs Latin letters (a to z) or numbers.' : 'Give the new folder a name.', 'newFolder');
      if (file && !/[^/\\]\.md$/.test(file)) refuse('The file name must end with .md.', 'file');
      if (/[/\\]/.test(file)) refuse('One file name, without slashes. Choose the folder in the list.', 'file');
      const exists = path + ' already exists. Choose another name.';
      if (files.some(d => d.path === path)) refuse(exists, 'file');
      if (away) {
        const { repository, projectId } = project.shared || {}, description = w.val('why');
        if (!description) refuse('Say why your team needs this document.', 'why');
        // The server puts every document in docs/ itself.
        try { await api('/api/context-hub/shared-documents', { method: 'POST', body: { repository, projectId, path: path.replace(/^docs\//, ''), title, description } }); }
        catch (error) {
          if (taken(error)) refuse(exists, 'file');
          if (!waiting(error)) throw answered(w, error, path);
          if (w.lost !== path) refuse('A proposal already creates ' + path + '. Choose another name.', 'file');
        }
        await refreshHub();
        return () => toast('Proposal created');
      }
      await ready;
      const template = templates.find(t => t.id === on), written = w.el('id').dataset.own, dependsOn = w.val('deps'), bad = documentIdProblem(w.val('id'));
      const holds = /\{\{id_yaml\}\}/.test(template?.content || '');
      if (!holds && (written || dependsOn)) refuse('The template “' + (template?.title || 'Blank') + '” holds no document ID and no dependencies. Choose another template, or empty these two fields.', written ? 'id' : 'deps');
      if (holds && bad) refuse(bad, 'id');
      const body = markdownCreateBody({ path, title, templateId: on, id: w.val('id'), dependsOn });
      let saved;
      try { saved = await api('/api/markdown/create', { method: 'POST', project: id, body: template ? body : { path, title, applyTemplate: false } }); }
      catch (error) {
        if (!taken(error)) throw answered(w, error, path);
        if (w.lost !== path) refuse(exists, 'file');
        // The answer of the first press was lost. The file is there: it opens for reading, and nothing is written again.
        await docsOf(tree.id).load();
        void refreshHub();
        return () => { toast(path + ' is there already'); go(docUrl(tree.id, path)); };
      }
      Object.assign(fresh, { id: tree.id, file: saved.path || path, hash: saved.contentHash || '' });
      await docsOf(tree.id).load();
      void refreshHub();
      return () => { toast('Created ' + fresh.file); go(docUrl(tree.id, fresh.file)); };
    },
  });
  const paint = () => {
    const path = where(), own = w.el('id');
    $('.new-folder', w.box).hidden = w.val('folder') !== '+';
    $('.save-as .mono', w.box).textContent = path;
    if (own && !own.dataset.own) own.value = documentIdForUiPath(path).replace(/-{2,}/g, '-');
  };
  let listed = null;
  // A title without Latin letters gives no file name: the next free « new-document » takes it.
  const names = new Set(files.map(d => d.path.split('/').pop().toLowerCase()));
  w.follow('title', 'file', name => { const made = markdownFileNameFromName(name); let free = made; for (let n = 2; made === 'new-document.md' && names.has(free); n++) free = 'new-document-' + n + '.md'; return free; });
  $('form', w.box).addEventListener('input', event => { if (event.target.name === 'id') event.target.dataset.own = event.target.value ? '1' : ''; paint(); });
  paint();
  w.restore();
  if (away) return;
  const row = $('.choice-row', w.box), choices = () => { row.innerHTML = (templates.length ? templates : [{ id: '', title: 'Blank' }]).map(t => '<button type="button" class="choice-btn' + (t.id === on ? ' is-active' : '') + '" aria-pressed="' + (t.id === on) + '" data-template="' + esc(t.id) + '">' + esc(t.title || t.id) + '</button>').join(''); };
  row.addEventListener('click', event => {
    const button = event.target.closest('[data-template]');
    if (!button) return;
    on = w.draft.template = button.dataset.template;
    for (const b of row.children) { b.classList.toggle('is-active', b === button); b.setAttribute('aria-pressed', String(b === button)); }
    w.say('');
  });
  // The same templates and the same first choice as the classic page. Settings that cannot be read leave an empty document.
  const ready = api('/api/context-hub/project-settings?projectId=' + encodeURIComponent(tree.id)).then(answer => {
    templates = (answer.settings?.markdownTemplates || []).filter(t => t.enabled !== false);
    on = (templates.find(t => t.id === w.draft.template) || templates.find(t => t.id === 'context-golden') || templates[0])?.id || '';
  }).catch(() => {}).then(choices);
  listed = docFolders(tree.id).then(found => {
    const more = found.filter(path => !places.has(path)), box = w.el('folder'), was = found.includes(w.draft.folder) ? w.draft.folder : box.value;
    if (!more.length || !w.here()) return;
    more.forEach(path => places.set(path, folderOf(path + '/x')));
    box.innerHTML = options(list(), was || (places.has('docs') && !files.length ? 'docs' : was));
    paint();
  }).catch(() => {});
}

/** `within`: the folder it goes in; docs/ when none is named. */
export function folder({ id, within = 'docs' }) {
  const spot = spotOf(id);
  if (!spot) return;
  const { tree } = spot, path = () => within + '/' + (slugifyUiId(w.val('name')) || '…');
  const w = show({
    title: 'New folder', about: tree.id + ' ' + within, ok: 'Create folder', busy: 'Creating…', html: field('Name', text('name', { hint: 'e.g. Research' })) + saves('Creates'),
    async send() {
      const made = path();
      if (!slugifyUiId(w.val('name'))) refuse(w.val('name') ? 'The folder name needs Latin letters (a to z) or numbers.' : 'Give the folder a name.', 'name');
      try { await api('/api/folder/create', { method: 'POST', project: tree.id, body: { path: made } }); }
      catch (error) {
        if (!taken(error)) throw answered(w, error, made);
        if (w.lost !== made) refuse(made + ' already exists.', 'name');
      }
      remember('made ' + tree.id, [...new Set([...remember('made ' + tree.id) || [], made])]);
      await refreshHub();
      return () => toast('Created ' + made);
    },
  });
  const paint = () => { $('.save-as .mono', w.box).textContent = path(); };
  $('form', w.box).addEventListener('input', paint);
  paint();
  w.restore();
}

// ---------- A project ----------
const KNOWN = 'Already in your projects.', UNREAD = 'This folder cannot be read.', KEY = 'context_hub_computer_path_outside_root';
const rootsOf = () => new Set((hub.value?.projects || []).flatMap(p => [p.root, ...(p.worktrees || []).map(t => t.root)]).filter(Boolean));
const leaf = path => path.split('/').filter(Boolean).pop() || '';
/** The new project opens; a folder that already holds documents then asks whether you trust them. */
async function arrive(project, said, holds) {
  await refreshHub();
  return () => {
    toast(said);
    go(href({ project: project.id }));
    if (!holds) return;
    // The Hub says when it has read the folder: only then is there a list to look at. Whoever has left the project is not asked.
    const look = () => {
      const spot = projectAt(project.id), { trustOffered = false, localReviewCount: read } = spot?.tree || {}, there = place().project === project.id;
      if (!there || trustOffered || Number.isInteger(read)) stop();
      if (there && trustOffered) void act('trust', spot, { added: true });
    }, stop = onData(look);
    look();
  };
}
export function project() {
  let now = null, root = '', turn = 0, timer = 0;
  const w = show({
    title: 'Add a project', ok: 'Add this folder', busy: 'Adding…', other: 'Create a new folder instead',
    html: copy('Pick a folder that already exists. Context Room adds a small <span class="mono">.context-room</span> settings folder to it.')
      + field('Folder', '<div class="input-row"><button type="button" class="secondary-btn win-up" aria-label="Parent folder" title="Parent folder">↑</button>' + text('path', { mono: true, hint: 'Paste a folder path' }) + '</div>')
      + '<div class="trust-list win-dirs" role="group" aria-label="Folders"></div><label class="win-check"><input type="checkbox" name="hidden"><span>Show hidden folders</span></label>' + field('Project name', text('name', { hint: 'Folder name' })),
    async send() {
      const path = now.current, title = w.val('name') || leaf(path);
      const answer = await api('/api/context-hub/projects', { method: 'POST', body: { existing: true, path, title } });
      if (answer.alreadyRegistered) { void refreshHub(); refuse(KNOWN, 'path'); }
      return arrive(answer.project, 'Added ' + (answer.project.title || title) + (answer.documentationLimit ? '. A folder has more than ' + answer.documentationLimit + ' documents: the others are not watched.' : ''), true);
    },
  });
  const dirs = $('.win-dirs', w.box), up = $('.win-up', w.box), path = w.el('path'), name = w.el('name');
  let own = false;
  function paint(message = '') {
    const known = rootsOf(), rows = (now?.entries || []).filter(e => e.kind === 'directory' && !e.symlink).sort((a, b) => known.has(a.path) - known.has(b.path)), held = dirs.contains(document.activeElement);
    dirs.innerHTML = rows.map(e => '<button type="button" class="trust-item' + (known.has(e.path) ? ' is-known' : '') + '" data-dir="' + esc(e.path) + '"><span>' + esc(e.name) + '</span>' + (known.has(e.path) ? '<span class="trust-item-folder">Already in your projects</span>' : '') + '</button>').join('') || '<div class="trust-item is-none">No sub-folder here.</div>';
    dirs.scrollTop = 0;
    up.disabled = Boolean(now) && now.current === root;
    if (held) ($('button', dirs) || (up.disabled ? path : up)).focus();
    const there = now && known.has(now.current);
    w.lock(!now || there || now.current === root);
    w.say(message || (there ? KNOWN : ''));
  }
  async function read(to = '', typed = false) {
    const at = ++turn;
    clearTimeout(timer);
    w.lock(true);
    let message = '';
    try { now = await api('/api/context-hub/computer-explorer?foldersOnly=1' + (w.el('hidden').checked ? '&hidden=1' : '') + (to ? '&path=' + encodeURIComponent(to) : '')); }
    catch (error) {
      if (at !== turn || !w.here()) return;
      now = null;
      message = error.name === 'TypeError' ? reason(error) : error.code === KEY ? root ? 'This folder cannot be read. Choose one inside ' + root + '.' : UNREAD : error.code === 'context_hub_computer_root_unavailable' ? error.message : UNREAD;
    }
    if (at !== turn || !w.here()) return;
    if (now) { root ||= now.root; if (!typed) path.value = w.draft.path = now.current; }
    if (!own) { const word = now && now.current !== root ? leaf(now.current) : ''; name.value = word && word[0].toUpperCase() + word.slice(1).replace(/-/g, ' '); }
    paint(message);
  }
  name.addEventListener('input', () => { own = Boolean(name.value); });
  path.addEventListener('input', () => { turn++; w.lock(true); clearTimeout(timer); timer = setTimeout(() => { if (w.here()) void read(path.value.trim(), true); }, 250); });
  up.addEventListener('click', () => read(now?.parent || ''));
  dirs.addEventListener('click', event => { const to = event.target.closest('[data-dir]')?.dataset.dir; if (to) void read(to); });
  w.el('hidden').addEventListener('change', () => read(now ? now.current : path.value.trim(), !now));
  $('.win-other', w.box).addEventListener('click', () => newProject(now && !rootsOf().has(now.current) ? now.current : root));
  dirs.innerHTML = '<div class="trust-item is-none" role="status">Reading the folders…</div>';
  const last = w.draft.path;
  w.restore();
  if (!last) void read();
}
function newProject(start) {
  const target = () => w.val('parent').replace(/\/+$/, '') + '/' + (w.val('folder') || '…');
  const w = show({
    title: 'Create a project', ok: 'Create project', busy: 'Creating…', other: 'Use a folder that exists',
    html: copy('Context Room creates this folder and adds it to your projects.') + field('Project name', text('name', { hint: 'Atlas' })) + field('Folder name', text('folder', { mono: true, hint: 'atlas' })) + field('Parent folder', text('parent', { mono: true, value: start })) + saves('Creates'),
    async send() {
      const title = w.val('name'), folderName = w.val('folder'), parent = w.val('parent');
      if (!title) refuse('Give the project a name.', 'name');
      if (!folderName || /[/\\]/.test(folderName)) refuse('One new folder name, without slashes.', 'folder');
      if (!parent) refuse('This parent folder cannot be read.', 'parent');
      let answer;
      try { answer = await api('/api/context-hub/projects', { method: 'POST', body: { title, folderName, parent } }); }
      catch (error) {
        const at = target();
        if (taken(error)) {
          // The answer of the first press was lost, and the project is there.
          if (w.lost === at) await refreshHub();
          const made = w.lost === at && hub.value?.projects.find(p => p.root === at);
          if (made) return arrive(made, 'Created ' + made.title, false);
          refuse(at + ' already exists.', 'folder');
        }
        if (error.code === 'context_hub_project_unreachable') refuse(error.message, 'folder');
        if (error.code === 'create_path_not_writable') refuse(error.message, 'parent');
        if (/parent must be/i.test(error.message)) refuse('This parent folder cannot be read.', 'parent');
        throw answered(w, error, at);
      }
      return arrive(answer.project, 'Created ' + (answer.project.title || title), false);
    },
  });
  const paint = () => { $('.save-as .mono', w.box).textContent = target(); };
  w.follow('name', 'folder', slugifyUiId);
  $('.win-other', w.box).addEventListener('click', project);
  $('form', w.box).addEventListener('input', paint);
  paint();
  w.restore();
}

export function shared() {
  const repositories = hub.value?.sharedRepositories || [], online = repositories.filter(r => r.status?.online !== false);
  if (!online.length) { toast(repositories.length ? 'Every selected Shared repository is offline. Refresh before creating a proposal.' : 'Add a Shared repository before creating a Shared project.'); return; }
  const w = show({
    title: 'Create a shared project', ok: 'Create proposal', busy: 'Creating…',
    html: copy('Your team reviews it first. Nothing goes on main before that.')
      + field('Shared repository', pick('repo', repositories.map(r => { const off = r.status?.online === false; return [r.repository, (r.name || r.repository) + (off ? ' · offline' : ''), off]; }), online[0].repository))
      + '<div class="field-pair">' + field('Project name', text('name', { hint: 'Atlas Mobile' })) + field('Project ID', text('id', { mono: true, hint: 'atlas-mobile', noted: true })) + '</div><p class="row-note under-pair" id="w_id_note">Lowercase letters, numbers, and hyphens. This ID is permanent.</p>'
      + field('First document', text('path', { mono: true, value: 'README.md' })) + field('Why this project is needed', area('why', 'One sentence for your team.')),
    async send() {
      const repository = w.val('repo'), title = w.val('name'), projectId = w.val('id'), path = w.val('path'), description = w.val('why'), known = title + ' is already in your projects.';
      if (!title) refuse('Give the project a name.', 'name');
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(projectId)) refuse('The ID takes lowercase letters, numbers, and hyphens.', 'id');
      if (hub.value?.projects.some(p => p.shared?.projectId === projectId && p.shared.repository === repository)) refuse(known, 'id');
      if (!/[^/]\.md$/.test(path)) refuse('The first document must end with .md.', 'path');
      if (!description) refuse('Say why your team needs this project.', 'why');
      try { await api('/api/context-hub/shared-projects', { method: 'POST', body: { repository, projectId, title, path, description } }); }
      catch (error) {
        if (taken(error)) refuse(projectId + ' already exists in this repository. Choose another ID.', 'id');
        if (!waiting(error)) throw answered(w, error, repository + ' ' + projectId);
        if (w.lost !== repository + ' ' + projectId) refuse('A proposal already creates ' + projectId + '. Choose another ID.', 'id');
      }
      await refreshHub();
      return () => { toast('Proposal created'); go(href()); };
    },
  });
  w.follow('name', 'id', slugifyUiId);
  w.restore();
}

export async function codex() {
  const counted = (n, word) => n + ' ' + word + (n === 1 ? '' : 's'), can = row => row.status === 'ready' || row.status === 'needs-init';
  let found = null, on = new Set();
  const w = show({
    title: 'Import from Codex', ok: 'Import projects', busy: 'Importing…', html: copy('Projects Codex Desktop already knows. Nothing changes until you confirm.') + '<div class="trust-list win-codex" role="group" aria-label="Projects"></div><p class="save-as" role="status"></p>',
    async send() {
      let answer;
      try { answer = await api('/api/context-hub/codex-import', { method: 'POST', body: { roots: [...on], expectedRevision: found.revision } }); }
      catch (error) { if (error.code === 'codex_import_stale') { await read(on); refuse('The list of Codex changed. Look at it again, then import.'); } throw error; }
      const failed = (answer.results || []).filter(r => r.outcome === 'failed');
      await refreshHub();
      if (!answer.imported) { await read(on); refuse('Nothing was imported. ' + failed.map(r => (r.name || leaf(r.root)) + ': ' + r.reason).join(' ')); }
      return () => { toast('Imported ' + counted(answer.imported, 'project') + (failed.length ? ' · ' + failed.length + ' not possible: ' + failed.map(r => (r.name || leaf(r.root)) + ': ' + r.reason).join(' ') : '')); go(href()); };
    },
  });
  const list = $('.win-codex', w.box), line = $('.save-as', w.box);
  function count() {
    const n = on.size, fresh = found.projects.filter(p => on.has(p.root) && p.status === 'needs-init').length;
    w.lock(!n);
    w.label('Import ' + (n ? counted(n, 'project') : 'projects'));
    line.textContent = !n ? found.projects.some(can) ? 'Choose at least one project.' : 'Nothing to import here.' : 'Adds ' + counted(n, 'folder') + (fresh ? ' and creates .context-room in ' + fresh + ' of them' : '') + '. Nothing else in your folders changes.';
  }
  async function read(keep) {
    found = await api('/api/context-hub/codex-import');
    if (!w.here()) return;
    found.projects ||= [];
    on = new Set(found.projects.filter(p => keep ? keep.has(p.root) && can(p) : p.status === 'ready').map(p => p.root));
    list.innerHTML = found.projects.map(p => '<label class="trust-item' + (can(p) ? '' : ' is-none') + '"><span class="win-check"><input type="checkbox" value="' + esc(p.root) + '"' + (can(p) ? on.has(p.root) ? ' checked' : '' : ' disabled') + '><span>' + esc(p.name) + '<small class="mono" title="' + esc(p.root) + '">' + esc(p.root) + '</small></span></span><span class="trust-item-folder"' + (p.reason ? ' title="' + esc(p.reason) + '"' : '') + '>'
      + esc(p.status === 'ready' ? 'Ready' : p.status === 'needs-init' ? 'Will create .context-room' : { registered: p.needsConfirmation ? 'Location to confirm' : 'Already in Context Room', missing: 'Folder missing' }[p.status] || 'Not possible') + '</span></label>').join('') || '<div class="trust-item is-none">Codex Desktop has no project list on this Mac.</div>';
    count();
  }
  list.innerHTML = '<div class="trust-item is-none" role="status">Reading the projects…</div>';
  w.lock(true);
  list.addEventListener('change', event => { const { value, checked } = event.target; if (checked) on.add(value); else on.delete(value); count(); });
  try { await read(); } catch (error) { if (w.here()) { list.innerHTML = '<div class="trust-item is-none">The list could not be read.</div>'; w.say(reason(error)); } }
  if (w.here() && document.activeElement === $('[data-close]', w.box)) $('input:not(:disabled)', list)?.focus({ preventScroll: true });
}

// ---------- A Shared update that stopped halfway ----------
const clock = iso => {
  const at = new Date(iso), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
  return isNaN(at) ? '' : ' · started ' + (days === 0 ? 'today' : days === 1 ? 'yesterday' : 'on ' + at.getDate() + ' ' + at.toLocaleString('en', { month: 'short' })) + ' at ' + at.toTimeString().slice(0, 5);
};
export function recovery({ id }) {
  const spot = spotOf(id), record = spot && contextHubProjectSharedRecovery(spot.project);
  if (!record) { if (spot) { toast('No update of ' + spot.project.title + ' is paused any more.'); void refreshHub(); } return; }
  const { title } = spot.project, what = contextHubSharedRecoveryOperationLabel(record);
  show({
    title: 'Recovery of ' + title + ' is paused', ok: 'Abandon recovery', busy: 'Archiving…', calm: true, cancel: 'Keep it paused',
    html: copy('An update of this shared project stopped halfway. Context Room keeps it aside so that nothing is lost. If you abandon it, the record is archived and you connect the project again.')
      + '<div class="path-box"><div class="path-box-label">Update</div><div>' + esc(what[0].toUpperCase() + what.slice(1) + clock(record.createdAt)) + '</div></div>',
    async send() {
      await api('/api/context-hub/shared-recovery/abandon', { method: 'POST', body: { transactionId: record.transactionId, expectedProjectId: record.projectId, expectedLogicalProjectId: record.logicalProjectId } });
      await refreshHub();
      return () => toast('Recovery archived. Connect ' + title + ' again in Settings.');
    },
  });
}

// ---------- A skill of an agent ----------
/** Where a new skill of this level goes, for the agent on screen: a folder that is already there, or the first one this project looks in, made with the skill. */
const NEW = { 'claude-code': ['.claude/skills'], codex: ['.agents/skills', '.codex/skills'], opencode: ['.opencode/skills', '.agents/skills', '.claude/skills'] };
const placeOf = (list, here) => NEW[here.agent].map(want => list.folders.find(f => !f.readOnly && f.folderName === want && f.absolutePath === list.root + '/' + want)).find(Boolean)
  || NEW[here.agent].filter(want => list.names?.includes(want)).map(want => ({ folderName: want, skills: [], made: true }))[0] || null;
/** A skill of the agent on screen. `made` opens its page. */
export async function skill({ here, made }) {
  const clean = value => value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  // Global stays closed: its folders are the agent's own.
  let level = here.project ? 'root' : 'global';
  const folders = { global: null, root: null };
  if (here.project) try { folders.root = placeOf(await api('/api/startup-skills', { project: here.id }), here); } catch (error) { toast('The skill folders could not be read. ' + error.message); return; }
  const choice = (id, label) => '<button type="button" class="choice" role="radio" data-level="' + id + '"' + (folders[id] ? '' : ' disabled') + '>' + esc(label) + '</button>';
  const win = open({ label: 'New skill', focus: folders[level] ? '#newSkillName' : '[data-close]', html: '<div class="modal-header"><h2 class="modal-title">New skill</h2><button type="button" class="kbd" data-close aria-label="Close">Esc</button></div><form class="modal-body new-skill"><label class="field-label is-first" for="newSkillName">Name</label>'
    + '<input class="field mono" id="newSkillName" type="text" placeholder="e.g. release-check" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="newSkillFolder"><p class="field-note" id="newSkillFolder"></p><div class="field-label">Level</div><div class="choice-row" role="radiogroup" aria-label="Level">' + choice('global', 'Global') + (here.project ? choice('root', here.title) : '') + '</div>'
    + '<p class="ask-error" role="alert"></p><div class="ask-actions"><button type="button" class="text-btn" data-close>Cancel</button><button type="submit" class="yellow-btn">Create skill</button></div></form>' });
  const input = $('#newSkillName', win.box), said = $('.ask-error', win.box), ok = $('[type="submit"]', win.box);
  const draw = () => {
    const own = folders[level];
    for (const one of win.box.querySelectorAll('[data-level]')) { const on = one.dataset.level === level; one.classList.toggle('is-on', on); one.setAttribute('aria-checked', String(on)); }
    $('#newSkillFolder', win.box).textContent = own ? own.folderName + '/' + (clean(input.value) || 'name') + '/SKILL.md' + (own.made ? ' · the folder is created too' : '')
      : level === 'root' ? here.title + ' does not look for skills in ' + NEW[here.agent].join(' or ') + '. Add this folder in Settings, Agents, « File and folder names ».' : 'Context Room does not create a global skill yet. Open a project, or ask your agent.';
    ok.disabled = !own || win.busy;
    said.textContent = '';
  };
  draw();
  input.addEventListener('input', draw);
  win.box.addEventListener('click', event => { const one = event.target.closest('[data-level]'); if (one) { level = one.dataset.level; draw(); } });
  $('form', win.box).addEventListener('submit', async event => {
    event.preventDefault();
    const name = clean(input.value), folder = folders[level];
    if (win.busy || !folder) return;
    const stop = message => { said.textContent = message; input.focus(); };
    if (!name) { stop('Enter a skill name using lowercase letters, numbers, or hyphens'); return; }
    if (folder.skills.includes(name)) { stop(name + ' already exists here'); return; }
    win.busy = true;
    draw();
    try {
      // The numbers of the folders may have moved while this window was open.
      const list = await api('/api/startup-skills', { project: here.id }), now = folder.made ? placeOf(list, here) : list.folders.find(f => f.displayPath === folder.displayPath && !f.readOnly);
      if (!now) throw new Error('This folder is not in the list of skill folders any more.');
      if (now.skills.includes(name)) throw new Error(name + ' already exists here');
      await api('/api/startup-skills/create', { method: 'POST', body: { ...(now.made ? { folderName: now.folderName } : { folder: now.order }), skill: name }, project: here.id });
    } catch (error) { win.busy = false; draw(); stop(error.name === 'TypeError' ? 'Context Room does not answer. Nothing was created here.' : error.message); return; }
    win.busy = false;
    close();
    void made(name, folder.folderName + '/' + name + '/SKILL.md');
  });
}

// ---------- The notebooks of a project, and the notes without a project ----------
const noteRows = list => list.map((note, i) => '<button type="button" class="trust-item" data-note="' + i + '"><span>' + esc(note.title) + '</span><span class="trust-item-folder">' + esc(note.side) + '</span></button>');
/** The list as the server has it now; an unread list says so, in the window. */
async function read(id) { const known = notesOf(id); await known.load(); if (known.error && !known.list) throw known.error; return known.list || []; }
function noteWindow(id, list, { title, empty, rows, fill = '' }) {
  const w = show({ title, html: list.length ? '<div class="trust-list win-notes">' + rows.join('') + '</div>' : copy(empty), ok: 'New notebook', busy: 'Creating…', cancel: 'Close', send: () => make(fill) });
  w.box.addEventListener('click', event => {
    const row = event.target.closest('[data-note]'), away = event.target.closest('[data-move]');
    if (row) { close(); go(docUrl(id, list[row.dataset.note].path)); } else if (away) void move(id, list[away.dataset.move]);
  });
}
export async function notebooks({ id }) {
  const spot = spotOf(id);
  if (!spot) return;
  try {
    const list = (await read(id)).map(note => ({ ...note, side: waits(id, note.path) ? 'Waits for review' : when(note.changedAt) }));
    noteWindow(id, list, { title: 'Notebooks of ' + spot.project.title, empty: 'No notebook yet. Draw an idea, or write on a sheet with a pen.', rows: noteRows(list), fill: id });
  } catch (error) { toast('The notebooks could not be read. ' + reason(error)); }
}
export async function notes() {
  const id = spaceOf()?.id;
  try {
    const list = (id ? await read(id) : []).map(note => ({ ...note, side: when(note.changedAt) }));
    noteWindow(id, list, { title: 'No project', empty: 'A note for an idea that arrives. A project to go further.', rows: noteRows(list).map((row, i) => '<div class="win-note">' + row + '<button type="button" class="quiet-btn" data-move="' + i + '" aria-label="Move ' + esc(list[i].title) + '…">Move…</button></div>') });
  } catch (error) { toast('The notes could not be read. ' + reason(error)); }
}
/** « Move… » asks for the project: the window of the classic page, with its rules. */
async function move(id, { id: resource, title, path }) {
  close();
  try {
    const { openNotebookMoveDialog } = await import('/assets/ui/notebook-space.mjs');
    await openNotebookMoveDialog({
      notebook: { id: resource, title, path }, from: { id, title: 'No project' }, places: projects().filter(p => p.available !== false && p.root && !p.id.startsWith('shared:')).map(p => ({ id: p.id, title: p.title })),
      move: body => api('/api/context-hub/notebooks/move', { method: 'POST', body }), scopeKeyFor: project => JSON.stringify([location.origin, hubId(), project === hubId() ? '' : project, '']),
      onMoved(_, target) { toast('Moved to ' + target.title + '.'); void refreshHub(); }, onOpen(moved, target) { go(docUrl(target.id, moved.to?.path || path)); },
    });
  } catch (error) { toast(reason(error)); }
}

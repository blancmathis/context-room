// Settings › « Documents to review » as a checklist of the project's folders and files (T-c1 L5, P1-17).
// The checklist only edits the hidden #watchAllow field: Save settings signs that field as before, so the owner's
// gesture and the security model do not change. A checked folder covers its future files. Unchecking one item inside
// a checked folder keeps its neighbours: the folder entry is replaced by the entries beside the item.

/* global api, escapeHtml */

const style = document.createElement('style');
style.textContent = `
.sp{display:grid;gap:8px;min-width:0}
.sp ul{list-style:none;margin:0;padding:0;max-height:min(60vh,520px);overflow:auto;border:1px solid var(--line);border-radius:8px}
.sp li{display:flex;align-items:center;gap:4px;min-height:40px;padding:0 8px 0 calc(8px + var(--d,0) * 20px);border-top:1px solid var(--line)}
.sp li:first-child{border-top:0}
.sp label{display:flex;flex:1;align-items:center;gap:8px;min-width:0;min-height:40px;overflow-wrap:anywhere;cursor:pointer}
.sp input[type=checkbox]{width:18px;height:18px;flex:none}
.sp .sp-x{width:32px;min-height:32px;padding:0;border:0;background:none;color:var(--muted)}
.sp .sp-x[aria-expanded=true] span{display:inline-block;transform:rotate(90deg)}
.sp .sp-n{width:32px;flex:none}
.sp small{color:var(--muted)}
.sp form{display:flex;gap:8px}
.sp form input{flex:1;min-width:0}
@media (pointer:coarse){.sp li,.sp label,.sp .sp-x{min-height:44px}.sp .sp-x,.sp .sp-n{width:44px}}
`;
document.head.append(style);

const clean = (line) => String(line || '').trim().replace(/^\.\//, '');
const glob = (line) => /[*?[\]{}]/.test(line);
const has = (list, entry) => list.includes(entry.path) || list.includes(entry.path + '/');
// 'on': the entry or a folder above it is in the list; 'some': an entry below it is.
const stateOf = (entry, list) => list.some((line) => line.endsWith('/') ? (entry.path + (entry.dir ? '/' : '')).startsWith(line) : line === entry.path) ? 'on'
  : entry.dir && list.some((line) => line.startsWith(entry.path + '/')) ? 'some' : '';

// Open folders outlive a render of Settings: a background refresh must not close what the person opened.
const opened = new Map();

export function mountScopePicker(box, field, projectId) {
  const kids = new Map();
  const open = opened.get(projectId) || new Set();
  opened.set(projectId, open);
  const lines = () => [...new Set(field.value.split('\n').map(clean).filter(Boolean))];
  const write = (list) => {
    field.value = [...new Set(list)].join('\n');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  };
  // Every page of one folder: a split must not drop the entries of a second page.
  const load = async (dir) => {
    if (!kids.has(dir)) {
      const entries = [];
      let cursor = '0';
      while (cursor != null) {
        const page = await api('/api/context-hub/project-explorer?' + new URLSearchParams({ projectId, path: dir, cursor, limit: 1000 }));
        entries.push(...page.entries.map((item) => ({ path: item.path, name: item.name, dir: item.type === 'directory' })));
        cursor = page.nextCursor;
      }
      kids.set(dir, entries);
    }
    return kids.get(dir);
  };
  const rows = (dir, depth, list) => (kids.get(dir) || []).map((entry) => {
    const st = stateOf(entry, list);
    const expanded = entry.dir && open.has(entry.path);
    return '<li style="--d:' + depth + '">' + (entry.dir ? '<button class="sp-x" type="button" data-sp-open="' + escapeHtml(entry.path) + '" aria-expanded="' + expanded + '" aria-label="' + (expanded ? 'Close ' : 'Open ') + escapeHtml(entry.name) + '"><span aria-hidden="true">›</span></button>' : '<span class="sp-n"></span>')
      + '<label><input type="checkbox" data-sp="' + escapeHtml(entry.path) + '"' + (st === 'on' ? ' checked' : '') + (st === 'some' ? ' data-some' : '') + '>' + escapeHtml(entry.name + (entry.dir ? '/' : '')) + '</label></li>'
      + (expanded ? rows(entry.path, depth + 1, list) : '');
  }).join('');
  const draw = () => {
    if (!box.isConnected) return;
    const list = lines();
    const known = (line) => !glob(line) && (kids.get('') || []).some((entry) => clean(line).replace(/\/$/, '') === entry.path || line.startsWith(entry.path + '/'));
    const other = projectId && kids.has('') ? list.filter((line) => !known(line)) : list;
    box.innerHTML = '<p class="settings-field-note">Checked files and folders stay in review until you verify each new version. A checked folder also takes its future files.</p>'
      + '<ul aria-label="Documents to review">' + rows('', 0, list)
      + other.map((line) => '<li><span class="sp-n"></span><label><input type="checkbox" data-sp-line="' + escapeHtml(line) + '" checked>' + escapeHtml(line) + ' <small>' + (glob(line) ? 'pattern' : 'not found') + '</small></label></li>').join('') + '</ul>'
      + '<form data-sp-add><input aria-label="Add a path" placeholder="Add a path, e.g. notes/"><button class="secondary" type="submit">Add</button></form>';
    box.querySelectorAll('[data-some]').forEach((input) => { input.indeterminate = true; });
  };
  const toggle = async (path) => {
    let list = lines();
    const all = [...kids.values()].flat();
    const entry = all.find((item) => item.path === path);
    const inside = (line) => line.startsWith(path + '/');
    if (stateOf(entry, list) !== 'on') return write([...list.filter((line) => !inside(line)), path + (entry.dir ? '/' : '')]);
    if (has(list, entry)) return write(list.filter((line) => line !== path && line !== path + '/' && !inside(line)));
    // Inside a checked folder: that folder gives way to what lies beside the item, level by level.
    const above = list.find((line) => line.endsWith('/') && path.startsWith(line));
    list = list.filter((line) => line !== above);
    for (let dir = above.slice(0, -1); dir !== path;) {
      const next = (await load(dir)).find((item) => path === item.path || path.startsWith(item.path + '/'));
      for (const item of kids.get(dir)) if (item !== next) list.push(item.path + (item.dir ? '/' : ''));
      if (!next) break;
      dir = next.path;
    }
    write(list);
  };
  box.addEventListener('change', (event) => {
    const input = event.target;
    if (input.dataset.spLine) write(lines().filter((line) => line !== input.dataset.spLine));
    else if (input.dataset.sp) void toggle(input.dataset.sp).catch(draw);
  });
  box.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-sp-open]');
    if (!button) return;
    const path = button.dataset.spOpen;
    if (open.has(path)) open.delete(path);
    else { await load(path); open.add(path); }
    draw();
  });
  box.addEventListener('submit', (event) => {
    event.preventDefault();
    const input = event.target.querySelector('input');
    const line = clean(input.value);
    if (line) write([...lines(), line]);
  });
  field.addEventListener('input', draw);
  draw();
  // Folders with a checked entry inside open by themselves: what is in review shows at once.
  const opening = async (dir) => {
    for (const entry of await load(dir)) if (entry.dir && (open.has(entry.path) || stateOf(entry, lines()) === 'some')) { open.add(entry.path); await opening(entry.path); }
  };
  if (projectId) opening('').then(draw, draw);
}

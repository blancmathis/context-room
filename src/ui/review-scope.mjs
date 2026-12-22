/** What a human reviews in a project: the rules shared by the classic page, its checklist (scope-picker.mjs) and the
 * new page (/?ui=juice). The classic page reads the text between the two region marks in its own script (app.mjs).
 * `watchAllow` is a list of files and folders ("docs/"); `watchRules` narrows a folder. The longest path wins. */
const WATCH_RULE_MODES = ['recursive-live', 'recursive-current', 'direct-current', 'direct-live'];
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
// #region review scope
function normalizeUiPath(value) {
  return String(value || "").replaceAll("\\", "/").replace(/^\.\//, "").trim();
}

function pathMatchesUiSetting(relPath, pattern) {
  const clean = normalizeUiPath(pattern).replace(/\/$/, "");
  const path = normalizeUiPath(relPath).replace(/\/$/, "");
  if (!clean) return false;
  return path === clean || path.startsWith(clean + "/");
}

function parentUiWatchPath(relPath) {
  const clean = normalizeUiPath(relPath).replace(/\/$/, "");
  const separator = clean.lastIndexOf("/");
  return separator < 0 ? "" : clean.slice(0, separator);
}

function matchingUiWatchRule(relPath, watchAllowOrSettings = [], watchRules = []) {
  const clean = normalizeUiPath(relPath).replace(/\/$/, "");
  if (!clean) return null;
  const settings = Array.isArray(watchAllowOrSettings)
    ? { watchAllow: watchAllowOrSettings, watchRules: Array.isArray(watchRules) ? watchRules : [] }
    : (watchAllowOrSettings || {});
  const candidates = [];
  for (const rawPattern of settings.watchAllow || []) {
    const pattern = normalizeUiPath(rawPattern);
    const rootPath = pattern.replace(/\/$/, "");
    if (!rootPath || !pathMatchesUiSetting(clean, pattern)) continue;
    candidates.push({ rootPath, mode: "recursive-live", legacy: true, exact: clean === rootPath });
  }
  for (const rawRule of settings.watchRules || []) {
    const mode = String(rawRule?.mode || "");
    const rootPath = normalizeUiPath(rawRule?.path || "").replace(/\/$/, "");
    if (!rootPath || !WATCH_RULE_MODES.includes(mode) || !pathMatchesUiSetting(clean, rootPath)) continue;
    candidates.push({ rootPath, mode, files: (rawRule.files || []).map((item) => normalizeUiPath(item).replace(/\/$/, "")), legacy: false, exact: clean === rootPath });
  }
  candidates.sort((left, right) => right.rootPath.length - left.rootPath.length || Number(left.legacy) - Number(right.legacy));
  const match = candidates[0] || null;
  if (!match) return null;
  if (match.mode === "recursive-live") return { ...match, watched: true };
  if (match.mode === "direct-live") return { ...match, watched: parentUiWatchPath(clean) === match.rootPath };
  return { ...match, watched: match.files.includes(clean) };
}

function reviewScopePathKey(value) {
  return String(value || "").trim().replace(/^\.\//, "").replace(/\/+$/, "");
}

const REVIEW_SCOPE_CARDS = { startupContext: "Agent instructions", startupSkills: "Local skill discovery" };
const REVIEW_SCOPE_CHANGES = { enabled: "discovery turned off", projectOnly: "limited to this project", fileNames: "ancestor filename removed", globalPaths: "global instruction path removed", folderNames: "skill folder removed" };

function reviewScopeSettingCard(item) {
  return REVIEW_SCOPE_CARDS[String(item?.field || "").split(".")[0]] || "Setting";
}

function describeReviewScopeSetting(item) {
  const change = REVIEW_SCOPE_CHANGES[String(item?.field || "").split(".")[1]] || "reduced";
  const value = typeof item?.value === "string" && item.value ? ': <code>' + escapeHtml(item.value) + '</code>' : '';
  return escapeHtml(reviewScopeSettingCard(item)) + ' — ' + change + value;
}

function reviewScopeDecision(notice, acceptPaths, confirmed) {
  return { token: notice.token, acceptPaths, ...(notice.missing && confirmed ? { confirmAuthority: true } : {}) };
}
// #endregion

export { describeReviewScopeSetting, matchingUiWatchRule, reviewScopeDecision, reviewScopePathKey };

export const clean = (line) => String(line || '').trim().replace(/^\.\//, '');
export const glob = (line) => /[*?[\]{}]/.test(line);
const has = (list, entry) => list.includes(entry.path) || list.includes(entry.path + '/');
/** 'on': the entry or a folder above it is in the list; 'some': an entry below it is. */
export const stateOf = (entry, list) => list.some((line) => line.endsWith('/') ? (entry.path + (entry.dir ? '/' : '')).startsWith(line) : line === entry.path) ? 'on'
  : entry.dir && list.some((line) => line.startsWith(entry.path + '/')) ? 'some' : '';

/** Every page of one folder: a split must not drop the entries of a second page. */
export async function scopeFolder(api, projectId, dir) {
  const entries = [];
  let cursor = '0';
  while (cursor != null) {
    const page = await api('/api/context-hub/project-explorer?' + new URLSearchParams({ projectId, path: dir, cursor, limit: 1000 }));
    entries.push(...page.entries.map((item) => ({ path: item.path, name: item.name, dir: item.type === 'directory' })));
    cursor = page.nextCursor;
  }
  return entries;
}

/** A folder of the list gives way to what lies beside `path`, level by level. `load(dir)` answers the entries of a folder. */
export async function splitScope(list, above, path, load) {
  const out = list.filter((line) => line !== above);
  for (let dir = above.slice(0, -1); dir !== path;) {
    const entries = await load(dir), next = entries.find((item) => path === item.path || path.startsWith(item.path + '/'));
    for (const item of entries) if (item !== next) out.push(item.path + (item.dir ? '/' : ''));
    if (!next) break;
    dir = next.path;
  }
  return out;
}

/** The list after one press on the box of `entry`. */
export async function toggleScope(entry, list, load) {
  const { path } = entry, inside = (line) => line.startsWith(path + '/');
  if (stateOf(entry, list) !== 'on') return [...list.filter((line) => !inside(line)), path + (entry.dir ? '/' : '')];
  if (has(list, entry)) return list.filter((line) => line !== path && line !== path + '/' && !inside(line));
  return splitScope(list, list.find((line) => line.endsWith('/') && path.startsWith(line)), path, load);
}

// ---------- The new page: one gesture on one file or folder, with its folder modes ----------
const under = (path) => (line) => { const key = reviewScopePathKey(line); return key === path || key.startsWith(path + '/'); };
export const isWatched = (scope, path) => Boolean(matchingUiWatchRule(path, scope)?.watched);
/** 'on', 'some' or ''; `mode` of a folder that is in review, by its own line or by one above. `docs`: the known documents. */
export function scopeState(scope, path, dir, docs = []) {
  const rule = matchingUiWatchRule(path, scope);
  if (!dir) return { state: rule?.watched ? 'on' : '', mode: '' };
  const inside = under(path), near = (file) => file.slice(0, file.lastIndexOf('/')) === path;
  if (rule && (rule.exact || rule.mode === 'recursive-live')) {
    const missing = rule.mode.endsWith('-current') && docs.some((file) => inside(file) && (rule.mode[0] === 'r' || near(file)) && !isWatched(scope, file));
    return { state: missing ? 'some' : 'on', mode: rule.mode };
  }
  const some = scope.watchAllow?.some(inside) || scope.watchRules?.some((item) => inside(item.path) || item.files?.some(inside));
  return { state: some ? 'some' : '', mode: '' };
}
/** The scope with `path` and everything in it. */
export function scopeWith({ watchAllow = [], watchRules = [] }, path, dir) {
  const inside = under(path);
  return { watchAllow: [...watchAllow.filter((line) => !inside(line)), path + (dir ? '/' : '')], watchRules: watchRules.filter((rule) => !inside(rule.path)) };
}
/** The scope without `path`: what lies beside it stays. `split`: the folders that no longer pick up their new files. */
export async function scopeWithout({ watchAllow = [], watchRules = [] }, path, dir, load) {
  const inside = under(path), split = [], add = [];
  let allow = watchAllow.filter((line) => !inside(line)), emptied = [];
  let rules = watchRules.filter((rule) => !inside(rule.path)).map((rule) => {
    if (!rule.files?.some(inside)) return rule;
    const left = { ...rule, files: rule.files.filter((file) => !inside(file)) };
    if (!left.files.length) emptied.push(left);
    return left;
  });
  for (let target = path, folder = dir; ;) {
    const cover = matchingUiWatchRule(target, { watchAllow: allow, watchRules: rules });
    if (!cover || cover.mode.endsWith('-current')) break;
    const root = cover.rootPath, direct = cover.mode === 'direct-live';
    if (direct && root !== target && !(cover.watched && !folder)) break; // this rule already leaves it out
    if (root !== target) {
      if (direct) add.push(...(await load(root)).filter((item) => !item.dir && item.path !== target).map((item) => item.path));
      else add.push(...await splitScope([], root + '/', target, load));
      for (let up = target; up !== root;) { up = parentUiWatchPath(up); if (!split.includes(up)) split.push(up); }
    }
    if (cover.legacy) allow = allow.filter((line) => reviewScopePathKey(line) !== root);
    else rules = rules.filter((rule) => reviewScopePathKey(rule.path) !== root);
    target = root; folder = true;
  }
  // A list of files that is now empty goes away, unless a wider folder would take its place.
  for (const rule of emptied) {
    const rest = rules.filter((item) => item !== rule);
    if (!matchingUiWatchRule(rule.path, { watchAllow: allow, watchRules: rest })) rules = rest;
  }
  return { watchAllow: [...new Set([...allow, ...add])], watchRules: rules, split };
}
/** The scope once a folder has another mode, as the server will write it. */
export function scopeWithMode({ watchAllow = [], watchRules = [] }, path, mode, docs = []) {
  const inside = under(path), other = (line) => reviewScopePathKey(line) !== path;
  const rule = { path: path + '/', mode, ...(mode.endsWith('-current') ? { files: docs.filter((file) => inside(file) && (mode[0] === 'r' || parentUiWatchPath(file) === path)) } : {}) };
  return { watchAllow: watchAllow.filter(other), watchRules: [...watchRules.filter((item) => other(item.path)), rule] };
}

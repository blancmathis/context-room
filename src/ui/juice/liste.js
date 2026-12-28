/** Juice — how the lists of reviews are drawn: the start page and the full list. The other screens only read the queue (revue.js).
 * At the end, the lists kept from one visit to the next; every page loads this file once it is complete. */
import { KNOWN, esc, hub, learned, plural } from './socle.js';
import { isDone, series, svg } from './revue.js';

export const LOUPE = svg(15, 1.75, '<circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/>');
export const enter = (url, label, text = 'Enter review') => '<a class="enter-review-btn" href="' + esc(url) + '" aria-label="' + esc(text + ': ' + label) + '"><span>' + text + '</span><span class="arrow" aria-hidden="true">→</span></a>';
export const pill = n => '<span class="pending-count-pill">' + n + '</span>';
const subOf = r => (r.under || r.projectName) + ' · ' + (r.left ? plural(r.left, 'file') + ' left' : plural(r.files, 'file')) + ' · ' + r.from + (r.flag ? ' · ' + r.flag : '');
export const proposalBlock = list => !list.length ? '' : '<div class="proposal-block"><div class="section-head"><h2 class="section-label">Proposals</h2><span class="section-meta">' + list.length + ' awaiting review</span></div><div class="review-group">'
  + list.map(r => '<div class="review-group-head is-collapsed proposal-row" data-item="' + esc(r.id) + '"><a class="review-group-left" href="' + esc(r.url) + '">' + pill(r.files) + '<span class="project-main"><span class="review-group-name">' + esc(r.title) + '</span><span class="proposal-sub">' + esc(subOf(r)) + '</span></span></a>' + enter(r.url, r.title, r.begun ? 'Continue' : 'Enter review') + '</div>').join('') + '</div></div>';
export const optionsMenu = snoozed => '<button type="button" class="more-btn" data-act="options" data-key="options" aria-label="Review options" aria-haspopup="menu" aria-expanded="false">⋯</button><div class="menu-popover align-right" id="reviewMenu" role="menu" aria-label="Review options">'
  + '<button type="button" class="menu-item" role="menuitem" data-act="decisions">Recent decisions</button><button type="button" class="menu-item" role="menuitem" data-act="snoozed"><span>Snoozed</span><span class="menu-check" style="width:auto;color:var(--ink-muted)">' + (snoozed || '') + '</span></button><button type="button" class="menu-item" role="menuitem" data-act="cleanup">Clean up older changes</button></div>';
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
    const sizes = JSON.parse(localStorage.getItem(KNOWN) || '{}');
    for (const [name, value] of learned) {
      const text = JSON.stringify(name === 'hub' ? brief(value) : value);
      delete sizes[name];
      if (text.length > ROOM / 2) { localStorage.removeItem(KNOWN + name); continue; }
      localStorage.setItem(KNOWN + name, text);
      sizes[name] = text.length;
    }
    // The oldest ones leave first: the drafts of the documents need this place too.
    let all = Object.values(sizes).reduce((n, size) => n + size, 0);
    for (const name of Object.keys(sizes)) { if (all <= ROOM) break; all -= sizes[name]; delete sizes[name]; localStorage.removeItem(KNOWN + name); }
    localStorage.setItem(KNOWN, JSON.stringify(sizes));
  } catch { try { for (const key of Object.keys(localStorage)) if (key.startsWith(KNOWN)) localStorage.removeItem(key); } catch { /* storage refused */ } }
  learned.clear();
}

export function begin() { addEventListener('pagehide', write); keep(); }

// Lot P (2026-12-01): an agent may take a file out of review at once; the owner sees it here and puts it back in one
// press (« Restore »). The notice is Hub state (signed with the review scope), so it stays after a restart until the
// owner restores it or keeps the file out. Loaded on demand, only when a project has such a notice.

/* global api, escapeHtml, setStatus, refreshContextHubReviewQueueAfterUndo */

const STYLE = `.wr-box{display:grid;gap:6px;margin:6px var(--page-gutter) 10px}
.wr-box p{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:0;padding:8px 12px;border:1px solid var(--line);border-left:3px solid var(--warn,#c80);border-radius:8px}
.wr-box span{flex:1 1 240px}
.wr-box button{min-height:44px;min-width:44px}`;

const when = (at) => {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

// T-c1 F3: a notice the owner answered never comes back from a Hub snapshot older than the answer.
const answered = new Set();

// entries: [{ id, title, watchRemovals }] (one per worktree). place(box) puts a new box on the page.
export function renderWatchRemovals(boxId, place, entries, withProject) {
  let box = document.getElementById(boxId);
  const items = entries.flatMap((entry) => (entry.watchRemovals || []).filter((notice) => !answered.has(notice.id)).map((notice) => ({ entry, notice })));
  if (!items.length) return box?.remove();
  if (!document.getElementById('wrStyle')) document.head.insertAdjacentHTML('beforeend', '<style id="wrStyle">' + STYLE + '</style>');
  if (!box) {
    box = document.createElement('div');
    box.id = boxId;
    box.className = 'wr-box';
    box.setAttribute('role', 'status');
    box.addEventListener('click', act);
    place(box);
  }
  const html = items.map(({ entry, notice }) => {
    const name = escapeHtml(notice.path), key = escapeHtml(entry.id) + '" data-wr-id="' + escapeHtml(notice.id);
    const waiting = Number(notice.waiting || 0);
    return '<p><span><strong>' + name + '</strong> left review' + (withProject ? ' in ' + escapeHtml(entry.title || entry.id) : '')
      + ' · ' + escapeHtml(notice.actor || 'an agent') + (when(notice.at) ? ' · ' + when(notice.at) : '') + '. Agents can change it without your review.'
      + (waiting ? ' ' + waiting + (waiting === 1 ? ' change still waits' : ' changes still wait') + ' for review.' : '') + '</span>'
      + '<button class="primary" type="button" data-wr="restore" data-wr-project="' + key + '" aria-label="Restore review of ' + name + '">Restore</button>'
      + '<button class="secondary" type="button" data-wr="dismiss" data-wr-project="' + key + '" aria-label="Keep ' + name + ' out of review">Keep it out</button></p>';
  }).join('');
  // A Hub refresh must not replace the buttons under a press.
  if (box.dataset.html !== html) {
    box.dataset.html = html;
    box.innerHTML = html;
  }
}

async function act(event) {
  const button = event.target.closest('[data-wr]');
  if (!button || button.disabled) return;
  const line = button.closest('p');
  line.querySelectorAll('button').forEach((item) => { item.disabled = true; });
  const restore = button.dataset.wr === 'restore', name = line.querySelector('strong').textContent;
  try {
    await api('/api/context-hub/watch-removal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ projectId: button.dataset.wrProject, id: button.dataset.wrId, action: button.dataset.wr }) });
    setStatus(restore ? name + ' is under review again' : name + ' stays out of review');
    answered.add(button.dataset.wrId);
    // Every box with this notice (home and project page) drops it now; the Hub snapshot follows.
    document.querySelectorAll('.wr-box [data-wr-id="' + CSS.escape(button.dataset.wrId) + '"]').forEach((item) => {
      const box = item.closest('.wr-box');
      item.closest('p')?.remove();
      if (box && !box.querySelector('p')) box.remove();
    });
  } catch (error) {
    setStatus(error.message);
    line.querySelectorAll('button').forEach((item) => { item.disabled = false; });
  }
  await refreshContextHubReviewQueueAfterUndo();
}

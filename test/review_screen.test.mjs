import assert from 'node:assert/strict';
import test from 'node:test';
import { NOTEBOOK_WEB_ASSETS } from '../src/notebook_web_assets.mjs';
import { createReviewScreen, lastDecisionText, removeNewFileAsk } from '../src/ui/review-screen.mjs';

// The module runs in the page. Here a minimal document stands in for it.
function screen() {
  const styles = [];
  globalThis.document = { getElementById: () => styles[0] || null, createElement: () => ({}), head: { append: (style) => styles.push(style) } };
  const escapeHtml = (value) => String(value).replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]));
  const api = createReviewScreen({
    escapeHtml,
    renderMarkdownLines: (text) => '<p>' + escapeHtml(text) + '</p>',
    renderExternalReviewRows: (rows) => rows.map((row) => '<i>' + escapeHtml(row.line) + '</i>').join(''),
    renderExternalReviewFinalLines: () => '',
    externalReviewRenderedRows: (block) => block.rows,
    externalReviewRowsForDecision: (block) => block.rows,
    finalLineDecorations: () => [],
  });
  return { api, styles };
}

test('review screen is served as an on-demand module', () => {
  assert.equal(NOTEBOOK_WEB_ASSETS.get('/assets/ui/review-screen.mjs')?.file, 'ui/review-screen.mjs');
});

test('review screen says in plain words what the last decision did', () => {
  assert.equal(lastDecisionText({ path: 'docs/runbook.md', result: 'accepted' }), 'Accepted runbook.md.');
  assert.equal(lastDecisionText({ path: 'docs/runbook.md', result: 'rejected' }), 'Rejected runbook.md. It is back to its accepted text.');
  assert.equal(lastDecisionText({ path: 'docs/new.md', result: 'removed' }), 'Rejected new.md. The new file was removed. A copy is in .context-room/memory-webapp-backups/.');
  assert.equal(lastDecisionText({ path: 'docs/new.md', result: 'removed', backup: '.context-room/memory-webapp-backups/2026-11-30/docs/new.md' }), 'Rejected new.md. The new file was removed. A copy is in .context-room/memory-webapp-backups/2026-11-30/docs/new.md.');
  assert.deepEqual(removeNewFileAsk('docs/new.md'), { title: 'Remove new.md?', body: 'new.md has no accepted version. Reject removes it from the project. A copy is kept in .context-room/memory-webapp-backups/ in this project.', confirmLabel: 'Remove new.md' });
  assert.equal(lastDecisionText({ path: 'AGENTS.md', result: 'changes' }), 'Rejected AGENTS.md.');
  assert.equal(lastDecisionText({ path: 'a.md', result: 'later' }), '');
  assert.equal(lastDecisionText(null), '');
});

test('review card decides the whole file: Accept, Reject, Later, then the navigation', () => {
  const { api, styles } = screen();
  assert.equal(styles.length, 1, 'the module brings its own CSS, once');
  const item = { id: 'b', path: 'docs/b.md', projectTitle: 'Beacon <b>' };
  const flow = { index: 1, items: [{ id: 'a', path: 'docs/a.md' }, item], results: {}, last: { path: 'docs/a.md', result: 'rejected' } };
  const lever = { label: 'Docs', effect: 'Accepting serves this version.' };
  const html = api.flowBar({ flow, item, lever, why: 'Agents read it.', accept: true, reject: 'diff' });
  assert.match(html, /<strong>File 2 of 2<\/strong> · Beacon &lt;b&gt; <span class="review-flow-detail">Docs/);
  assert.match(html, /role="status">Rejected a\.md\. It is back to its accepted text\.<\/p>/);
  const order = [...html.matchAll(/data-review-flow="(\w+)"/g)].map((match) => match[1]);
  assert.deepEqual(order, ['accept', 'reject', 'later', 'previous', 'stop']);
  assert.match(html, /data-review-flow="reject"[^>]*>Reject <kbd>R<\/kbd>/);
  assert.match(html, /data-review-flow="accept"[^>]*>Accept <kbd>A<\/kbd>/);

  // No Reject where nothing can be rejected; a decided file offers « Next ».
  flow.results.b = 'accepted';
  const decided = api.flowBar({ flow, item, lever, why: '', accept: true, reject: '' });
  assert.doesNotMatch(decided, /data-review-flow="reject"/);
  assert.match(decided, /You accepted this file\. Decide again to change it\./);
  assert.match(decided, />Next <kbd>L<\/kbd>/);
  // The sentence about the last decision never talks about the file shown.
  flow.last = { path: 'docs/b.md', result: 'accepted' };
  assert.doesNotMatch(api.flowBar({ flow, item, lever, why: '', accept: true, reject: 'diff' }), /review-flow-last/);

  // T-c1 P2-7: « Why… Effect… » waits behind « ? ».
  assert.match(html, /<details class="review-flow-help"><summary aria-label="Why review this file">\?<\/summary><p class="review-flow-why"><strong>Why<\/strong> Agents read it\./);
  // T-c1 P1-6: a file opened alone gets the same card: what it is, how to edit it, Accept, Reject, Later and the keys.
  const solo = api.flowBar({ state: 'This file changed', accept: true, reject: 'diff' });
  assert.deepEqual([...solo.matchAll(/data-review-flow="(\w+)"/g)].map((match) => match[1]), ['accept', 'reject', 'later']);
  assert.match(solo, /data-review-flow="later"[^>]*>Later <kbd>L<\/kbd>/);
  assert.match(solo, /<strong>This file changed<\/strong> · Accept or reject, then edit\./);
  // P1-4: without a Reject that changes something, Accept and Later only.
  const first = api.flowBar({ state: 'Not accepted yet', accept: true, reject: '' });
  assert.deepEqual([...first.matchAll(/data-review-flow="(\w+)"/g)].map((match) => match[1]), ['accept', 'later']);
  assert.match(first, /<strong>Not accepted yet<\/strong> · Accept, then edit\./);
  // F7: while « Remove X? » waits, the card says so and nothing says « Saving… ».
  const asking = api.flowBar({ flow: { ...flow, busy: true }, item, lever, why: '', accept: true, reject: 'new', asking: true });
  assert.match(asking, /Waiting for your answer/);
  assert.doesNotMatch(asking, /Saving…/);
});

test('review top bar says what is left and decides nothing', () => {
  const { api } = screen();
  const top = api.actions({ path: 'docs/a.md', source: 'review' }, { pending: 2, additions: 5, deletions: 1 }, false);
  assert.match(top, /<button [^>]*aria-label="2 changes left\. Jump to the first change">2 changes left<\/button><span class="add">\+5<\/span><span class="del">-1<\/span>/);
  assert.match(top, /data-external-review-jump="first"/);
  assert.doesNotMatch(top, /Accept all|Reject all|data-external-review-all/);
  assert.match(api.actions({ path: 'page.html' }, { pending: 1, additions: 1, deletions: 0 }, true), /1 change left/);
  assert.doesNotMatch(api.actions({ path: 'page.html' }, { pending: 1, additions: 1, deletions: 0 }, true), /data-external-review-jump/);

  const rows = [{ line: 'new' }];
  const html = api.document([{ kind: 'context', rows: [{ line: 'same' }] }, { kind: 'change', id: 'c1', rows }]);
  assert.match(html, /class="doc-editor external-review-doc review-rendered"/);
  assert.match(html, /data-external-block-decision="accept" data-external-block-id="c1"[^>]*>OK<\/button>/);
  assert.match(html, /data-external-block-decision="reject" data-external-block-id="c1"[^>]*>✕<\/button>/);
  assert.match(api.document([{ kind: 'context', rows }]), /No change in the text\./);
});

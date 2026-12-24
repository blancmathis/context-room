/** Juice — the windows of an open notebook: submit for review, changes not applied, export, tablet. Loaded with the first one. */
import { copy, esc, plural, refreshHub, toast } from './socle.js';
import { objectName } from './feuille.js';
import { pairingShareNodes } from '/assets/ui/pairing-share.mjs';

const later = ms => new Promise(done => setTimeout(done, ms));

/** One window over the sheet. html: its body. The focus comes back to the button that opened it. */
function open(sheet, title, html, back, { header = true, closed = () => {} } = {}) {
  const box = document.createElement('dialog');
  box.className = 'modal-backdrop is-open';
  box.setAttribute('aria-label', title);
  box.innerHTML = '<div class="modal-window">' + (header ? '<div class="modal-header"><h2 class="modal-title">' + esc(title) + '</h2><button type="button" class="kbd" data-close aria-label="Close">Esc</button></div>' : '') + '<div class="modal-body">' + html + '</div></div>';
  sheet.node.append(box);
  const close = () => { if (!box.isConnected) return; box.close(); box.remove(); closed(); (back?.isConnected && back.getClientRects().length ? back : sheet.el('sheetCanvas')).focus({ preventScroll: true }); };
  box.addEventListener('cancel', event => { event.preventDefault(); close(); });
  let down = null;
  box.addEventListener('pointerdown', event => { down = event.target; });
  box.addEventListener('click', event => { if (event.target === box && down === box || event.target.closest('[data-close]')) close(); });
  box.showModal();
  return { box, body: box.querySelector('.modal-body'), close, get open() { return box.isConnected; } };
}
const failure = '<p class="modal-error" role="alert"></p>';
const reason = error => error.name === 'TypeError' ? 'The Mac does not answer. Nothing was sent.' : error.message;

/** A copy of the sheet, as it is now, goes to the review queue. Nothing is accepted here. */
export async function submit(sheet, back) {
  const { session, surface, projectName } = sheet, intent = (await session.client.state()).metadata.submissionIntent;
  let to = intent?.scope || 'local', target = null;
  const row = (id, name, sub) => '<button type="button" class="choice-row" role="radio" data-to="' + id + '"><span>' + name + (sub ? '<span class="choice-sub">' + esc(sub) + '</span>' : '') + '</span><span class="choice-mark" aria-hidden="true"></span></button>';
  const win = open(sheet, 'Submit this drawing for review?', '<h2 class="modal-ask">Submit this drawing for review?</h2><p class="modal-note">A copy of the sheet as it is now goes to Awaiting review. You can keep drawing.</p><div class="choice-list" role="radiogroup" aria-label="Where it goes">'
    + row('local', 'This project') + row('shared', 'Shared with the team', session.capabilities.sharedSubmission ? 'Checking the shared folder…' : projectName + ' is not a shared project')
    + '</div>' + failure + '<div class="modal-actions"><button type="button" class="quiet-btn" data-close>Cancel</button><button type="button" class="btn-yellow" data-send>Submit</button></div>', back, { header: false });
  const rows = [...win.body.querySelectorAll('[data-to]')], send = win.body.querySelector('[data-send]'), error = win.body.querySelector('.modal-error');
  const mark = () => { for (const item of rows) { const chosen = item.dataset.to === to; item.classList.toggle('is-selected', chosen); item.setAttribute('aria-checked', String(chosen)); item.tabIndex = chosen ? 0 : -1; item.querySelector('.choice-mark').textContent = chosen ? '✓' : ''; } };
  const allow = (item, able) => { item.disabled = !able; };
  allow(rows[0], !intent || to === 'local'); allow(rows[1], false);
  for (const item of rows) {
    item.onclick = () => { to = item.dataset.to; mark(); };
    item.onkeydown = event => { if (!/^Arrow/.test(event.key)) return; event.preventDefault(); const other = rows.find(one => one !== item && !one.disabled); if (other) { other.click(); other.focus(); } };
  }
  mark(); (rows.find(item => item.dataset.to === to && !item.disabled) || send).focus();
  if (session.capabilities.sharedSubmission) void session.sharedTarget().then(found => { target = found; rows[1].querySelector('.choice-sub').textContent = 'The team reviews it before it changes anything'; allow(rows[1], !intent || to === 'shared'); }, () => { rows[1].querySelector('.choice-sub').textContent = projectName + ' is not a shared project'; });
  send.onclick = async () => {
    send.disabled = true; error.textContent = '';
    try {
      await sheet.commit(); await surface.settle();
      // The Mac must hold the last stroke before a copy is frozen.
      for (let n = 0; n < 30; n++) { await session.sync(true); const now = await session.client.view(); if (!now.pending && !now.offline || now.conflicts.length) break; await later(150); }
      await session.submit({ destination: to, target, accepted: () => {} });
      win.close(); toast('Submitted. It waits in Awaiting review.'); void refreshHub();
    } catch (cause) { error.textContent = reason(cause); send.disabled = false; }
  };
}

/** What was changed elsewhere first. A row put away stays in the local recovery: nothing is lost. */
export function conflicts(sheet, back) {
  const { session } = sheet, list = sheet.changesOf(session.view.conflicts), now = new Map(session.view.document.objects.map(object => [object.id, object]));
  const line = parts => {
    const edits = parts[0].request.edits || [], first = edits[0] || {}, mine = edits.find(edit => edit.object)?.object, other = now.get(first.id), shown = other || mine;
    const sub = !other ? 'Deleted on another screen' : other.updatedBy?.kind === 'agent' ? 'Changed by Codex' : 'Changed on another screen';
    return '<div class="choice-row is-still" data-op="' + esc(parts.map(part => part.operationId).join(' ')) + '"><span>' + esc(shown ? objectName(shown) : 'Object') + (edits.length > 1 ? ' and ' + plural(edits.length - 1, 'other') : '') + '<span class="choice-sub">' + sub + '</span></span><button type="button" class="quiet-btn" data-keep>Keep in recovery only</button></div>';
  };
  const win = open(sheet, plural(list.length, 'change') + ' not applied', '<p class="modal-note">Someone changed the same ' + (list.length === 1 ? 'object' : 'objects') + ' first. Your versions are kept in local recovery.</p><div class="choice-list">' + list.map(line).join('') + '</div>' + failure + '<div class="modal-actions"><button type="button" class="btn-yellow" data-close>Done</button></div>', back);
  win.body.querySelector('[data-close]').focus();
  win.body.addEventListener('click', async event => {
    const button = event.target.closest('[data-keep]'); if (!button) return;
    button.disabled = true;
    try { for (const id of button.closest('[data-op]').dataset.op.split(' ')) await session.client.resolveConflict(id, { discard: true }); button.textContent = 'Kept in recovery'; void session.sync(); }
    catch (cause) { win.body.querySelector('.modal-error').textContent = reason(cause); button.disabled = false; }
  });
}

const FORMATS = [['crnb', 'Editable notebook', '.crnb'], ['svg', 'SVG drawing', '.svg'], ['png', 'PNG preview', '.png'], ['pdf', 'PDF drawing', '.pdf']];
export function exportAs(sheet, back) {
  const win = open(sheet, 'Export', '<div class="choice-list">' + FORMATS.map(([id, name, ending]) => '<button type="button" class="choice-row" data-format="' + id + '"><span>' + name + '</span><span class="choice-sub">' + ending + '</span></button>').join('') + '</div>' + failure, back);
  win.body.querySelector('[data-format]').focus();
  win.body.addEventListener('click', async event => {
    const format = event.target.closest('[data-format]')?.dataset.format; if (!format) return;
    try { await sheet.commit(); await sheet.surface.settle(); await sheet.session.exportDrawing(format); win.close(); toast('Exported ' + FORMATS.find(([id]) => id === format)[1]); }
    catch (cause) { win.body.querySelector('.modal-error').textContent = reason(cause); }
  });
}

const OVER = ['applied', 'cancelled', 'superseded', 'expired', 'unavailable'];
/** The tablets that may draw here: open the sheet there, show one's view, follow theirs, connect another one. */
export function tablets(sheet, back) {
  const { session, viewLink } = sheet, { request } = session, send = (url, body) => request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const path = () => session.view.locator.path, asked = new Map(), timers = new Set();
  let ticket = null, list = null;
  const drop = one => one && void send('/api/devices/cancel-pairing', { pairingId: one.pairingId }).catch(() => {});
  const leave = () => { drop(ticket); ticket = null; };
  addEventListener('pagehide', leave);
  const win = open(sheet, 'Tablet', '', back, { closed() { leave(); removeEventListener('pagehide', leave); timers.forEach(clearTimeout); } });
  const wrong = cause => { const box = win.body.querySelector('.modal-error'); if (box) box.textContent = reason(cause); };
  const status = (id, text) => { const box = win.body.querySelector('[data-device="' + CSS.escape(id) + '"] .device-state'); if (box) box.textContent = text; };
  const said = (name, { command, online }) => !command ? online === false ? 'Not reachable now' : 'Connected' : ({ applied: 'This sheet is open there', requested: online === false ? 'Opens when ' + name + ' is back' : 'Opening there…', delivered: 'Opening there…', deferred: name + ' is drawing. It opens after.', cancelled: 'Opening cancelled', superseded: 'Another sheet was asked for', expired: 'No answer from ' + name, unavailable: name + ' cannot open this sheet' })[command.status] || 'Opening there…';
  async function inspect(device) {
    if (!win.open) return;
    const operationId = asked.get(device.id);
    try {
      const state = await request('/api/devices/navigation?deviceId=' + encodeURIComponent(device.id) + (operationId ? '&operationId=' + encodeURIComponent(operationId) : ''));
      if (operationId || state.command && !OVER.includes(state.command.status)) status(device.id, said(device.label, state)); else status(device.id, said(device.label, { online: state.online }));
      if (!operationId || OVER.includes(state.command?.status)) { asked.delete(device.id); return; }
    } catch (cause) { wrong(cause); }
    const timer = setTimeout(() => { timers.delete(timer); void inspect(device); }, 1200); timers.add(timer);
  }
  async function devices() {
    win.body.innerHTML = '<p class="modal-note">It can draw here. Reviews stay on this Mac.</p><div data-list></div>' + failure + '<button type="button" class="quiet-btn" data-pair hidden>+ Connect another tablet</button>';
    try {
      const answer = await request('/api/devices');
      if (!win.open) return;
      if (!answer.enabled) { wrong(new Error('No tablet can connect to this Mac now. Turn it on in Settings, Tablet.')); return; }
      list = answer.devices.filter(device => !device.revokedAt && device.grants.some(grant => grant.mode === 'owner' || grant.paths.includes(path())));
      win.body.querySelector('[data-list]').innerHTML = list.map(device => '<div class="choice-row is-still device-row" data-device="' + esc(device.id) + '"><div><span class="device-name">' + esc(device.label) + '</span><span class="device-state" role="status">Connected</span></div><div><button type="button" class="btn-secondary" data-do="open">Open there</button><button type="button" class="btn-secondary" data-do="share">Share my view</button><button type="button" class="btn-secondary" data-do="follow">Follow its view</button></div></div>').join('');
      const pair = win.body.querySelector('[data-pair]'); pair.hidden = false; pair.textContent = list.length ? '+ Connect another tablet' : '+ Connect a tablet';
      (win.body.querySelector('[data-do]') || pair).focus();
      win.body.onclick = async event => {
        if (event.target.closest('[data-pair]')) { void pairing(); return; }
        const act = event.target.closest('[data-do]')?.dataset.do, device = list.find(one => one.id === event.target.closest('[data-device]')?.dataset.device);
        if (!act || !device) return;
        win.body.querySelector('.modal-error').textContent = '';
        if (act !== 'open') { win.close(); sheet.run(viewLink.select(device, answer.projectId, act)); return; }
        const operationId = asked.get(device.id) || crypto.randomUUID(); asked.set(device.id, operationId); status(device.id, 'Opening there…');
        try { await send('/api/devices/open', { deviceId: device.id, operationId, resourceId: session.resourceId }); void inspect(device); }
        catch (cause) { asked.delete(device.id); status(device.id, 'Connected'); wrong(cause); }
      };
      for (const device of list) void inspect(device);
    } catch (cause) { wrong(cause); }
  }
  /** The code works once, for two minutes, and only while it is shown. */
  async function pairing() {
    win.body.onclick = null;
    win.body.innerHTML = '<div class="qr-box" aria-busy="true"></div><p class="modal-note">Scan with the tablet, or paste the code. It works once, for two minutes.</p>' + failure + '<div class="modal-actions is-centre"><button type="button" class="quiet-btn" data-back>Back</button><button type="button" class="btn-secondary" data-copy disabled>Copy code</button><button type="button" class="btn-yellow" data-close>Done</button></div>';
    win.body.querySelector('[data-back]').onclick = () => { leave(); void devices(); };
    win.body.querySelector('[data-back]').focus();
    const view = win.body.querySelector('.qr-box');
    try {
      const fresh = await send('/api/devices/pair', { paths: [path()], label: 'Tablet' });
      if (!view.isConnected) { drop(fresh); return; }
      ticket = fresh; view.removeAttribute('aria-busy'); view.append(pairingShareNodes(ticket, 'this tablet')[0]);
      const button = win.body.querySelector('[data-copy]'); button.disabled = false; button.onclick = () => copy(JSON.stringify(ticket), 'Code copied');
    } catch (cause) { wrong(cause); }
  }
  void devices();
}

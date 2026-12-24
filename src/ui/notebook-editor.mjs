import { notebookAgentChanges, notebookFollowViewport } from '../notebook_geometry.mjs';
import { NotebookCanvas } from './notebook-canvas.mjs';
import { openNotebookSession } from './notebook-session.mjs';
import { NotebookViewLink } from './notebook-views.mjs';
import { prepareVoiceAudio } from './assistant.mjs';
import { notebookViewportPreview } from './assistant-observation.mjs';

export function notebookElement(tag, text = '', className = '') { const node = document.createElement(tag); node.textContent = text; if (className) node.className = className; return node; }
/** A touch screen (BOOX, phones) opens its keyboard on any focused text field: leave the field alone there. */
export function showNotebookDialog(dialog, field, fallback) {
  if (globalThis.matchMedia?.('(pointer: coarse)').matches) { fallback.autofocus = true; dialog.showModal(); fallback.focus(); return; }
  dialog.showModal(); field.focus();
}
export function notebookStyles() { if (document.getElementById('context-room-notebook-style')) return; const link = document.createElement('link'); link.id = 'context-room-notebook-style'; link.rel = 'stylesheet'; link.href = '/assets/ui/notebook.css'; document.head.append(link); }
import { pairingShareNodes } from './pairing-share.mjs';
export { notebookDownload } from './notebook-download.mjs';
export { notebookBase64 } from './notebook-session.mjs';
const button = (label, callback, className = '') => { const node = notebookElement('button', label, className); node.type = 'button'; if (callback) node.addEventListener('click', callback); return node; };
export async function openNotebookEditor({ api, reviewKey = '', onCorrection, onSubmitted = () => {}, onClosed = () => {}, onInteraction = () => {}, onConversation, initialImage, initialImageBackground = false, ...options } = {}) {
  notebookStyles();
  const session = await openNotebookSession({ api, reviewKey, ...options }, { change: next => render(next), error: (error, source) => fail(error, source),
    synced: done => {
      // Automatic recovery retires only the connection alert. A successful
      // flush cannot establish that a separate local edit or export succeeded.
      if (done && errorSource === 'connection') { errorBox.textContent = ''; errorSource = ''; }
      renderStatus();
    } });
  const { path, resourceId, scope, scopeKey, browserDeviceId, capabilities, client, request, failedLocalWork, enqueue, sync } = session;
  const dialog = notebookElement('dialog', '', 'notebook-dialog'); dialog.setAttribute('aria-label', reviewKey ? 'Correct notebook: ' + path : 'Notebook: ' + path);
  const header = notebookElement('header'), heading = notebookElement('div', '', 'notebook-heading'), name = notebookElement('h2', session.title || 'Notebook');
  const pathLabel = notebookElement('p', path, 'notebook-path'); heading.append(name, pathLabel); header.append(heading);
  const closeButton = button('Close notebook', () => close()); header.append(closeButton);
  const notice = notebookElement('p', reviewKey ? 'Correction of this frozen review only. Later working gestures are not included. Use the correction, then decide this file in the review.' : 'Working scene — not accepted documentation. Autosave and drawing never accept agent changes.', 'notebook-notice');
  const tools = notebookElement('div', '', 'notebook-toolbar'); tools.setAttribute('role', 'toolbar'); tools.setAttribute('aria-label', 'Notebook tools');
  const actions = notebookElement('div', '', 'notebook-toolbar'); actions.setAttribute('aria-label', 'Notebook actions');
  const workspace = notebookElement('div', '', 'notebook-workspace'), stage = notebookElement('div', '', 'notebook-stage');
  const canvas = notebookElement('canvas', '', 'notebook-canvas'); canvas.tabIndex = 0; canvas.setAttribute('aria-label', 'Notebook drawing canvas. Pen draws; a finger pans. Object list provides keyboard access.'); canvas.setAttribute('role', 'img');
  stage.append(canvas); const inspector = notebookElement('aside', '', 'notebook-inspector'); inspector.setAttribute('aria-label', 'Notebook objects and selection'); inspector.hidden = matchMedia('(max-width: 650px)').matches;
  workspace.append(stage, inspector);
  const statusRow = notebookElement('footer', '', 'notebook-state'), status = notebookElement('p'), zoomLabel = notebookElement('p', '100%'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); statusRow.append(status, zoomLabel);
  const errorBox = notebookElement('p', '', 'notebook-error'); errorBox.setAttribute('role', 'alert'); const conflicts = notebookElement('div', '', 'notebook-conflicts');
  dialog.append(header, notice, tools, actions, workspace, conflicts, errorBox, statusRow); document.body.append(dialog); dialog.showModal();
  let view, surface, viewLink, closed = false, closing = false, saving = 0, objectsTimer, textForm = null, lastConflictKey = '';
  const cleanup = new AbortController();
  document.addEventListener('context-room-assistant-progress', event => {
    if (event.detail?.scopeKey !== scopeKey || event.detail.resourceId !== resourceId || reviewKey) return;
    surface?.setAgentPen(event.detail.progress); if (event.detail.progress) void sync();
  }, { signal: cleanup.signal });
  const navigationRequests = new Map();
  let errorSource = '';
  const fail = (error, source = 'local') => { if (!closed) { errorSource = source; errorBox.textContent = error.message || String(error); } };
  const run = work => Promise.resolve(work).catch(fail);
  let followButton = null, followNote = null, followPrevious = null;
  const stopFollowing = () => { if (followButton?.getAttribute('aria-pressed') !== 'true') return; followButton.setAttribute('aria-pressed', 'false'); followNote.textContent = 'You took back the view.'; };
  const interact = event => { if (!event?.target?.closest?.('[data-follow-agent]')) stopFollowing(); viewLink?.interaction(); onInteraction({ resourceId, path }); };
  surface = new NotebookCanvas(canvas, { enqueue, onSelection: () => scheduleObjects(), onText: at => run(editText(at)), onInteraction: interact, onRendered: () => viewLink?.rendered(),
    onView: viewport => { zoomLabel.textContent = Math.round(viewport.scale * 100) + '%'; run(client.saveView(viewport)); }, onError: fail,
    onSaving: count => { saving = count; renderStatus(); } });
  const viewState = notebookElement('p', '', 'notebook-view-state'); viewState.setAttribute('aria-live', 'polite'); viewState.hidden = true;
  const stopView = button('Stop view sharing / following', () => run(viewLink.release())); stopView.hidden = true;
  statusRow.append(viewState, stopView);
  viewLink = new NotebookViewLink({ request, surface,
    target: projectId => view && !view.offline && !session.authBlocked ? { projectId, resourceId, path: view.locator.path, locationRevision: view.locator.revision } : null,
    busy: () => Boolean(surface.gesture || textForm || saving || !view || view.offline || view.pending),
    changed: state => { if (state.mode === 'follow') stopFollowing(); if (followButton) followButton.disabled = state.mode === 'follow'; viewState.textContent = state.text; viewState.hidden = !state.text; stopView.hidden = state.mode === 'independent'; dialog.dataset.viewMode = state.mode; } });
  for (const node of [header, tools, actions, inspector]) {
    node.addEventListener('pointerdown', interact, { signal: cleanup.signal }); node.addEventListener('keydown', interact, { signal: cleanup.signal });
  }
  let presentation = false;
  const present = button('Presentation', () => run(setPresentation(!presentation)), 'notebook-presentation-control'); present.setAttribute('aria-pressed', 'false'); header.append(present);
  async function setPresentation(enabled) {
    presentation = enabled; dialog.classList.toggle('notebook-presentation', enabled); present.setAttribute('aria-pressed', String(enabled)); present.textContent = enabled ? 'Exit presentation' : 'Presentation';
    if (enabled && dialog.requestFullscreen) { try { await dialog.requestFullscreen(); } catch { /* The viewport-sized presentation remains available. */ } }
    else if (!enabled && document.fullscreenElement === dialog) await document.exitFullscreen();
    surface.schedule();
  }
  document.addEventListener('fullscreenchange', () => { if (presentation && !document.fullscreenElement) void setPresentation(false); }, { signal: cleanup.signal });
  const toolButtons = new Map();
  for (const [key, label] of [['ink', 'Pen'], ['eraser', 'Eraser'], ['select', 'Select / lasso'], ['pan', 'Pan'], ['rect', 'Rectangle'], ['ellipse', 'Ellipse'], ['line', 'Line'], ['arrow', 'Arrow'], ['connector', 'Connect'], ['text', 'Text']]) {
    const node = button(label, () => { if (!surface.setTool(key)) return; for (const [id, item] of toolButtons) item.setAttribute('aria-pressed', String(key === id)); }); node.setAttribute('aria-pressed', String(key === 'ink')); tools.append(node); toolButtons.set(key, node);
  }
  const colorLabel = notebookElement('label', 'Ink'), color = document.createElement('input'); color.type = 'color'; color.value = '#000000'; color.setAttribute('aria-label', 'Notebook ink color'); color.addEventListener('input', () => surface.brush.color = color.value); colorLabel.append(color);
  const widthLabel = notebookElement('label', 'Width'), width = document.createElement('input'); width.type = 'range'; width.min = '1'; width.max = '24'; width.value = '3'; width.setAttribute('aria-label', 'Notebook ink width'); width.addEventListener('input', () => surface.brush.width = Number(width.value)); widthLabel.append(width); tools.append(colorLabel, widthLabel);
  async function replayGesture(direction) { await surface.settle(); await client.replayGesture(direction); await sync(); }
  const undo = button('Undo gesture', () => run(replayGesture('undo'))), redo = button('Redo gesture', () => run(replayGesture('redo')));
  actions.append(undo, redo, button('Fit drawing', () => { onInteraction({ resourceId, path }); surface.fit(); }), button('Zoom in', () => surface.zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 1.2)), button('Zoom out', () => surface.zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, 1 / 1.2)));
  const objectsButton = button('Objects', () => { inspector.hidden = !inspector.hidden; objectsButton.setAttribute('aria-expanded', String(!inspector.hidden)); }); objectsButton.setAttribute('aria-expanded', String(!inspector.hidden)); actions.append(objectsButton);
  const imageInput = document.createElement('input'); imageInput.type = 'file'; imageInput.accept = 'image/png,image/jpeg,image/webp'; imageInput.hidden = true;
  imageInput.addEventListener('change', () => { const file = imageInput.files[0]; if (file) run(addImage(file)); imageInput.value = ''; }); dialog.append(imageInput); actions.append(button('Image', () => {
    if (globalThis.ContextRoomNativeOwner) run((async () => { const [file] = await ContextRoomNativeOwner.chooseImages(); if (file) await addImage(file); })());
    else imageInput.click();
  }));
  const exportFormat = document.createElement('select'); exportFormat.setAttribute('aria-label', 'Notebook export format'); for (const [value, label] of [['crnb', 'Editable notebook'], ['svg', 'SVG drawing'], ['png', 'PNG preview'], ['pdf', 'PDF drawing']]) { const option = document.createElement('option'); option.value = value; option.textContent = label; exportFormat.append(option); }
  actions.append(exportFormat, button('Export', () => run(exportDrawing(exportFormat.value))), button('Recover local work', () => run(exportRecovery())));
  if (!reviewKey) {
    followButton = button('Follow agent', () => { const on = followButton.getAttribute('aria-pressed') !== 'true'; followButton.setAttribute('aria-pressed', String(on)); followNote.textContent = on ? 'Following the agent.' : ''; });
    followButton.setAttribute('aria-pressed', 'false'); followButton.dataset.followAgent = ''; followButton.disabled = viewLink.mode === 'follow';
    followNote = notebookElement('p', '', 'notebook-follow-state'); followNote.setAttribute('aria-live', 'polite'); statusRow.append(followNote); actions.append(followButton);
  }
  if (!reviewKey && !globalThis.ContextRoomNativeOwner && capabilities.reviewAuthority !== 'unavailable') actions.append(button('Connect tablet', () => run(connectTablet())));
  const eink = button('E-ink contrast', () => { dialog.classList.toggle('notebook-eink'); eink.setAttribute('aria-pressed', String(dialog.classList.contains('notebook-eink'))); run(session.setMetadata({ eink: dialog.classList.contains('notebook-eink') })); }); eink.setAttribute('aria-pressed', 'false'); actions.append(eink);
  const fingerLabel = notebookElement('label', 'Finger draws'), finger = document.createElement('input'); finger.type = 'checkbox'; finger.addEventListener('change', () => surface.fingerInk = finger.checked); fingerLabel.prepend(finger); actions.append(fingerLabel);
  const submitScope = document.createElement('select'); submitScope.setAttribute('aria-label', 'Notebook proposal destination');
  for (const [value, label] of [['local', 'Local proposal'], ['shared', 'Shared proposal']]) { const option = document.createElement('option'); option.value = value; option.textContent = label; option.disabled = value === 'shared' && !capabilities.sharedSubmission; submitScope.append(option); }
  const destinationNote = notebookElement('p', '', 'notebook-notice'); destinationNote.hidden = true; notice.after(destinationNote);
  let sharedDestination = null;
  async function inspectSharedDestination() {
    sharedDestination = null; destinationNote.hidden = submitScope.value !== 'shared';
    if (destinationNote.hidden) return;
    destinationNote.textContent = 'Loading the connected Shared destination…';
    sharedDestination = await session.sharedTarget();
    destinationNote.textContent = 'Shared: ' + sharedDestination.repositoryName + ' › ' + sharedDestination.projectTitle + ' › ' + sharedDestination.documentPath + '. This publishes a proposal for human review.';
  }
  submitScope.addEventListener('change', () => run(inspectSharedDestination()));
  const submit = button(reviewKey ? 'Use this correction' : 'Submit for review', () => run(submitScene()), 'notebook-primary'); if (!reviewKey) header.append(submitScope); header.insertBefore(submit, closeButton);
  if (capabilities.reviewAuthority === 'unavailable') { submit.hidden = true; submitScope.hidden = true; }
  const retry = button('Reconnect', () => run(sync(true))); if (!reviewKey) statusRow.append(retry);
  if (onConversation && !reviewKey) {
    const converse = async (mode, copyToDraft = false) => {
      const voiceActivation = mode === 'voice' ? prepareVoiceAudio() : null;
      try {
      await surface.settle(); await sync(true);
      if (!view || view.offline || view.pending || view.conflicts.length || failedLocalWork.length) throw new Error('Confirm the current notebook changes on the Mac before starting this conversation.');
      const originalLocation = view.locator.revision, originalForm = textForm, originalText = textForm?.querySelector('textarea').value;
      const dictationTarget = copyToDraft ? { label: 'Copy into notebook text draft', apply: async text => {
        if (closed || view.locator.revision !== originalLocation || textForm !== originalForm || textForm && textForm.querySelector('textarea').value !== originalText)
          throw new Error('The original notebook text draft changed. Your transcript is retained in its original dictation.');
        if (textForm) { textForm.querySelector('textarea').value += (originalText?.trim() ? '\n' : '') + text; await textForm.persistDraft(); }
        else await editText({ x: (canvas.clientWidth / 2 - surface.view.x) / surface.view.scale, y: (canvas.clientHeight / 2 - surface.view.y) / surface.view.scale, text });
      } } : null;
      await onConversation({ kind: 'notebook', ...session.binding(surface.selection) }, {
        parent: dialog, mode, dictationTarget, voiceActivation, captureSource: original => {
          if (closed || original.resourceId !== resourceId || original.locationRevision !== view.locator.revision || original.path !== path) return undefined;
          if (document.body.classList.contains('context-room-native-conversation')) return null;
          return notebookViewportPreview(surface, { ...view, resourceId });
        },
      });
      } catch (error) { if (voiceActivation?.context.state !== 'closed') await voiceActivation?.context.close(); throw error; }
    };
    // Talking to the agent keeps Follow agent on; dictating text into the notebook is a human edit and stops it.
    const ask = button('Ask about selection', () => run(converse('text'))), dictateNotebook = button('Dictate about notebook', () => run(converse('dictate'))), voice = button('Voice', () => run(converse('voice')));
    ask.dataset.followAgent = dictateNotebook.dataset.followAgent = voice.dataset.followAgent = '';
    actions.append(ask, dictateNotebook, button('Dictate text', () => run(converse('dictate', true))), voice);
  }
  const objectTitle = notebookElement('h3', 'Objects'), filter = document.createElement('input'); filter.type = 'search'; filter.placeholder = 'Filter objects'; filter.setAttribute('aria-label', 'Filter notebook objects');
  const selectionText = notebookElement('p', 'Nothing selected'), selectionActions = notebookElement('div', '', 'notebook-selection-actions');
  selectionActions.append(button('Delete selected', () => surface.deleteSelection()), button('Lock selected', () => surface.patchSelection({ locked: true })), button('Unlock selected', () => surface.patchSelection({ locked: false })));
  const properties = notebookElement('details'), propertySummary = notebookElement('summary', 'Shape / text properties'); properties.append(propertySummary);
  const propertyInputs = {};
  for (const [key, label] of [['width', 'Width'], ['height', 'Height'], ['rotation', 'Rotation'], ['fontSize', 'Text size']]) { const row = notebookElement('label', label), input = document.createElement('input'); input.type = 'number'; input.step = '1'; input.setAttribute('aria-label', 'Selected object ' + label.toLowerCase()); propertyInputs[key] = input; row.append(input); properties.append(row); }
  properties.append(button('Apply properties', () => { const patch = Object.fromEntries(Object.entries(propertyInputs).filter(([, input]) => input.value !== '').map(([key, input]) => [key, Number(input.value)])); if (Object.keys(patch).length) surface.patchSelection(patch); }));
  const objectList = notebookElement('ul', '', 'notebook-objects'), objectCount = notebookElement('p'), more = button('Show more objects', () => { objectLimit += 100; renderObjects(); }); let objectLimit = 100;
  filter.addEventListener('input', () => { objectLimit = 100; renderObjects(); }); inspector.append(objectTitle, selectionText, selectionActions, properties, filter, objectCount, objectList, more);

  async function connectTablet() {
    const devices = await request('/api/devices');
    if (!devices.enabled) throw new Error('Tablet connection is disabled. Enable the device listener when starting Context Room on the Mac.');
    const sheet = notebookElement('dialog', '', 'notebook-pair-dialog'); sheet.setAttribute('aria-label', 'Connect tablet');
    const heading = notebookElement('h2', 'Connect a tablet to this notebook');
    const scope = notebookElement('p', path + ' · Drawing permission. File review stays on the Mac.');
    const label = notebookElement('label', 'Device name'), input = document.createElement('input'); input.value = 'Tablet'; input.maxLength = 100; label.append(input);
    const result = notebookElement('div'), message = notebookElement('p'); message.setAttribute('role', 'status');
    let ticket = null, dismissed = false;
    const navigationTimers = new Set();
    const create = button('Create pairing code', async () => {
      create.disabled = true; message.textContent = '';
      try {
        if (ticket) await request('/api/devices/cancel-pairing', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pairingId: ticket.pairingId }) });
        ticket = await request('/api/devices/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ paths: [path], label: input.value }) });
        if (dismissed) { await request('/api/devices/cancel-pairing', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pairingId: ticket.pairingId }) }); return; }
        const code = document.createElement('textarea'); code.readOnly = true; code.setAttribute('aria-label', 'One-use tablet pairing code'); code.value = JSON.stringify(ticket);
        result.replaceChildren(notebookElement('p', 'Paste this code in Context Room on the tablet within two minutes. It verifies this Mac and grants access to this notebook.'), code, ...pairingShareNodes(ticket, 'this tablet'),
          button('Copy pairing code', () => navigator.clipboard.writeText(code.value).then(() => { message.textContent = 'Pairing code copied.'; }).catch(() => { code.select(); message.textContent = 'Select and copy the code.'; })));
      } catch (error) { message.textContent = error.message; }
      finally { create.disabled = false; }
    });
    const paired = notebookElement('div');
    for (const device of devices.devices.filter(item => !item.revokedAt && item.grants.some(grant => grant.mode === 'owner' || grant.paths.includes(path)))) {
      const row = notebookElement('div'), label = notebookElement('p', device.label), detail = notebookElement('p', 'Checking tablet…');
      detail.setAttribute('role', 'status'); detail.setAttribute('aria-label', device.label + ' display status');
      let revoked = false, sending = false, inspecting = false, navigationTimer = null;
      const terminal = new Set(['applied', 'cancelled', 'superseded', 'expired', 'unavailable']);
      const display = state => {
        const command = state.command?.target.resourceId === resourceId ? state.command : null;
        if (command && !terminal.has(command.status)) navigationRequests.set(device.id, command.operationId);
        else if (command) navigationRequests.delete(device.id);
        const messages = { requested: 'Opening requested · waiting for the tablet.', deferred: 'Tablet is drawing or editing · opening deferred.',
          applied: 'Displayed on ' + device.label + '.', cancelled: 'Opening cancelled on the tablet.', superseded: 'Replaced by a newer opening request.',
          expired: 'Opening expired. Request it again when the tablet is ready.', unavailable: 'The requested notebook is no longer available.' };
        detail.textContent = command ? messages[command.status] || 'Waiting for the tablet.' : state.online ? 'Tablet connected.' : 'Open Context Room on the tablet to receive this notebook.';
        open.disabled = sending || Boolean(command && !terminal.has(command.status));
      };
      async function inspect() {
        if (dismissed || closed || revoked || inspecting) return;
        inspecting = true;
        if (navigationTimer) { clearTimeout(navigationTimer); navigationTimers.delete(navigationTimer); navigationTimer = null; }
        try {
          const operationId = navigationRequests.get(device.id);
          const state = await request('/api/devices/navigation?deviceId=' + encodeURIComponent(device.id) + (operationId ? '&operationId=' + encodeURIComponent(operationId) : ''));
          if (dismissed || closed || revoked) return;
          display(state);
          if (state.command && terminal.has(state.command.status) && state.command.target.resourceId === resourceId) return;
        } catch (error) { detail.textContent = error.message + ' The display is not confirmed.'; open.disabled = sending; }
        finally { inspecting = false; }
        if (!dismissed && !closed && !revoked) {
          navigationTimer = setTimeout(() => { navigationTimers.delete(navigationTimer); navigationTimer = null; void inspect(); }, 1200); navigationTimers.add(navigationTimer);
        }
      }
      const open = button('Open on ' + device.label, async () => {
        if (sending) return;
        sending = true; open.disabled = true;
        const operationId = navigationRequests.get(device.id) || crypto.randomUUID(); navigationRequests.set(device.id, operationId);
        try {
          const command = await request('/api/devices/open', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ deviceId: device.id, operationId, resourceId }) });
          if (!dismissed && !revoked) display({ command, online: true });
        } catch (error) { detail.textContent = error.message + ' The display is not confirmed.'; open.disabled = false; }
        finally { sending = false; }
        void inspect();
      }); open.disabled = true;
      const revoke = button('Disconnect ' + device.label, async () => {
        revoke.disabled = true;
        try { await request('/api/devices/revoke', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ deviceId: device.id }) }); revoked = true; navigationRequests.delete(device.id); row.textContent = device.label + ' disconnected.'; }
        catch (error) { message.textContent = error.message; revoke.disabled = false; }
      });
      const share = button('Share my view with ' + device.label, () => run(viewLink.select(device, devices.projectId, 'share').then(() => sheet.close())));
      const follow = button('Follow ' + device.label, () => run(viewLink.select(device, devices.projectId, 'follow').then(() => sheet.close())));
      row.append(label, open, share, follow, revoke, detail); paired.append(row); void inspect();
    }
    sheet.append(heading, scope, label, create, result, message, paired, button('Close connection', () => sheet.close()));
    sheet.addEventListener('close', () => {
      dismissed = true;
      for (const timer of navigationTimers) clearTimeout(timer);
      if (ticket) void request('/api/devices/cancel-pairing', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pairingId: ticket.pairingId }) }).catch(() => {});
      sheet.remove();
    }, { once: true });
    dialog.append(sheet); sheet.showModal();
  }

  function scheduleObjects() { clearTimeout(objectsTimer); objectsTimer = setTimeout(renderObjects, 100); }
  function renderObjects() {
    if (!view || closed) return; const query = filter.value.toLocaleLowerCase();
    const all = view.document.objects.filter(object => [object.id, object.type, object.text, object.createdBy.kind, object.updatedBy.kind].join(' ').toLocaleLowerCase().includes(query));
    const existing = new Map([...objectList.children].map(row => [row.firstElementChild.dataset.objectId, row]));
    for (const [index, object] of all.slice(0, objectLimit).entries()) {
      const label = (object.text?.slice(0, 60) || object.type) + ' · ' + object.createdBy.kind + (object.updatedBy.kind !== object.createdBy.kind ? ' → ' + object.updatedBy.kind : '') + (object.locked ? ' · locked' : '') + ' · r' + object.revision;
      let row = existing.get(object.id); existing.delete(object.id);
      if (!row) {
        row = notebookElement('li'); const id = object.id;
        const node = button('', () => {
          const current = view.document.objects.find(object => object.id === id); if (!current) return;
          surface.select([id]); if (current.type === 'text') run(editText({ x: current.x || 0, y: current.y || 0, object: current }));
        }); node.dataset.objectId = id; row.append(node);
      }
      // Polling must retain the user's focused control, including when another
      // surface adds an object or changes its current revision.
      const node = row.firstElementChild; if (node.textContent !== label) node.textContent = label;
      node.setAttribute('aria-current', String(surface.selection.has(object.id)));
      if (objectList.children[index] !== row) objectList.insertBefore(row, objectList.children[index] || null);
    }
    for (const row of existing.values()) row.remove();
    objectCount.textContent = `Showing ${Math.min(objectLimit, all.length)} of ${all.length} objects`; more.hidden = objectLimit >= all.length;
    selectionText.textContent = surface.selection.size ? `${surface.selection.size} selected. Arrow keys move; Delete removes only these objects.` : 'Nothing selected. Use Select / lasso or the object list.';
    for (const node of selectionActions.querySelectorAll('button')) node.disabled = !surface.selection.size;
  }
  function renderStatus() {
    if (!view || closed) return;
    const origin = reviewKey ? 'Review correction saved on this device' : session.authBlocked ? 'Access unavailable; local work remains recoverable' : view.status === 'conflict' ? 'Conflict — local operations retained' : view.pending ? `Saved locally · ${view.pending} operation(s) awaiting the Mac` : view.offline ? 'Cached locally · Mac unavailable' : 'Confirmed by the Mac';
    retry.textContent = session.authBlocked || view.status === 'conflict' || view.pending || view.offline ? 'Reconnect' : 'Sync now';
    status.textContent = saving ? 'Saving this gesture to the device…' : origin + ` · scene r${view.revision} · ${view.document.objects.length} objects`;
    submit.disabled = Boolean(saving || failedLocalWork.length || view.conflicts?.length || !reviewKey && (view.pending || view.offline || session.authBlocked));
    dialog.dataset.saveState = saving ? 'saving' : view.status; dialog.dataset.resourceId = resourceId; dialog.dataset.sceneRevision = String(view.revision);
  }
  async function render(next) {
    if (!next || closed) return; view = next; surface.setDocument(next.document); name.textContent = next.document.title;
    if (followButton?.getAttribute('aria-pressed') === 'true') {
      const changed = notebookAgentChanges(followPrevious, next.document), width = canvas.clientWidth, height = canvas.clientHeight;
      const target = changed && width >= 1 && height >= 1 && notebookFollowViewport({ ...surface.view, width, height }, changed);
      if (target) surface.frameViewport([-target.x / target.scale, -target.y / target.scale, width / target.scale, height / target.scale]);
    }
    followPrevious = next.document;
    renderStatus(); scheduleObjects(); const state = await client.state();
    undo.disabled = !state.metadata.gestureHistory?.undo.length || Boolean(surface.gesture); redo.disabled = !state.metadata.gestureHistory?.redo.length || Boolean(surface.gesture);
    const key = (next.conflicts || []).map(op => op.operationId + ':' + op.error?.code).join('|');
    if (key !== lastConflictKey) {
      lastConflictKey = key; conflicts.replaceChildren();
      for (const op of next.conflicts || []) { const row = notebookElement('article'); row.append(notebookElement('span', 'Retained operation ' + op.operationId + ': ' + (op.error?.message || 'A newer change prevents this edit.')), button('Keep in recovery only', () => run(client.resolveConflict(op.operationId, { discard: true }).then(() => sync())))); conflicts.append(row); }
    }
  }
  async function editText({ x, y, object, text = object?.text || '' }) {
    if (textForm) { textForm.querySelector('textarea').focus(); return; }
    const form = textForm = notebookElement('form', '', 'notebook-text-form'), label = notebookElement('label', object ? 'Edit selected text' : 'Text draft'), input = document.createElement('textarea'); input.value = text; input.setAttribute('aria-label', 'Notebook text draft'); label.append(input); form.append(label);
    const target = { x, y, object: object ? structuredClone(object) : null };
    const persist = () => session.saveTextDraft({ ...target, text: input.value });
    form.persistDraft = persist;
    input.addEventListener('input', () => run(persist()));
    const cancel = button('Cancel text', () => run(session.saveTextDraft(null).then(() => { form.remove(); textForm = null; canvas.focus(); })));
    const add = button(object ? 'Update text' : 'Add text', null, 'notebook-primary'); add.type = 'submit'; form.append(add, cancel); stage.append(form); input.focus(); await persist();
    form.addEventListener('submit', event => { event.preventDefault(); run((async () => {
      if (!input.value.trim()) return;
      add.disabled = true; cancel.disabled = true; input.readOnly = true;
      try { const id = await session.putText({ object, x, y, text: input.value, color: surface.brush.color });
      form.remove(); textForm = null; surface.select([id]); canvas.focus();
      } finally { add.disabled = false; cancel.disabled = false; input.readOnly = false; }
    })()); });
  }
  async function addImage(file, { background = false } = {}) {
    // A background fills the view; a picked image is a movable 800 x 600 object.
    const id = await session.addImage(file, background ? null : { x: (40 - surface.view.x) / surface.view.scale, y: (40 - surface.view.y) / surface.view.scale });
    if (background) surface.fit(); else surface.select([id]);
  }
  async function exportRecovery() { await session.exportRecovery(surface); status.textContent = 'Recovery export requested. Keep the file before closing unsaved work.'; }
  async function exportDrawing(format) { await surface.settle(); await session.exportDrawing(format); }
  async function submitScene() {
    await surface.settle(); if (textForm) throw new Error('Add or cancel the text draft before preparing the reviewed scene.');
    if (reviewKey) { await onCorrection?.(await session.correction()); await close(); return; }
    await session.submit({ destination: submitScope.value, target: sharedDestination, accepted: async receipt => { status.textContent = 'Frozen revision submitted to the existing review queue. No file has been accepted.'; await onSubmitted(receipt); } });
  }
  async function close() {
    if (closed || closing) return; closing = true; let proceed = false;
    try {
      await surface.settle().catch(fail);
      if ((failedLocalWork.length || surface.failedStroke) && !confirm('Some samples could not be saved. Export recovery before closing. Close without those unsaved samples?')) return;
      await viewLink.close(); if (presentation) await setPresentation(false);
      proceed = true;
    } finally { if (!proceed) closing = false; }
    closed = true; const settled = session.stop(); clearTimeout(objectsTimer); cleanup.abort(); surface.dispose(); dialog.close(); dialog.remove(); document.dispatchEvent(new CustomEvent('context-room-notebook-closed', { detail: { dialog } })); await onClosed();
    await settled();
  }
  dialog.addEventListener('cancel', event => { event.preventDefault(); run(presentation ? setPresentation(false) : close()); });
  dialog.addEventListener('keydown', event => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !['INPUT', 'TEXTAREA'].includes(event.target.tagName)) { event.preventDefault(); run(replayGesture(event.shiftKey ? 'redo' : 'undo')); } });
  window.addEventListener('beforeunload', event => { if (saving || failedLocalWork.length) { event.preventDefault(); event.returnValue = ''; } }, { signal: cleanup.signal });
  window.addEventListener('online', () => void sync(), { signal: cleanup.signal });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void sync(); else run(viewLink.release()); }, { signal: cleanup.signal });
  try {
    await session.begin(async saved => {
      if (saved.metadata.view) surface.view = saved.metadata.view;
      if (saved.metadata.eink) { dialog.classList.add('notebook-eink'); eink.setAttribute('aria-pressed', 'true'); }
      if (saved.metadata.textDraft) await editText(saved.metadata.textDraft);
      renderObjects(); surface.schedule(); canvas.focus();
      if (initialImage) await addImage(initialImage, { background: initialImageBackground });
    });
    const editor = { dialog, client, surface, scope, scopeKey, browserDeviceId, path, resourceId, close, releaseView: () => viewLink.release(), busy: () => Boolean(surface.gesture || textForm || saving), binding: () => ({ ...session.binding(surface.selection), working: true }) };
    document.dispatchEvent(new CustomEvent('context-room-notebook-opened', { detail: editor }));
    return editor;
  } catch (error) { fail(error); return { dialog, client, surface, close, error, busy: () => true }; }
}

/** A folder-scoped create/open chooser, not a separate notes library or project catalogue. */
export async function chooseNotebook({ api, directory = '', scopeKey, onMove, ...options }) {
  notebookStyles(); const dialog = notebookElement('dialog', '', 'notebook-chooser'); dialog.setAttribute('aria-label', 'Notebook in this folder');
  const heading = notebookElement('h2', 'Notebook in this folder'), explanation = notebookElement('p', 'Use an ordinary .crnb file. Working ink stays separate from accepted documentation.');
  const form = document.createElement('form'), label = notebookElement('label', 'Notebook path'), input = document.createElement('input'); input.value = (directory ? directory.replace(/\/$/, '') + '/' : '') + 'Sketch.crnb'; input.required = true; input.setAttribute('aria-label', 'Notebook path'); label.append(input);
  const open = button('Create or open notebook'); open.type = 'submit'; const cancel = button('Cancel', () => dialog.close()); form.append(label, open, cancel);
  const status = notebookElement('p'); status.setAttribute('role', 'status'); const drafts = notebookElement('ul'); drafts.setAttribute('aria-label', 'Working notebooks in this folder');
  dialog.append(heading, explanation, form, drafts, status); document.body.append(dialog); showNotebookDialog(dialog, input, cancel);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  form.addEventListener('submit', event => { event.preventDefault(); open.disabled = true; openNotebookEditor({ api, path: input.value.trim(), scopeKey, ...options }).then(() => dialog.close()).catch(error => { status.textContent = error.message; open.disabled = false; }); });
  try {
    const data = await api('/api/notebooks');
    for (const item of data.notebooks.filter(item => item.path.split('/').slice(0, -1).join('/') === directory.replace(/\/$/, ''))) { const row = notebookElement('li'); row.append(button(item.path + ' · working scene', () => { input.value = item.path; form.requestSubmit(); }));
      if (onMove) row.append(button('Move to Notebooks', () => onMove(item).then(moved => { if (moved) dialog.close(); }).catch(error => { status.textContent = error.message; })));
      drafts.append(row); }
  } catch { status.textContent = 'The Mac is unavailable. Previously loaded notebook caches can still be opened by their exact path.'; }
}

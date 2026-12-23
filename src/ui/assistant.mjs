import { activeStatuses, createConversation, linkConversation, prepareVoiceAudio } from './assistant-engine.mjs';
import { createSketchSheet } from './assistant-observation.mjs';
import { createLinkedRecordings } from './assistant-recordings.mjs';
import { createRetainedHistory } from './assistant-legacy.mjs';
import { createMacTasks } from './assistant-mac.mjs';
export { documentDraftPreview, passageSnapshot } from './assistant-observation.mjs';
export { initializeConversationInput, prepareVoiceAudio } from './assistant-engine.mjs';

const element = (tag, text = '', className = '') => { const node = document.createElement(tag); node.textContent = text; node.className = className; return node; };
const button = (text, action) => { const node = element('button', text); node.type = 'button'; node.addEventListener('click', action); return node; };
const historyLabel = value => new Date(value.createdAt).toLocaleString() + ' · ' + (value.messageCount ?? value.messages?.length ?? 0) + ' messages'
  + (value.legacy ? ' · ' + value.legacy.messageCount + ' retained' : '');
let active = null;
let opening = Promise.resolve();

// The notebook is closing: an idle conversation (no running turn, no draft, no audio) closes with it so it never floats over the Hub home; a busy one stays docked.
export function dockConversation(parent = document.body) {
  if (!active) return;
  if (active.idle()) { active.dispose().catch(() => {}); return; }
  parent.append(active.panel);
}
/** A captured API, never a callback that reads the browser's later project selection. */
export function openConversation(options) {
  // Unlock browser output in the direct Voice gesture, before loading history.
  const activation = options.voiceActivation || (options.mode === 'voice' ? prepareVoiceAudio() : null);
  const primedAudioContext = activation?.context || null, primed = activation?.resumed;
  const result = opening.then(async () => { await primed; return buildConversation({ ...options, primedAudioContext }); });
  opening = result.catch(async () => { if (primedAudioContext?.state !== 'closed') await primedAudioContext?.close(); });
  return result;
}
async function buildConversation({ api, scopeKey, source, parent = document.body, mode = 'text', fresh = false, onState = () => {}, dictationTarget = null, captureSource = null, primedAudioContext = null }) {
  if (!fresh && active && active.scopeKey === scopeKey && active.conversation.source.kind === source.kind && active.conversation.source.path === source.path
    && (!source.resourceId || active.conversation.source.resourceId === source.resourceId && active.conversation.source.locationRevision === source.locationRevision)
    && JSON.stringify(active.conversation.source.selection || []) === JSON.stringify(source.selection || [])) {
    parent.append(active.panel); active.onState = onState; active.captureSource = captureSource; active.notifyState(); active.panel.hidden = false; active.panel.classList.remove('assistant-minimized'); active.present(mode, dictationTarget, primedAudioContext); return active;
  }
  if (!document.getElementById('context-room-assistant-style')) { const link = element('link'); link.id = 'context-room-assistant-style'; link.rel = 'stylesheet'; link.href = '/assets/ui/assistant.css'; document.head.append(link); }
  const { conversation, historyQuery } = await linkConversation({ api, source, fresh });
  if (active) await active.dispose();
  const panel = element('aside', '', 'assistant-panel'); panel.setAttribute('aria-label', 'Original document conversation');
  const heading = element('header'), title = element('h2', 'Conversation'), minimize = button('Minimize conversation', () => panel.classList.contains('assistant-direct') ? run(self.dispose().then(() => self.notifyState({ dismiss: true }))) : panel.classList.toggle('assistant-minimized'));
  minimize.dataset.assistantClose = '';
  const expand = button('Open conversation', () => self.present('text', self.dictationTarget)); expand.hidden = true;
  heading.append(title, expand, minimize); const original = element('p', conversation.source.path, 'assistant-origin');
  const boundary = element('p', 'Linked to this original source. Proposed changes require human review.', 'assistant-boundary');
  const history = element('select'); history.setAttribute('aria-label', 'Saved conversations for this original source');
  const historyRow = element('div', '', 'assistant-controls assistant-history'), newConversation = button('New conversation', () => run(openConversation({ api, scopeKey, source, parent, mode: 'text', fresh: true, onState: self.onState, captureSource: self.captureSource })));
  const olderHistory = button('Load older conversations', () => run(engine.refreshHistory({ append: true }))), reloadHistory = button('Refresh history', () => run(engine.refreshHistory()));
  olderHistory.hidden = true; historyRow.append(history, newConversation, olderHistory, reloadHistory);
  const audioStatus = element('p', 'Microphone off · audio stopped.', 'assistant-audio-state'); audioStatus.setAttribute('role', 'status');
  const observationRow = element('div', '', 'assistant-observation');
  const observationStatus = element('p', 'Live preview off.'); observationStatus.setAttribute('role', 'status');
  const observationButton = button('Share live source', () => run(engine.preview.stream ? engine.preview.stop() : engine.preview.start(Boolean(engine.preview.remote?.active))));
  observationButton.title = 'Share only this source, including unfinished work. Codex receives its current preview when it reads the source.';
  const sheet = createSketchSheet({ onChange: () => renderSheet() });
  const sheetButton = button('Sketch sheet', () => { sheet.toggle(); if (sheet.open) panel.scrollTop = Math.max(0, sheet.section.offsetTop - heading.offsetHeight - 8); }); sheetButton.hidden = conversation.source.kind === 'notebook';
  sheetButton.title = 'Draw for this conversation. Codex sees the sheet only with the live preview. It is never saved and never edits the document.';
  observationRow.append(observationButton, sheetButton, observationStatus); heading.append(observationRow);
  const messages = element('div', '', 'assistant-messages'); messages.tabIndex = 0; messages.setAttribute('role', 'log'); messages.setAttribute('aria-label', 'Conversation messages');
  const form = element('form', '', 'assistant-composer'), input = element('textarea'); input.rows = 3; input.maxLength = 32000; input.setAttribute('aria-label', 'Message to the original document agent');
  const status = element('p', '', 'assistant-status'); status.setAttribute('role', 'status');
  const errorBox = element('p', '', 'assistant-error'); errorBox.setAttribute('role', 'alert');
  const infoBox = element('p', '', 'assistant-info'); infoBox.setAttribute('role', 'status');
  const controls = element('div', '', 'assistant-controls'), send = button('Send', () => {}); send.type = 'submit';
  const stop = button('Stop agent', () => run(engine.stopTurn())), dictate = button('Dictate', () => run(engine.toggleDictation())), speak = button('Read answer', () => run(engine.readAnswer()));
  stop.dataset.agentStop = ''; heading.insertBefore(stop, minimize);
  const audioStop = button('Stop audio', () => run(engine.voice ? engine.endVoice() : engine.releaseAudio()));
  const voiceButton = button('Voice', () => run(engine.voice ? engine.endVoice() : engine.startVoice()));
  const interruptVoiceButton = button('Interrupt and speak', () => run(engine.interruptVoice())); interruptVoiceButton.hidden = true;
  voiceButton.dataset.voiceControl = ''; interruptVoiceButton.dataset.voiceControl = '';
  const recoverAudio = button('Recover dictation', () => run(engine.recoverNativeRecording())); recoverAudio.hidden = true;
  const discardAudio = button('Discard dictation', () => run(engine.discardDictation())); discardAudio.hidden = true;
  const useDictation = button('Copy into draft', () => run((async () => {
    if (!self.dictationTarget || engine.audioBusy || engine.recording || engine.voice || !input.value.trim()) return;
    await engine.saveDraft(); await self.dictationTarget.apply(input.value);
    engine.inform('Copied into the original draft. This transcript is kept here until you clear it.');
  })())); useDictation.hidden = true;
  for (const control of [dictate, audioStop, recoverAudio, discardAudio, useDictation]) control.dataset.dictationControl = '';
  const recover = button('Inspect original task', () => run(engine.recover())); recover.hidden = true;
  controls.append(send, dictate, voiceButton, interruptVoiceButton, speak, audioStop, recoverAudio, discardAudio, useDictation, recover); form.append(input, controls);
  const modelRow = element('details', '', 'assistant-model'), modelTitle = element('summary', 'Codex model'), models = element('select'), efforts = element('select'), fastLabel = element('label', '', 'assistant-fast'), fast = element('input'), fastNote = element('span', '', 'assistant-fast-note');
  models.setAttribute('aria-label', 'Conversation Codex model'); efforts.setAttribute('aria-label', 'Conversation reasoning effort');
  const connect = button('Load available models', () => run(engine.connect()));
  fast.type = 'checkbox'; fast.setAttribute('aria-label', 'Conversation Fast mode'); fastLabel.append(fast, document.createTextNode(' Fast')); fastNote.setAttribute('role', 'note');
  modelRow.append(modelTitle, models, efforts, fastLabel, fastNote, connect);
  const retainedHistory = createRetainedHistory({ api }), linkedRecordings = createLinkedRecordings({ api }), macTasks = createMacTasks({ api });
  historyRow.append(macTasks.toggle); heading.insertBefore(macTasks.showCurrent, minimize);
  panel.append(heading, original, audioStatus, boundary, ...(conversation.source.kind === 'notebook' ? [] : [sheet.section]), historyRow, macTasks.section, retainedHistory.section, linkedRecordings.section, messages, modelRow, form, status, infoBox, errorBox); parent.append(panel);
  // The keyboard can resize an already focused conversation, after the browser
  // has scrolled for the tap. The field’s scroll margins reserve the controls.
  const composerSize = new ResizeObserver(() => {
    if (document.activeElement === input && matchMedia('(pointer: coarse)').matches) {
      input.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }
  });
  composerSize.observe(panel);
  let rendered = '', self = null;
  const engine = createConversation({ api, scopeKey, conversation, historyQuery, field: input, captureSource, view: { render, focus: () => input.focus(), sketch: () => sheet.sketch(), visible: () => panel.isConnected && !panel.hidden,
    tell(kind, text) { infoBox.textContent = kind === 'info' ? text : ''; errorBox.textContent = kind === 'error' ? text : ''; },
    audio(text) { audioStatus.textContent = text; }, dictation(label) { dictate.textContent = label; }, recoverable(yes) { recoverAudio.hidden = !yes; },
    takeover() {
      if (panel.querySelector('[data-audio-takeover]')) return;
      const take = button('Take over audio', () => run(engine.takeOver(() => take.remove()))); take.dataset.audioTakeover = ''; controls.append(take);
    }, models: showModels, history: showHistory, preview: showPreview } });
  const { run, fail, preview } = engine;
  input.addEventListener('input', () => engine.typed());
  self = { panel, scopeKey, conversation, onState, dictationTarget, get captureSource() { return engine.captureSource; }, set captureSource(value) { engine.captureSource = value; }, focus: () => input.focus(),
    idle: engine.idle, present(mode, target = null, primedContext = null) {
    const { voice, recording, retainedRecording, audioBusy, sendRequest, current, initializing } = engine;
    if (mode === 'dictate' && voice) { run(engine.endVoice().then(() => self.present(mode, target, primedContext))); return; }
    if (mode === 'voice' && !voice && (recording || retainedRecording || audioBusy || input.value.trim() || sendRequest || activeStatuses.has(current.operation?.status))) {
      if (primedContext && primedContext.state !== 'closed') run(primedContext.close());
      throw new Error('Finish or clear the original dictation or draft before starting Voice. It has been retained.');
    }
    self.dictationTarget = target;
    if (mode === 'dictate') run(preview.stop());
    observationRow.hidden = !self.captureSource || mode === 'dictate' || mode === 'voice' && !preview.stream;
    const direct = mode === 'dictate' || mode === 'voice';
    linkedRecordings.section.hidden = direct;
    if (direct && sheet.open) sheet.toggle(false);
    panel.classList.toggle('assistant-direct', direct); panel.classList.toggle('assistant-direct-dictation', mode === 'dictate');
    panel.classList.remove('assistant-minimized'); panel.dataset.mode = mode;
    title.textContent = mode === 'dictate' ? 'Dictation' : mode === 'voice' ? 'Voice' : 'Conversation';
    panel.setAttribute('aria-label', mode === 'dictate' ? 'Original source dictation' : 'Original document conversation');
    expand.hidden = !direct; minimize.textContent = direct ? 'Close' : 'Minimize conversation';
    minimize.setAttribute('aria-label', direct ? mode === 'dictate' ? 'Close dictation' : 'Close voice' : 'Minimize conversation');
    useDictation.textContent = target?.label || 'Copy into draft'; render();
    if (mode === 'dictate' && !initializing && !recording && !audioBusy && !retainedRecording) run(engine.toggleDictation());
    if (mode === 'voice' && !voice) run(engine.startVoice(primedContext).finally(() => { if (primedContext && primedContext.state !== 'closed') return primedContext.close(); }));
    else if (primedContext && primedContext.state !== 'closed') run(primedContext.close());
    // On a touch screen, focus opens the keyboard and hides the history controls: the person taps the field.
    if (mode !== 'voice' && !(mode === 'text' && matchMedia('(pointer: coarse)').matches)) input.focus();
  }, notifyState(extra = {}) {
    run(self.onState({ ...engine.state(), ...extra }));
  }, async dispose() {
    if (!await engine.dispose()) return;
    composerSize.disconnect(); linkedRecordings.dispose(); self.notifyState(); panel.remove(); if (active === self) active = null;
  } }; active = self;
  function showPreview(value) {
    if (!self) return;
    observationRow.hidden = !self.captureSource || panel.dataset.mode === 'dictate' || panel.dataset.mode === 'voice' && !value.active;
    observationButton.textContent = value.active ? 'Stop sharing source' : value.elsewhere ? 'Take over source sharing' : 'Share live source';
    observationButton.disabled = value.busy && !value.active;
    observationButton.setAttribute('aria-pressed', String(value.active));
    panel.dataset.observation = value.active ? value.paused ? 'paused' : 'live' : value.elsewhere ? 'elsewhere' : 'off';
    observationStatus.textContent = value.active ? value.paused ? 'Sharing paused · return to the original source.'
      : value.lastObservedAt ? 'Sharing this source · last read by Codex at ' + new Date(value.lastObservedAt).toLocaleTimeString() + '.'
        : 'Sharing this source · waiting for Codex to read it.' : value.elsewhere ? 'Another surface is sharing this source.' : 'Live preview off.';
    if (value.active && sheet.sketch()) observationStatus.textContent += ' Sketch sheet included.';
    renderSheet(value.active);
  }
  preview.emit(); run(preview.refresh());
  function renderSheet(live = Boolean(engine.preview.stream)) {
    sheetButton.setAttribute('aria-pressed', String(sheet.open)); panel.dataset.sheet = sheet.open ? sheet.inked ? 'inked' : 'open' : 'closed';
    sheet.status.textContent = !sheet.inked ? 'Draw here. The sheet is read-only context: never saved, never a file.'
      : live ? 'Codex sees this sheet with the live preview. Ask it to turn the drawing into the document.' : 'Choose Share live source to show this sheet to Codex.';
  }
  function render() {
    const { current, initializing, recording, retainedRecording, voice, voiceClosing, sending, changingConversation, audioBusy, audioReading, historyLoading, choice } = engine;
    self.conversation = current; const busy = activeStatuses.has(current.operation?.status), uncertain = current.operation?.status === 'uncertain';
    retainedHistory.set(current); linkedRecordings.set(current); macTasks.set(current);
    panel.dataset.ready = String(!initializing); panel.setAttribute('aria-busy', String(initializing));
    panel.dataset.capturing = String(Boolean(recording));
    panel.classList.toggle('assistant-voice-enabled', Boolean(voice));
    send.disabled = initializing || sending || changingConversation || busy || uncertain || Boolean(voice); stop.disabled = !busy; stop.hidden = !busy; models.disabled = initializing || busy || uncertain || Boolean(voice); efforts.disabled = models.disabled; fast.disabled = models.disabled || !choice.offered;
    history.disabled = initializing || busy || uncertain || Boolean(recording) || audioBusy || audioReading || changingConversation || sending || Boolean(voice) || voiceClosing || historyLoading;
    newConversation.disabled = history.disabled;
    olderHistory.disabled = reloadHistory.disabled = history.disabled;
    dictate.disabled = initializing || audioBusy || Boolean(voice); input.readOnly = initializing || Boolean(voice);
    discardAudio.hidden = !retainedRecording; discardAudio.disabled = initializing || audioBusy || Boolean(voice);
    useDictation.hidden = !self.dictationTarget; useDictation.disabled = initializing || audioBusy || Boolean(recording) || Boolean(voice) || !input.value.trim();
    voiceButton.textContent = voice ? 'End voice' : 'Voice'; voiceButton.setAttribute('aria-pressed', String(Boolean(voice)));
    voiceButton.disabled = initializing || voiceClosing || changingConversation || !voice && (Boolean(recording) || audioBusy || audioReading || busy || uncertain);
    interruptVoiceButton.hidden = !voice; interruptVoiceButton.disabled = !audioReading && !busy;
    panel.dataset.voiceState = voice?.phase || (voiceClosing ? 'stopping' : 'off');
    recover.hidden = !uncertain; recover.disabled = current.recovery === 'inspecting';
    status.textContent = current.operation?.error || ({ queued: 'Message saved · connecting to Codex…', starting: 'Opening the original Codex task…', running: 'The agent is working in the original source.', stopping: 'Stopping the original turn…', completed: 'Response complete.', stopped: 'Agent stopped. Reached drawing remains saved.', failed: 'The turn failed.', uncertain: 'Check the original task before sending again.' }[current.operation?.status] || 'Ready. Nothing has been sent to the agent.');
    if (current.progress && !current.progress.completed) status.textContent = 'The agent is drawing · reached ink is saved.';
    if (current.recovery === 'inspecting') status.textContent = 'Inspecting the exact original Codex turn. Nothing is being resent.';
    if (current.source.kind === 'notebook') document.dispatchEvent(new CustomEvent('context-room-assistant-progress', { detail: { scopeKey, resourceId: current.source.resourceId, progress: current.progress } }));
    panel.dataset.operationStatus = current.operation?.status || 'idle';
    const selectedHistory = [...history.options].find(option => option.value === current.id);
    if (selectedHistory) selectedHistory.textContent = historyLabel(current);
    const value = JSON.stringify(current.messages);
    if (value !== rendered) {
      const nearEnd = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 60;
      messages.replaceChildren(...current.messages.map(message => { const article = element('article'); article.append(element('strong', message.role === 'user' ? 'You' : 'Codex'), element('p', message.text)); return article; }));
      if (nearEnd) messages.scrollTop = messages.scrollHeight; rendered = value;
    }
    speak.disabled = Boolean(recording) || audioBusy || audioReading || Boolean(voice) || !current.messages.some(message => message.role === 'assistant' && message.text);
    self.notifyState();
  }
  function showModels() {
    const { choice, catalog } = engine, option = (value, text) => { const node = element('option', text); node.value = value; return node; };
    models.replaceChildren(...catalog.map(model => option(model.id, model.name || model.id))); models.value = choice.model;
    efforts.replaceChildren(...choice.efforts.map(value => option(value, value))); efforts.value = choice.effort;
    fast.checked = choice.fast; fast.disabled = models.disabled || !choice.offered; fastNote.textContent = choice.note;
  }
  models.addEventListener('change', () => run(engine.choose({ model: models.value }))); efforts.addEventListener('change', () => run(engine.choose({ effort: efforts.value }))); fast.addEventListener('change', () => run(engine.choose({ fast: fast.checked })));
  function showHistory() {
    history.replaceChildren(...engine.historyItems.map(item => { const option = element('option', historyLabel(item)); option.value = item.id; return option; }));
    history.value = engine.current.id; olderHistory.hidden = !engine.historyMore;
  }
  history.addEventListener('change', () => run(engine.change(history.value).then(changed => { if (changed === false) history.value = engine.current.id; })));
  form.addEventListener('submit', event => { event.preventDefault(); if (!engine.voice) run(engine.submitMessage()); });
  await engine.start();
  self.present(mode, dictationTarget, primedAudioContext); return self;
}

/** The conversation of one original source: its messages, its draft, its sends, its audio and its live preview.
 * Nothing is drawn here. A panel gives its text field and a `view` (see createConversation) and reads the state back. */
import { readDraft, writeDraft, holdsDraft, browserRecordings, pendingAudioReleases, saveAudioRelease, conversationScopeAliases } from './assistant-drafts.mjs';
import { captureMicrophone, recoverBrowserRecording, acknowledgeRecording } from './assistant-audio.mjs';
import { LiveSourcePreview } from './assistant-observation.mjs';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export const activeStatuses = new Set(['queued', 'starting', 'running', 'stopping']);
const REQUEST_TIMEOUT_MS = 45000, READ_TIMEOUT_MS = 15000;
const SEND_TIMEOUT_MESSAGE = 'The Mac did not answer in time. Press Send again: the same message is replayed, not duplicated.';
const STOP_TIMEOUT_MESSAGE = 'Your message was sent, but the Mac did not confirm the stop in time. The turn may still run: press Stop agent.';
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
const spot = ({ start, end, text }) => ({ start, end, text });

export function prepareVoiceAudio() {
  if (globalThis.ContextRoomNativeOwner?.playAudio) return null;
  const context = new (window.AudioContext || window.webkitAudioContext)(), resumed = context.resume(); resumed.catch(() => {});
  return { context, resumed };
}

/** Draft recovery gates sending; the unrelated history catalogue does not.
 * Late catalogue failures stay visible without blocking the original source.
 */
export async function initializeConversationInput({ restoreDraft, ready, loadHistory, onError }) {
  await restoreDraft();
  ready();
  void Promise.resolve().then(loadHistory).catch(onError);
}

/** A timed request settles on its own timer, whether or not `api` honours the abort signal.
 * It rejects before it aborts, so the timeout error wins the race over the AbortError that `fail` hides. */
function timed(api, path, options, timeout, message = 'The Mac did not answer in time. Try again.') {
  const controller = new AbortController(), request = api(path, { ...options, signal: controller.signal });
  let timer;
  const expired = new Promise((_, reject) => { timer = setTimeout(() => { reject(Object.assign(new Error(message), { code: 'assistant_request_timeout' })); controller.abort(); }, timeout); });
  request.catch(() => {});
  return Promise.race([request, expired]).finally(() => clearTimeout(timer));
}
function poster(api) {
  return (route, body, { timeout = 0, message } = {}) => {
    const path = '/api/assistant' + route, options = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
    return timeout ? timed(api, path, options, timeout, message) : api(path, options);
  };
}

/** The conversation to show for a source: the most recent one that holds messages, else an empty one, else a new one.
 * `everyPassage`: a passage chosen earlier does not make another conversation. `scopeKey`: a draft that was never sent counts as a message. */
export async function linkConversation({ api, source, scopeKey = '', fresh = false, everyPassage = false, create = true }) {
  const historyQuery = new URLSearchParams({ kind: source.kind, path: source.path, ...(source.resourceId ? { resourceId: source.resourceId } : {}), ...(source.locationRevision ? { locationRevision: source.locationRevision } : {}) });
  let saved = null;
  if (!fresh) {
    const digest = everyPassage ? null : await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(source.selection || [])));
    const selectionHash = digest ? '&selectionHash=' + [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('') : '';
    // The most recent conversation that holds messages; a newer empty one is only the fallback.
    const found = (await api('/api/assistant/conversations?' + historyQuery + '&limit=50' + selectionHash)).conversations;
    for (const item of found) if (item.messageCount > 0 || item.legacy?.messageCount > 0 || scopeKey && await holdsDraft(scopeKey, item.id).catch(() => false)) { saved = item; break; }
    saved ||= found[0];
  }
  const conversation = saved ? await api('/api/assistant/conversations/' + saved.id) : create ? await poster(api)('/conversations', { requestId: crypto.randomUUID(), source }) : null;
  return { conversation, historyQuery };
}

/** `field`: the text of the composer, as `value`.
 * `view`: render() after each change of state; tell(kind, text) with 'error' or 'info'; audio(text); dictation(label); recoverable(yes);
 * takeover() when another surface holds the audio; focus(); models(); history(); preview(value); visible(); sketch().
 * `passages`: the panel shows the chosen passage and the words for the document. Without it they stay in the draft: nothing leaves that the person does not see. */
export function createConversation({ api, scopeKey, conversation, historyQuery, field, view, captureSource = null, passages = false }) {
  const post = poster(api), clientId = crypto.randomUUID();
  let closed = false, current = conversation, pollBusy = false, lease = null, renewTimer = null, recording = null, speaker = null,
    audioContext = null, audioGeneration = 0, modelPending = false, catalogLoaded = false, fastDropped = false, sendRequest = null, sending = false, retainedRecording = null, recordingRequest = null, audioBusy = false, audioReading = false, changingConversation = false, draftWrites = Promise.resolve(), nativeRecordings = [], voice = null, voiceClosing = false, initializing = true, historyCursor = null, historyLoading = false,
    recoverable = false, passage = null, unseen = null, dictated = '', forDocument = false, catalog = [], historyItems = [], timer = null;
  const choice = { model: conversation.model, effort: conversation.effort, fast: false, offered: false, efforts: EFFORTS, note: '' };
  const fail = error => { if (!closed && error.name !== 'AbortError') view.tell('error', error.message || String(error), error); };
  const inform = text => view.tell('info', text);
  const run = promise => Promise.resolve(promise).catch(fail);
  const render = () => view.render();
  const owned = () => ({ conversationId: current.id, clientId, epoch: lease?.epoch });
  function saveDraft() {
    const id = current.id, draft = { text: field.value, sendRequest, recording: retainedRecording, ...(passage || unseen ? { passage: passage || unseen } : {}), ...(dictated ? { dictated } : {}) };
    const write = () => writeDraft(scopeKey, id, draft);
    draftWrites = draftWrites.then(write, write); return draftWrites;
  }
  /** The message is in the conversation: nothing is left to send, whatever happened to the answer of the Mac. */
  function landed() {
    if (sending || !sendRequest || !current.messages.some(message => message.id === sendRequest.requestId)) return;
    // What was written since stays.
    if (field.value === sendRequest.text) field.value = '';
    sendRequest = passage = null; return saveDraft();
  }
  async function restoreDraft() {
    const draft = await readDraft(scopeKey, current.id); field.value = draft.text || ''; sendRequest = draft.sendRequest || null; retainedRecording = draft.recording || null; passage = sendRequest?.passage || null; unseen = null; dictated = draft.dictated || ''; forDocument = passages && Boolean(retainedRecording?.forDocument);
    if (!sendRequest && passages) passage = draft.passage || null; else if (!sendRequest) unseen = draft.passage || null;
    await landed();
    view.dictation(retainedRecording ? 'Retry dictation' : 'Dictate'); await flushAudioReleases(); await refreshNativeRecordings();
  }
  async function refreshNativeRecordings() {
    if (globalThis.ContextRoomNativeOwner?.active === false) return;
    nativeRecordings = [];
    if (globalThis.ContextRoomNativeOwner?.recoverRecordings) {
      for (const original of conversationScopeAliases(scopeKey)) nativeRecordings.push(...(await ContextRoomNativeOwner.recoverRecordings({ scopeKey: original, conversationId: current.id })).recordings.map(item => ({ ...item, recordingScopeKey: original })));
    } else nativeRecordings = (await browserRecordings(scopeKey, current.id)).map(item => ({ ...item, browser: true }));
    recoverable = nativeRecordings.length > 0 && !retainedRecording; view.recoverable(recoverable);
  }
  async function recoverNativeRecording() {
    if (recording || retainedRecording || !nativeRecordings.length) return;
    const item = nativeRecordings.sort((a, b) => a.createdAt - b.createdAt)[0];
    const original = item.recordingScopeKey || scopeKey;
    retainedRecording = item.browser ? await recoverBrowserRecording({ scopeKey: original, conversationId: current.id }, item.recordingId) :
      { ...await ContextRoomNativeOwner.recoverRecordings({ scopeKey: original, conversationId: current.id, recordingId: item.recordingId }), recordingScopeKey: original };
    await saveDraft(); recoverable = false; view.recoverable(false); view.dictation('Retry dictation'); inform('Original recording recovered. Choose Retry dictation to transcribe it.'); render();
  }
  async function discardDictation() {
    if (!retainedRecording || audioBusy || recording || voice) return;
    const discarded = retainedRecording; retainedRecording = null; recordingRequest = null; await saveDraft();
    await acknowledgeRecording({ scopeKey, conversationId: current.id }, discarded); await refreshNativeRecordings();
    view.dictation('Dictate'); inform('Recorded dictation discarded. Your text draft is unchanged.'); render();
  }
  const preview = new LiveSourcePreview({ api, identity: () => ({ conversationId: current.id, clientId }),
    capture: async () => {
      const frame = await self.captureSource?.(current.source), sketch = current.source.kind === 'notebook' ? undefined : view.sketch();
      return frame && sketch ? { ...frame, sketch } : frame;
    }, visible: () => !closed && view.visible() && document.visibilityState === 'visible', onError: fail,
    onState: value => view.preview(value) });
  // A read that never ends would stop every later one: it has its own limit.
  async function poll() {
    if (closed || pollBusy) return; pollBusy = true;
    try {
      const id = current.id, result = await timed(api, '/api/assistant/conversations/' + id, {}, READ_TIMEOUT_MS);
      if (closed || id !== current.id) return; current = result; const kept = landed(); render(); await kept;
      if (modelPending) { const capabilities = await api('/api/assistant/capabilities'); if (capabilities.connection.status !== 'connecting') { modelPending = false; showModels(capabilities.connection.models); if (capabilities.connection.error) throw new Error(capabilities.connection.error); } }
    } catch (error) { fail(error); } finally { pollBusy = false; }
  }
  async function connect() { await post('/connect', {}); modelPending = true; await poll(); }
  function showModels(list = []) {
    catalogLoaded = list.length > 0; catalog = catalogLoaded ? list : [];
    if (!catalog.some(model => model.id === current.model)) catalog = [...catalog, { id: current.model, name: current.model }];
    showChoice(current.model);
    if (catalogLoaded && current.fast === true && !choice.offered && !activeStatuses.has(current.operation?.status)) run(configure());
  }
  /** What the model lets choose: its efforts, and Fast when it is offered. */
  function showChoice(id) {
    const model = catalog.find(item => item.id === id), listed = (model?.efforts || []).map(item => typeof item === 'string' ? item : item.reasoningEffort);
    choice.model = id; choice.efforts = listed.length ? listed : EFFORTS;
    choice.effort = choice.efforts.includes(current.effort) ? current.effort : choice.efforts[0];
    choice.offered = model?.fast === true; choice.fast = (choice.offered || !catalogLoaded) && current.fast === true;
    if (choice.offered) fastDropped = false; else if (catalogLoaded && current.fast === true) fastDropped = true;
    choice.note = choice.offered ? '' : !catalogLoaded ? 'Load available models to change Fast.' : fastDropped ? 'Fast was on but is not offered for this model now. Turns run without it.' : 'Fast is not offered for this model.';
    view.models();
  }
  function choose({ model, effort, fast }) {
    if (model !== undefined) showChoice(model);
    if (effort !== undefined) choice.effort = effort;
    if (fast !== undefined) choice.fast = fast;
    return configure();
  }
  // Only Send passes its own timeout message; a model, effort or Fast change keeps the default one.
  async function configure(message) { current = await post('/conversations/' + current.id + '/configure', { model: choice.model, effort: choice.effort, fast: choice.fast }, { timeout: REQUEST_TIMEOUT_MS, message }); render(); }
  async function refreshHistory({ append = false } = {}) {
    if (historyLoading || append && !historyCursor) return;
    historyLoading = true; render();
    try {
      const query = new URLSearchParams(historyQuery); if (append) query.set('cursor', historyCursor);
      const result = await api('/api/assistant/conversations?' + query);
      if (closed) return;
      const items = append ? historyItems : [], known = new Set(items.map(item => item.id));
      for (const item of [...result.conversations, { ...current, messageCount: current.messages.length }]) if (!known.has(item.id)) { items.push(item); known.add(item.id); }
      if (passages) for (const item of items) if (!item.messageCount) item.drafted = await holdsDraft(scopeKey, item.id).catch(() => false);
      historyItems = items; historyCursor = result.pagination?.nextCursor || null; view.history();
    } catch (error) {
      if (error.code === 'assistant_history_changed') { historyCursor = null; view.history(); }
      throw error;
    } finally { historyLoading = false; render(); }
  }
  /** Another conversation of the same source. False: something still runs in this one. */
  async function change(id) {
    if (recording || audioBusy || audioReading || changingConversation || sending || voice || voiceClosing) return false;
    changingConversation = true; render();
    try { await preview.stop(); await saveDraft(); await releaseAudio(); const next = await api('/api/assistant/conversations/' + id); current = next; await restoreDraft(); await preview.refresh(); showModels(); return true; }
    finally { changingConversation = false; render(); }
  }
  async function recover() { current = await post('/conversations/' + current.id + '/recover', {}); render(); }
  const takeOver = (done, said = 'Audio control moved here. Choose Dictate or Read answer.') => acquireAudio(true).then(() => { done?.(); inform(said); });
  async function submitMessage(voiceSession = null) {
    // A conversation change in progress would load the next draft, then put the old conversation back on screen.
    if (sending || initializing || changingConversation || !field.value.trim() || activeStatuses.has(current.operation?.status)) return;
    const text = field.value, origin = current.id;
    if (sendRequest && (sendRequest.text !== text || JSON.stringify(sendRequest.passage) !== JSON.stringify(passage ? spot(passage) : undefined))) throw new Error('The previous send is unconfirmed. Refresh its original conversation before changing the message.');
    // One send at a time: Send stays inactive until it ends. A failed re-sync keeps no request id.
    sending = true; render();
    try {
      if (catalogLoaded && current.fast === true && !choice.offered) await configure(SEND_TIMEOUT_MESSAGE);
      if (current.id !== origin) return;
      sendRequest ||= { requestId: crypto.randomUUID(), text, ...(passage ? { passage: spot(passage) } : {}) };
      await saveDraft();
      if (voiceSession && voice !== voiceSession) return;
      if (voiceSession) voiceSession.requestId = sendRequest.requestId;
      try {
        current = await post('/conversations/' + current.id + '/send', sendRequest, { timeout: REQUEST_TIMEOUT_MS, message: SEND_TIMEOUT_MESSAGE }); if (field.value === text) field.value = ''; sendRequest = passage = null; await saveDraft(); inform(''); render();
      }
      catch (error) {
        // A silent Mac cannot answer a re-sync either: keep sendRequest for the replay.
        if (error.code !== 'assistant_request_timeout') await poll();
        if (current.messages.some(item => item.id === sendRequest?.requestId)) { if (field.value === text) field.value = ''; sendRequest = passage = null; }
        else if (error.status >= 400 && error.status < 500) sendRequest = null;
        await saveDraft();
        throw error;
      }
      // Voice closed during the send: stop the turn it started. Outside the send's catch: the message itself was sent.
      if (voiceSession && voice !== voiceSession && activeStatuses.has(current.operation?.status)) await stopTurn(voiceSession.requestId, STOP_TIMEOUT_MESSAGE);
    } finally { sending = false; render(); }
  }
  // Only the stop after a closed Voice has a timeout; the Stop button waits as before.
  async function stopTurn(operationId = current.operation?.id, timeoutMessage = '') {
    const id = current.id, result = await post('/conversations/' + id + '/stop', { operationId }, timeoutMessage ? { timeout: REQUEST_TIMEOUT_MS, message: timeoutMessage } : {});
    if (id === current.id && current.operation?.id === operationId) { current = result; render(); }
  }
  async function acquireAudio(takeover = false, generation = audioGeneration) {
    const id = current.id;
    await flushAudioReleases();
    const capabilities = await api('/api/assistant/capabilities');
    if (closed || generation !== audioGeneration) throw new DOMException('Audio stopped.', 'AbortError');
    try {
      const acquired = await post('/audio/controller', { ...owned(), action: 'acquire', takeover, epoch: takeover ? capabilities.audio.controller?.epoch : lease?.epoch });
      if (closed || generation !== audioGeneration || id !== current.id) {
        await post('/audio/controller', { conversationId: id, clientId, epoch: acquired.epoch, action: 'release' }).catch(() => {});
        throw new DOMException('Audio stopped.', 'AbortError');
      }
      lease = acquired;
    }
    catch (error) {
      if (error.code === 'assistant_audio_owned') view.takeover();
      throw error;
    }
    if (globalThis.ContextRoomNativeOwner?.audioController) await ContextRoomNativeOwner.audioController({ ...lease, scopeKey });
    if (closed || generation !== audioGeneration) throw new DOMException('Audio stopped.', 'AbortError');
    clearInterval(renewTimer); renewTimer = setInterval(() => run((async () => {
      const epoch = lease?.epoch, renewingGeneration = audioGeneration;
      try {
        const renewed = await post('/audio/controller', { ...owned(), action: 'renew' });
        if (renewingGeneration !== audioGeneration || lease?.epoch !== epoch) return;
        lease = renewed;
        if (globalThis.ContextRoomNativeOwner?.audioController) await ContextRoomNativeOwner.audioController({ ...lease, scopeKey, renew: true });
      } catch (error) { if (renewingGeneration === audioGeneration && lease?.epoch === epoch) { await releaseAudio(false); throw error; } }
    })()), 5000);
  }
  async function waitAudio(job, generation) {
    while (job.status === 'running') { await sleep(250); if (closed || generation !== audioGeneration) throw new Error('Audio stopped.'); job = await post('/audio/job', { ...owned(), requestId: job.id }); }
    if (job.status !== 'completed') throw Object.assign(new Error(job.error || 'Audio processing stopped.'), { audioStatus: job.status });
    return job;
  }
  async function releaseAudio(notify = true) {
    const generation = ++audioGeneration, releasedLease = lease, capture = recording, player = speaker, context = audioContext;
    lease = null; recording = null; speaker = null; audioContext = null; clearInterval(renewTimer); renewTimer = null;
    view.dictation(retainedRecording ? 'Retry dictation' : 'Dictate'); view.audio('Microphone off · audio stopped.');
    let captureFailure;
    const savedRelease = releasedLease && notify ? saveAudioRelease(scopeKey, releasedLease) : Promise.resolve();
    // Queue before awaiting microphone cleanup: a backgrounded native bridge
    // cannot send the HTTP release, and a reload must retain its exact epoch.
    savedRelease.catch(() => {});
    try { player?.stop(); } catch { /* An already ended browser source has no audio left to stop. */ }
    if (context && context !== voice?.context) await context.close().catch(() => {});
    if (capture) try { await capture.cancel(); } catch (error) { captureFailure = error; }
    if (releasedLease && globalThis.ContextRoomNativeOwner?.releaseAudio) await ContextRoomNativeOwner.releaseAudio({ conversationId: releasedLease.conversationId, epoch: releasedLease.epoch }).catch(() => {});
    await savedRelease;
    if (releasedLease && notify) await flushAudioReleases();
    if (generation === audioGeneration) await refreshNativeRecordings();
    if (captureFailure) throw captureFailure;
  }
  async function flushAudioReleases() {
    if (globalThis.ContextRoomNativeOwner?.active === false) return;
    for (const pending of await pendingAudioReleases(scopeKey)) {
      const { releaseScopeKey, ...released } = pending;
      if (pending.expiresAt <= Date.now()) { await saveAudioRelease(releaseScopeKey, pending, true); continue; }
      try { await post('/audio/controller', { ...released, action: 'release' }); }
      catch (error) { if (error.code !== 'assistant_audio_stale') continue; }
      await saveAudioRelease(releaseScopeKey, pending, true);
    }
  }
  function protectRetriedTranscript() {
    if (!forDocument && retainedRecording?.transcriptDraft && field.value.trim() && field.value !== retainedRecording.transcriptDraft) {
      throw new Error('Your transcript draft has been edited. Keep it, or clear the composer before retrying the saved recording.');
    }
  }
  /** `document`: these words are for the document, never for the agent. They wait in `dictated`; the composer keeps its own text. */
  async function toggleDictation({ document = false } = {}) {
    if (initializing || audioBusy || changingConversation || voice) return; audioBusy = true; if (!recording && !retainedRecording) forDocument = document; render(); let generation = audioGeneration;
    try {
    if (recording) {
      const capture = recording; recording = null; retainedRecording = await capture.finish(); if (forDocument) retainedRecording.forDocument = true; await saveDraft(); view.dictation('Retry dictation');
      if (closed || generation !== audioGeneration) return;
      view.dictation('Transcribing…');
      view.audio('Microphone off · transcribing on the Mac…');
    } else if (!retainedRecording) {
      if (audioReading) await releaseAudio();
      if (globalThis.ContextRoomNativeOwner?.ensureMicrophone) await ContextRoomNativeOwner.ensureMicrophone();
      if (closed || globalThis.ContextRoomNativeOwner?.active === false) return;
      generation = audioGeneration; await acquireAudio(false, generation); inform('');
      const capture = await captureMicrophone(() => run(toggleDictation()), { ...owned(), scopeKey }, { onError: error => run(releaseAudio().then(() => { throw error; })) });
      if (closed || generation !== audioGeneration) { await capture.cancel(); return; }
      recording = capture; view.dictation('Finish dictation'); view.audio('Microphone on · dictation stays in this original source.'); return;
    }
    protectRetriedTranscript();
    if (!lease) await acquireAudio(false, generation);
    if (!recordingRequest || recordingRequest.epoch !== lease.epoch) recordingRequest = { ...owned(), requestId: crypto.randomUUID(), pcm: retainedRecording.pcm, language: 'fr' };
    const pending = await post('/audio/transcribe', recordingRequest);
    const job = await waitAudio(pending, generation);
    if (generation !== audioGeneration) return;
    protectRetriedTranscript();
    const completedRecording = retainedRecording;
    if (job.result.text) {
      if (forDocument) dictated += (dictated ? '\n' : '') + job.result.text;
      else if (completedRecording.transcriptDraft === field.value) field.value = job.result.text;
      else field.value += (field.value.trim() ? '\n' : '') + job.result.text;
    }
    retainedRecording = null; recordingRequest = null; await saveDraft(); view.dictation('Dictate');
    await acknowledgeRecording({ scopeKey, conversationId: current.id }, completedRecording);
    await refreshNativeRecordings();
    await releaseAudio();
    inform(job.result.silent ? 'No speech detected. Nothing was sent.' : forDocument ? '' : 'Dictation added to your draft. Read it before sending.'); if (!forDocument) view.focus();
    } catch (error) { view.dictation(retainedRecording ? 'Retry dictation' : 'Dictate'); if (error.audioStatus === 'failed' || error.audioStatus === 'cancelled') recordingRequest = null; throw error; }
    finally { audioBusy = false; render(); }
  }
  async function readAnswer(voiceSession = null, messageId = '') {
    if (voiceSession && voice !== voiceSession) return;
    if (recording || audioBusy || audioReading || changingConversation) return;
    audioReading = true; render(); const generation = ++audioGeneration;
    try {
    speaker?.stop(); speaker = null;
    if (!globalThis.ContextRoomNativeOwner?.playAudio) { audioContext ||= voiceSession?.context || new (window.AudioContext || window.webkitAudioContext)(); await audioContext.resume(); }
    await acquireAudio(false, generation); view.audio('Microphone off · reading the original answer…');
    const message = current.messages.findLast(item => item.role === 'assistant' && item.text && (!messageId || item.id === messageId));
    if (!message) return;
    for (let start = 0; start < message.text.length && generation === audioGeneration; ) {
      let end = Math.min(message.text.length, start + 420);
      if (end < message.text.length) { const space = message.text.lastIndexOf(' ', end); if (space > start + 150) end = space + 1; }
      const job = await waitAudio(await post('/audio/speak', { ...owned(), requestId: crypto.randomUUID(), messageId: message.id, start, end }), generation);
      if (generation !== audioGeneration) return;
      if (job.result.played === true) { start = end; continue; }
      if (globalThis.ContextRoomNativeOwner?.playAudio) {
        const ownership = owned();
        speaker = { stop: () => ContextRoomNativeOwner.stopAudio(ownership).catch(() => {}) };
        const playback = await ContextRoomNativeOwner.playAudio({ ...ownership, pcm: job.result.pcm, sampleRate: job.result.sampleRate });
        if (playback?.played !== true) throw new Error('Playback did not confirm the complete passage.');
      } else {
        const bytes = Uint8Array.from(atob(job.result.pcm), character => character.charCodeAt(0)), view = new DataView(bytes.buffer);
        const buffer = audioContext.createBuffer(1, bytes.length / 2, job.result.sampleRate), channel = buffer.getChannelData(0);
        for (let i = 0; i < channel.length; i++) channel[i] = view.getInt16(i * 2, true) / 32768;
        const player = audioContext.createBufferSource(); player.buffer = buffer; player.connect(audioContext.destination); speaker = player;
        await new Promise(resolve => { player.onended = resolve; player.start(); });
      }
      speaker = null; if (generation !== audioGeneration) return;
      await post('/audio/receipt', { ...owned(), requestId: job.id, played: true }); start = end;
    }
    } finally { audioReading = false; if (generation === audioGeneration) await releaseAudio(); render(); }
  }
  async function endVoice() {
    const ending = voice; if (!ending) return;
    voice = null; voiceClosing = true; render();
    try { await releaseAudio(); } finally {
      try {
      if (ending.context && ending.context.state !== 'closed') await ending.context.close();
      if (ending.requestId === current.operation?.id && activeStatuses.has(current.operation?.status)) await stopTurn(ending.requestId);
      } finally { voiceClosing = false; render(); }
    }
  }
  async function interruptVoice() {
    const session = voice; if (!session) return;
    if (session.phase === 'speaking') { session.interrupted = true; await releaseAudio(); }
    if (session.requestId === current.operation?.id && activeStatuses.has(current.operation?.status)) await stopTurn(session.requestId);
  }
  async function startVoice(primedContext = null) {
    if (initializing || voice || voiceClosing || audioBusy || audioReading || recording || activeStatuses.has(current.operation?.status)) return;
    if (field.value.trim() || sendRequest || retainedRecording) throw new Error('Send or clear the saved draft before starting Voice. Recoverable dictation stays separate.');
    if (globalThis.ContextRoomNativeOwner?.ensureMicrophone) {
      voiceClosing = true; render();
      try { await ContextRoomNativeOwner.ensureMicrophone(); } finally { voiceClosing = false; render(); }
      if (closed || ContextRoomNativeOwner.active === false) return;
    }
    const session = { phase: 'starting', requestId: null, context: null, interrupted: false, stopping: null }; voice = session; render();
    try {
      // Unlock browser output in this explicit user gesture, before any network wait.
      if (!globalThis.ContextRoomNativeOwner?.playAudio) { session.context = primedContext || new (window.AudioContext || window.webkitAudioContext)(); await session.context.resume(); }
      inform('');
      while (voice === session && !closed) {
        const generation = audioGeneration; await acquireAudio(false, generation);
        if (voice !== session) break;
        let ended = false, captureError = null;
        const capture = await captureMicrophone(() => { ended = true; }, { ...owned(), scopeKey }, { voice: true,
          onSpeech() {
            // Speech can interrupt an agent that is still drawing or thinking.
            // The exact turn is stopped before a new phrase may be submitted.
            if (voice === session && session.requestId === current.operation?.id && activeStatuses.has(current.operation?.status)) {
              session.stopping = stopTurn(session.requestId).catch(error => { captureError = error; ended = true; });
            }
          }, onError(error) { captureError = error; ended = true; } });
        if (voice !== session || generation !== audioGeneration) { await capture.cancel(); break; }
        recording = capture; session.phase = 'listening'; view.audio('Microphone on · Voice sends spoken phrases to this original source.'); render();
        let answerReady = false;
        while (voice === session && !ended && generation === audioGeneration) {
          if (captureError) break;
          if (!capture.hadSpeech && session.requestId && current.operation?.id === session.requestId && current.operation.status === 'completed') { answerReady = true; break; }
          if (session.requestId && current.operation?.id === session.requestId && ['failed', 'uncertain'].includes(current.operation.status)) throw new Error(current.operation.error || 'The original voice turn needs attention.');
          await sleep(100);
        }
        if (captureError) throw captureError;
        if (voice !== session || generation !== audioGeneration) break;
        recording = null;
        if (answerReady) {
          await capture.cancel({ discardSilent: true }); await releaseAudio();
          if (voice !== session) break;
          session.phase = 'speaking'; session.interrupted = false; render();
          try { await readAnswer(session); } catch (error) { if (!session.interrupted || voice !== session) throw error; }
          session.requestId = null; continue;
        }
        if (!capture.hadSpeech) { await capture.cancel({ discardSilent: true }); await releaseAudio(); continue; }
        audioBusy = true; session.phase = 'transcribing'; view.audio('Microphone off · transcribing on the Mac…'); render();
        try {
          retainedRecording = await capture.finish(); await saveDraft();
          if (voice !== session || generation !== audioGeneration) break;
          recordingRequest = { ...owned(), requestId: crypto.randomUUID(), pcm: retainedRecording.pcm, language: 'fr' };
          const job = await waitAudio(await post('/audio/transcribe', recordingRequest), generation);
          if (voice !== session || generation !== audioGeneration) break;
          if (job.result.text?.trim() && job.result.speechDetected !== true) {
            field.value = job.result.text; retainedRecording.transcriptDraft = job.result.text; recordingRequest = null; await saveDraft();
            view.dictation('Retry dictation');
            throw new Error('Voice paused: speech detection is unavailable. Your transcript and recording are saved. Review the draft before sending.');
          }
          const saved = retainedRecording;
          field.value = job.result.text; retainedRecording = null; recordingRequest = null; await saveDraft();
          await acknowledgeRecording({ scopeKey, conversationId: current.id }, saved); await releaseAudio();
          if (voice !== session) break;
          if (session.stopping) { await session.stopping; session.stopping = null; }
          const deadline = Date.now() + 30000;
          while (voice === session && activeStatuses.has(current.operation?.status) && Date.now() < deadline) { await poll(); await sleep(100); }
          if (voice !== session) break;
          if (activeStatuses.has(current.operation?.status) || current.operation?.status === 'uncertain') throw new Error('The previous turn has not confirmed its stop. Your new transcript is saved; nothing was resent.');
          if (field.value.trim()) await submitMessage(session);
        } finally { audioBusy = false; render(); }
      }
    } finally { if (voice === session) await endVoice(); }
  }
  const hidden = () => { if (document.visibilityState === 'hidden') run(voice ? endVoice() : releaseAudio()); };
  const nativeActivity = event => { if (event.detail === false) run(voice ? endVoice() : releaseAudio()); else run(flushAudioReleases().then(refreshNativeRecordings)); };
  const nativeAudioInterrupted = event => { if (event.detail?.type === 'audio-interrupted') run((voice ? endVoice() : releaseAudio()).then(() => { throw new Error('Audio was interrupted by another application. Start it again explicitly.'); })); };
  document.addEventListener('visibilitychange', hidden);
  window.addEventListener('context-room-native-active', nativeActivity);
  window.addEventListener('context-room-native-audio', nativeAudioInterrupted);
  const self = { scopeKey, captureSource, preview, choice, run, fail, inform, saveDraft, poll, connect, choose, refreshHistory, change, recover, takeOver, submitMessage, stopTurn, releaseAudio,
    toggleDictation, recoverNativeRecording, discardDictation, readAnswer, startVoice, endVoice, interruptVoice,
    get current() { return current; }, get closed() { return closed; }, get initializing() { return initializing; }, get sending() { return sending; }, get sendRequest() { return sendRequest; },
    get recording() { return recording; }, get retainedRecording() { return retainedRecording; }, get recoverable() { return recoverable; }, get audioBusy() { return audioBusy; }, get audioReading() { return audioReading; },
    get voice() { return voice; }, get voiceClosing() { return voiceClosing; }, get changingConversation() { return changingConversation; }, get historyLoading() { return historyLoading; },
    get historyItems() { return historyItems; }, get historyMore() { return Boolean(historyCursor); }, get catalog() { return catalog; }, get catalogLoaded() { return catalogLoaded; },
    get passage() { return passage; }, set passage(value) { passage = value; run(saveDraft()); render(); },
    get dictated() { return dictated; }, set dictated(value) { dictated = value; run(saveDraft()); }, get forDocument() { return forDocument; },
    get busy() { return activeStatuses.has(current.operation?.status); }, get uncertain() { return current.operation?.status === 'uncertain'; },
    typed() { run(saveDraft()); render(); },
    idle: () => !activeStatuses.has(current.operation?.status) && !field.value.trim() && !sendRequest && !sending && !retainedRecording && !recording && !audioBusy && !audioReading && !voice,
    state: () => ({ conversationId: current.id, scopeKey, source: current.source, progress: current.progress, closed,
      busy: activeStatuses.has(current.operation?.status), audioActive: Boolean(recording) || audioBusy || audioReading || Boolean(voice), hasDraft: Boolean(field.value.trim() || retainedRecording) }),
    async start() {
      timer = setInterval(() => void poll(), 500); showModels(); render();
      await initializeConversationInput({ restoreDraft, ready: () => { initializing = false; render(); }, loadHistory: () => refreshHistory(), onError: fail });
    },
    /** The sound and the live preview stop first, the draft is kept, then nothing is asked any more. False: it was closed already. */
    async dispose() {
      document.removeEventListener('visibilitychange', hidden); window.removeEventListener('context-room-native-active', nativeActivity); window.removeEventListener('context-room-native-audio', nativeAudioInterrupted);
      if (closed) return false;
      await preview.dispose().catch(fail); await endVoice(); await saveDraft(); await releaseAudio(); closed = true; clearInterval(timer); return true;
    } };
  return self;
}

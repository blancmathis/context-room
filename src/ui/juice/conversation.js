/** Juice — the Conversation panel: the real Codex conversation of the document that is open.
 * The engine is the one of the classic panel (assistant-engine.mjs); this file only draws it. A document or a notebook: what differs is in `note`.
 * Codex can read and propose. Nothing here changes the file or accepts a change. */
import { activeStatuses, createConversation, linkConversation, prepareVoiceAudio } from '/assets/ui/assistant-engine.mjs';
import { createSketchSheet, documentDraftPreview, notebookViewportPreview } from '/assets/ui/assistant-observation.mjs';
import { createMacTasks } from '/assets/ui/assistant-mac.mjs';
import { buildExternalReviewBlocks, summarizeExternalReviewBlocks } from '/assets/ui/review-core.mjs';
import { $, api, closeMenu, copy, docUrl, esc, go, onData, openMenu, paint, place, plural, proposalUrl, sheet, toast, when } from './socle.js';
import { open as openProposal } from './proposition-locale.js';
import { about, dress, engine as markdown } from './texte.js';
export { prepareVoiceAudio };

const MIC = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>';
const button = (cls, act, text, more = '') => '<button type="button" class="' + cls + '" data-conv="' + act + '"' + more + '>' + text + '</button>';
const item = (act, text, more = '') => button('menu-item', act, '<span>' + text + '</span>', ' role="menuitem"' + more);
const LINE = '<div class="menu-divider"></div>';
const touch = () => matchMedia('(pointer: coarse)').matches;
const capital = word => word === 'xhigh' ? 'Extra high' : word.slice(0, 1).toUpperCase() + word.slice(1);
export const linesOf = ({ startLine, endLine }) => startLine === endLine ? 'Line ' + startLine : 'Lines ' + startLine + '–' + endLine;
const bytes = value => value === null || value === undefined ? '' : new TextDecoder().decode(Uint8Array.from(atob(value), c => c.charCodeAt(0)));

const SHELL = '<header class="conv-header"><h2 class="conv-title"><button type="button" class="conv-title-btn" id="convTitleBtn" data-conv="earlier" aria-expanded="false">'
  + '<span class="conv-title-text is-wide">Conversation</span><span class="is-wide" aria-hidden="true">▾</span><span class="conv-title-text is-narrow"></span></button></h2>'
  + '<div class="conv-header-actions">' + button('quiet-icon-btn', 'more', '⋯', ' id="convMoreBtn" aria-label="Conversation options" title="Conversation options" aria-haspopup="menu" aria-expanded="false"')
  + '<div class="menu-popover" id="convMenu" role="menu"></div>' + button('quiet-icon-btn', 'close', '×', ' id="convCloseBtn" aria-label="Hide conversation" title="Hide conversation"') + '</div></header>'
  + '<div class="conv-messages" id="convMessages" data-view="chat" role="log" aria-label="Conversation messages" tabindex="0"></div>'
  + '<div class="conv-messages" data-view="earlier" hidden></div>'
  + '<div class="conv-messages" data-view="tasks" hidden>' + button('quiet-btn earlier-back', 'chat', '← Back') + '</div>'
  + '<div class="conv-messages" data-view="sheet" hidden></div>'
  + '<div class="conv-footer"><div data-part="notices"></div><div data-part="chip"></div><div data-part="voice" role="status"></div>'
  + '<form class="composer-box"><textarea class="composer-input" id="composerInput" rows="1" maxlength="32000" placeholder="Ask about this document" aria-label="Ask about this document"></textarea>'
  + '<div class="composer-bar"><div class="composer-left">' + button('quiet-icon-btn', 'mic', MIC, ' id="micBtn" aria-label="Dictate into field" title="Speak into field" aria-pressed="false"') + button('quiet-btn', 'voice', 'Voice', ' id="voiceBtn"') + '</div>'
  + '<div class="composer-right"><button type="submit" class="send-btn" id="sendBtn">Send</button>' + button('stop-btn', 'stop', 'Stop', ' id="stopBtn" hidden') + '</div></div></form></div>';

/** One conversation for one document.
 * `subject()`: what the page shows now, null when it shows no document, undefined while it loads.
 * `changed()` after each change; `hide()` when the person closes the panel.
 * `note()`: for a notebook, its open sheet; `selection`: the objects of this sheet the conversation is about. */
export async function openTalk({ box, project, file, title, scopeKey, subject, changed, hide, note = null, selection = [] }) {
  await Promise.all([sheet('conversation'), sheet('texte')]);
  const ask = (path, options) => api(path, { ...options, project }), source = { kind: 'document', path: file };
  /** Which conversation. The one of a notebook is tied to the sheet as the Mac has it now: its last strokes go first. */
  async function link(more = {}, options = {}) {
    if (!note) return linkConversation({ api: ask, source: { ...source, ...more }, ...options });
    for (let last = false; ; last = true) {
      const sheet = note();
      if (!sheet) throw new Error('Open the notebook again to talk about it.');
      await sheet.settled(); await sheet.session.sync();
      try { return await linkConversation({ api: ask, source: { kind: 'notebook', ...sheet.session.binding(more.selection || []) }, ...options }); }
      catch (error) { if (last || error.code !== 'assistant_source_changed') throw error; }
    }
  }
  const { conversation, historyQuery } = await link(selection.length ? { selection } : {}, { scopeKey, everyPassage: !selection.length });

  const panel = document.createElement('aside');
  panel.className = 'conv-panel talk'; panel.id = 'convPanel'; panel.tabIndex = -1; panel.hidden = true;
  panel.setAttribute('aria-label', 'Conversation');
  panel.innerHTML = note ? SHELL.replaceAll('Ask about this document', 'Ask about this notebook') : SHELL;
  const part = name => $('[data-part="' + name + '"]', panel), views = name => $('[data-view="' + name + '"]', panel);
  const log = views('chat'), form = $('form', panel), input = $('#composerInput', panel), menu = $('#convMenu', panel);
  $('.conv-title-text.is-narrow', panel).textContent = title;

  // ---------- The field: the engine sees one text; a message that waits for the Mac is shown above, not in the field ----------
  let draft = '', view = 'chat', problem = null, askedAudio = false, seen = null, audioText = '', previous = '', sharing = {}, spoken = '', bottom = true, dialog = null, engine = null;
  const field = { get value() { return draft; }, set value(text) { draft = text; } };
  const waiting = () => (engine.sending || engine.sendRequest) && !engine.current.messages.some(message => message.id === engine.sendRequest?.requestId) ? draft : '';
  function size() { input.style.height = 'auto'; if (input.scrollHeight) input.style.height = Math.min(120, input.scrollHeight) + 'px'; }

  const mac = createMacTasks({ api: ask }), drawing = createSketchSheet({ onChange: () => { if (!drawing.open && view === 'sheet') show('chat'); drawSheet(); } });
  views('tasks').append(mac.section); views('sheet').append(drawing.section);
  engine = createConversation({ api: ask, scopeKey, conversation, historyQuery, field, passages: true,
    // Only a page that still shows this document has something to share: elsewhere the sharing pauses.
    captureSource: () => { if (note) return viewport(); const at = subject(); return at?.file === file && at.project === project && at.text !== null ? documentDraftPreview(at.live?.() ?? at.text, at.hash, engine.passage && { start: engine.passage.start, end: engine.passage.end }) : null; },
    view: { render, focus: () => input.focus(), sketch: () => drawing.sketch(), visible: () => panel.isConnected && !panel.hidden, models: drawModel, history: drawEarlier,
      tell(kind, text, error) {
        if (kind === 'info') { problem = null; askedAudio = false; if (text) toast(text); render(); return; }
        const mute = error instanceof TypeError || error?.code === 'assistant_request_timeout';
        // The dictation bar says by itself that the microphone is taken.
        if (panel.hidden && !askedAudio) { toast(mute ? 'The Mac did not answer.' : text); if (mute) return; }
        problem = { text: mute ? 'The Mac did not answer.' : text, mute, audio: askedAudio }; askedAudio = false; bottom = true; render();
      },
      audio(text) { audioText = text; }, dictation() {}, recoverable() {}, takeover() { askedAudio = true; },
      preview(value) { sharing = value; drawSheet(); render(); } } });
  const { run } = engine;
  /** The part of the sheet on screen, only while it is the sheet of this conversation. */
  function viewport() {
    const sheet = note(), { resourceId, locationRevision } = engine.current.source;
    if (!sheet || sheet.closed || sheet.session.resourceId !== resourceId || sheet.view.locator.revision !== locationRevision) return undefined;
    return notebookViewportPreview(sheet.surface, { ...sheet.view, resourceId });
  }

  // ---------- Messages: one node each, so that a new answer never redraws the others ----------
  const nodes = new Map();
  function lay(items) {
    const kept = new Set(items.map(one => one.key));
    for (const [key, one] of nodes) if (!kept.has(key)) { one.node.remove(); nodes.delete(key); }
    items.forEach(({ key, value, draw }, at) => {
      let one = nodes.get(key);
      if (!one) { one = { node: document.createElement('div') }; nodes.set(key, one); }
      if (one.value !== value) { one.value = value; draw(one.node); }
      if (log.children[at] !== one.node) log.insertBefore(one.node, log.children[at] || null);
    });
  }
  const said = (node, name, cls) => { node.className = cls; node.setAttribute('role', 'article'); node.setAttribute('aria-label', name); };
  const mine = (key, text, passage) => ({ key, value: text + '\n' + JSON.stringify(passage || ''), draw(node) {
    said(node, 'You', 'msg-user');
    node.innerHTML = (passage ? '<div class="msg-quote"><span class="msg-quote-ref">' + linesOf(passage) + '</span>' + esc(short(passage.text)) + '</div>' : '') + '<p>' + esc(text) + '</p>';
  } });
  const its = message => ({ key: message.id, value: message.text + (message.complete === false), draw(node) {
    said(node, 'Codex', 'msg-agent');
    let words = $('.prose', node);
    if (!words) { node.innerHTML = '<div class="prose"></div><div class="msg-actions" hidden></div>'; words = $('.prose', node); }
    about(project, file);
    words.innerHTML = markdown.renderMarkdownLines(message.text, { renderMermaid: true, semantic: true, interactiveLinks: true, reader: true, lineOffset: 1 });
    dress(words, '\0');
    node.lastElementChild.hidden = message.complete === false;
  } });
  function actions(message) {
    const node = nodes.get(message.id)?.node.querySelector('.msg-actions');
    if (!node || node.hidden) return;
    const reading = engine.audioReading && spoken === message.id, off = !reading && (engine.audioReading || engine.audioBusy || engine.recording || engine.voice);
    paint(node, button('msg-action-btn', 'copy', 'Copy', ' data-key="copy" data-id="' + esc(message.id) + '"')
      + button('msg-action-btn', reading ? 'quiet' : 'read', reading ? 'Stop audio' : 'Read aloud', ' data-key="read" data-id="' + esc(message.id) + '"' + (off ? ' disabled' : '')));
  }

  // ---------- Proposals: the server says whether they still wait ----------
  const proposals = new Map();
  async function readProposal({ id, path }) {
    const known = proposals.get(id);
    if (known?.busy) return;
    proposals.set(id, { ...known, busy: true });
    let found = known?.found || null;
    try {
      const answer = await openProposal(project).file(path, id), decision = answer.decision?.status || answer.decision || '';
      const sum = summarizeExternalReviewBlocks(buildExternalReviewBlocks(bytes(answer.beforeBase64), bytes(answer.afterBase64)));
      found = { decision, count: '+' + sum.additions + ' −' + sum.deletions };
    } catch (error) { if (error.status === 404 || error.status === 410 || error.code === 'local_proposal_newer_version') found = { ...found, gone: true }; }
    proposals.set(id, { found, busy: false });
    if (!engine.closed) render();
  }
  const card = one => {
    const found = proposals.get(one.id)?.found, at = place(), here = at.view === 'proposal' && (at.proposal === one.id || at.proposal === 'project' && at.project === project && at.file === one.path);
    const state = found?.decision === 'accepted' ? 'Accepted' : found?.decision === 'rejected' ? 'Rejected' : found?.gone ? 'No longer waiting for a review' : here ? 'In review now' : '';
    const html = '<div class="proposal-card" role="group" aria-label="Proposed change"><div class="proposal-label">Proposed change</div><div class="proposal-title">' + esc(one.title || title) + '</div>'
      + (found?.count ? '<div class="proposal-meta">' + found.count + (state ? '' : ' · waits for your review') + '</div>' : '')
      + (state ? '<div class="proposal-decided">' + state + '</div>' : '<a class="btn-yellow" data-conv="review" href="' + esc(proposalUrl({ projectId: project, proposalId: one.id })) + '">Enter review →</a>') + '</div>';
    return { key: 'proposal ' + one.id, value: html, draw(node) { said(node, 'Codex', 'msg-agent'); node.innerHTML = html; } };
  };
  const line = text => ({ key: 'line', value: text, draw(node) { node.className = 'working-line'; node.textContent = text; } });
  const trouble = (key, text, note, action) => ({ key, value: text + note + action, draw(node) {
    node.className = 'error-card'; node.setAttribute('role', 'alert');
    node.innerHTML = '<div class="error-text">' + esc(text) + '</div>' + (note || action ? '<div class="error-row"><span class="error-note">' + esc(note) + '</span>' + action + '</div>' : '');
  } });

  function drawChat() {
    const { current, sending } = engine, status = current.operation?.status || '', busy = activeStatuses.has(status), held = waiting(), list = [];
    const reading = note ? 'Codex is looking at the sheet…' : 'Codex is reading the document…';
    const near = log.scrollHeight - log.scrollTop - log.clientHeight < 60, count = nodes.size, cards = new Set();
    for (const message of current.messages) {
      if (message.role === 'user') list.push(mine(message.id, message.text, message.passage));
      else if (message.text) list.push(its(message));
      for (const one of current.proposals || []) if (message.id === one.requestId + '-answer') { list.push(card(one)); cards.add(one.id); }
    }
    for (const one of current.proposals || []) if (!cards.has(one.id)) list.push(card(one));
    if (held) list.push(mine('held', held, engine.passage));
    if (busy) list.push(line(current.recovery === 'inspecting' ? 'Inspecting the exact original Codex turn. Nothing is being resent.' : status === 'stopping' ? 'Stopping the original turn…' : reading));
    else if (sending) list.push(line(reading));
    else if (status === 'stopped') list.push(line('Agent stopped.'));
    if (held && !sending) list.push(trouble('kept', 'The Mac did not answer. Your message is kept.', 'It will not be sent twice.', button('btn-secondary', 'again', 'Send again')));
    else if (problem) list.push(trouble('problem', problem.text, '', problem.audio ? button('btn-secondary', 'takeover', 'Take over audio') : ''));
    if (status === 'uncertain') list.push(trouble('uncertain', current.recovery === 'inspecting' ? 'Inspecting the exact original Codex turn. Nothing is being resent.' : 'Check the original task before sending again.', '', button('btn-secondary', 'inspect', 'Inspect original task', current.recovery === 'inspecting' ? ' disabled' : '')));
    else if (status === 'failed') list.push(trouble('failed', current.operation.error || 'The turn failed.', '', ''));
    if (!list.length) list.push({ key: 'empty', value: 'empty', draw(node) { node.className = 'empty-state'; node.innerHTML = '<div class="empty-title">Ask about this ' + (note ? 'notebook' : 'document') + '.</div><div class="empty-sub">' + (note ? 'Codex sees the sheet and can draw on it.' : 'Codex reads it and can propose a change. You review it.') + '</div>'; } });
    // A screen reader hears an answer once, when it is complete.
    log.setAttribute('aria-busy', String(busy));
    lay(list);
    current.messages.forEach(message => { if (message.role !== 'user') actions(message); });
    if (bottom || near && nodes.size >= count) log.scrollTop = log.scrollHeight;
    if (!panel.hidden) bottom = false;
    for (const one of current.proposals || []) if (!proposals.has(one.id)) void readProposal(one);
  }

  // ---------- Under the messages ----------
  function drawFoot() {
    const { current, recording, retainedRecording, recoverable, audioBusy, forDocument, voice, voiceClosing, initializing, sending, changingConversation, busy, uncertain, passage } = engine;
    const at = subject(), held = waiting(), notice = (text, buttons) => '<div class="waiting-notice" role="status"><span>' + text + '</span>' + (buttons ? '<span class="notice-actions">' + buttons + '</span>' : '') + '</div>';
    let notices = '';
    if (at?.waiting) notices += notice('Codex can answer, but it cannot propose an edit until you review this change.', at.review ? '<a class="btn-secondary" data-conv="review" href="' + esc(at.review) + '">Enter review</a>' : '');
    if (sharing.active) notices += notice(sharing.paused ? 'Sharing paused · return to the original source.' : sharing.lastObservedAt ? 'Sharing this source · last read by Codex at ' + new Date(sharing.lastObservedAt).toLocaleTimeString() + '.' : 'Sharing this source · waiting for Codex to read it.', button('btn-secondary', 'share', 'Stop sharing source', ' data-key="share"'));
    if (!forDocument && !voice) {
      if (recording || audioBusy) notices += notice(esc(audioText), '');
      else if (retainedRecording) notices += notice('Your recording is kept.', button('btn-secondary', 'mic', 'Retry dictation', ' data-key="retry"') + button('quiet-btn', 'discard', 'Discard dictation', ' data-key="discard"'));
      else if (recoverable) notices += notice('Your recording is kept.', button('btn-secondary', 'recover', 'Recover dictation', ' data-key="recover"'));
    }
    paint(part('notices'), notices);
    part('notices').style.cssText = notices ? 'display:flex;flex-direction:column;gap:8px' : '';
    const marked = current.source.selection, chosen = passage || (note ? marked?.length && objects(marked) : marked && { ...lines(at?.text, marked), text: marked.text });
    paint(part('chip'), chosen && !held ? '<div class="passage-chip"><span class="passage-chip-text">' + (chosen.count ? plural(chosen.count, 'object') + (chosen.snippet ? ' · ' : '') : chosen.startLine ? linesOf(chosen) + ' · ' : '') + esc(chosen.snippet ?? short(chosen.text)) + '</span>' + button('quiet-icon-btn', passage ? 'unpass' : 'unmark', '×', ' aria-label="Remove passage" title="Remove passage"') + '</div>' : '');
    const talking = Boolean(voice) || voiceClosing;
    paint(part('voice'), talking ? '<div class="voice-strip"><div class="voice-strip-top"><span class="voice-step">' + (voice?.phase === 'transcribing' ? 'Sending…' : voice?.phase === 'speaking' || busy ? 'Codex is answering…' : 'Listening…') + '</span><span class="voice-actions">'
      + (busy || voice?.phase === 'speaking' ? button('quiet-btn', 'interrupt', 'Interrupt', ' data-key="interrupt"') : '') + button('btn-secondary', 'endvoice', 'End voice', ' data-key="endvoice"' + (voiceClosing ? ' disabled' : '')) + '</span></div><div class="voice-hint">Each sentence is sent when you stop talking.</div></div>' : '');
    form.hidden = talking;
    const text = held ? '' : draft;
    if (input.value !== text) { input.value = text; size(); }
    input.readOnly = initializing || Boolean(held);
    const send = $('#sendBtn', panel), stop = $('#stopBtn', panel), mic = $('#micBtn', panel);
    const stopHad = document.activeElement === stop;
    send.hidden = busy; stop.hidden = !busy; stop.disabled = current.operation?.status === 'stopping';
    if (stopHad && stop.hidden) input.focus();
    send.disabled = initializing || sending || changingConversation || uncertain || Boolean(held) || !draft.trim();
    mic.disabled = initializing || audioBusy || Boolean(voice) || changingConversation || forDocument && Boolean(recording || retainedRecording);
    const on = Boolean(recording) && !forDocument && !voice;
    mic.setAttribute('aria-pressed', String(on));
    mic.setAttribute('aria-label', on ? 'Finish dictation' : 'Dictate into field'); mic.title = on ? 'Finish dictation' : 'Speak into field';
    $('#voiceBtn', panel).disabled = initializing || changingConversation || Boolean(recording) || audioBusy || engine.audioReading || busy || uncertain;
  }
  /** The chosen objects of the sheet, by their names. */
  function objects(ids) {
    return { count: ids.length, snippet: short((note()?.named(ids) || []).join(', ')) };
  }
  /** The lines of a marked passage, only if the text on screen still holds it there. */
  const lines = (text, { start, end, text: words }) => typeof text === 'string' && text.slice(start, end) === words ? { startLine: text.slice(0, start).split('\n').length, endLine: text.slice(0, Math.max(start, end - 1)).split('\n').length } : {};
  function short(text) { const flat = text.replace(/\s+/g, ' ').trim(); return flat.length > 90 ? flat.slice(0, 90).trimEnd() + '…' : flat; }

  function render() {
    // The engine says its first state while it is being made.
    if (!engine || engine.closed) return;
    if (engine.current !== seen) { seen = engine.current; if (problem?.mute) problem = null; }
    panel.dataset.ready = String(!engine.initializing); panel.dataset.operation = engine.current.operation?.status || 'idle';
    mac.set(engine.current);
    drawChat(); drawFoot(); changed();
    // The pen of Codex, on the sheet.
    if (note) document.dispatchEvent(new CustomEvent('context-room-assistant-progress', { detail: { scopeKey, resourceId: engine.current.source.resourceId, progress: engine.current.progress } }));
  }

  // ---------- The other views, in the place of the messages ----------
  function show(next) {
    const from = view;
    view = next;
    for (const name of ['chat', 'earlier', 'tasks', 'sheet']) views(name).hidden = name !== next;
    if (from === 'sheet' && next !== 'sheet' && drawing.open) drawing.toggle(false);
    $('#convTitleBtn', panel).setAttribute('aria-expanded', String(next === 'earlier'));
    if (next === 'earlier') { drawEarlier(); run(engine.refreshHistory()); }
    if (next !== 'chat') $('button, canvas', views(next))?.focus({ preventScroll: true });
    if (next === 'chat') { bottom = true; drawChat(); if (from !== 'chat' && !touch()) input.focus(); }
  }
  function drawEarlier() {
    const list = engine.historyItems.filter(one => one.id !== engine.current.id && (one.messageCount > 0 || one.drafted));
    const off = engine.busy || engine.uncertain ? ' disabled' : '';
    paint(views('earlier'), button('quiet-btn earlier-back', 'chat', '← Back', ' data-key="back"') + (list.length ? '<div class="earlier-list">' + list.map(one => button('earlier-item', 'pick', '<span class="earlier-title">' + esc(one.question || title) + '</span><span class="earlier-meta">' + esc(when(one.updatedAt)) + (one.messageCount > 0 ? '' : ' · Not sent') + (one.proposed ? ' · Proposed change' : '') + '</span>', ' data-id="' + esc(one.id) + '" data-key="' + esc(one.id) + '"' + off)).join('') + '</div>'
      : '<div class="empty-state"><div class="empty-sub">' + (engine.historyLoading ? 'Loading…' : 'No earlier conversation about this ' + (note ? 'notebook.' : 'document.')) + '</div></div>') + (engine.historyMore ? button('quiet-btn earlier-back', 'older', 'Load older', ' data-key="older"') : ''));
  }
  function drawSheet() {
    drawing.status.textContent = !drawing.inked ? 'Draw here. The sheet is read-only context: never saved, never a file.'
      : sharing.active ? 'Codex sees this sheet with the live view. Ask it to turn the drawing into the document.' : 'Choose Share a live view to show this sheet to Codex.';
  }

  // ---------- Model ----------
  let choice = null;
  const effortsOf = id => { const listed = (engine.catalog.find(one => one.id === id)?.efforts || []).map(one => typeof one === 'string' ? one : one.reasoningEffort); return listed.length ? listed : engine.choice.efforts; };
  function drawModel() {
    if (!dialog) return;
    const { catalog, catalogLoaded } = engine;
    if (!choice || !choice.touched) choice = { model: engine.choice.model, effort: engine.choice.effort, fast: engine.choice.fast };
    const efforts = effortsOf(choice.model), offered = catalog.find(one => one.id === choice.model)?.fast === true, off = engine.busy || engine.uncertain || engine.voice ? ' disabled' : '';
    if (!efforts.includes(choice.effort)) choice.effort = efforts[0];
    paint($('.modal-body', dialog), '<div><label class="field-label" for="modelSelect">Model</label><select class="select-input" id="modelSelect" data-key="model"' + off + '>' + catalog.map(one => '<option value="' + esc(one.id) + '"' + (one.id === choice.model ? ' selected' : '') + '>' + esc(one.name || one.id) + '</option>').join('') + '</select></div>'
      + '<div><span class="field-label" id="effortLabel">Effort</span><div class="segment" role="radiogroup" aria-labelledby="effortLabel">' + efforts.map(one => button('seg-btn', 'effort', esc(capital(one)), ' role="radio" aria-checked="' + (one === choice.effort) + '" tabindex="' + (one === choice.effort ? 0 : -1) + '" data-id="' + esc(one) + '" data-key="effort ' + esc(one) + '"' + off)).join('') + '</div></div>'
      + '<div class="switch-row"><span id="fastLabel">Fast</span>' + button('switch', 'fast', '', ' role="switch" aria-labelledby="fastLabel" aria-checked="' + Boolean(choice.fast && (offered || !catalogLoaded)) + '" data-key="fast"' + (offered && !off ? '' : ' disabled')) + '</div>'
      + (offered ? '' : '<div class="modal-note">' + esc(!catalogLoaded ? 'Loading the models…' : choice.model === engine.choice.model && engine.choice.note || 'Fast is not offered for this model.') + '</div>')
      + '<div class="modal-actions">' + button('btn-yellow', 'done', 'Done', ' data-key="done"') + '</div>');
  }
  function openModel() {
    choice = null;
    dialog = document.createElement('dialog');
    dialog.className = 'conv-model talk'; dialog.setAttribute('aria-labelledby', 'modelTitle');
    dialog.innerHTML = '<div class="modal-header"><div class="modal-title" id="modelTitle">Model</div><span class="kbd">Esc</span></div><div class="modal-body"></div>';
    document.body.append(dialog);
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); else void act(event); });
    dialog.addEventListener('change', event => { if (event.target.id === 'modelSelect') { choice = { ...choice, model: event.target.value, touched: true }; drawModel(); } });
    dialog.addEventListener('keydown', event => {
      const all = [...dialog.querySelectorAll('.seg-btn')], at = all.indexOf(document.activeElement), step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dialog.close(); }
      if (at < 0 || !step) return;
      event.preventDefault();
      const to = all[(at + step + all.length) % all.length].dataset.id;
      choice = { ...choice, effort: to, touched: true }; drawModel(); $('.seg-btn[data-id="' + to + '"]', dialog)?.focus();
    });
    dialog.addEventListener('close', () => { dialog.remove(); dialog = null; if (!panel.hidden) $('#convMoreBtn', panel).focus({ preventScroll: true }); });
    drawModel(); dialog.showModal(); $('#modelSelect', dialog).focus();
    if (!engine.catalogLoaded) run(engine.connect());
  }

  // ---------- Buttons ----------
  function drawMenu() {
    const off = engine.busy || engine.uncertain || engine.sending ? ' disabled' : '';
    menu.innerHTML = item('new', 'New conversation', off) + item('earlier', 'Earlier conversations') + LINE + item('model', 'Model…') + (mac.showCurrent.hidden ? '' : item('onmac', 'Show in Codex on this Mac')) + item('tasks', 'Codex tasks on this Mac') + LINE
      + item('share', sharing.active ? 'Stop sharing source' : sharing.elsewhere ? 'Take over source sharing' : 'Share a live view') + (note ? '' : item('sketch', 'Sketch sheet'));
  }
  /** Another conversation of this document: nothing may still run in this one. */
  async function turnTo(id) {
    if (await engine.change(id) === false) { toast('Finish the dictation or the answer first.'); return false; }
    problem = null; previous = ''; show('chat'); return true;
  }
  async function begin(more = {}) {
    const { conversation: next } = await link(more, { fresh: true });
    return turnTo(next.id);
  }
  async function leaveMark() {
    const back = previous || engine.historyItems.find(one => one.id !== engine.current.id && one.messageCount > 0 && !(note ? one.source?.selection?.length : one.source?.selection))?.id;
    if (engine.busy) { toast('Codex is still working.'); return; }
    if (back) await turnTo(back); else await begin();
  }
  const ACTS = {
    close: () => hide(true),
    more: target => { drawMenu(); openMenu(target, menu); },
    chat: () => show('chat'),
    earlier: () => show(view === 'earlier' ? 'chat' : 'earlier'),
    older: () => engine.refreshHistory({ append: true }),
    pick: target => turnTo(target.dataset.id),
    new: () => engine.current.messages.length ? begin() : show('chat'),
    model: openModel,
    async onmac() { await ask('/api/assistant/conversations/' + engine.current.id + '/open-on-mac', { method: 'POST', body: {} }); toast('Shown on the Mac.'); },
    tasks: () => { if (mac.section.hidden) mac.toggle.click(); show('tasks'); },
    share: () => engine.preview.stream ? engine.preview.stop() : engine.preview.start(Boolean(engine.preview.remote?.active)),
    sketch: () => { drawing.toggle(true); drawSheet(); show('sheet'); },
    copy: target => copy(engine.current.messages.find(one => one.id === target.dataset.id)?.text || '', 'Copied answer'),
    read: target => { spoken = target.dataset.id; return engine.readAnswer(null, spoken); },
    quiet: () => engine.releaseAudio(),
    again: () => engine.submitMessage(),
    inspect: () => engine.recover(),
    takeover: () => engine.takeOver(),
    mic: () => engine.toggleDictation(),
    discard: () => engine.discardDictation(),
    recover: () => engine.recoverNativeRecording(),
    voice: () => self.talk(),
    interrupt: () => engine.interruptVoice(),
    endvoice: () => engine.endVoice(),
    stop: () => engine.stopTurn(),
    unpass: () => { engine.passage = null; input.focus(); },
    unmark: leaveMark,
    effort: target => { choice = { ...choice, effort: target.dataset.id, touched: true }; drawModel(); },
    fast: () => { choice = { ...choice, fast: !choice.fast, touched: true }; drawModel(); },
    done: () => { const { touched, ...next } = choice; dialog.close(); return touched ? engine.choose(next).then(() => toast('Model set to ' + (engine.catalog.find(one => one.id === engine.current.model)?.name || engine.current.model))) : undefined; },
  };
  async function openId(selector) {
    try {
      const found = await ask('/api/context-hub/document-resolve?' + new URLSearchParams({ selector, projectId: project, locationId: project })), anchor = found.anchor || selector.split('#')[1] || '';
      if (found.path) go(new URL(docUrl(project, found.path) + (anchor ? '#' + anchor : ''), location.href)); else toast('This document was not found.');
    } catch { toast('This document was not found.'); }
  }
  function act(event) {
    const link = event.target.closest('.msg-agent .prose a');
    if (link) {
      const anchor = link.getAttribute('href') || '';
      if (link.dataset.docLinkCr) { event.preventDefault(); void openId(link.dataset.docLinkCr); }
      else if (anchor.startsWith('#')) { event.preventDefault(); go(new URL(docUrl(project, file) + anchor, location.href)); }
      return;
    }
    const target = event.target.closest('[data-conv]');
    if (!target || target.disabled) return;
    // The review needs the width: the conversation leaves the place, its pill stays.
    if (target.dataset.conv === 'review') { if (innerWidth <= 1200) hide(); return; }
    if (target.classList.contains('menu-item')) closeMenu();
    return run(Promise.resolve().then(() => ACTS[target.dataset.conv](target)));
  }
  panel.addEventListener('click', act);
  form.addEventListener('submit', event => { event.preventDefault(); if ($('#sendBtn', panel).disabled || engine.busy) return; problem = null; bottom = true; run(engine.submitMessage()); });
  input.addEventListener('input', () => { if (waiting()) return; draft = input.value; size(); engine.typed(); });
  input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); form.requestSubmit(); } });
  const stopData = onData(() => { for (const one of engine.current.proposals || []) void readProposal(one); render(); });

  const self = {
    panel, project, file, engine, run,
    get shown() { return !panel.hidden; },
    /** Another window holds the audio, and this one asked for it. */
    get blocked() { return askedAudio || Boolean(problem?.audio); },
    get opened() { return engine.current.messages.length > 0 || Boolean(draft.trim()) || engine.busy; },
    /** Something still runs, or listens: it is not put away. */
    get live() { return engine.busy || engine.sending || engine.initializing || Boolean(engine.recording) || engine.audioBusy || Boolean(engine.voice) || engine.voiceClosing; },
    get pending() { return (engine.current.proposals || []).some(one => { const found = proposals.get(one.id)?.found; return found && !found.decision && !found.gone; }); },
    render,
    /** The page asks for the field, not for the keyboard of a tablet. */
    show({ focus = true } = {}) {
      if (panel.parentNode !== box) box.append(panel);
      const was = panel.hidden; panel.hidden = false; if (was) bottom = true;
      render(); size(); run(engine.preview.refresh());
      if (focus) (touch() ? panel : input).focus({ preventScroll: true });
    },
    /** Closed: no sound, no sharing. The turn of Codex goes on; the draft is kept. */
    async hide() {
      closeMenu(); dialog?.close(); if (view !== 'chat') show('chat'); panel.hidden = true;
      await run(Promise.all([engine.preview.stream ? engine.preview.stop() : null, engine.voice ? engine.endVoice() : engine.forDocument && engine.recording ? null : engine.releaseAudio()]));
    },
    /** `false`: a message waits for the Mac, its passage cannot change. */
    point(passage) {
      if (engine.sendRequest || engine.sending) { toast('Your last message is not confirmed yet.'); return false; }
      engine.passage = passage; return true;
    },
    /** The marked lines, and the strokes on them, open a conversation of their own. */
    async mark(selection, annotation) {
      if (engine.busy || engine.uncertain || engine.sending) { toast('Codex is still working. Your marks are kept.'); return false; }
      const from = engine.current.source.selection ? previous : engine.current.id;
      if (!await begin({ selection, annotation })) return false;
      previous = from; return true;
    },
    /** Other objects of the notebook: another conversation, the last one about them if there is one. */
    async about(ids) {
      const { source: now, id } = engine.current;
      if (now.selection?.length === ids.length && ids.every(one => now.selection.includes(one))) return true;
      if (engine.busy || engine.uncertain || engine.sending) { toast('Codex is still working.'); return false; }
      const from = now.selection?.length ? previous : id, { conversation: next } = await link({ selection: ids }, { scopeKey });
      if (!await turnTo(next.id)) return false;
      previous = from; return true;
    },
    talk(primed = null) {
      if (engine.busy) toast('Codex is still working.');
      const end = () => { if (primed && primed.state !== 'closed') return primed.close(); };
      return run(engine.startVoice(primed).finally(end));
    },
    /** Escape: first what is open in the panel. */
    escape() { if (dialog) { dialog.close(); return true; } if (view !== 'chat') { show('chat'); return true; } if (panel.hidden || !panel.contains(document.activeElement)) return false; hide(true); return true; },
    // The panel goes at once: the engine saves the draft and closes the voice after it, which can take a while.
    async dispose() { stopData(); dialog?.close(); mac.dispose(); const over = engine.dispose(); panel.remove(); await over; },
  };
  box.append(panel);
  run(engine.preview.refresh());
  await engine.start();
  return self;
}

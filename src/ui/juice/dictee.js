/** Juice — « Dictate text »: words for the document itself. They are read again and corrected here, then added at its end.
 * The microphone, the recording that is kept and the transcription are those of the conversation of this document. */
import { $, paint, toast } from './socle.js';

const button = (cls, act, text) => '<button type="button" class="' + cls + '" data-dictate="' + act + '" data-key="' + act + '">' + text + '</button>';
const clock = seconds => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');

export function open({ main, reach, subject, close }) {
  const wrap = document.createElement('div'), box = document.createElement('div');
  wrap.className = 'dictate-bar-wrap talk'; box.className = 'dictate-bar'; box.tabIndex = -1;
  box.setAttribute('role', 'region'); box.setAttribute('aria-label', 'Dictation');
  wrap.append(box); main.append(wrap);
  let talk = null, engine = null, state = '', since = 0, timer = 0, closed = false, busy = false;

  /** Gives the end of what was running: a microphone never stays open without its bar. */
  function shut() {
    if (closed) return;
    closed = true; clearInterval(timer);
    const had = wrap.contains(document.activeElement);
    wrap.remove();
    if (had) main.focus({ preventScroll: true });
    if (!engine?.forDocument) return;
    if (engine.recording) return talk.run(engine.toggleDictation()).then(() => { if (engine.dictated || engine.retainedRecording) toast('Your dictation is kept. Choose Dictate text in that document to read it again.'); });
    if (engine.audioBusy && !engine.retainedRecording) return talk.run(engine.releaseAudio());
  }
  function leave() { shut(); close(); }
  function tick() {
    const seconds = since ? Math.floor((Date.now() - since) / 1000) : 0, said = $('.dictate-time', box);
    if (said) said.textContent = clock(seconds);
    box.querySelectorAll('.level-bar').forEach((bar, i) => { bar.style.height = (seconds ? 5 + (seconds * 7 + i * 5) % 10 : [6, 12, 9, 14, 7][i]) + 'px'; });
  }
  function draw() {
    if (closed || !engine) return;
    const next = engine.recording ? 'listening' : engine.dictated && !engine.audioBusy ? 'text' : engine.retainedRecording && !engine.audioBusy ? 'kept' : engine.audioBusy ? engine.retainedRecording ? 'writing' : 'starting' : talk.blocked ? 'taken' : busy ? state : 'over';
    if (next === 'over') { if (state && state !== 'text') leave(); return; }
    if (next === state) return;
    const first = !state; state = next;
    if (next === 'listening') { since = Date.now(); timer = setInterval(tick, 1000); } else { clearInterval(timer); since = 0; }
    paint(box, next === 'listening' || next === 'starting' ? '<div class="dictate-row"><span><span class="level-meter" aria-hidden="true">' + '<span class="level-bar"></span>'.repeat(5) + '</span><span role="status">' + (next === 'starting' ? 'Opening the microphone…' : 'Listening…') + '</span><span class="dictate-time">0:00</span></span>' + button('btn-secondary', 'finish', 'Finish') + '</div>'
      : next === 'writing' ? '<div class="dictate-row"><span role="status">Writing it down…</span></div>'
      : next === 'taken' ? '<div class="dictate-row"><span role="status">Another window uses the microphone.</span><span>' + button('quiet-btn', 'close', 'Close') + button('btn-secondary', 'takeover', 'Take over audio') + '</span></div>'
      : next === 'kept' ? '<div class="dictate-row"><span role="status">Your recording is kept.</span><span>' + button('quiet-btn', 'discard', 'Discard dictation') + button('btn-secondary', 'retry', 'Retry dictation') + '</span></div>'
      : '<textarea class="dictate-textarea" aria-label="Dictated text" rows="3"></textarea><div class="dictate-row is-end">' + button('quiet-btn', 'drop', 'Discard') + button('btn-secondary', 'add', 'Add to the document') + '</div>');
    tick();
    const area = $('textarea', box);
    if (area) { area.value = engine.dictated; area.focus({ preventScroll: true }); area.setSelectionRange(area.value.length, area.value.length); }
    else if (first || wrap.contains(document.activeElement) || document.activeElement === document.body) ($('button', box) || box).focus({ preventScroll: true });
  }
  async function add() {
    const words = $('textarea', box).value.trim(), page = subject();
    if (busy || !page?.append) { if (!busy) toast('This document cannot be changed now.'); return; }
    if (!words) { engine.dictated = ''; leave(); return; }
    busy = true;
    try {
      // From here the text belongs to the editor: it keeps it until its save is confirmed.
      const saved = await page.append(words);
      if (saved === null) return;
      engine.dictated = ''; leave();
      if (saved) toast('Added to the document');
    } finally { busy = false; }
  }
  async function takeover() {
    busy = true;
    try { await engine.takeOver(null, ''); } finally { busy = false; }
    await begin();
  }
  async function begin() {
    await engine.toggleDictation({ document: true });
    // The bar was closed while the microphone was being opened.
    if (closed && engine.recording && engine.forDocument) await engine.releaseAudio();
  }
  const DOES = { close: leave, takeover, finish: () => engine.toggleDictation(), retry: () => engine.toggleDictation(), discard: () => engine.discardDictation(), drop: () => { engine.dictated = ''; leave(); }, add };
  box.addEventListener('click', event => { const act = event.target.closest('[data-dictate]')?.dataset.dictate; if (act && engine) void talk.run(Promise.resolve(DOES[act]()).then(draw)); });
  box.addEventListener('input', event => { if (event.target.matches('textarea')) engine.dictated = event.target.value; });

  const started = reach().then(async made => {
    if (!made || closed) { leave(); return; }
    talk = made; engine = made.engine;
    // Words of this document are still being taken or written down: the bar comes back to them.
    if (engine.forDocument && (engine.recording || engine.audioBusy || engine.retainedRecording) || engine.dictated) { draw(); return; }
    if (engine.voice || engine.recording || engine.audioBusy || engine.retainedRecording) { toast('Finish the dictation of the conversation first.'); leave(); return; }
    await talk.run(begin());
    draw();
  });
  return { started, draw, close: shut, escape() { if (state !== 'listening') return false; void talk.run(engine.toggleDictation()); return true; } };
}

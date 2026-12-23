/** Juice — « Mark a passage »: drawing on the text, or a tap on a paragraph. The marks and their lines open a conversation of their own.
 * Nothing is written in the document. */
import { passageSnapshot } from '/assets/ui/assistant-observation.mjs';
import { $, esc, paint, sheet, toast } from './socle.js';
import { slice } from './parler.js';

const LIMIT = 12000;
export function open({ about, main, reach, subject, close, show }) {
  const prose = $(about.prose), scroller = $('.main-scroll', main), bar = document.createElement('div'), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const nodes = () => [...prose.querySelectorAll('[data-line-number]')], button = (cls, act, text, more = '') => '<button type="button" class="' + cls + '" data-mark="' + act + '" data-key="' + act + '"' + more + '>' + text + '</button>';
  /** Each mark: its points from the corner of the text, and the lines it touches. A tap has no point. */
  let marks = [], drawing = null, closed = false, busy = false;
  bar.className = 'is-mark-bar talk'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Marking');
  svg.setAttribute('class', 'mark-svg'); svg.setAttribute('aria-hidden', 'true');
  main.insertBefore(bar, scroller); prose.append(svg); prose.classList.add('is-marking');

  const lines = () => { const all = marks.flatMap(mark => mark.lines); return all.length ? { startLine: Math.min(...all), endLine: Math.max(...all) } : null; };
  function draw() {
    if (closed) return;
    // The text was drawn again, or it is another version: marks made on the old one mean nothing.
    if (subject()?.text !== about.text || !prose.isConnected || prose.hidden) { toast('The document changed. Mark the passage again.'); leave(); return; }
    if (svg.parentNode !== prose) prose.append(svg);
    const at = lines(), touch = matchMedia('(pointer: coarse)').matches, name = at && (at.startLine === at.endLine ? 'line ' + at.startLine : 'lines ' + at.startLine + '–' + at.endLine);
    paint(bar, '<span class="mark-bar-text" role="status">' + (innerWidth < 520 ? 'Touch a paragraph.' : touch ? 'Draw with the pen, or touch a paragraph. A finger scrolls.' : 'Draw over a passage with the pen or the mouse. A finger scrolls.') + '</span><span class="mark-bar-actions">'
      + button('quiet-btn', 'clear', 'Clear', at ? '' : ' disabled') + button('btn-secondary', 'discuss', 'Discuss ' + esc(name || 'lines'), at && !busy ? '' : ' disabled') + button('quiet-icon-btn', 'close', '×', ' aria-label="Close marking" title="Close marking"') + '</span>');
    const on = new Set(marks.filter(mark => !mark.points).flatMap(mark => mark.lines));
    for (const node of nodes()) node.classList.toggle('is-highlighted', on.has(Number(node.dataset.lineNumber)));
    svg.innerHTML = [...marks.map(mark => mark.points), drawing?.points].filter(Boolean).map(points => '<path d="M' + points.map(point => point.map(Math.round).join(' ')).join('L') + (points.length > 1 ? '' : 'l.01 0') + '"/>').join('');
  }
  function shut() {
    if (closed) return;
    closed = true; bar.remove(); svg.remove(); prose.classList.remove('is-marking');
    for (const node of nodes()) node.classList.remove('is-highlighted');
    for (const [target, name, listener, options] of heard) target.removeEventListener(name, listener, options);
  }
  function leave() { shut(); close(); main.focus({ preventScroll: true }); }
  const from = event => { const at = prose.getBoundingClientRect(); return [event.clientX - at.left, event.clientY - at.top]; };
  /** The lines under a mark; between two lines, the nearest one. */
  function under(points) {
    const at = prose.getBoundingClientRect(), rows = nodes().map(node => ({ n: Number(node.dataset.lineNumber), box: node.getBoundingClientRect() })).filter(row => row.box.height), ys = points.map(point => point[1] + at.top), top = Math.min(...ys), bottom = Math.max(...ys);
    // A mark drawn by hand goes a little over the lines around it: the middle of a line counts.
    const hit = rows.filter(({ box }) => { const middle = (box.top + box.bottom) / 2; return middle >= top && middle <= bottom || box.top <= top && box.bottom >= bottom; });
    if (hit.length) return hit.map(row => row.n);
    const near = rows.sort((a, b) => Math.abs((a.box.top + a.box.bottom) / 2 - (top + bottom) / 2) - Math.abs((b.box.top + b.box.bottom) / 2 - (top + bottom) / 2))[0];
    return near ? [near.n] : [];
  }
  const DOES = {
    clear() { marks = []; draw(); },
    close: leave,
    async discuss() {
      const at = lines(), { start, end } = slice(about.text, at.startLine, at.endLine), text = about.text.slice(start, end);
      if (text.length > LIMIT) { toast('This passage is too long. Mark less text.'); return; }
      busy = true; draw();
      try {
        const strokes = marks.map(mark => mark.points).filter(Boolean), touched = nodes().filter(node => { const n = Number(node.dataset.lineNumber); return n >= at.startLine && n <= at.endLine; });
        const heading = nodes().filter(node => node.dataset.headingId && Number(node.dataset.lineNumber) <= at.startLine).at(-1)?.textContent.trim().slice(0, 400);
        const annotation = strokes.length ? { image: passageSnapshot({ body: prose, lines: touched, strokes }), ...(heading ? { section: heading } : {}) } : undefined;
        const talk = await reach();
        if (!talk || closed) return;
        if (!await talk.mark({ start, end, text }, annotation)) return;
        shut(); close(true); await show();
      } catch (error) { toast(error.message || 'Not loaded. Check the connection and try again.'); } finally { busy = false; draw(); }
    },
  };
  const down = event => {
    if (event.button || event.pointerType === 'touch') return;
    event.preventDefault();
    drawing = { id: event.pointerId, points: [from(event)], x: event.clientX, y: event.clientY };
    try { prose.setPointerCapture(event.pointerId); } catch { /* the pen left at once */ }
  }, move = event => {
    if (drawing?.id !== event.pointerId) return;
    drawing.points.push(...(event.getCoalescedEvents?.() || []).map(from), from(event)); draw();
  }, up = event => {
    if (drawing?.id !== event.pointerId) return;
    const { points } = drawing; drawing = null;
    const far = points.some(point => Math.hypot(point[0] - points[0][0], point[1] - points[0][1]) >= 10);
    if (far) { const hit = under(points); if (hit.length) marks.push({ points, lines: hit }); }
    drawn = far; draw();
  };
  let drawn = false;
  // A tap, with a finger or a click: the paragraph under it, or not any more.
  const click = event => {
    event.preventDefault(); event.stopPropagation();
    if (drawn) { drawn = false; return; }
    // The click comes from the text as a whole, which holds the pointer: the paragraph is the one under the point.
    const node = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-line-number]'), n = node && Number(node.dataset.lineNumber);
    if (!n) return;
    const same = marks.findIndex(mark => !mark.points && mark.lines.includes(n));
    if (same >= 0) marks.splice(same, 1); else marks.push({ points: null, lines: [n] });
    draw();
  };
  // The pen draws; a finger moves the page.
  const still = event => { if (drawing || [...event.changedTouches].some(touch => touch.touchType === 'stylus')) event.preventDefault(); };
  const cancel = event => { if (drawing?.id === event.pointerId) { drawing = null; draw(); } };
  const heard = [[prose, 'pointerdown', down], [prose, 'pointermove', move], [prose, 'pointerup', up], [prose, 'pointercancel', cancel], [prose, 'click', click, true], [prose, 'touchstart', still, { passive: false }], [prose, 'touchmove', still, { passive: false }], [window, 'resize', draw]];
  for (const [target, name, listener, options] of heard) target.addEventListener(name, listener, options);
  bar.addEventListener('click', event => { const act = event.target.closest('[data-mark]')?.dataset.mark; if (act) void DOES[act](); });
  getSelection().removeAllRanges();
  draw();
  $('[data-mark="close"]', bar)?.focus({ preventScroll: true });
  return { started: sheet('parler'), draw, close: shut, escape() { leave(); return true; } };
}

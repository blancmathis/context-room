/* The conversation asked by the tablet application.
 * On the tablet the notebook is drawn by the application, not by a page: it shows this page over its drawing only to talk about that notebook.
 * The panel is the one of the classic page, which the application already knows; the drawing it is about is not in this page. */
import { api, hubId, refreshHub } from './socle.js';
import { scopeOf } from './parler.js';
import { openConversation } from '/assets/ui/assistant.mjs';

const VIEW = 'context-room-native-conversation', HOST = 'assistant-native-host';
/** The names of the classic colours, given by those of this page. */
const COLOURS = { '--text': 'ink-primary', '--muted': 'ink-secondary', '--panel': 'bg-row', '--panel-strong': 'bg-canvas', '--control-line': 'line-panel', '--accent': 'ink-primary', '--danger': 'state-red-ink' };
let turn = 0, shown = null;

function view(on) {
  document.body.classList.toggle(VIEW, on);
  if (on) return;
  for (const host of document.querySelectorAll('.' + HOST)) host.classList.remove(HOST);
  // The panel keeps its draft; it does not stay over a page that has its own.
  if (shown) shown.panel.hidden = true;
}
window.setContextRoomNativeConversationView = enabled => { turn++; view(enabled === true); };

export async function openNative(target) {
  const app = window.ContextRoomNativeOwner;
  if (!app || !window.state.ownerMutationNonce) throw new Error('Open Context Room on this tablet first, then the conversation of the notebook.');
  if (target?.kind !== 'notebook' || !target.projectId || !target.resourceId || !target.path || !Array.isArray(target.selection)) throw new Error('This notebook is not known here.');
  const mine = ++turn, { projectId, resourceId, path, revision, locationRevision, selection } = target;
  view(false);
  if (!hubId()) await refreshHub();
  if (!hubId()) throw new Error('Context Room does not answer. Open the conversation again.');
  const parent = [...document.querySelectorAll('dialog[open]')].at(-1) || document.body;
  const here = () => app.active && document.body.classList.contains(VIEW);
  const talk = await openConversation({
    api: (address, options) => api(address, { ...options, project: projectId }), scopeKey: scopeOf(projectId), parent,
    source: { kind: 'notebook', resourceId, path, revision, locationRevision, selection },
    mode: ['dictate', 'voice'].includes(target.mode) ? target.mode : 'text',
    captureSource: source => here() ? app.observation({ projectId, source }) : undefined,
    onState: state => here() ? app.conversationState({ ...state, projectId }) : undefined,
  });
  shown = talk;
  for (const [name, own] of Object.entries(COLOURS)) talk.panel.style.setProperty(name, 'var(--' + own + ')');
  // The person went back to the drawing meanwhile.
  if (mine !== turn) { if (!document.body.classList.contains(VIEW)) talk.panel.hidden = true; return false; }
  parent.classList.add(HOST);
  view(true);
  talk.notifyState();
  return true;
}

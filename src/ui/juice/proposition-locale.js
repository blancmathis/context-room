/** Juice — where a proposal comes from: an agent of this device. The screen (proposition.js) only knows what this file gives back;
 * the server stays the only judge. Versions are bytes in base64, or null when the file does not exist on that side. */
import { api, hub } from './socle.js';

/** `project`: the folder that holds the proposal. */
export function open(project, proposal) {
  const ask = (route, more) => api('/api/docqa/' + route + '?' + new URLSearchParams({ proposal, ...more }), { project });
  const send = (route, body) => api('/api/docqa/' + route, { method: 'POST', project, body: { proposal, ...body } });
  const shape = ({ revision, changes, settledFiles }) => ({
    revision, files: changes.map(({ path, kind, decision }) => ({ path, kind, decision: decision?.status || '' })),
    closed: settledFiles && Object.entries(settledFiles).map(([path, entry]) => ({ path, reason: entry.reason, at: entry.at })),
  });
  return {
    origin: 'Proposal from an agent',
    /** The whole proposal, or null: it does not wait for a decision any more. */
    async list() {
      const found = (await api('/api/docqa/local-proposals', { project })).proposals.find(one => one.id === proposal);
      return found ? { title: found.title, why: found.description || '', at: found.submittedAt || '', ...shape(found) } : null;
    },
    file: path => ask('local-proposal-file', { path }),
    /** Which blocks only moved from one file to another. */
    moves: () => ask('local-proposal-blocks'),
    checks: path => ask('document-checks', { path }),
    /** A picture or a style that a page of the proposal uses, in its own version. */
    resource: (path, side, revision) => ask('local-proposal-resource', { path, side, revision }),
    /** `corrected`: { content } or { contentBase64 }, the version of the person. */
    decide: async (path, decision, expectedRevision, corrected = {}) => shape(await send('local-proposal-decision', { path, decision, expectedRevision, ...corrected })),
    /** The file of the project changed: it takes the place of the accepted version. `settled`: the two are the same already. */
    compare: async (path, expectedRevision) => { const answer = await send('local-proposal-rebase', { path, expectedRevision }); return { ...shape(answer), settled: answer.settled }; },
    /** Its row in the lists of the app: { id, token }. */
    row() {
      const one = (hub.value?.items || []).find(item => item.type === 'local-proposal' && item.proposalId === proposal && item.projectId === project);
      return one && { id: one.id, token: one.revisionToken };
    },
  };
}

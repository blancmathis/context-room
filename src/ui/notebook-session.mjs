/** One opened notebook without a page around it: cache, outbox, images, export, submission.
 * The classic editor and the Juice sheet draw their own controls on it. */
import { NotebookClient, IndexedNotebookStorage, adoptNotebookCacheAliases, notebookAbsent, notebookBrowserIdentity, notebookHttpTransport } from '../notebook_client.mjs';
import { normalizeNotebookDocument, notebookPath, NOTEBOOK_VERSION } from '../notebook_protocol.mjs';
import { notebookSvg, notebookBounds, notebookPdf } from '../notebook_render.mjs';
import { notebookDownload } from './notebook-download.mjs';
import { safeFileBase } from './file-names.mjs';

export function notebookBase64(bytes) { let text = ''; for (let offset = 0; offset < bytes.length; offset += 8192) text += String.fromCharCode(...bytes.subarray(offset, offset + 8192)); return btoa(text); }
/** The person threw this correction away: its cache starts again from the version under review. */
export async function forgetNotebookReview(reviewKey) {
  const storage = new IndexedNotebookStorage();
  try {
    for (const { key } of await storage.list()) {
      let account; try { account = JSON.parse(key)[1]; } catch { continue; }
      if (account !== 'review:' + reviewKey) continue;
      const state = await storage.read(key);
      await storage.commit(key, state.version, { metadata: {}, deleteOperations: state.operations.map(one => one.operationId) });
    }
  } finally { await storage.close(); }
}
async function metadata(storage, key, update) { for (let n = 0; n < 8; n++) { const state = await storage.read(key); try { await storage.commit(key, state.version, { metadata: update(state.metadata) }); return; } catch (error) { if (error.code !== 'notebook_cache_conflict') throw error; } } throw new Error('The local notebook cache is busy.'); }
const fileTitle = path => path.split('/').pop().replace(/\.crnb$/i, '');

/** existing: a notebook that is neither on the Mac nor in the cache is an error, never a new notebook.
 * unsure: the Mac could not say whether this path holds a notebook; only one already known by this device opens.
 * api and scopeKey must be captured from the exact project/location BEFORE navigation can change.
 * on.change(view), on.error(error, source), on.synced(ok): the page around it. */
export async function openNotebookSession({ api, path, resourceId, title, scopeKey, fixedSnapshot = null, reviewKey = '', createOnly = false, existing = false, unsure = false, newId, beforePresent, offlineCapabilities = null, cacheServerId = '', browserDeviceId = document.querySelector('meta[name="context-room-browser-device"]')?.content || '' }, on) {
  if (path) notebookPath(path);
  const storage = new IndexedNotebookStorage(), browserId = await notebookBrowserIdentity(storage);
  const request = (url, options = {}) => api(url, { ...options, headers: { ...options.headers, 'x-context-room-notebook-client': browserId } });
  const capKey = '@notebook-capabilities:' + String(scopeKey || location.origin) + (browserDeviceId ? ':pairing:' + browserDeviceId : '');
  let capabilities, offlineError = null;
  try {
    capabilities = await request('/api/notebooks/capabilities');
    if (capabilities.protocolVersion !== NOTEBOOK_VERSION || !capabilities.serverId) throw new Error('This server does not support the current notebook protocol.');
    await metadata(storage, capKey, () => ({ capabilities }));
  } catch (error) {
    capabilities = offlineCapabilities || (await storage.read(capKey)).metadata.capabilities; offlineError = error;
    if (!capabilities) { await storage.close(); throw new Error('Load this exact location once while connected before using its notebook cache. ' + error.message); }
  }
  // One request per 16 operations: a stroke otherwise waits a round trip per operation on a tablet link.
  const actor = capabilities.actor || { kind: 'human', id: browserId }, transport = notebookHttpTransport(request, actor, { batch: Array.isArray(capabilities.operations) && capabilities.operations.includes('batch') });
  const accountId = reviewKey ? 'review:' + reviewKey : capabilities.accountId || 'local-owner';
  await adoptNotebookCacheAliases(storage, { capabilities, accountId, deviceId: browserId });
  const entries = await storage.list();
  const owned = (entry, serverId) => { try { const [server, account, device] = JSON.parse(entry.key); return server === serverId && account === accountId && device === browserId; } catch { return false; } };
  const sameResource = entry => resourceId ? entry.snapshot.resourceId === resourceId : entry.snapshot.locator.path === path;
  // A chosen recovery cache that could not move (a newer cache holds the current key) opens as itself.
  const serverId = cacheServerId && cacheServerId !== capabilities.serverId && (capabilities.serverIdAliases || []).includes(cacheServerId)
    && entries.some(entry => owned(entry, cacheServerId) && sameResource(entry)) ? cacheServerId : capabilities.serverId;
  const matches = entries.filter(entry => owned(entry, serverId));
  const cached = matches.find(sameResource);
  let snapshot = fixedSnapshot, createOffline = false;
  if (fixedSnapshot) {
    const document = normalizeNotebookDocument(fixedSnapshot);
    snapshot = { protocolVersion: NOTEBOOK_VERSION, resourceId: document.id, document, locator: { path, revision: reviewKey }, sequence: 0, revision: document.revision, tombstones: {}, accepted: false };
  } else if (!offlineError) {
    const known = resourceId || unsure && cached?.snapshot.resourceId;
    try {
      if (unsure && !known) throw new Error('The Mac could not say whether this notebook exists. Nothing was created.');
      snapshot = known ? await transport.scene(known) : await transport.open({ protocolVersion: NOTEBOOK_VERSION, id: cached?.snapshot.resourceId || newId || crypto.randomUUID(), path, title: title || fileTitle(path), ...(createOnly ? { createOnly: true } : {}) });
    } catch (error) { offlineError = error; }
  }
  if (!snapshot && cached) snapshot = cached.snapshot;
  if (!snapshot) {
    if (!path || existing || offlineError?.status && offlineError.status < 500) { await storage.close(); throw offlineError || new Error('This notebook has not been cached.'); }
    resourceId ||= crypto.randomUUID(); createOffline = true;
  } else { resourceId = snapshot.resourceId; path = snapshot.locator.path; }
  if (beforePresent && !beforePresent(snapshot)) { await storage.close(); throw Object.assign(new Error('The display request changed before the notebook was ready.'), { code: 'device_navigation_cancelled' }); }

  const scope = { serverId, accountId, deviceId: browserId, resourceId }, failedLocalWork = [];
  let view = null, closed = false, syncing = false, authBlocked = false, absent = false, timer, safe = 0, slow = 0, nextAt = 0;
  const client = new NotebookClient({ storage, transport, scope, actor, onChange: next => { if (!next || closed) return; view = next; return on.change(next); } });
  const setMetadata = fields => client.change(state => ({ metadata: { ...state.metadata, ...fields } }));
  const refused = error => { absent = error.status === 404 || notebookAbsent(error); return !absent && [401, 403, 410].includes(error.status); };
  const awake = () => { if (document.visibilityState === 'visible' && Date.now() >= nextAt) void sync(); };

  async function enqueue(edits, options) {
    const retained = { edits: structuredClone(edits), options: structuredClone(options || {}) };
    try { const receipt = await client.enqueue(edits, options); void sync(); return receipt; }
    catch (error) { failedLocalWork.push({ ...retained, error: error.message }); throw error; }
  }
  async function sync(explicit = false) {
    if (reviewKey || closed || syncing || authBlocked && !explicit) return;
    syncing = true; let done = false;
    try {
      if (explicit) { const cap = await request('/api/notebooks/capabilities'); if (cap.serverId !== scope.serverId && !cap.serverIdAliases?.includes(scope.serverId) || (cap.accountId || 'local-owner') !== scope.accountId) throw new Error('A different canonical location answered. The old cache is retained.'); authBlocked = false; }
      await client.flush(); done = true; absent = false; slow = nextAt = 0;
    } catch (error) {
      if (refused(error)) authBlocked = true;
      // The Mac answers no: it is not asked again at each beat.
      if (error.status) { slow = Math.min(8000, slow * 2 || 2000); nextAt = Date.now() + slow; }
      if (!closed && (explicit || error.code && !['network'].includes(error.code))) on.error(error, 'connection');
    }
    finally { syncing = false; on.synced(done); }
  }
  /** Shows the scene, then keeps it in step with the Mac. ready(state): the saved view, text draft and first image, before the first automatic sync. */
  async function begin(ready) {
    if (createOffline) await client.createOffline({ path, title: title || fileTitle(path) });
    else if (!cached || !reviewKey) await client.initialize(snapshot);
    else await client.notify();
    if (offlineError && !reviewKey) { await setMetadata({ offline: true }); authBlocked = refused(offlineError); on.error(offlineError, 'connection'); await client.notify(); }
    if (!reviewKey) await setMetadata({ reopen: { version: 1, scopeKey, browserDeviceId, capabilities: serverId === capabilities.serverId ? capabilities : { ...capabilities, serverId }, transport: capabilities.reviewAuthority === 'unavailable' ? 'drawing' : 'owner' } });
    await ready(await client.state());
    if (closed) return;
    timer = setInterval(awake, 900); void sync();
  }
  /** A text is saved letter by letter: a reload brings back the draft. */
  const saveTextDraft = draft => client.exclusive(() => setMetadata({ textDraft: draft }));
  async function putText({ object, x, y, text, color, fontSize = 20 }) {
    const id = object?.id || crypto.randomUUID();
    await enqueue([object ? { kind: 'patch', id, expectedRevision: object.revision, patch: { text } } : { kind: 'put', id, expectedRevision: 0, object: { id, type: 'text', x, y, text, color, fontSize } }], { gestureId: crypto.randomUUID() });
    await saveTextDraft(null); return id;
  }
  /** at: the sheet point of a movable image. Without it the image is the background: its pixel size at (0, 0), locked. */
  async function addImage(file, at = null) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) throw new Error('Choose a PNG, JPEG or WebP image no larger than 12 MiB. The original is unchanged.');
    const bitmap = await createImageBitmap(file); const size = { width: bitmap.width, height: bitmap.height }; bitmap.close(); if (size.width * size.height > 16_000_000) throw new Error('This image exceeds the 16 million pixel rendering limit.');
    const bytes = new Uint8Array(await file.arrayBuffer()), digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), assetId = [...digest].map(value => value.toString(16).padStart(2, '0')).join('');
    const asset = { mimeType: file.type, data: notebookBase64(bytes), assetId };
    try { await client.enqueueAsset(asset); } catch (error) { failedLocalWork.push({ asset, error: error.message }); throw error; }
    const id = crypto.randomUUID(), scale = Math.min(1, 800 / size.width, 600 / size.height);
    await enqueue([{ kind: 'put', id, expectedRevision: 0, object: { id, type: 'image', asset: assetId, ...(at ? { ...at, width: size.width * scale, height: size.height * scale } : { x: 0, y: 0, ...size, locked: true }) } }], { gestureId: crypto.randomUUID() });
    return id;
  }
  async function exportRecovery(surface) {
    await surface.settle().catch(() => {}); const recovery = await client.exportRecovery(), count = failedLocalWork.length;
    await notebookDownload(JSON.stringify({ ...recovery, failedLocalWork, failedStrokes: surface.failedStrokes, inProgress: surface.gesture?.stroke.recovery() || surface.failedStroke || null }, null, 2), 'context-room-notebook-recovery.json');
    safe = count;
  }
  // Exports are named by the notebook's title; the path may be an identifier.
  async function exportDrawing(format) {
    const current = (await client.view()).document, base = safeFileBase(current.title) || fileTitle(path);
    const save = async (data, type) => { await notebookDownload(data, base + '.' + format, type); return base + '.' + format; };
    if (format === 'crnb') return save(JSON.stringify(normalizeNotebookDocument(current)) + '\n', 'application/vnd.context-room.notebook+json');
    const svg = notebookSvg(current);
    if (format === 'svg') return save(svg, 'image/svg+xml');
    const image = new Image(), url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      image.src = url; await image.decode(); const b = notebookBounds(current), scale = Math.min(1, 16384 / b.width, 16384 / b.height, Math.sqrt(16_000_000 / (b.width * b.height)));
      const output = document.createElement('canvas'); output.width = Math.max(1, Math.ceil(b.width * scale)); output.height = Math.max(1, Math.ceil(b.height * scale)); output.getContext('2d').drawImage(image, 0, 0, output.width, output.height);
      const pdf = format === 'pdf', blob = await new Promise(resolve => pdf ? output.toBlob(resolve, 'image/jpeg', .92) : output.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error((pdf ? 'PDF' : 'PNG') + ' export failed; editable source remains available.');
      const bytes = await blob.arrayBuffer();
      return await (pdf ? save(notebookPdf({ jpeg: new Uint8Array(bytes), width: output.width, height: output.height, title: current.title || base }).buffer, 'application/pdf') : save(bytes, 'image/png'));
    }
    finally { URL.revokeObjectURL(url); }
  }
  /** The exact Shared destination, checked before a proposal can go there. */
  async function sharedTarget() {
    const response = await request('/api/notebooks/shared-target?resourceId=' + encodeURIComponent(resourceId));
    if (response.resourceId !== resourceId || !response.target?.repositoryIdentity || !response.target?.repositoryPath) throw new Error('The exact Shared destination is unavailable. Your notebook remains local.');
    return response.target;
  }
  /** Sends one frozen revision to the review queue. It never accepts anything. */
  async function submit({ destination, target, accepted = () => {} }) {
    const current = await client.view(); if (current.conflicts.length || failedLocalWork.length > safe) throw new Error('Resolve or export retained conflicts before submitting.');
    if (current.pending || current.offline || authBlocked) throw new Error('Wait for a canonical receipt before submitting this exact scene.');
    // Persist the submission id BEFORE transmission. An uncertain response resumes this same intent.
    let intent = (await client.state()).metadata.submissionIntent;
    if (!intent) {
      if (destination === 'shared' && !target) throw new Error('Wait for the exact Shared destination before submitting.');
      intent = { protocolVersion: NOTEBOOK_VERSION, resourceId, operationId: crypto.randomUUID(), expectedRevision: current.revision, locationRevision: current.locator.revision, scope: destination, title: current.document.title };
      if (intent.scope === 'shared') intent.target = structuredClone(target);
      await setMetadata({ submissionIntent: intent });
    } else if (intent.scope !== destination) {
      throw new Error('A previous submission is awaiting its receipt. Select its original ' + intent.scope + ' destination to resume it.');
    }
    const receipt = await transport.post('submit', intent);
    if (receipt.status !== 'submitted' || receipt.resourceId !== resourceId) throw new Error('No valid submission receipt was received. Its original request is retained.');
    await setMetadata({ submissionIntent: null, lastSubmission: receipt });
    await accepted(receipt); await client.refresh();
  }
  /** The corrected bytes of a frozen review. */
  async function correction() {
    const current = await client.view(); if (current.conflicts.length || failedLocalWork.length > safe) throw new Error('Resolve or export retained conflicts before submitting.');
    return notebookBase64(new TextEncoder().encode(JSON.stringify(normalizeNotebookDocument(current.document)) + '\n'));
  }
  /** Stops at once; the promise ends when the operations in flight are settled. The cache is never deleted. */
  function stop() {
    closed = true; clearInterval(timer); client.close();
    /** limit: how long a Mac that does not answer is waited for; what it did not take is in the cache. */
    return async (limit = 0) => {
      await client.serial;
      const sent = Promise.resolve(client.flushing).catch(() => {});
      await (limit ? Promise.race([sent, new Promise(done => setTimeout(done, limit))]) : sent);
      await storage.close();
    };
  }
  return { path, resourceId, title: snapshot?.document.title || title, scope, scopeKey, browserDeviceId, capabilities, client, request, failedLocalWork, setMetadata, enqueue, sync, awake, begin, saveTextDraft, putText, addImage, exportRecovery, exportDrawing, sharedTarget, submit, correction, stop,
    /** Work that only this window holds, and that no recovery file has. */
    get atRisk() { return failedLocalWork.length > safe; },
    get view() { return view; }, get authBlocked() { return authBlocked; }, get absent() { return absent; },
    /** The exact scene that a conversation or a review speaks about. */
    binding: selection => ({ resourceId, path, revision: view.revision, locationRevision: view.locator.revision, selection: [...selection] }) };
}

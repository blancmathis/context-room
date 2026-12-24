/** Explicit public client modules, served by the existing guarded HTTP runtime. */
export const NOTEBOOK_WEB_ASSETS = new Map([
  ...['notebook_client', 'notebook_protocol', 'notebook_geometry', 'notebook_gestures', 'notebook_ink', 'notebook_render', 'qr_code'].map(name => ['/assets/' + name + '.mjs', { file: name + '.mjs', type: 'text/javascript; charset=utf-8' }]),
  ...['notebook-canvas', 'notebook-editor', 'notebook-session', 'notebook-review', 'notebook-views', 'assistant', 'assistant-engine', 'assistant-drafts', 'assistant-audio', 'assistant-observation', 'assistant-legacy', 'assistant-mac', 'assistant-recordings', 'notebook-download', 'pairing-share', 'native-drawing', 'local-proposal-review', 'proposal-media', 'visual-document-styles', 'web-app', 'web-entry', 'notebook-offline', 'notebook-space', 'notebook-names', 'device-display', 'document-viewer', 'text-tools', 'doc-editor', 'review-banner', 'file-names', 'skills-mcp', 'project-docs', 'project-doc-list', 'project-more', 'project-trust', 'project-levels', 'html-review', 'review-screen', 'perso-reload', 'watch-removals', 'project-gone', 'scope-picker', 'review-scope'].map(name => ['/assets/ui/' + name + '.mjs', { file: 'ui/' + name + '.mjs', type: 'text/javascript; charset=utf-8' }]),
  ['/assets/ui/html-interactions.mjs', { file: 'ui/html-interactions.mjs', type: 'text/javascript; charset=utf-8' }],
  ['/assets/ui/html-scripts.mjs', { file: 'ui/html-scripts.mjs', type: 'text/javascript; charset=utf-8' }],
  ['/assets/ui/browser-session.js', { file: 'ui/browser-session.js', type: 'text/javascript; charset=utf-8' }],
  ['/assets/ui/web-app.css', { file: 'ui/web-app.css', type: 'text/css; charset=utf-8' }],
  ['/assets/ui/notebook.css', { file: 'ui/notebook.css', type: 'text/css; charset=utf-8' }],
  ['/assets/ui/assistant.css', { file: 'ui/assistant.css', type: 'text/css; charset=utf-8' }],
]);

/** Juice — start page of the new interface, the one of the plain address. The classic page stays in app.mjs, at `/?ui=classic`. */
import { versionWebSource } from '../../web_app.mjs';

const ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='16' height='32' rx='4' fill='%23e8ed7c'/%3E%3Crect x='13' width='3' height='32' fill='%23e8ed7c'/%3E%3Crect x='16' width='16' height='32' rx='4' fill='%23f7cf26'/%3E%3Crect x='16' width='3' height='32' fill='%23f7cf26'/%3E%3Cpath d='M11 11 6 16l5 5M21 11l5 5-5 5' fill='none' stroke='%23111' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E";
const LOGO = '<svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true"><rect width="16" height="32" rx="4" fill="#e8ed7c"/><rect x="13" width="3" height="32" fill="#e8ed7c"/><rect x="16" width="16" height="32" rx="4" fill="#f7cf26"/><rect x="16" width="3" height="32" fill="#f7cf26"/><polyline points="11,11 6,16 11,21" fill="none" stroke="#111111" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><polyline points="21,11 26,16 21,21" fill="none" stroke="#111111" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const attribute = value => String(value ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

/** Before the first paint: the last known colour mode, the hidden sidebar and the pointer, so nothing flashes. */
const FIRST_PAINT = `(() => {
  const root = document.documentElement;
  let mode = 'system';
  try { mode = localStorage.getItem('context-room:juice-mode') || mode; root.classList.toggle('no-side', localStorage.getItem('context-room:no-side') === '1'); } catch {}
  root.dataset.theme = mode === 'light' || mode === 'dark' ? mode : matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  root.classList.toggle('is-touch', matchMedia('(pointer: coarse)').matches);
})();`;

/** Which page answers at « / » of this Mac: "new", "classic", or "guest": the classic page for one place that the new one does not draw yet
 * (app.mjs, guestLeaves: the next place opens in the new page again). `ui=juice` is the address the new page had before. */
export function startPage(query, { classicPage = false } = {}) {
  const ui = query.get('ui') || '', view = query.get('view') || '';
  if (ui === 'juice') return 'new';
  if (ui === 'classic' || query.get('hub') !== '1') return 'classic';
  if (ui === 'visit') return 'guest';
  if (classicPage) return 'classic';
  // The same places as « elsewhere » in socle.js.
  return ['graph', 'codex-prompts'].includes(view) || view === 'settings' && /^(?:codex-prompts|advanced-extensions)$/.test(query.get('settings') || '') ? 'guest' : 'new';
}

// The tablet application writes into « <head> »: keep the tag exactly like this.
export function juicePage({ promptNonce = '', ownerNonce = '', reviewPolicy = '' } = {}) {
  return versionWebSource(`<!doctype html>
<html lang="en" data-theme="dark" data-context-room-runtime-profile="local">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<meta name="theme-color" content="#141313" />
<meta name="context-room-prompt-nonce" content="${attribute(promptNonce)}" />
<meta name="context-room-owner-nonce" content="${attribute(ownerNonce)}" />
<meta name="context-room-review-policy" content="${attribute(reviewPolicy)}" />
<title>Context Room</title>
<script>${FIRST_PAINT}</script>
<link rel="icon" href="${ICON}" />
<link rel="manifest" href="/manifest.webmanifest" />
<link rel="stylesheet" href="/assets/ui/juice/commun.css" />
<script type="module" src="/assets/ui/web-app.mjs"></script>
<script type="module" src="/assets/ui/juice/socle.js"></script>
</head>
<body>
<div class="app">
  <header class="mobile-bar">
    <button class="mobile-menu-btn" id="mobileMenuBtn" type="button" aria-label="Open project sidebar" aria-controls="sidebar" aria-expanded="false"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><line x1="4" y1="7" x2="20" y2="7"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17" x2="20" y2="17"/></svg></button>
    <a class="brand" id="mobileBrand" href="/?hub=1" aria-label="Context Room Home">${LOGO}<span class="brand-name">Context Room</span></a>
    <button class="mobile-search-btn" id="mobileSearchBtn" type="button" aria-label="Go to"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16.2" y2="16.2"/></svg></button>
  </header>
  <div class="sidebar-backdrop" id="sidebarBackdrop"></div>
  <aside class="sidebar" id="sidebar" aria-label="Projects and documents"></aside>
  <button class="side-open-btn" id="sideOpenBtn" type="button" aria-label="Show sidebar (⌘B)" title="Show sidebar (⌘B)" aria-controls="sidebar" aria-expanded="false"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><line x1="9" y1="4" x2="9" y2="20"/></svg></button>
  <main class="main" id="main" tabindex="-1"><div class="main-scroll"><div id="screen"></div></div></main>
</div>
<div id="goto"></div>
<div class="offline-line" id="offlineLine" role="status" hidden></div>
<div class="toast" id="toast" role="status"></div>
<noscript>Context Room needs JavaScript.</noscript>
</body>
</html>`);
}

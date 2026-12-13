/* global navigateSearchRows */

// The list keeps its native buttons, disclosure controls and reading order.
// A folder can use both columns without leaving space below a shorter neighbour.
const STYLES = `
.pd{display:grid;gap:16px;padding:12px var(--page-gutter) 24px}
.pd-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px}
.pd-head h2{margin:0;font-size:20px;letter-spacing:-.02em}
.pd-search{flex:1 1 200px;min-width:0;position:relative}
.pd-search input{width:100%;min-width:0}
.pd-search kbd{display:none}
.pd-head label{display:flex;align-items:center;gap:6px;color:var(--muted);font-size:0}
.pd-head select{border:0;background:transparent;color:var(--accent-fg);font:500 14px system-ui}
.pd-cols{display:grid;grid-template-columns:minmax(0,1fr);gap:12px 24px;align-items:start}
.pd summary{display:flex;align-items:center;gap:8px;min-height:36px;font-size:16px;overflow-wrap:anywhere;cursor:pointer;font-weight:600}
.pd summary::before{content:"";flex:none;width:7px;height:7px;border:solid var(--accent-fg);border-width:0 1.5px 1.5px 0;transform:rotate(-45deg)}
.pd [open]>summary::before{transform:rotate(45deg)}
.pd summary span,.pd-list small,.pd-list time{color:var(--muted);font:400 13px/1.35 system-ui}
.pd-list{margin:0;padding:0;list-style:none;background:var(--panel);border-radius:var(--native-radius-group)}
.pd-list li+li{border-top:var(--hairline)}
.pd-list button.pp-link{display:grid;width:100%;min-width:0;color:var(--text);overflow-wrap:anywhere;grid-template-columns:22px minmax(0,1fr) auto;align-items:center;gap:2px 12px;padding:10px 16px;min-height:48px;border-radius:10px}
.pd-list button:hover{background:var(--native-hover)}
.pd-list button:is(:active,:focus-visible){background:var(--native-selection);outline-offset:-2px}
.pd-copy{display:contents}
.pd-list strong{font-size:16px;font-weight:550;letter-spacing:-.012em}
.pd-list i{position:relative;grid-row:1/3}
.pd-list [aria-description] i:after{content:"";position:absolute;bottom:-2px;right:-2px;width:9px;height:9px;border:1px solid var(--panel);background:var(--accent);border-radius:50%}
.pd-list small{grid-area:2/2;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.pd-list small span+span:before{content:" · "}
.pd-list time{white-space:nowrap;grid-area:1/3/3;font-variant-numeric:tabular-nums}
.pd-list mark{background:color-mix(in srgb,var(--accent) 17%,transparent);color:inherit;border-radius:3px}
.pd-more{border:0;background:none;color:var(--accent-fg);font:inherit;padding:6px 18px;cursor:pointer}
.pd-empty{margin:0;color:var(--muted)}
@media (min-width:981px) and (pointer:fine){
  .pd.docqa-panel{overflow:visible;gap:4px;padding-top:2px}
  .pd-head{position:sticky;top:0;z-index:3;padding:10px 0;background:var(--bg)}
  .pd-head h2{min-width:9em}
  .pd-search input:placeholder-shown:not(:focus)+kbd{display:block;position:absolute;right:10px;top:50%;transform:translateY(-50%);padding:1px 6px;border:var(--hairline);background:var(--panel);border-radius:5px;font:13px system-ui;color:var(--muted);pointer-events:none}
  .pd :is(summary,[data-pd-list] button){scroll-margin-top:68px}
  .pd-cols .pd-list:has(li+li){columns:2 430px;column-gap:0;column-rule:var(--hairline)}
  .pd-cols .pd-list{overflow:clip}
  .pd-cols .pd-list li{border:0;break-inside:avoid;box-shadow:0 1px var(--line);margin-bottom:1px}
  .pd-list button.pp-link{grid-template-columns:20px minmax(0,1fr) auto;min-height:44px;padding:7px 16px;column-gap:10px}
  .pd-cols .pd-copy{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px}
  .pd-cols strong{min-width:36%;max-width:100%}
  .pd-cols small{flex:1 1 36%;min-width:0}
  .pd-list strong{font-size:15px}
  .pd-list i{grid-row:1}
  .pd-list time{grid-area:1/-2;min-width:6ch;text-align:right}
  .pd-flat button.pp-link{grid-template-columns:20px minmax(0,28%) 1fr minmax(0,27%) auto;column-gap:14px}
  .pd-flat strong:only-child{grid-column:2/-2}
  .pd-flat small{display:contents;font-size:14px}
  .pd-flat small span{grid-area:1/3}
  .pd-flat small .pd-folder{grid-area:1/4}
  .pd-flat small span+span:before{content:none}
}
@media (min-width:981px) and (pointer:coarse){.pd-cols{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:639px){.pd-search{order:1;flex-basis:100%}.pd-head label{margin-left:auto}}
@media (pointer:coarse){.pd summary,.pd-more,.pd-head select{min-height:44px}}
`;

export function mountDocList(box, redraw) {
  const style = document.createElement('style');
  style.textContent = STYLES;
  document.head.append(style);
  box.className = 'docqa-panel pd';
  box.innerHTML = '<div class="pd-head"><h2 id="projectDocsHeading" aria-live="polite">All docs</h2>'
    + '<div class="pd-search"><input type="search" data-pd-filter placeholder="Filter by file, folder or title…" aria-keyshortcuts="/" aria-label="Filter the docs of this project"><kbd aria-hidden="true">/</kbd></div>'
    + '<label>Sort <select data-pd-sort aria-label="Sort the docs"><option value="folder">By folder</option><option value="date">By date</option></select></label></div><div data-pd-list></div>';
  box.setAttribute('aria-labelledby', 'projectDocsHeading');
  const input = box.querySelector('[data-pd-filter]');
  const sort = box.querySelector('[data-pd-sort]');
  const list = box.querySelector('[data-pd-list]');
  const heading = box.querySelector('h2');
  const page = box.closest('.workspace-page');

  function update() {
    // When the filter sticks, put the first match just under it even if the list shrinks.
    if (page && box.getBoundingClientRect().top < page.getBoundingClientRect().top) box.scrollIntoView({ block: 'start' });
    redraw();
  }
  input.addEventListener('input', update);
  sort.addEventListener('change', update);
  document.addEventListener('keydown', (event) => {
    if (event.key !== '/' || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!box.getClientRects().length || box.closest('[inert]') || event.target.closest?.('input,textarea,select,[contenteditable],[role=textbox],[role=menu],dialog')) return;
    if ([...document.querySelectorAll('dialog[open],[aria-modal=true],.explorer-context-menu')].some((node) => node.getClientRects().length)) return;
    event.preventDefault();
    input.focus();
    input.select();
  });
  box.addEventListener('keydown', (event) => navigateSearchRows(event, input, list, '[data-pd-open]'));
  return { input, sort, list, heading };
}

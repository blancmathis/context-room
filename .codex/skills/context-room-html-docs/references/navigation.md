# Navigation: the frame of every page

A reader can land on any page: from Find, a link, or an agent's answer. So every page says where it is and where to go next. There is no proven "back" between HTML pages.

| Axis | The reader asks | Device |
|---|---|---|
| Structure | Where am I? What is next to this? | Top line (breadcrumb), home map, hub |
| Path | What do I read next? | Guide line, compact stepper, pager |
| Association | What is this word? What is related? | Glossary links, Find, related links with verbs |

## The frame

```text
Home › BIL Billing › Refund rule                  Find · Glossary   ← top line (generated)
Concept · 4 min · Billing path page 3 of 6   1 [2 Invoices] [3 Refund rule] [4 Disputes] 5 6   ← guide line + compact stepper (generated)
Refund rule                                                         ← h1
When does a family get money back?                                  ← page question = Find key
You · Agent · Slipway · ✓ live · … waiting · ✕ stopped              ← legend (generated, in the page's words)
In short · 2-3 content sections · Check yourself · Remember · Change this · Sources of truth · pager
```

- You write content only. You place empty marker pairs, `<!-- nav NAME -->` then `<!-- /nav -->`; `--write-nav` fills them from `outline.md`. The templates carry them in place.
- Regions: `frame` (every page, top of `main`), `legend` (right after `</header>`), `pager` (in `footer.set-foot`), `hub` (hub pages: cards of every page of the area), `areas` (home: cards of the written areas, then one pale "Not written yet: …" line), `code` (home, under the map: "Where the code is" from `## Code`), `duration` (optional, inline: "3 pages, about 7 min" for the Start path), `coverage` (Project review only; error elsewhere), `find` (the Find page), `used-by` (inside Change this).
- `--write-nav` also writes the minutes of links: in `a.set-link` after `.set-type`, in `<small>… · N min` and in "(type, N min)".
- Top line: Home › area code and name › current page when it is off the path; then Find · Glossary. Guide line: type · minutes · "<path> page k of N". The stepper: one number per page, and the short names of the current, previous and next pages; nothing depends on hover. Off a path: type and minutes only.
- The Start path ends at `index.view.html#areas` when the home has an "Areas" heading, else at home. An area path ends at the hub's `#check-this-area` when it exists, else at the hub.
- First screen: frame, title, question, In short, top of the first visual.

## Which block on which page

| Block | Home | Hub | Tour | Concept · Mechanism · Component | Decision | Troubleshooting | Glossary | Find | Review |
|---|---|---|---|---|---|---|---|---|---|
| Frame, question under the `h1` | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| In short | yes | yes | yes | yes | yes | yes | no | no | no |
| Check yourself | no | Check this area | yes | yes | optional | no | no | no | the page |
| Remember | no | no | yes | yes | yes | no | no | no | no |
| Change this | no | Common changes | no | yes | yes | per case: Owner | no | no | no |
| Sources of truth | yes | yes | yes | yes | yes | yes | no | no | no |
| Pager (generated) | Next | yes | yes | yes | yes | yes | yes | yes | yes |

`data-page-type` on `main` holds the type. The checker reports a missing required block, a page without a pager or with no Next and no `data-primary` card (dead end), and a page not reachable from home.

## The blocks you write

**Link cards.** `div.set-links` with `a.set-link`: the title in `<strong>` is the reader's question; then the type badge, minutes and page title, plus the area code when the target is in another area. One `data-primary` card at most per page. Under "Go deeper": 3 cards at most.

**Related links with verbs.** 5 at most, inside Go deeper: guarded by, owned by, used by, decided in, fails as, compare with. A relation strip (`set-rel`) holds the same on the home and hubs.

**A request on other pages.** The same quiet box as "Ask your agent": `<p class="set-ask"><code>…</code></p>`. One click selects it; no Copy button.

**The map.** The home map shows areas in groups, named with their glossary word and code, with one verb between groups, no arrows inside a group, and a code address on each node. Flows live on mechanism pages. Cards under the map lead to the hubs, in the same order. Keep the same roles, state words and actor order in the whole set.

## How links behave

| Link | Result |
|---|---|
| `href="other.view.html"`, `href="../area/page.html#anchor"` | Opens that page in the same Hub and scrolls to the anchor. Resolved from the current file; `/docs/x.html` starts at the project root. |
| `href="#anchor"` | Scrolls in the page. Opens the `<details>` or the tab that hides the target. |
| `href="cr://document.id#anchor"` or `data-cr-document="document.id"` | Resolves the document by its ID. Survives a file move. |
| Cmd/Ctrl-click | Opens a new browser tab. |
| An anchor that does not exist | Shows "Section not found". |

- In running text, link only the first use of a glossary term. Other links go in cards.
- Links are ink-coloured and underlined. No hue says "link".

## Tabs, details and controls

- `<details>` holds depth: rare cases, proofs, answers to checks. Never a fixed block (the checker warns), never an exact condition of the main case.
- Tabs show alternatives of one thing (per provider, per role), never a sequence; the first tab is enough for the main path: `<div data-cr-tabs aria-label="…">` with one `<button aria-controls="id">` per panel, then the `<section id="id">` panels. The choice lasts for the browser tab.
- Filtered list: `<section data-cr-list>` with `<input type="search" data-cr-search>`, `<button data-cr-filter="tag">`, `<article data-cr-item="tag tag">`, an optional `<p data-cr-empty hidden>`.
- Copy: `<button data-cr-copy="id">` next to a visible `<code id="id">` or `<pre id="id">`.
- These controls work with scripts off. Never use a script for tabs, search, filters or copy.

## What the reader gives for free

- **Contents**: an outline of the headings `h1` to `h6`, with search. Zoom, theme, and the reading position kept after a zoom or a tab change.
- **Related** panel: `depends_on` in both directions and the links of the page, 100 references at most.
- No search across pages: so a large set has a generated Find page.

## set.css

- Copy `templates/set.css` once into the set folder. Each page links it with `<link rel="stylesheet" href="set.css">`; the reader inlines it. Without the file a page is dense but complete.
- The reader alone gives `h1` to `p` no margins, muted `p`, browser-coloured links and a `pre` that does not wrap, in a `main` 1120 px wide. `set.css` gives prose its rhythm (lines of 72 characters, wrapping `pre`), the frame and the visual language, in light and dark.
- Styled `cr-` page parts you may use: `cr-page` (the `main`), `cr-header`, `cr-kicker`, `cr-badge`, `cr-section`, `cr-callout` (`data-tone="positive|warning|negative"`), `cr-card`, `cr-grid`, `cr-grid-3`, `cr-list`, `cr-flow` with `cr-step`, `cr-table-wrap`. The checker warns on an unknown `cr-` class.
- Never put `cr-footer` on the page footer: the reader shows it as one row of small notes. Use `footer.set-foot`.
- Add a class only when the whole set needs it; prefix it `set-`, never `cr-`. Never add a hue.

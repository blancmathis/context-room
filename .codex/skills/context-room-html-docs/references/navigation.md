# Navigation: the frame of every page

A reader can land on any page: from Find, a link, or an agent's answer. So every page says where it is and where to go next. There is no proven "back" between HTML pages.

| Axis | The reader asks | Device |
|---|---|---|
| Structure | Where am I? What is next to this? | Top line (breadcrumb), home map, hub |
| Path | What do I read next? | Path bar, pager |
| Association | What is this word? What is related? | Glossary links, Find, related links with verbs |

## The frame

```text
Home › BIL Billing › Refund rule                  Find · Glossary   ← top line (generated)
1 [2 Invoices] [3 Refund rule] [4 Disputes] 5 6                     ← path bar (generated, on a path of 2 pages or more)
Refund rule                                                         ← h1
When does a family get money back?                                  ← page question = Find key
In short · 2-3 content sections · Check yourself · Remember (optional) · Change this (closed) · Sources of truth (closed) · pager
```

- You write content only. You place empty marker pairs, `<!-- nav NAME -->` then `<!-- /nav -->`; `--write-nav` fills them from `outline.md`. The templates carry them in place.
- Regions: `frame` (every page, top of `main`), `pager` (in `footer.set-foot`), `hub` (hub pages: cards of every page of the area), `areas` (home: cards of the written areas, then one pale "Not written yet: …" line), `code` (home, under the map: "Where the code is" from `## Code`), `duration` (optional, inline: "3 pages, about 7 min" for the Start path), `coverage` (Project review only; error elsewhere), `find` (the Find page), `used-by` (inside Change this).
- `--write-nav` also writes the minutes of links: in the `<span>` of an `a.set-link`, in `<small>… · N min` and in "(type, N min)". They count the open words.
- Top line: Home › area code and name › current page when it is off the path; then Find · Glossary. Path bar: one number and one short name per page; under 760 px, the numbers and the name of the current page only; nothing depends on hover. Off a path: the top line alone. No line says the type of the page, its length or its rank: the title, the cards and the bar already do.
- The Start path ends at `index.view.html#areas` when the home has an "Areas" heading, else at home. An area path ends at the hub's `#check-this-area` when it exists, else at the hub.
- No legend: each tag and each mark carries its word where it stands. An old `<!-- nav legend -->` region is emptied; delete it.
- First screen: frame, title, question, In short, top of the first visual.

## Which block on which page

Each template carries the blocks of its type: In short (not on glossary, Find, review), Check yourself (hub: Check this area) and Remember, both optional: only a fact the steps lack, Change this (notion and decision pages; hub: Common changes; troubleshooting: Owner per case), Sources of truth, and the generated pager. `data-page-type` on `main` holds the type. The checker reports a missing required block, a dead end and a page not reachable from home.

## The blocks you write

**Link cards.** `div.set-links` with `a.set-link`: the reader's question in `<strong>`, then its minutes, `<span>4 min</span>`. The area code only when the target is in another area. Neither type nor page title. One `data-primary` card at most per page. Under "Go deeper": 3 cards at most.

**Related links with verbs.** 5 at most, inside Go deeper: guarded by, owned by, used by, decided in, fails as, compare with. A relation strip (`set-rel`) only when the map does not show the relation.

**A request on other pages.** The same quiet box as "Ask your agent": `<p class="set-ask"><code>…</code></p>`. One click selects it; no Copy button.

**The map.** The home map shows areas in groups, named with their glossary word and code, with one verb between groups, no arrows inside a group and no code path (the generated "Where the code is" holds them). Flows live on mechanism pages. Cards under the map lead to the hubs, in the same order. Keep the same roles, state words and actor order in the whole set.

## How links behave

- A relative `href` (with `#anchor`) opens the page in the same Hub and scrolls; `/docs/x.html` starts at the project root. `href="#anchor"` opens the `<details>` or the tab that hides the target. A missing anchor shows "Section not found".
- In running text, link only the first use of a glossary term. Other links go in cards. Links are ink-coloured and underlined.

## Tabs, details and controls

- `<details>` holds the exact layer and the answers to checks ([writing.md](writing.md), Open and closed). Never In short or Check yourself (the checker warns), never the exception of a rule, never a refusal of the gesture.
- Tabs show alternatives of one thing (per provider, per role), never a sequence; the first tab is enough for the main path: `<div data-cr-tabs aria-label="…">` with one `<button aria-controls="id">` per panel, then the `<section id="id">` panels. The choice lasts for the browser tab.
- Filtered list: `<section data-cr-list>` with `<input type="search" data-cr-search>`, `<button data-cr-filter="tag">`, `<article data-cr-item="tag tag">`, an optional `<p data-cr-empty hidden>`.
- Copy: `<button data-cr-copy="id">` next to a visible `<code id="id">` or `<pre id="id">`.
- These controls work with scripts off. Never use a script for tabs, search, filters or copy.

## What the reader gives for free, and set.css

- The reader gives a Contents outline (with search), zoom, theme, and a Related panel (`depends_on` both ways). No search across pages: a large set has a generated Find page.
- Copy `templates/set.css` once into the set folder; each page links it (`<link rel="stylesheet" href="set.css">`). The `cr-` page parts you may use, and what the reader renders: `check-set.mjs --rules`; the checker warns on an unknown `cr-` class. Never put `cr-footer` on the page footer: use `footer.set-foot`.
- Add a class only when the whole set needs it; prefix it `set-`, never `cr-`. Never add a hue.

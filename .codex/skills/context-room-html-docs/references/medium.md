# The medium: what Context Room does with an HTML page

Checked against the code on 2026-12-16. For the current patterns, run `context-room docs visual-guide`; for one exact example, add `--pattern <id>` and read the string `data.example.html` of the JSON (see [visuals.md](visuals.md)). Never write a pattern from memory.

## What renders

| You write | The reader does |
|---|---|
| `cr-*` classes | Injects their styles with the active theme, in the reader and in the review. |
| Your own `<style>`, any class, `style` attribute, inline SVG | Kept and applied. Use the theme variables (`--cr-bg`, `--cr-text`, `--cr-muted`, `--cr-line`, `--cr-accent`, `--cr-secondary`, `--cr-positive`, `--cr-negative`, `--cr-code`, `--cr-radius`, `--cr-gap`), never fixed colours. |
| `<link rel="stylesheet" href="set.css">` (relative) | Inlines the file from the project. |
| `<script>` | Off in the reader and in the review. Runs only in "Run JavaScript" (see below). |
| `<img src="shot.png">` (relative path) | Not shown. Only `data:` images render. |
| `href="https://…"`, `mailto:` | Removed. The text stays, the link is dead. |
| `iframe`, `object`, `embed`, `base`, `on*` attributes, form actions | Removed. |

Consequences:
- Do not use screenshots. Show a screen as a small HTML wireframe with the real labels: it is themed, small, and an agent can read it.
- Name an external source in plain text. Do not link to it.
- Nothing may depend on hover or animation. The same page is read on an e-ink tablet.
- Under 760 px the grids become one column. A diagram scrolls inside `<div class="cr-diagram-scroll" tabindex="0">`.

## Links

| Link | Result |
|---|---|
| `href="other.html"`, `href="../area/page.html#anchor"` | Opens that page in the same Hub and scrolls to the anchor. Resolved from the current file. `/docs/x.html` starts at the project root. |
| `href="#anchor"` | Scrolls in the page. Opens the `<details>` or the tab that hides the target. |
| `href="cr://document.id#anchor"` or `data-cr-document="document.id"` | Resolves the document by its ID. Survives a file move. |
| Cmd/Ctrl-click | Opens a new browser tab. |
| An anchor that does not exist | Shows "Section not found". |

There is no proven "back" between HTML pages. Every page carries its own way up and its own way on.

## What the reader gives for free

- **Contents**: an outline of the headings `h1`–`h6`, with search. Good headings are the local table of contents. Do not write one by hand.
- Zoom, theme, and the reading position kept after a zoom or a tab change.
- **Related** panel: `depends_on` in both directions and the links of the page, 100 references at most. Find goes over: harmless.

The reader has no search across pages. So a large set has a generated Find page.

## Controls that work with scripts off

- Tabs: `<div data-cr-tabs aria-label="…">` with one `<button aria-controls="id">` per panel, then the `<section id="id">` panels. The choice lasts for the browser tab.
- Filtered list: `<section data-cr-list>` with `<input type="search" data-cr-search>`, `<button data-cr-filter="tag">`, `<article data-cr-item="tag tag">`, and an optional `<p data-cr-empty hidden>`.
- Copy: `<button data-cr-copy="id">` next to a visible `<code id="id">` or `<pre id="id">`.
- `<details>` for depth.

## Page parts that are styled but are not in the pattern list

`cr-page` (the `main`, 1120 px at most), `cr-header`, `cr-kicker`, `cr-badge`, `cr-section` (bordered box), `cr-callout` (left band; `data-tone="positive|warning|negative"`, accent by default), `cr-card` (`data-tone` adds a top line), `cr-grid` (2 columns), `cr-grid-3`, `cr-list` (each `li` = `<strong>key</strong><span>value</span>`), `cr-flow` with `cr-step` children (numbered automatically), `cr-table-wrap` around `table.cr-table`, `cr-footer` (one flex row of small notes; not for a footer that holds a heading or a list).

Base text style: `h1`, `h2`, `h3` and `p` have no top margin, `p` has no bottom margin and uses the muted colour, a plain `section` has no margin, and the `main` is 1120 px wide. A link keeps the default colour of the browser, and a `pre` does not wrap. Long prose therefore needs `templates/set.css`, which sets all of this.

## What an agent receives

`docs read` and `docs search` serve the extracted text, not the markup.

- Kept: all text, including closed `<details>`, hidden tab panels and node labels. Headings become sections. So test items for reader trials stay outside the Hub.
- Table cells arrive joined by single spaces; each row ends with a newline. So each cell starts with its key as text ([visuals.md](visuals.md)).
- A diagram arrives as its labels in source order: node names and arrow verbs, with no ends and no direction.
- Lost: every attribute (`alt`, `title`, `aria-label`, `value`, `placeholder`) and the contents of `<style>`, `<script>` and `<template>`.
- One section per heading. An agent reads one section with `context-room docs read page.html#x --budget 400`. `docs read` finds `x` by equal slug, equal heading text, or a unique part of the heading text. The slug comes from the heading text, never from the `id` (`-2` for a duplicate).
- The Hub scrolls to `#x` by element `id`. So an ID item gets a heading whose text starts with the ID and whose `id` is the lower-case ID: one address works for both. A table row is no address.

Consequences:
- Never put meaning in an attribute. Write it as text.
- After each diagram, name the path in one sentence or a list: who does what to what.
- Give the fixed blocks the same heading on every page of the set. An agent then reads only "In short" of each page and gets the whole set for a few hundred tokens.
- Keep heading texts stable. A changed heading changes the address an agent uses.

## Run JavaScript

- The reader shows the button only in the local Hub, for an accepted and unmodified page that has an inline `<script>`.
- It opens a full-screen isolated copy with the active theme, with Restart and Close.
- No external script, no import, no fetch, no parent access, no saved state.
- The `data-cr-*` controls do not run there.
- Until the human accepts the page, the simulation cannot run. The static page must be complete without it.

## Limits

- 750 000 bytes per file: the Hub reads no more.
- `MAX_DOC_BYTES` (2 000 000, `src/documentation.mjs`) is a per-file filter of the docs corpus, not a project total. No set total was found. So bytes do not cap the set.
- Keep a page under 40 000 bytes; 10 000 to 20 000 is normal. Find stays under 300 000.

## Not verified

- The Shared reader with relative links and `data-cr-list`.
- A list of 1 000 items on the BOOX tablet.
- Moving between changed pages in an HTML review (links are blocked on the Before page).

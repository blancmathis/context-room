# The medium: limits, and what an agent receives

Checked against the code on 2026-12-16. What the reader renders: [visuals.md](visuals.md). Links, controls and page parts: [navigation.md](navigation.md). Scripts: [diagram.md](diagram.md).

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
- Keep heading texts stable. A changed heading changes the address an agent uses.

## Limits

- 750 000 bytes per file: the Hub reads no more.
- `MAX_DOC_BYTES` (2 000 000, `src/documentation.mjs`) is a per-file filter of the docs corpus, not a project total. No set total was found. So bytes do not cap the set.
- Page and Find sizes: [set-architecture.md](set-architecture.md), "Budgets".

## Not verified

- The Shared reader with relative links and `data-cr-list`.
- A list of 1 000 items on the BOOX tablet.
- Moving between changed pages in an HTML review (links are blocked on the Before page).

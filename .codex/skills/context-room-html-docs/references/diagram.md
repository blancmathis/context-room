# Diagrams: guide patterns, `cr-diagram`, simulations

Read this file only when neither a model ([models.md](models.md)) nor a set block fits ([visuals.md](visuals.md)): relations in two dimensions, quantities, comparisons, or an output that moves.

## Get a pattern

`context-room docs visual-guide` lists the patterns; `--pattern <id>` gives one. It prints the whole guide as JSON (about 16 KB): save it and read the string `data.example.html`. Never write a pattern from memory.

```sh
context-room docs visual-guide --pattern system-landscape > /tmp/vg.json
node -e 'console.log(JSON.parse(require("fs").readFileSync("/tmp/vg.json","utf8")).data.example.html)'
```

| The reader asks | Use | Do not use |
|---|---|---|
| Fewer than 3 relations | Prose, bullets, small table | Any diagram |
| Who does what, in which order? | Track and steps. `data-cycle` for a loop, `data-timeline` for dates, `data-swimlane` when two actors act at once | A grid diagram for a straight line |
| Which path applies? | Fork. `branching-decision` for more than 3 branches or two levels | Nested prose |
| What exists? Who owns what? | `system-landscape`; `data-tree` for a hierarchy | A flow: it loses owners and borders |
| Why did this happen? | `causal-chain` | `actor-sequence` |
| Why this choice? | Fork of the options. `data-decision-matrix` or `data-pros-cons` for 3 criteria or more | `data-quadrant` without two real axes |
| How do X and Y differ? | Two facts side by side. `data-comparison`, `data-before-after`, `data-feature-matrix` | Two separate paragraphs |
| What depends on what? | `data-dependency-chain`, `data-pyramid`, `data-status-board` | Loose boxes |
| How much? Which trend? | `data-bar-chart`, `data-grouped-bars`, `data-bullet-chart`, `data-dot-plot`, `data-waterfall`, `data-delta-grid` | `data-ring` or `data-gauge` to compare values |
| Where is one item among many? | A filtered list (`data-cr-list`) | A long static table |
| How does the result move when I change an input? | A model: 2 to 4 cases. A simulation only when the reader needs values between them | A script for what cases show |

A chart only for real quantities with a unit and a source. Compare by position or length, not by angle or area.

## Rules for a `cr-diagram`

- 12 nodes per diagram at most (the checker warns); 12 on an area map. One level of zoom: never a database column next to a person.
- A node label is a noun with its role or state, 4 words at most. Every arrow carries a verb, 4 words at most. Only a strictly linear flow may leave arrows bare.
- Keep a label next to its thing and leave space between groups.
- `data-tone="accent"` marks the subject or the critical path: one per diagram, and the label says it too.
- `data-kind` follows the guide (`external`, `state`, `decision`, `event`, `store`). The same kind and the same place for the same thing in the whole set.
- Wrap it in `<div class="cr-diagram-scroll" tabindex="0">`. A visual has a `<p>` before and after it (warning).
- Numbered nodes ("1. Agent edits") match the step list next to them, word for word.
- An agent gets only the labels, in source order, with no direction. So the sentence after the diagram names the path: who does what to what.

## Place the cells: the grid

- 12 columns; use 1 to 12 only (some guide examples go to 16: columns after 12 have no width).
- Every node, lane, group, boundary and edge carries `style="--col:…;--row:…"`. `--span`: width in columns (3 by default). `--rows`: height.
- The diagram is 680 px wide at least: one column is about 50 px. A node gets `--span:3`, or 2 for one or two short words. Never 1.
- Two rows that fit: 3 nodes at columns 1, 5, 9 (span 3), edges at 4 and 8; or 4 nodes at 1, 4, 7, 10 (span 2), edges at 3, 6, 9.
- An `h` edge takes the free columns between two nodes of a row and points right. A `v` edge takes the free rows between two nodes of a column and points down. `data-reverse` turns the head; `data-arrow="none"` removes it. Keep a free row between rows that a `v` edge joins.
- Read each arrow aloud: "source, verb, target". If it is false, reverse the head or change the verb.
- An edge label fits about 8 characters per column of `--span`.
- A lane, group or boundary is a background cell over the rows of its nodes. In `actor-sequence`, nodes start at column 3.
- A path of 7 steps or more does not fit one row: use a trace table, `data-flow`, or stack steps in one column.
- The checker reports overlapping nodes (error), cells after column 12, 1-column nodes, long edge labels, edges that touch a node and cells without `--col` or `--row` (warnings).

## Simulations

Scripts are off in the reader and in the review. A model ([models.md](models.md)) needs none: it comes first, for a threshold or a state that changes step by step. A simulation is an addition, never the explanation. Make one only for a value the reader sets freely: two variables that act together.

1. The static page is complete: the default case and 2 or 3 named cases in text.
2. It starts on the values of the worked example.
3. 3 controls at most, and named cases as buttons ("Normal", "At the limit", "Beyond").
4. Each change updates the result and one sentence that says what it means.
5. CSS in `<style>`, one inline `<script>` at the end of the `body`, 150 lines at most. No fetch, no import, no saved state.

## Run JavaScript

- The reader shows the button only in the local Hub, for an accepted and unmodified page that has an inline `<script>`.
- It opens a full-screen isolated copy with the active theme, with Restart and Close.
- No external script, no import, no fetch, no parent access, no saved state. The `data-cr-*` controls do not run there.
- Until the human accepts the page, the simulation cannot run. The static page must be complete without it.

# Visuals: one picture for one question

## First decide if a picture helps

A picture helps when 3 relations or more must be seen together: who talks to whom, what comes after what, which branch applies. Under 3 relations, write a sentence, 3 bullets or a small table.

Each visual answers one question. Write that question in the sentence before it. Write what to conclude in the sentence after it. If you cannot write these two sentences, remove the visual.

## Which pattern

Get the list with `context-room docs visual-guide`. For one exact example, add `--pattern <id>`. The command prints the whole guide as JSON each time (about 16 KB), so save it to a file and read only what you need. The markup to copy is the string `data.example.html`:

```sh
context-room docs visual-guide --pattern actor-sequence > /tmp/vg.json
node -e 'console.log(JSON.parse(require("fs").readFileSync("/tmp/vg.json","utf8")).data.example.html)'
```

`data.patterns` is the list of patterns. `data.choose` and `data.rules` are the rules of the guide itself. Never write a pattern from memory.

| The reader asks | Pattern | Do not use |
|---|---|---|
| Fewer than 3 relations, or a plain list | None: prose, bullets, small table | Any diagram |
| What exists? Who owns what? Where are the borders? | `system-landscape`; `data-tree` for a hierarchy | `data-flow`: it loses owners and borders |
| Who does what, in which order? | `actor-sequence`; `data-swimlane` for lanes per owner | `system-landscape`: it hides the order |
| What are the steps? | `data-flow`; `data-cycle` for a loop; `data-timeline` for dates | A grid diagram for a straight line |
| Which path applies? What if it fails? | `branching-decision` | Nested prose |
| Why did this happen? | `causal-chain` | `actor-sequence` |
| Why this choice? | `data-decision-matrix`, `data-pros-cons`, `reasoning-map` | `data-quadrant` without two real axes |
| How do X and Y differ? | `data-comparison`, `data-before-after`, `data-feature-matrix`, `data-spectrum` | Two separate paragraphs |
| What depends on what? Which layers? | `data-dependency-chain`, `data-pyramid`, `data-status-board` | Loose boxes |
| How much? Which trend? | `data-bar-chart`, `data-grouped-bars`, `data-bullet-chart`, `data-dot-plot`, `data-waterfall`, `data-delta-grid` | `data-ring` or `data-gauge` to compare several values |
| Where is one item among many? | A filtered list (`data-cr-list`) with search | A long static table |
| What does the screen look like? | An HTML wireframe (below) | A screenshot: the reader does not show it |
| How does the result move when I change an input? | 2 or 3 static cases; a simulation only if they are not enough | Animation |

Use a chart only for real quantities with a unit and a source. Compare by position or length (bars, dots), not by angle or area. A headline number is a metric only if the reader acts on it.

## Rules for a diagram

- 5 to 9 nodes. 12 at most. More: a parent overview and child views.
- One level of zoom. Never a database column next to a person.
- A node label is a noun with its role or state, 4 words at most.
- Every arrow carries a verb, 4 words at most: "checks the fingerprint", "waits for the human". Only a strictly linear flow may leave arrows bare.
- `data-tone="accent"` marks the subject of the page or the critical path. One accent per diagram. Never give a meaning by colour alone: the label says it too.
- `data-kind` follows the guide: `external`, `state`, `decision`, `event`, `store`. The same kind for the same thing in the whole set.
- The same thing keeps the same place in every diagram of the set.
- Wrap it in `<div class="cr-diagram-scroll" tabindex="0">`.
- Do not repeat the prose in the boxes. The diagram shows the relations; the text gives the reasons.
- When the order matters, number the nodes ("1. Agent edits"). The step list or the trace table next to the diagram uses the same numbers and the same words: one step for each numbered node.
- An agent receives only the labels: node names and arrow verbs in source order, with no ends and no direction. So the sentence after the diagram, or the list under it, names the path in words: who does what to what.

## Place the cells: the grid

You write a diagram without seeing it. So place each cell by rule, then read it back.

- A diagram is a grid of 12 columns. Use columns 1 to 12 only. Some examples of the guide go to column 16: the columns after 12 have no width, and a node there is crushed (seen in a render, 2026-12-16). Move those cells back inside.
- Every node, lane, group, boundary and edge carries `style="--col:…;--row:…"`. `--span` is the width in columns (3 by default for a node, 1 for an edge). `--rows` is the height in rows (1 by default).
- The diagram is 680 px wide at least, so one column is about 50 px. Give a node `--span:3`. Use `--span:2` only for one or two short words. Never 1.
- Two rows that fit: 3 nodes at columns 1, 5 and 9 with `--span:3`, edges at columns 4 and 8; or 4 nodes at columns 1, 4, 7 and 10 with `--span:2`, edges at columns 3, 6 and 9.
- An `h` edge takes the free columns between two nodes of one row. It points to the right. A `v` edge takes the free rows between two nodes of one column, with the `--col` of the middle of those nodes. It points down. `data-reverse` turns the head (left, up). `data-arrow="none"` removes it.
- So keep a free row between two rows of nodes that a `v` edge joins: nodes on rows 1, 3 and 5, edges on rows 2 and 4.
- Read each arrow aloud: "source, verb, target". If the sentence is false, the arrow points the wrong way: add or remove `data-reverse`, or change the verb.
- An edge label must fit in the length of its edge: about 8 characters for each column of `--span`. The nodes at its ends cut a longer label. Widen the edge or shorten the verb.
- A lane, a group or a boundary is a background cell: its own `--col`, `--span` and the rows that it covers. The nodes inside it use the same rows. In `actor-sequence`, the nodes start at column 3: the first two columns hold the name of the lane.
- No two nodes share a cell. An edge never crosses a node.
- A path of 7 steps or more does not fit in one row of 12 columns. Use a trace table or `data-flow`, or stack in one column the steps that follow each other in different lanes.

The checker tests these rules: cells that overlap, a cell after column 12, a node of 1 column, a label too long for its edge. If you have a browser tool and a test Hub, also open each page once and look at its diagrams.

## When a picture hurts

| Picture | Problem |
|---|---|
| 3 steps in a line, drawn as boxes | More eye travel, no new relation |
| Two levels of zoom together | The reader cannot group the parts |
| Arrows with no verb, short codes as labels | The reader goes back and forth to the text |
| 15 nodes or more, crossing arrows | More than a mind holds at once |
| A gauge or a metric for a quality | Decoration that the reader recalls instead of the idea |
| A chart with invented numbers | A false fact |

## The trace table

For a mechanism, a table often teaches more than a diagram: one row per beat, with who acts, what changes and the example value. Put it first. Add the diagram after it only if the order between actors needs space. Wrap it in `<div class="cr-table-wrap"><table class="cr-table">`.

## A screen as a wireframe

The reader does not show image files. Draw a screen as a small HTML block with the real labels of the interface:

```html
<p>The review card at the bottom of the screen decides the whole file.</p>
<div class="set-wire" role="group" aria-label="Review card">
  <p><strong>pricing.md</strong> · 1 changed block</p>
  <p><span class="cr-badge">Accept</span> <span class="cr-badge">Reject</span> <span class="cr-badge">Later</span></p>
</div>
<p>"Accept" covers this exact text only. A later edit asks you again.</p>
```

- 8 elements at most. Only what the explanation needs.
- The exact words of the interface. The human finds them again on the real screen, and can quote them to an agent.
- It follows the theme, stays small, and an agent can read it.

## Simulations

Scripts are off in the reader and in the review. A simulation runs only after the human accepted the page, in the local Hub, when they choose "Run JavaScript". So a simulation is an addition, never the explanation.

Make one only when understanding depends on seeing an output move: two variables or more that act together, a threshold, a state that changes step by step (retries with a time limit, a rate limiter, a price rule, two writers on one file).

Never use a script for tabs, search, filters or copy: the `data-cr-*` controls do that with scripts off.

Rules:
1. The static page is complete. It shows the default case with its numbers and 2 or 3 named cases in text.
2. The simulation starts on the values of the worked example.
3. 3 controls at most, and named cases as buttons: "Normal", "At the limit", "Beyond".
4. Each change updates the result and one sentence that says what it means: "At 4 retries the total wait (3.0 s) passes the 2.0 s limit: the request fails."
5. CSS in `<style>`, JavaScript in one inline `<script>` at the end of the `body`, 150 lines at most. Its own DOM and embedded data. No fetch, no import, no saved state.

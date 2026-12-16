# Visuals: one form for one question

## First decide if a picture helps

A picture helps when 3 relations or more must be seen together: who acts on what, what comes after what, which branch applies. Under 3 relations, write a sentence, 3 bullets or a small table.

Each visual answers one question. The heading or the sentence before it asks it. One Rule note after it says what to conclude. If you cannot write the Rule, remove the visual.

## Two families

| Family | Use it for | Where the markup is |
|---|---|---|
| Set blocks (`set-*` classes of `set.css`) | Actors, order in time, options, states, rule tables. The default. | The templates: copy the block from the template that has it. |
| Guide patterns (`cr-diagram`, `data-*` charts) | Relations in two dimensions, quantities, comparisons | `context-room docs visual-guide --pattern <id>` |

Never write a block or a pattern from memory. Guide patterns keep their own style: no `data-role` or `data-state` on them.

## Two views, never mixed

- **Structure view**: what exists, who owns what, where the borders are. Boxes, containment, owners. No arrows. Home map, area map, component page. `system-landscape`, `data-tree`, facts grid.
- **Behaviour view**: what happens in time. Flow, track, steps, verbs on arrows. Mechanism and tour pages.

Arrows make readers read function (one study, moderate). So a map with arrows reads as a process.

## Three channels, one meaning each

| Channel | Means | How |
|---|---|---|
| Hue | Kind of actor | `data-role="person"`, `"agent"` or `"system"` |
| Mark and fill | State of a thing or a result | `data-state="ok"`, `"waiting"` or `"stopped"` |
| Form | Kind of block | One class per kind (table "Blocks") |

- A hue never shows a page type, an area, an emphasis or a decoration. No fourth hue.
- Each colour has a second sign: a form and a word. The page stays clear in grey.
- About 6 colours is the ceiling of one notation (theory). The set already uses 6: 3 roles, 3 states.

### Roles

| Role | Who | Hue | Tag | Edge |
|---|---|---|---|---|
| `person` (alias `you`) | A human: the reader, a customer, support | blue `#0072b2` | filled, round | solid |
| `agent` | An AI agent | amber `#e69f00` | hollow, dashed, round | dashed |
| `system` | Software: the product, a service, a provider | slate `#64748b` | tinted, square | solid |

- The tag names the actor: `<span class="set-who">Parent</span>`, "Support", "Coding agent", "Stripe". Business actors get a name, not a hue.
- Two persons in one flow: lanes or separate steps, one hue.
- If the product has its own AI, the glossary separates it from the coding agent.
- One actor per block. A thing (a file, an order, a version) is not an actor: give it a state or a label.

### States

| State | Mark | Form | Meaning |
|---|---|---|---|
| `ok` | ✓ | green `#0a7d5a`, filled | in effect now |
| `waiting` | … | neutral, dotted, no fill | not decided |
| `stopped` | ✕ | red `#c62828`, outline | rejected or blocked |

- Type the mark in the text: `<span class="set-state" data-state="ok">✓ live</span>`. The chip word is free; the three marks are fixed.
- Put the state on the fact that has it. Write "✕ Change sent back", then "Visitors see 4 EUR" with no mark.
- **Domain states** (paid, refunded, cancelled) are not marks. Use a neutral label `span.set-label` or a table cell. A state machine lists them in a transition table.
- A page that uses marks has a one-line `p.set-legend` (readers land mid-set). The full legend sits in the home `details#how-these-pages-work`.

### Areas

An area is a text code (`BIL`) and a name, never a hue. The code shows in the top line, the guide line, the map node, the Find filter and the file name.

## Blocks: choose the form from the question

| The reader asks | Block | Limit | Copy from |
|---|---|---|---|
| What is the answer? | `section.set-answer` + `h2#in-short` | 35 words, first screen | every template |
| Who does what? What exists at the same moment? | `.set-facts` > `article[data-role]` or `[data-state]` | a verb + 8 words each | `index`, `concept`, `decision` |
| How do the parts connect? | `.set-flow`: nodes with a `span.set-verb` between each pair | 5 nodes, 3 words a label | `index` |
| What happens in time? | `.set-track`, then `ol.set-steps` with the same numbers | 6 steps, 2 sentences each | `tour`, `mechanism` |
| What are my options? What if it fails? | `.set-fork`: one start, branches "If …" with one chip | 3 branches | `mechanism`, `decision` |
| Which rule applies? Which transition? Which field? | `table.cr-table` with keyed cells (below) | 5 columns | `concept` (rule), `component` (fields) |
| What touches this? | Relation strip `ul.set-rel`: `<li><b>verb</b> link</li>` | 5 links | `hub`, `component` |
| What must I keep? | `p.set-note[data-kind=rule]` | 1 sentence, after each visual | every template |
| What do I get wrong? | `.set-myth` (You may think / In fact) | 1 pair | `concept` |
| What works today? | `ul.set-status` | 1 line each | `index` |
| How do I change it? | `section.set-change` > `ul.cr-list`, "Key: value" | 5 rows | `concept` |
| The rare cases? | `details` | closed | `mechanism` |
| What do I remember? | `section.set-remember` | 3 lines | `tour` |

Notes: `<p class="set-note" data-kind="rule"><b>Rule</b> …</p>`. Kinds: `rule`, `watch`, `example`, `unverified`; the first word is real text.

**Track.** A band (`set-band`) shows a fact that holds across steps: `--col` is the first step, `--span` the count, `data-new` marks the change. The text of a band makes sense alone.

**One followed value per page.** Choose one quantity ("what visitors see"). Bands and `.set-val` show it only where it first appears and where it changes.

**Fork.** Each branch starts with "If …". The chip is the state of the thing the fork decides. The sentence gives the followed value.

### Tables with keyed cells

Rule, transition and field tables: `<div class="cr-table-wrap"><table class="cr-table">`, 5 columns at most, one row per item.

- Each cell starts with its column key as text: `<td><span class="set-key">If:</span> Order total is above 100 EUR</td>` (French: `Si :`). An agent gets the cells joined by spaces, so the key keeps the column.
- Each cell is a full fact. Never "yes", "same", "see above".
- Rule row: If · Then · Otherwise · Why · Source, under the rule's ID heading.
- Transition row: From · Event (who) · Only if (rule ID) · To · Source.
- Field row: Field · Means · Written by · Read by · Source (schema path). 5 rows at most.
- `set.css` hides the cell keys on wide screens (the header row names the columns) and stacks each row as a card that shows its keys under 760 px.

### The first visual of each page type

| Type | Opens with |
|---|---|
| Home | The project map (structure view), the legend, then the area cards |
| Hub | The area map (structure view), then Borders as a relation strip |
| Tour | The Example note, the track, then the steps with the same numbers |
| Concept | Two facts side by side, each with its state: the notion and what readers confuse it with. Rule set: an Allowed and a Rejected case (fork ✓ / ✕). |
| Mechanism | The steps with the followed value, then one fork per "what if". State machine: the track of the normal life. |
| Component | Structure view: boxes, containment, what it owns. No arrows. |
| Decision | A fork of the options: "✓ In effect", "✕ Not chosen" |
| Troubleshooting, glossary, Find | A filtered list (`data-cr-list`). No visual. |

## Between two blocks

- Do not draw a line between two HTML blocks (no SVG, no border trick). `set.css` draws the lines inside a flow, a track and a fork only.
- Position carries the relation. Time: a track or an ordered list. Same moment: side by side. Alternatives: a fork.
- The last line of a section may ask the question of the next one: "What if a check fails at step 3?".
- Change over time is shown as static frames (track, before / after). The medium has no scripts and the e-ink reader cannot animate.

## Fewest words

- A node label starts with a verb. The actor tag replaces the subject.
- Do not say in a paragraph what the visual says. Keep a sentence only if it adds a fact.
- Tags, numbers and chips count as words.

## Readers that get text only

- All meaning is real text: actor names, step numbers, marks, values, "Rule", table keys.
- CSS `content:` is decoration only. Source order is reading order.
- Test: remove the tags and read. "Agent 1 Edits the fee … You 5 Approve … Visitors see ✓ 4 EUR until the release then ✓ 5 EUR" must make sense.

## Guide patterns: when a set block does not fit

`context-room docs visual-guide` lists them; `--pattern <id>` gives one. It prints the whole guide as JSON (about 16 KB): save it and read the string `data.example.html`:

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
| How do X and Y differ? | Two facts side by side, or a Compare section. `data-comparison`, `data-before-after`, `data-feature-matrix` | Two separate paragraphs |
| What depends on what? | `data-dependency-chain`, `data-pyramid`, `data-status-board` | Loose boxes |
| How much? Which trend? | `data-bar-chart`, `data-grouped-bars`, `data-bullet-chart`, `data-dot-plot`, `data-waterfall`, `data-delta-grid` | `data-ring` or `data-gauge` to compare values |
| Where is one item among many? | A filtered list (`data-cr-list`) | A long static table |
| What does the screen look like? | An HTML wireframe (below) | A screenshot: the reader does not show it |
| How does the result move when I change an input? | 2 or 3 static cases; a simulation only if they are not enough | Animation |

A chart only for real quantities with a unit and a source. Compare by position or length, not by angle or area.

## Rules for a guide diagram (`cr-diagram`)

Node limits are heuristics, tested by the render: 12 nodes per diagram, 12 on an area map, 5 to 9 areas on the home map (16 under district headings).

- One level of zoom. Never a database column next to a person.
- A node label is a noun with its role or state, 4 words at most. Every arrow carries a verb, 4 words at most. Only a strictly linear flow may leave arrows bare.
- Keep a label next to its thing and leave space between groups (one weak study).
- `data-tone="accent"` marks the subject or the critical path: one per diagram, and the label says it too.
- `data-kind` follows the guide (`external`, `state`, `decision`, `event`, `store`). The same kind and the same place for the same thing in the whole set.
- Wrap it in `<div class="cr-diagram-scroll" tabindex="0">`.
- Numbered nodes ("1. Agent edits") match the step list next to them, word for word.
- An agent gets only the labels, in source order, with no direction. So the sentence after the diagram names the path: who does what to what.

## Place the cells: the grid

- 12 columns. Use columns 1 to 12 only: some guide examples go to 16, and columns after 12 have no width.
- Every node, lane, group, boundary and edge carries `style="--col:…;--row:…"`. `--span`: width in columns (3 by default for a node). `--rows`: height.
- The diagram is 680 px wide at least: one column is about 50 px. A node gets `--span:3`, or 2 for one or two short words. Never 1.
- Two rows that fit: 3 nodes at columns 1, 5, 9 (span 3), edges at 4 and 8; or 4 nodes at 1, 4, 7, 10 (span 2), edges at 3, 6, 9.
- An `h` edge takes the free columns between two nodes of a row and points right. A `v` edge takes the free rows between two nodes of a column and points down. `data-reverse` turns the head; `data-arrow="none"` removes it. Keep a free row between rows that a `v` edge joins.
- Read each arrow aloud: "source, verb, target". If it is false, reverse the head or change the verb.
- An edge label fits about 8 characters per column of `--span`.
- A lane, group or boundary is a background cell over the rows of its nodes. In `actor-sequence`, nodes start at column 3.
- A path of 7 steps or more does not fit one row: use a trace table, `data-flow`, or stack steps in one column.

The checker reports overlaps, cells after column 12, 1-column nodes and long edge labels.

## When a picture hurts

| Picture | Problem |
|---|---|
| 3 steps in a line, drawn as boxes | More eye travel, no new relation |
| Two levels of zoom together | The reader cannot group the parts |
| Arrows with no verb | The reader goes back and forth to the text |
| Too many nodes for one view | Split into a parent and child views (heuristic) |
| A gauge or metric for a quality | Decoration that the reader recalls instead of the idea |
| A chart with invented numbers | A false fact |
| A map with arrows | Readers read a process into a structure |
| A hue per area or business actor | Over the colour ceiling, lost in grey |

## A screen as a wireframe

The reader does not show image files. Draw a screen as a small `div.set-wire` (`role="group"`, `aria-label`) with the exact labels of the interface, 8 elements at most. The human finds the labels again on the real screen and quotes them to an agent.

## Simulations

Scripts are off in the reader and in the review. A simulation runs only after acceptance, in the local Hub, with "Run JavaScript". So it is an addition, never the explanation. Make one only when understanding needs an output that moves: two variables that act together, a threshold, a state that changes step by step.

1. The static page is complete: the default case and 2 or 3 named cases in text.
2. It starts on the values of the worked example.
3. 3 controls at most, and named cases as buttons ("Normal", "At the limit", "Beyond").
4. Each change updates the result and one sentence that says what it means.
5. CSS in `<style>`, one inline `<script>` at the end of the `body`, 150 lines at most. No fetch, no import, no saved state.

Never use a script for tabs, search, filters or copy: the `data-cr-*` controls work with scripts off.

## Look at the render

```sh
node <this skill folder>/scripts/render-set.mjs <set folder> --out <image folder>
```

- 4 images per page: 1280 px, 480 px, grey levels, dark theme; plus `render.json`.
- It needs the installed Context Room runtime (`~/.local/share/context-room/current/runtime`, `--runtime <folder>` or `CONTEXT_ROOM_RUNTIME`) and a `playwright-core` with Chromium (`PLAYWRIGHT_CORE`, `node_modules` upward, the runtime, global npm). It installs nothing. It starts a temporary Hub with a temporary home.
- Exit 0: rendered. Exit 1: a page failed or overflows. Exit 2: not rendered: say so at delivery, never "passed".
- A large set gives 4 images × many pages. `--sample` renders home, Find, every hub and one page per type: look at those first. `--only <page>` renders one page.

Look for: a horizontal scroll; a tag on a label; a value cut in two; a first screen that does not answer the question; roles or states that do not differ in grey; text you cannot read in dark; fork lines that miss a branch; track numbers out of line.

Not verified: the BOOX tablet. `set.css` uses `:has()` and `color-mix()`.

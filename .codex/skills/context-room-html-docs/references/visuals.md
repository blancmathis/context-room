# Visuals: one form for one question

## First decide if a picture helps

A picture helps when 3 relations or more must be seen together: who acts on what, what comes after what, which branch applies. Under 3 relations, write a sentence, 3 bullets or a small table.

Each visual answers one question. The heading or the sentence before it asks that question. One Rule note after it says what to conclude. If you cannot write the Rule, remove the visual.

## Two families

| Family | Use it for | Where the markup is |
|---|---|---|
| Set blocks (`set-*` classes of `set.css`) | Actors, order in time, options, states. This is the default. | The templates: copy the block from the template that has it. |
| Guide patterns (`cr-diagram`, `data-*` charts) | Relations in two dimensions, quantities, comparisons | `context-room docs visual-guide --pattern <id>` |

Never write a block or a pattern from memory. The set blocks follow the visual language below. The guide patterns keep their own style: do not put `data-role` or `data-state` on them.

## Three channels, one meaning each

| Channel | Means | How |
|---|---|---|
| Hue | Who acts | `data-role="you"`, `"agent"` or `"system"` |
| Mark and fill | The state of a thing or a result | `data-state="ok"`, `"waiting"` or `"stopped"` |
| Form | The kind of block | One class for each kind (table "Blocks") |

- A hue never shows a page type, an emphasis or a decoration. Do not add a fourth hue.
- Each colour has a second sign: a form and a word. The page stays clear in grey levels.
- Links are ink-coloured and underlined. Blue is not "a link". Blue is "you".
- The checker rejects any other value of `data-role` and `data-state`.

### Roles

| Role | Who | Hue | Tag | Edge |
|---|---|---|---|---|
| `you` | The human who reads | blue `#0072b2` | filled, round | solid |
| `agent` | An AI agent | amber `#e69f00` | hollow, dashed, round | dashed |
| `system` | The product or the machine | slate `#64748b` | tinted, square | solid |

Write the actor as text: `<span class="set-who">You</span>`. For `system`, the tag text is the name of the product ("Slipway" in the templates). One actor for each block. A thing (a file, a change, a version) is not an actor: give it a state, not a role.

### States

| State | Mark | Form | Meaning |
|---|---|---|---|
| `ok` | ✓ | green `#0a7d5a`, filled | in effect now |
| `waiting` | … | neutral, dotted, no fill | not decided |
| `stopped` | ✕ | red `#c62828`, outline, no fill | rejected or blocked |

- Fill means "in effect". Type the mark in the text: `<span class="set-state" data-state="ok">✓ live</span>`.
- The word of the chip is free: "live", "applied", "Not chosen". The three marks are fixed.
- Put the state on the fact that has it. Write "✕ Change sent back", then "Visitors see 4 EUR" with no mark. Do not write "✕ Visitors see 4 EUR": that price is in effect, it is not stopped.
- A page that uses the states shows the three chips once, with their meaning in the words of the project (`p.set-legend`, home template).

## Blocks: choose the form from the question

| The reader asks | Block | Limit | Copy from |
|---|---|---|---|
| What is the answer? | `section.set-answer` + `h2#in-short` | 35 words, on the first screen | every template |
| Who does what? What exists at the same moment? | `.set-facts` > `article[data-role]` or `article[data-state]` | a verb + 8 words each | `index`, `concept`, `decision` |
| How do the parts connect? | `.set-flow` | 5 nodes, 3 words for each label | `index` |
| What happens in time? | `.set-track`, then `ol.set-steps` | 6 steps, 2 sentences each | `tour`, `mechanism` |
| What are my options? What if it fails? | `.set-fork` | 3 branches, 1 sentence + 1 chip each | `mechanism`, `decision` |
| What must I keep? | `p.set-note[data-kind=rule]` | 1 sentence, after each visual | every template |
| What do I get wrong? | `.set-myth` (2 `<p>`: You may think / In fact) | 1 pair | `concept` |
| What works today? | `ul.set-status` (`<b>✓ Works</b><span>…</span>`) | 1 line each | `index` |
| The rare cases? | `details` | closed | `mechanism` |
| What do I remember? | `section.set-remember` + `h2#remember` | 3 lines | `tour` |

An empty block is a removed block. Delete a status row that says "nothing": the checker warns about it.

Notes: `<p class="set-note" data-kind="rule"><b>Rule</b> …</p>`. The kinds are `rule`, `watch`, `example` and `unverified`. The first word (Rule, Watch, Example, Not verified) is real text in `<b>`.

### The first visual of each page type

| Type | Opens with |
|---|---|
| Home | Facts "who does what", the legend of the states, then one flow: the system on one screen |
| Tour | The Example note, the track, then the steps with the same numbers |
| Concept | Two facts side by side at the same moment, each with its state: the notion and the thing people confuse it with |
| Mechanism | The steps with the followed value, then one fork for each "what if" |
| Decision | Facts for the line between the actors, then a fork of the options: "✓ In effect", "✕ Not chosen" |
| Troubleshooting, glossary | A filtered list (`data-cr-list`). No visual. |

### Flow: each arrow has a verb

```html
<div class="set-flow">
  <div class="set-node" data-role="agent"><span class="set-who">Agent</span><strong>Edits the site</strong><span>On its own branch</span></div>
  <span class="set-verb">pushes</span>
  <div class="set-node" data-state="waiting"><span class="set-state" data-state="waiting">… waiting</span><strong>Preview</strong><span>A private copy</span></div>
</div>
```

A node is an actor (`data-role`) or a thing with a state (`data-state`). Between two nodes there is always a `span.set-verb` with a verb in it: the checker gives an error for a missing arrow and for an empty one. A flow is a row on a wide screen and a column on a narrow one.

### Track: steps on a line, and what stays true below them

```html
<div class="set-track" style="--n:6">
  <div class="set-node" data-role="agent"><span class="set-who">Agent</span><b class="set-n">1</b><strong>Edits the fee</strong></div>
  <!-- … one node for each step, --n is their count -->
  <div class="set-band" data-state="ok" style="--col:1;--span:5">Visitors see <b>✓ 4 EUR</b> until the release</div>
  <div class="set-band" data-state="ok" data-new style="--col:6">then <b>✓ 5 EUR</b></div>
</div>
```

A band shows a fact that holds across steps. `--col` is the first step, `--span` the number of steps. `data-new` marks the moment of change. The text of a band must make sense alone.

### Steps: the same numbers, with the detail

```html
<ol class="set-steps">
  <li data-role="system"><h3 id="3-slipway-builds-a-preview"><b class="set-n">3</b> <span class="set-who">Slipway</span> builds a preview</h3>
    <p>One or two sentences.</p>
    <span class="set-val">visitors see 4 EUR</span></li>
</ol>
```

The track and the steps use the same numbers and the same verbs. A rule can then say "step 5".

### One followed value for each page

Choose one quantity that the reader follows down the page, for example "what visitors see". The bands and `.set-val` show this quantity and no other. Show `.set-val` only where the value appears first and where it changes. Put `data-new` on the change. The checker warns when the same value sits on more than 2 steps in a row.

### Fork: one start, one condition for each branch

```html
<div class="set-fork">
  <div class="set-from" data-role="you"><span class="set-who">You</span> on the preview page of change <strong>c-118</strong></div>
  <div class="set-branches">
    <article data-state="ok"><span class="set-if">If you press Approve <kbd>A</kbd></span><span class="set-state" data-state="ok">✓ Change live</span><p>Visitors see 5 EUR.</p></article>
    <article data-state="stopped"><span class="set-if">If you press Send back <kbd>S</kbd></span><span class="set-state" data-state="stopped">✕ Change sent back</span><p>Visitors see 4 EUR.</p></article>
  </div>
</div>
```

Each branch starts with "If …". The chip is the state of the thing that the fork decides. The sentence gives the followed value.

## Between two blocks

- Do not draw a line between two HTML blocks (no SVG, no border trick). `set.css` draws the lines inside a flow, a track and a fork. Nothing else is joined by a line.
- The position carries the relation. Time: a track or an ordered list. The same moment: side by side (facts). Alternatives: a fork.
- Close each visual with one Rule note. It says the one thing that the visual proves.
- The last line of a section asks the question of the next section: "What if a check fails at step 3?".
- Put the glossary link on the noun, in the node or in the sentence, at its first use on the page.
- Use one example for the whole set. Mark it with an Example note.

## Fewest words

- First screen: stepper, title, the question, In short, and the top of the first visual.
- A node label starts with a verb. The actor tag replaces the subject of the sentence.
- Do not say in a paragraph what the visual says. Keep a sentence only if it adds a fact.
- Exceptions go into `details`. The summary is a noun phrase or a question.
- Tags, numbers and chips count as words. The word budgets of each page type are in [writing.md](writing.md). Never delete a fact for a count: move it.

## Readers that get text only

Agents and search get the text without CSS. So:

- All meaning is real text: actor names, step numbers, marks (✓ … ✕), values, "Rule".
- CSS `content:` is only for decoration: the "+" of details, the "→" of a card, the ticks of a list.
- Source order is reading order. Do not reorder blocks with CSS.
- Test: remove the tags and read. "Agent 1 Edits the fee … You 5 Approve … Visitors see ✓ 4 EUR until the release then ✓ 5 EUR" must make sense.

## Guide patterns: when a set block does not fit

Get the list with `context-room docs visual-guide`. For one exact example, add `--pattern <id>`. The command prints the whole guide as JSON each time (about 16 KB), so save it to a file and read only what you need. The markup to copy is the string `data.example.html`:

```sh
context-room docs visual-guide --pattern system-landscape > /tmp/vg.json
node -e 'console.log(JSON.parse(require("fs").readFileSync("/tmp/vg.json","utf8")).data.example.html)'
```

`data.patterns` is the list of patterns. `data.choose` and `data.rules` are the rules of the guide itself.

| The reader asks | Use | Do not use |
|---|---|---|
| Fewer than 3 relations, or a plain list | None: prose, bullets, small table | Any diagram |
| Who does what, in which order? What are the steps? | Set blocks: track and steps. `data-cycle` for a loop, `data-timeline` for dates, `data-swimlane` when two actors act at the same time | A grid diagram for a straight line |
| Which path applies? What if it fails? | Set block: fork. `branching-decision` for more than 3 branches or two levels | Nested prose |
| What exists? Who owns what? Where are the borders? | `system-landscape`; `data-tree` for a hierarchy | A flow: it loses owners and borders |
| Why did this happen? | `causal-chain` | `actor-sequence` |
| Why this choice? | Set block: fork of the options. `data-decision-matrix` or `data-pros-cons` for 3 criteria or more | `data-quadrant` without two real axes |
| How do X and Y differ? | Two facts side by side. `data-comparison`, `data-before-after` or `data-feature-matrix` for 3 rows or more | Two separate paragraphs |
| What depends on what? Which layers? | `data-dependency-chain`, `data-pyramid`, `data-status-board` | Loose boxes |
| How much? Which trend? | `data-bar-chart`, `data-grouped-bars`, `data-bullet-chart`, `data-dot-plot`, `data-waterfall`, `data-delta-grid` | `data-ring` or `data-gauge` to compare several values |
| Where is one item among many? | A filtered list (`data-cr-list`) with search | A long static table |
| What does the screen look like? | An HTML wireframe (below) | A screenshot: the reader does not show it |
| How does the result move when I change an input? | 2 or 3 static cases; a simulation only if they are not enough | Animation |

Use a chart only for real quantities with a unit and a source. Compare by position or length (bars, dots), not by angle or area. A headline number is a metric only if the reader acts on it.


## Rules for a guide diagram (`cr-diagram`)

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
| A line drawn between two HTML blocks | It breaks at another width, and a text-only reader never sees it |
| A state mark on a fact that does not have this state | The reader believes that a value in effect is stopped |

## The trace of a mechanism

The steps with `.set-val` are the trace: one beat for each step, who acts, and the followed value where it changes. Use a table only when each beat has 3 values or more to compare. Wrap it in `<div class="cr-table-wrap"><table class="cr-table">`.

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

## Look at the render

You write a page without seeing it. The checker cannot judge order, contrast or sense. So render the set and look at each image.

```sh
node <this skill folder>/scripts/render-set.mjs <set folder> --out <image folder>
```

- It writes 4 images for each page: 1280 px, 480 px, grey levels, dark theme. It also writes `render.json` (sizes, overflow, background).
- It needs the installed Context Room runtime (`~/.local/share/context-room/current/runtime`, or `--runtime <folder>`, or `CONTEXT_ROOM_RUNTIME`) and a `playwright-core` with its Chromium on the machine. The runtime does not ship `playwright-core`. The script looks in `PLAYWRIGHT_CORE`, in `node_modules` from the current folder upward, in the runtime, then in the global npm folder. It installs nothing.
- It starts a temporary Hub on a free local port with a temporary home. It does not read or change your Hub.
- Exit 0: rendered. Exit 1: a page failed or is wider than its frame. Exit 2: not rendered. Exit 2 means "skipped", not "passed": say so at delivery.

Look for these defects:

- a horizontal scroll, a tag on top of a label, a value cut in two ("5 / EUR");
- a first screen that does not answer the question of the page;
- in grey: roles that do not differ by tag form and edge, states that do not differ by mark and fill;
- in dark: a text or a border that you cannot read;
- a fork line that does not touch its branch, step numbers that do not align in the track.

Not verified: the BOOX tablet. `set.css` uses `:has()` and `color-mix()`, and no render was made on that device.

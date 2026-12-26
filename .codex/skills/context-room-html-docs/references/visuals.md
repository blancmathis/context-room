# Visuals: one form for one question

## First decide if a picture helps

A picture helps when 3 relations or more must be seen together: who acts on what, what comes after what, which branch applies. Under 3, write a sentence, 3 bullets or a small table. Each visual answers one question, asked by the heading or the sentence before it. If you cannot say in one sentence what to conclude, remove the visual. Write that sentence as a Rule note only when In short does not say it already.

- **Models** ([models.md](models.md)): one mechanism the reader plays, case by case. The first choice when something moves, waits, fills, stops or opens.
- **Set blocks** (`set-*` classes of `set.css`): actors, order in time, options, states, rules. The default for the rest. Copy the block from the template that has it.
- **Guide patterns** (`cr-diagram`, `data-*` charts): relations in two dimensions, quantities, comparisons. Read [diagram.md](diagram.md) first. No `data-role` or `data-state` on them.
- **Structure view** (what exists, who owns what, borders: boxes, containment, no arrows) and **behaviour view** (what happens in time: flow, track, steps, verbs on arrows) are never mixed in one visual.

## Three channels, one meaning each

- **Hue** = the kind of actor: `data-role` `you` (a human; `person` is an alias), `agent` (an AI agent), `system` (software, a service, a provider). Never a page type, an area, an emphasis or a decoration; no fourth hue.
- **Mark and fill** = the state of a thing or a result: `data-state` `ok` ✓ (in effect now), `waiting` … (not decided), `stopped` ✕ (the system refused or blocked).
- **Form** = the kind of block (table "Blocks"). Colours, tags and edges: `check-set.mjs --rules`. Each colour has a second sign: the page stays clear in grey.
- No legend: the tag names the actor, the mark names the state, where they stand.
- The tag names the actor: `<span class="set-who">Parent</span>`, "Coding agent", "Stripe". Business actors get a name, not a hue. Two humans in one flow: separate steps, one hue. One actor per block. A thing (a file, an order, a version) is not an actor: give it a state or a label. If the product has its own AI, the glossary separates it from the coding agent.
- Type the mark in the text: `<span class="set-state" data-state="ok">✓ live</span>`. A refusal the human chose (Send back) gets a neutral `set-label`, no fourth mark.
- Put the state on the fact that has it, true at that point of the story: "✕ Change sent back", then "Visitors see 4 EUR" with no mark. A finished act never shows "waiting". Domain states (paid, refunded) are neutral `span.set-label` or table cells. An area is a text code (`BIL`) and a name, never a hue.

## Blocks: choose the form from the question

| The reader asks | Block | Limit | Copy from |
|---|---|---|---|
| What is the answer? | `section.set-answer` + `h2#in-short` | first screen | every template |
| Who does what? What exists at once? | `.set-facts` > `article[data-role]` or `[data-state]`; `[data-not]`: what it does not do, solid ink, label "not", no ✕ | a verb + 8 words each | `hub`, `decision` |
| How do the parts connect? | `.set-flow`: a `span.set-verb` between each pair of nodes | 5 nodes, 3 words a label | `index` |
| What happens in time? | `ol.set-steps` with `set-val` values. A `.set-track` above it (same numbers; under 760 px only its bands stay) only when two things run at once or a fact holds across steps (a band, below) | 6 steps, 2 sentences each | `tour`, `mechanism` |
| What stops it? What opens it? How many, how long? | `figure.set-model`, generated ([models.md](models.md)) | 1 mechanism, 2 to 4 cases | `mechanism` |
| What are my options, when nothing moves? | `.set-fork`: one start, branches "If …" with one chip | 3 branches | `decision` |
| Which rule applies? | `article.set-rule` (below) | one per rule ID | `concept`, `mechanism` |
| How do 3 items or more compare? | `table.cr-table` with keyed cells (below) | 2 to 4 columns | `component` |
| What touches this? | `ul.set-rel`: `<li><b>verb</b> link</li>` | 5 links | `component` |
| What do I get wrong? | `.set-myth` (You may think / In fact) | 1 pair | `concept` |
| What works today? Doc or code? | `ul.set-status` | 1 line each | [writing.md](writing.md), owner and code |
| How do I change it? | `section.set-change` ([writing.md](writing.md)) | one row per key | `concept` |
| What does the screen look like? | `div.set-wire` (`role="group"`, `aria-label`), the exact interface labels | 8 elements | — |
| The rare cases? | `details` | closed | `mechanism` |
| What do I remember? (optional: a fact the steps lack) | `section.set-remember` | 3 lines | `tour` |

**Notes and marks.** `<p class="set-note" data-kind="rule"><b>Rule</b> …</p>`; the first word is real text.

| Mark | Use |
|---|---|
| Rule (`data-kind=rule`) | The one thing a visual proves, after it |
| Example (`data-kind=example`) | A value or case that illustrates |
| Watch (`data-kind=watch`) | A trap to know before acting. Neutral ink, full frame and "!", no hue |
| Not verified (`data-kind=unverified`) | A fact with no checked source |
| "Simplified:" (first word) | A layer that leaves something out: say what, link the full rule |
| ✓ Works · ○ Planned · ? Not verified (`ul.set-status`; a planned row or note takes `data-kind="planned"`: label "○", muted) | What the product does today, apart from what is planned |

**Track.** A band (`set-band`) shows a fact that holds across steps: `--col` is the first step, `--span` the count, `data-new` marks the change. Its text makes sense alone. No template holds a track; copy this one:

```html
<div class="set-track" style="--n:3">
  <div class="set-node" data-role="agent"><span class="set-who">Agent</span><b class="set-n">1</b><strong>Pushes</strong></div>
  <div class="set-node" data-role="you"><span class="set-who">You</span><b class="set-n">2</b><strong>Approve</strong></div>
  <div class="set-node" data-role="system"><span class="set-who">Slipway</span><b class="set-n">3</b><strong>Releases</strong></div>
  <div class="set-band" data-state="ok" style="--col:1;--span:2">Visitors see <b>✓ 4 EUR</b> until the release</div>
  <div class="set-band" data-state="ok" data-new style="--col:3">then <b>✓ 5 EUR</b></div>
</div>
```

**One followed value per page.** Choose one quantity ("what visitors see"). Show it only where it first appears and where it changes (not on every step).

**Fork.** Each branch starts with "If …". The chip is the state of the thing the fork decides; the sentence gives the followed value. Otherwise is the outcome of the same test when If is false. The end states of a process are one fork, 3 branches at most; more: branching-decision ([diagram.md](diagram.md)). A branch that a rule card details ends with its ID as a link, `<a href="#rel-r01">REL-R01</a>`; that card keeps Why and Source only.

## Rule cards

One rule = one `article.set-rule` at every width, copied from `concept.view.html`: an `h3` or `h4` "ID Name" with `id` = the lower-case ID (`REL-R02 Preview stays private`, `id="rel-r02"`), then five keyed lines `p[data-key]`: if, then, otherwise, why, source, each opening with its `span.set-key` ("If:"). Then and Otherwise carry a state mark. Words: [writing.md](writing.md).


- Every owned R ID has its card; never a table with an If column.
- Owned IDs per page: concept 2 R, mechanism 3 R, component 3 R, decision 1 D and no R. Over: split by meaning.

## Tables

A real table only compares 3 items or more on 2 to 4 columns: transitions (From · Event (who) · Only if · To), fields (Field · Means · Written by · Read by). One Source line under the table (`p[data-key=source]`), as in `component.view.html`.
- `<div class="cr-table-wrap"><table class="cr-table">`, a header row of `th`, one row per item.
- Each cell starts with its column key as text: `<td><span class="set-key">Field:</span> day</td>` (French `Champ :`). An agent gets the cells joined by spaces, so the key keeps the column. `set.css` hides the keys on wide screens and stacks rows as cards under 760 px.

## Between blocks, and fewest words

- No line between two HTML blocks (no SVG, no border trick). Position carries the relation: time is a track or an ordered list, same moment is side by side, alternatives are a fork.
- Change over time is a model, or static frames (track, before / after) when one look at both is enough. No scripts. A model never holds the only copy of a fact, and its end stays on the screen: on e-ink, that is what the reader sees.
- All meaning is real text: actors, step numbers, marks, values, "Rule", keys. CSS `content:` is decoration only; source order is reading order. Test: remove the tags and read.

## Calm blocks

The 10 calm rules are in SKILL.md. For a visual they mean:
- **Edges.** The role or the state shows by the tag, the tint and the kind of frame (solid, dashed), never by a thick bar on one edge. Thin lines stay where they carry a relation: the rail of the steps, the lines of a fork, the arrow of a flow.
- **Marks.** `set-state` answers "which one is different?". 3 rows with the same mark: say it once above the list (warning `mark-repeat`). Then and Otherwise of a rule card keep their two marks: they differ.
- **Type of a page.** Plain words in a link card ("Mechanism · 6 min"), no box around it. The page name follows only when it says more than the question.
- **Links.** `a.set-link`, a row of `set-rel` and a row of Find are one link each: one address per row, the text first.

## The reader and the render

The reader keeps your `<style>`, classes and inline SVG; use the theme variables, never fixed colours (`model.css` holds the colours of the models, for both themes). `<img>` shows `data:` images only: draw a screen as a `set-wire`. Scripts are off ([diagram.md](diagram.md), "Run JavaScript"); details: `check-set.mjs --rules`.

Look at the 4 images of each page (1280, 480, grey, dark) and at the sheet of each model. Look for: an element nobody would miss; a line that repeats another; a tag on a label; a first screen that does not answer; roles or states that do not differ in grey; text unreadable in dark; fork lines that miss a branch; track numbers out of line. The script itself flags sideways scroll at every width (closed `<details>` opened for the measure), text cut inside a block, code cut mid-word (`cut`: split path and `#symbol` into two `<code>`) and a path bar of more than 2 rows at 480.

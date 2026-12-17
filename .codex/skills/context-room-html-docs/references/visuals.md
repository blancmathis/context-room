# Visuals: one form for one question

## First decide if a picture helps

A picture helps when 3 relations or more must be seen together: who acts on what, what comes after what, which branch applies. Under 3, write a sentence, 3 bullets or a small table. Each visual answers one question, asked by the heading or the sentence before it. One Rule note after it says what to conclude. If you cannot write the Rule, remove the visual.

- **Set blocks** (`set-*` classes of `set.css`): actors, order in time, options, states, rules. The default. Copy the block from the template that has it.
- **Guide patterns** (`cr-diagram`, `data-*` charts): relations in two dimensions, quantities, comparisons. Read [diagram.md](diagram.md) first. No `data-role` or `data-state` on them.
- **Structure view** (what exists, who owns what, borders: boxes, containment, no arrows) and **behaviour view** (what happens in time: flow, track, steps, verbs on arrows) are never mixed in one visual.

## Three channels, one meaning each

| Channel | Means | How |
|---|---|---|
| Hue | Kind of actor | `data-role`: `you`, `agent`, `system` |
| Mark and fill | State of a thing or a result | `data-state`: `ok`, `waiting`, `stopped` |
| Form | Kind of block | One class per kind (table "Blocks") |

- A hue never shows a page type, an area, an emphasis or a decoration. No fourth hue. Each colour has a second sign, a form and a word: the page stays clear in grey.
- `unstyled-role` / `unstyled-state` (error): a value that `set.css` does not style. `person` is an alias of `you`.
- The legend is generated. Put `<!-- nav legend -->` `<!-- /nav -->` right after `</header>`: required on a page with `data-role` or `data-state` (error). `--write-nav` writes the roles and states of that page, in its words (first `set-who`, first `set-state` of each). A legend written by hand is a warning.

| Role | Who | Hue | Tag | Edge |
|---|---|---|---|---|
| `you` | A human: the reader, a customer, support | blue `#0072b2` | filled, round | solid |
| `agent` | An AI agent | amber `#e69f00` | hollow, dashed, round | dashed |
| `system` | Software: the product, a service, a provider | slate `#64748b` | tinted, square | solid |

- The tag names the actor: `<span class="set-who">Parent</span>`, "Coding agent", "Stripe". Business actors get a name, not a hue. Two humans in one flow: separate steps, one hue.
- One actor per block. A thing (a file, an order, a version) is not an actor: give it a state or a label. If the product has its own AI, the glossary separates it from the coding agent.

| State | Mark | Form | Meaning |
|---|---|---|---|
| `ok` | ✓ | green `#0a7d5a`, filled | in effect now |
| `waiting` | … | grey, dotted, no fill | not decided |
| `stopped` | ✕ | red `#c62828`, outline | rejected or blocked |

- Type the mark in the text: `<span class="set-state" data-state="ok">✓ live</span>`. The chip word is free; the three marks are fixed. Red means `stopped`, nothing else.
- Put the state on the fact that has it, true at that point of the story: "✕ Change sent back", then "Visitors see 4 EUR" with no mark. A finished act never shows "waiting".
- **Domain states** (paid, refunded) are not marks: a neutral `span.set-label` or a table cell.
- **An area** is a text code (`BIL`) and a name, never a hue.

## Blocks: choose the form from the question

| The reader asks | Block | Limit | Copy from |
|---|---|---|---|
| What is the answer? | `section.set-answer` + `h2#in-short` | first screen | every template |
| Who does what? What exists at once? | `.set-facts` > `article[data-role]` or `[data-state]`; `[data-not]`: what it does not do | a verb + 8 words each | `concept`, `decision` |
| How do the parts connect? | `.set-flow`: a `span.set-verb` between each pair of nodes (error without) | 5 nodes, 3 words a label | `index` |
| What happens in time? | `.set-track` (hidden under 760 px), then `ol.set-steps` with the same numbers and `set-val` values | 6 steps, 2 sentences each | `tour`, `mechanism` |
| What are my options? How does it end? | `.set-fork`: one start, branches "If …" with one chip | 3 branches | `mechanism`, `decision` |
| Which rule applies? | `article.set-rule` (below) | one per rule ID | `concept`, `mechanism` |
| How do 3 items or more compare? | `table.cr-table` with keyed cells (below) | 2 to 4 columns | `component` |
| What touches this? | `ul.set-rel`: `<li><b>verb</b> link</li>` | 5 links | `hub`, `component` |
| What do I get wrong? | `.set-myth` (You may think / In fact) | 1 pair | `concept` |
| What works today? Doc or code? | `ul.set-status` | 1 line each | `index` |
| How do I change it? | `section.set-change` ([writing.md](writing.md)) | 5 rows | `concept` |
| What does the screen look like? | `div.set-wire` (`role="group"`, `aria-label`), the exact interface labels | 8 elements | — |
| The rare cases? | `details` | closed | `mechanism` |
| What do I remember? | `section.set-remember` | 3 lines | `tour` |

**Notes and marks.** `<p class="set-note" data-kind="rule"><b>Rule</b> …</p>`; the first word is real text.

| Mark | Use |
|---|---|
| Rule (`data-kind=rule`) | The one thing a visual proves, after it |
| Example (`data-kind=example`) | A value or case that illustrates |
| Watch (`data-kind=watch`) | A trap to know before acting. Neutral ink, double left bar and "!", no hue |
| Not verified (`data-kind=unverified`) | A fact with no checked source |
| "Simplified:" (first word) | A layer that leaves something out: say what, link the full rule |
| ✓ Works · ○ Planned · ? Not verified (`ul.set-status`) | What the product does today |

**Track.** A band (`set-band`) shows a fact that holds across steps: `--col` is the first step, `--span` the count, `data-new` marks the change. Its text makes sense alone.

**One followed value per page.** Choose one quantity ("what visitors see"). Show it only where it first appears and where it changes (the checker warns on a value repeated on more than 2 steps).

**Fork.** Each branch starts with "If …". The chip is the state of the thing the fork decides; the sentence gives the followed value. The end states of a process are one fork. `fork-id` (warning): a branch or step that a rule card details ends with that rule ID as a link, `<a href="#rel-r01">REL-R01</a>`.

## Rule cards

One rule = one `article.set-rule` at every width: an `h3` or `h4` "ID Name" with `id` = the lower-case ID, then five keyed lines. Then and Otherwise carry a state mark. Words: [writing.md](writing.md).

```html
<article class="set-rule">
  <h3 id="rel-r02">REL-R02 Preview stays private</h3>
  <p data-key="if"><span class="set-key">If:</span> You open the preview while signed in.</p>
  <p data-key="then"><span class="set-key">Then:</span> <span class="set-state" data-state="ok">✓</span> Slipway shows it.</p>
  <p data-key="otherwise"><span class="set-key">Otherwise:</span> <span class="set-state" data-state="stopped">✕</span> "Not found".</p>
  <p data-key="why"><span class="set-key">Why:</span> A preview can hold a wrong price.</p>
  <p data-key="source"><span class="set-key">Source:</span> <code>slipway:src/preview/access.ts#canOpen</code></p>
</article>
```

- `rule-card` / `rule-mark` (error): a card without its "ID Name" heading or one of the five lines, or Then / Otherwise without a state mark.
- `rule-no-card` (error): an owned R ID whose heading is not in a rule card. `rule-table` (error): a table with an If column.
- `rule-cap` (error): owned IDs per page: concept 2 R, mechanism 3 R, component 3 R, decision 1 D and no R. Over: split by meaning.

## Tables

A real table only compares 3 items or more on 2 to 4 columns (`table-shape`, warning): transitions (From · Event (who) · Only if · To), fields (Field · Means · Written by · Read by). One Source line under the table (`p[data-key=source]`), as in `component.view.html`.
- `<div class="cr-table-wrap"><table class="cr-table">`, a header row of `th` (warning without), one row per item.
- Each cell starts with its column key as text (error without): `<td><span class="set-key">Field:</span> day</td>` (French `Champ :`). An agent gets the cells joined by spaces, so the key keeps the column. `set.css` hides the keys on wide screens and stacks rows as cards under 760 px.

## The first visual of each page type

| Type | Opens with |
|---|---|
| Home | The project map: 2 to 4 groups, the areas inside, one verb between groups (`set-flow`); muted parts not covered |
| Hub | The area map (structure view), then Borders as a relation strip |
| Tour | The Example note, the track, then the steps with the same numbers |
| Concept | Two facts side by side, each with its state: the notion and what readers confuse it with. Rule set: an Allowed and a Rejected case |
| Mechanism | The steps with the followed value, then one fork for the end states |
| Component | Structure view: what it holds and owns. No arrows |
| Decision | A fork of the options: the chosen one "✓ In effect", the others a neutral "Not chosen" label |
| Troubleshooting, glossary, Find | A filtered list (`data-cr-list`). No visual |

## Between blocks, and fewest words

- No line between two HTML blocks (no SVG, no border trick). Position carries the relation: time is a track or an ordered list, same moment is side by side, alternatives are a fork.
- Change over time is static frames (track, before / after): no scripts, and the e-ink reader cannot animate.
- A node label starts with a verb; the actor tag replaces the subject. Tags, numbers and chips count as words.
- All meaning is real text: actors, step numbers, marks, values, "Rule", keys. CSS `content:` is decoration only; source order is reading order. Test: remove the tags and read.

| A picture hurts when | Because |
|---|---|
| 3 steps in a line are drawn as boxes | More eye travel, no new relation |
| Two levels of zoom are together | The reader cannot group the parts |
| Arrows have no verb, or a map has arrows | Readers go back to the text, or read a process into a structure |
| A gauge, a metric or invented numbers stand for a quality | Decoration, or a false fact |
| A hue marks an area or a business actor | Over the colour ceiling, lost in grey |

## What the reader renders

- `cr-*` classes get the theme styles. Your `<style>`, classes, `style` attributes and inline SVG are kept; use the theme variables (`--cr-bg`, `--cr-text`, `--cr-muted`, `--cr-line`, `--cr-accent`, `--cr-secondary`, `--cr-positive`, `--cr-negative`, `--cr-code`, `--cr-radius`, `--cr-gap`), never fixed colours.
- `<img>` shows only `data:` images (error otherwise): draw a screen as a `set-wire`. `https:` and `mailto:` links, `iframe`, `object`, `embed`, `on*` attributes and forms are removed. Scripts are off ([diagram.md](diagram.md), "Run JavaScript").
- Nothing depends on hover or animation. Under 760 px the grids become one column.

## Look at the render

`render-set.mjs` makes 4 images per page: 1280 px, 480 px, grey levels, dark theme. Look at `--sample` first. Look for: a horizontal scroll; a tag on a label; a value or a code cut mid-word (a break after a real hyphen is accepted); a first screen that does not answer; roles or states that do not differ in grey; text unreadable in dark; fork lines that miss a branch; track numbers out of line.

Not verified: the BOOX tablet. `set.css` declares a plain fallback before each `color-mix()`, and no meaning or layout depends on `:has()`: keep it so when you add a set class.

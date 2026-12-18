# Outline: Slipway previews

A small set (references/small-set.md): one topic, 15 pages at most. Copy each new page from `../`, remove `data-area`, add its row. Then run `check-set.mjs --write-nav`.

## Questions

From questions.md (references/question-test.md). Kind: learn, find or change. Target: `page.view.html#id`, or `Not covered`.

| Question | Kind | Target |
|---|---|---|
| What is a preview? | learn | `index.view.html#in-short` |
| What happens between a push and a preview? | learn | `index.view.html#the-topic-in-one-picture` |
| What must happen before visitors see a change? | find | `index.view.html#the-topic-in-one-picture` |
| How long does Slipway keep a preview? | find | Not covered |

## Coverage

One row per entry the actors use (command, route, button, what they read first), in the order of the procedure (the first cites its doc as path:line), per human decision, per mode and per cause of a problem named in the request. Kind: entry, decision (its page holds a decision screen), mode (each value of a switch read on the path) problem (one row per cause), input, state or object. With no switch, one line `Modes: none — why`; with no saved state, `States: none — why`. An entry, decision or mode gives its exact visible name in backticks. Covered in: `page.view.html#anchor`, or `Not covered: reason` with where the reader would look.

| Kind | Item | Covered in |
|---|---|---|
| entry | Agent runs `slipway push` (README.md:42) | `index.view.html#the-topic-in-one-picture` |
| problem | How long a preview stays | Not covered: the retention setting is in the Slipway account, outside this topic |

Modes: none — `slipway push` takes no option on this path.
States: none — a preview is built in one step and saves no state between steps.

## Pages

| Area | Code | Path order | Page | Type | Question | IDs | depends_on | Answers |
|---|---|---|---|---|---|---|---|---|
| — | — | Start 1 | `index.view.html` Home | home | What is a preview, and who sees it? | — | {{owner.id}} | — |
| — | — | — | `glossary.view.html` Glossary | glossary | What does a word of these pages mean? | — | {{owner.id}} | — |

## ID registry

One row per ID, when its page is written: an ID is never reused.

| ID | Name | Status | Retired | Replaced by |
|---|---|---|---|---|

## Code

- Slipway: slipway:src/hooks/push.ts, slipway:src/preview/build.ts, slipway:src/approve.ts

## Terms

- preview, previews -> preview
- live version -> live-version

## Not covered

- How long Slipway keeps a preview

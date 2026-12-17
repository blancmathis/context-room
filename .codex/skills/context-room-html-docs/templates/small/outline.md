# Outline: Slipway previews

A small set: one topic, 15 pages at most. No areas, no hub, no Find, no Project review, no `data-area`. `check-set.mjs --write-nav` reads this file and writes the frame, the pager, the legend, the duration and Used by. Empty cell: `—`.

- IDs take a 3-letter project code (`SLP`). The code is in IDs only: not in file names, not in `context_room.id`.
- To add a page, copy its type from the skill's `templates/` folder, not your set (`../tour.view.html`, `../mechanism.view.html`, `../decision.view.html`, …), remove `data-area` and add its row below.
- The last page of the Start path holds "Check yourself". Its Next goes back to the home page.
- `set.css` here is a copy of `../set.css`. Copy the whole folder to start a set.
- Above 15 pages, or with a second area, move to the whole-project shape (`../outline.md`).

## Questions

Fill this table before you write a page. One row per reader question. Kind: learn, find or change. Target: `page.view.html#id`, or `Not covered`.

| Question | Kind | Target |
|---|---|---|
| What is a preview? | learn | `index.view.html#in-short` |
| Why is a built change not live? | learn | `two-versions.view.html#two-versions-at-the-same-moment` |
| Who can open a preview? | find | `two-versions.view.html#slp-r01` |
| How do I let a teammate open previews? | change | `two-versions.view.html#change-this` |
| How long does Slipway keep a preview? | find | Not covered |

## Self-test

Before you submit: read only the target of each question above, then write one line per question, ok or fixed.

- What is a preview? ok
- Who can open a preview? fixed: the rule card had no Otherwise row

## Pages

| Area | Code | Path order | Page | Type | Question | IDs | depends_on | Answers |
|---|---|---|---|---|---|---|---|---|
| — | — | Start 1 | `index.view.html` Home | home | What is a preview, and who sees it? | — | {{owner.id}} | — |
| — | — | Start 2 | `two-versions.view.html` Two versions | concept | Why do visitors not see a change that is already built? | SLP-R01 | {{owner.id}} | is-isnt #what-is-easy-to-get-wrong; example #two-versions-at-the-same-moment; seen-in n/a: a one-topic set |
| — | — | — | `glossary.view.html` Glossary | glossary | What does a word of these pages mean? | — | {{owner.id}} | — |

## Code

- Slipway: slipway:src/hooks/push.ts, slipway:src/preview/build.ts, slipway:src/approve.ts

## ID registry

| ID | Name | Status | Retired | Replaced by |
|---|---|---|---|---|
| SLP-R01 | Preview stays private | active | — | — |

## Terms

The words a new reader does not know. Forms, then the id of the glossary entry. The first use on each page links to it.

- preview, previews -> preview
- live version -> live-version

## Not covered

- How long Slipway keeps a preview

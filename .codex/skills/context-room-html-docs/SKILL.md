---
name: context-room-html-docs
description: Design and write multi-page HTML documentation in Context Room that a human understands fast, from one topic to a whole project. Covers the set structure (outline.md, Start path, areas with hubs, Find, Project review), the page types (home, hub, tour, concept, mechanism, component, decision, troubleshooting, glossary, find, review), the generated navigation frame, the method to explain a hard notion, visuals, item IDs and "Change this" requests for agents, reader tests and a set checker. Use when asked to explain a project, a site, a feature or a notion to a human in Context Room, to create or improve `.view.html` pages or a documentation set, or when a human says the documentation is hard to follow.
---

# Context Room HTML documentation

The human directs the agents, and can direct only what they understand. Their attention is the scarce resource. So write these pages for the human. The same words and addresses then serve the agents.

## Choose the path first

| Set | Path |
|---|---|
| One topic, up to about 15 pages (example: 6 pages) | A small set: `outline.md` with one row per page, Code `—`, one Start path. No areas, no hubs, no Find, no Project review. Same tools, same frame. IDs use a 3-letter project code ([set-architecture.md](references/set-architecture.md), "Small set"). |
| A whole project, 2 areas or more, or more than about 15 pages | Areas with a 3-letter code, one hub per area, a Start path, area paths, Find, root glossary, Project review. Build it in slices: root first, then one area per proposal. `templates/` is such a set, with one area. |
| One notion or one mechanism | If the project has a set, add the page to it as one row of its `outline.md`: it gets the frame. Otherwise a lone page next to its owner: no `outline.md`, no frame, no pager; delete the `<!-- nav … -->` markers. `check-set.mjs` checks sets only, so a lone page passes the page tests and G5 ([quality.md](references/quality.md)). |

Markdown stays the default for exact facts, lists, contracts and procedures. Make HTML pages when a human must build a mental model: parts, flows, states, reasons. Never create an empty page or an empty area.

**The rule above all.** Teach the model, not the inventory. Each page answers one question that a human really asks. It shows one real case before the rule. It uses a picture only where relations need space. A page is done when a reader who knew nothing can **predict** what the system does in a new case and can **name** the thing to change.

This skill adds to `context-room-documentation`, which owns document IDs, dependencies, proposals and review. Follow both.

## Workflow

1. **Readers and questions.** Write who reads, what they know, and their language. List questions per job: learn, find, change. For a project: choose the areas (5 to 9, codes like `BIL`), the project case, and the 3 to 5 threshold notions. Ask the human only what you cannot deduce: 3 questions at most, once.
2. **Truth.** Read the accepted owners with `context-room docs search` and `docs read`, then the code and tests. Keep a fact list with sources. For each object, note what happens when it is created, changed, deleted and left waiting. Mark an unknown "Not verified". Never guess.
3. **Outline.** Write `outline.md` in the set folder, by area: one row per page, the ID registry, Not covered. Format: [set-architecture.md](references/set-architecture.md). For a whole project or a new area, stop here: this is stage 0. Show the outline and ask the human for the stage-0 tasks ([quality.md](references/quality.md)). For a small set, show it and continue unless the scope is unclear.
4. **Proposal.** Start `context-room changes begin --scope local|shared` and edit only its `editRoot`. If an exact fact has no owner, write its Markdown owner first, or declare the page its owner (rule 16).
5. **Write.** Copy `templates/set.css` and one template per page. Write the Start path first, then one area at a time. For each notion, follow [method.md](references/method.md). Read each template in full; delete a block that has nothing true to say. Take set blocks from the templates and guide patterns from `context-room docs visual-guide --pattern <id>` ([visuals.md](references/visuals.md)). Never write a block or a pattern from memory. Write content only: keep the `<!-- nav … -->` markers in pairs and write nothing between them. In a copied template they hold the Slipway frame; `--write-nav` replaces it.
6. **Generate and check.** Run `check-set.mjs <set> --write-nav`, then `check-set.mjs <set>`. Fix every error; read every warning. Render with `render-set.mjs` and look at the images. Then G9: another agent audits every exact row against its Source ([quality.md](references/quality.md)).
7. **Reader test.** A fresh agent reads the `--text` output closed-book, then open-book. A separate agent writes the questions from owners and code. Fix the pages, not the reader. G8, the human round, runs once per new set and once per new area: ask the human to run it. It does not block a slice; the delivery says whether it ran.
8. **Submit.** Run `context-room changes submit`. List the files whose only change is generated, and the changed exact rows (old → new). Point the human to the review. Never accept, reject, verify or trust for them.

Later: when the human asks a question that the set should have answered, answer it, then repair the page that failed. When a fact changes, change its owner first, then every page that `--cites` its ID, in the same proposal.

## Rules that hold on every page

1. **One question.** It is written under the title, in the reader's words, unique in the set. Two questions make two pages.
2. **Answer first.** "In short" gives the true coarse model in 2 or 3 sentences, on the first 480-px screen.
3. **Example before rule.** One real case with real names and values. One project case runs through the tour; each area case zooms on one of its steps, with the same names, IDs and values.
4. **One picture, one question.** No visual under 3 relations. A question before it, one Rule note after it. One level of zoom.
5. **One word per notion.** Define it at first use and link it to the glossary. No synonym in the set. Interface words, commands and code names are terms.
6. **Name the wrong idea when it is real.** "You may think A. In fact B, because C." Only for an error seen, or for a confusable pair named in the outline.
7. **Make the reader predict.** 2 or 3 "what happens if" questions. Each answer in `<details>` gives the result, the reason and a link to its section.
8. **Exact conditions stay visible.** "Only when", "Not when", thresholds and the rule table are in the main text. Only depth goes in `<details>`. Tabs show alternatives, never steps.
9. **Mark the status of a fact.** "Example:" for an illustrative value, "Planned" for future behaviour, "Not verified" for a fact with no checked source.
10. **Never a dead end.** `check-set.mjs --write-nav` writes the top line, the guide line, the compact stepper and the pager from `outline.md`. A page sits on one path at most. Every page has Up and Next, or one primary card. Any page is 2 clicks from home, through a hub or Find.
11. **Stay small.** Budgets are ceilings (table below). Larger: split, keep the summary. Never add words to reach a number; never delete a fact to reach one: move it.
12. **Keep the addresses.** File names, IDs, heading texts and anchors do not change after acceptance.
13. **Change this.** A concept, mechanism, component or decision page ends with "Change this": Lives in, Ask your agent (one request in the fixed grammar), the generated Used by, and Depends on or If you change it when they say something true ([navigation.md](references/navigation.md)).
14. **Items people change carry an ID.** Rules, states, decisions and failures get `BIL-R03`, born in their owner, never changed, never reused. Each ID has its own heading.
15. **Every path ends in a check.** An area path ends at its hub's "Check this area". The Start path ends at the Project review. A small set has no review: its path ends on its last page, which holds "Check yourself".
16. **A value has one owner.** The page declares `canonical_for` and owns the row, or each row names its Source. Every other mention names the ID.
17. **Write in the readers' language.** One language per set (`<html lang>`). Code names stay verbatim in `<code>`. Codes, IDs, file names and anchors stay ASCII.

## Visual language and budgets

`templates/set.css` gives three channels, one meaning each ([visuals.md](references/visuals.md)).

| Channel | Means | Values |
|---|---|---|
| Hue | Kind of actor | `data-role`: `person` (alias `you`), `agent`, `system`. The tag names the actor: "Parent", "Coding agent", "Stripe". |
| Mark and fill | State of a thing | `data-state`: `ok` ✓ in effect, `waiting` … not decided, `stopped` ✕ |
| Form | Kind of block | answer, facts, flow, track, steps, fork, note, myth, status, remember, tables |

An area is a text code, never a hue. A domain state (paid, refunded) is a neutral label, not a mark. All meaning is real text.

| Page type | Words of main content |
|---|---|
| Home | 100 to 180 |
| Hub | 120 to 220, plus 10 to 30 per check question |
| Tour | 180 to 320 |
| Concept, component | 140 to 260 |
| Mechanism | 200 to 380 |
| Decision | 150 to 290 |
| Troubleshooting | 30 to 55 per entry |
| Glossary | 15 to 35 per entry |
| Review | 10 to 30 per question |
| Find | none (generated) |

French: budgets × 1.2.

## Page types

| The reader asks | Type | Template |
|---|---|---|
| What is the project? Where do I start? | Home | `index.view.html` |
| What does this area do? Where do I start in it? | Hub | `hub.view.html` |
| What happens in one real case? | Tour | `tour.view.html` |
| What is X? When is X allowed? | Concept | `concept.view.html` |
| How does X work? What happens when…? | Mechanism | `mechanism.view.html` |
| What is part X, what does it own, what touches it? | Component | `component.view.html` |
| Why this way? When do we revisit? | Decision | `decision.view.html` |
| It failed: why, and what do I do? | Troubleshooting | `troubleshooting.view.html` |
| What does this word mean? | Glossary | `glossary.view.html` |
| Which page answers my question? | Find (generated) | `find.view.html` (markers only) |
| Can I answer without the pages? | Review | `review.view.html` |

Contents of each type: [set-architecture.md](references/set-architecture.md). Procedures and exact reference stay in Markdown; the set links to them.

## Tools

All in this skill folder. Exit 1 = errors, exit 2 = usage or setup problem.

- `node scripts/check-set.mjs <set>`: checks markup, structure, budgets, addresses and `outline.md`. Prints a table (words, minutes, path, clicks). `--write-nav` writes every `<!-- nav … -->` region; a second run says "no change". `--text <out>` writes the text an agent gets. `--json`. `--repo <path>` checks cited code paths and symbols. `--against <git ref>` warns about renamed files, headings and IDs. `--cites <ID>` lists the pages that cite an ID. `--stale <git ref|recorded>` lists pages whose cited code or owner changed. `--allow-placeholders` accepts `{{…}}` (templates only).
- The checker imports `sectionRecords` and `findSection` from Context Room (`$CONTEXT_ROOM_SRC`, the Context Room checkout above the script, or `~/.local/share/context-room/current/runtime/src/`). Without them it stops with exit 2. Until an installed release exports them, run it from another project with `CONTEXT_ROOM_SRC=<Context Room checkout>/src`.
- `node scripts/render-set.mjs <set> --out <images>`: 4 images per page ([visuals.md](references/visuals.md)). `--sample` renders home, Find, every hub and one page per type: look at those first. `--only <page>` renders one page.
- What a tool enforces is not repeated in the references. Read its message and fix the page.

## References

Load `set-architecture.md`, `navigation.md` and `method.md` before the outline; `visuals.md`, `writing.md` and `quality.md` before writing; `medium.md` once.

- [method.md](references/method.md): how to explain a hard notion; the pattern per kind of notion; checks.
- [set-architecture.md](references/set-architecture.md): levels, paths, areas, contents of each type, budgets, files, IDs, `outline.md`, owners.
- [navigation.md](references/navigation.md): the generated frame, blocks per type, Change this, links, labels EN/FR.
- [visuals.md](references/visuals.md): roles, states, blocks, tables, guide patterns, grid rules, render.
- [writing.md](references/writing.md): two layers, sentences, words, rules and requests, language.
- [quality.md](references/quality.md): gates G1 to G9, page and set tests, reader tests, anti-patterns, upkeep.
- [medium.md](references/medium.md): what the Context Room reader renders, removes and gives, and what an agent receives.

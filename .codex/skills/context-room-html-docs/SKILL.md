---
name: context-room-html-docs
description: Design and write multi-page HTML documentation in Context Room that a human understands fast, from one topic to a whole project. Covers the set structure (outline.md with its Questions and Terms, Start path, areas with hubs, Find, Project review), the page types (home, hub, tour, concept, mechanism, component, decision, troubleshooting, glossary, find, review), the generated navigation frame and legend, rule cards, visuals, item IDs and "Change this" requests for agents, reader tests and a set checker. Use when asked to explain a project, a site, a feature or a notion to a human in Context Room, to create or improve `.view.html` pages or a documentation set, or when a human says the documentation is hard to follow.
---

# Context Room HTML documentation

The human directs the agents, and can direct only what they understand. Their attention is the scarce resource. So write these pages for the human. The same words and addresses then serve the agents. This skill adds to `context-room-documentation`, which owns document IDs, dependencies, proposals and review.

Markdown stays the default for exact facts, lists, contracts and procedures. Make HTML pages when a human must build a mental model: parts, flows, states, reasons. Never create an empty page or an empty area.

## Choose the path, then read its files

| Path | When | Start from | Read before you write |
|---|---|---|---|
| Small set | One topic, about 15 pages at most, no areas | `templates/small/` | SKILL.md, [small-set.md](references/small-set.md), [writing.md](references/writing.md), [visuals.md](references/visuals.md), [quality.md](references/quality.md), then the templates you copy. Ignore the other files. |
| Whole project | 2 areas or more, or more than about 15 pages | `templates/` (one area, REL) | The Small set files above, then [set-architecture.md](references/set-architecture.md) and [navigation.md](references/navigation.md) |
| One page | One notion or one mechanism | The project's set: add one row to its `outline.md`. No set: a lone page next to its owner, with no `outline.md`, no frame and no pager; delete the `<!-- nav … -->` markers. The checker checks sets only. | The small-set files |

Read on demand, never by default:
- [method.md](references/method.md): a notion is hard to explain, or a reader missed it. The ladder and the pattern per kind of notion.
- [diagram.md](references/diagram.md): only for a `cr-diagram`, a guide pattern or a simulation.
- [upkeep.md](references/upkeep.md): G5, G6 and G9 in detail, page and set tests, anti-patterns, upkeep after delivery.
- [trials.md](references/trials.md): G8, the human round, and its question bank.
- [medium.md](references/medium.md): the reader's limits, and what an agent receives.
- [evidence.md](references/evidence.md): why these rules, with evidence grades. Never required.

## Workflow

By default you run to the end without a human. You stop at stage 0 (the outline alone) only when the user asks. Your choices go to the report and to the Project review page; the human reviews the whole proposal.

1. **Readers and questions.** Write who reads, what they know, and their language. Before any plan, walk the code and the docs, and write the questions that a newcomer and an owner who steers agents will ask: `## Questions` of `outline.md`, one line per question (learn, find, change). Walk these families; do not fill them as a form, and keep no "n/a" line for form:
   - each step of a path: what triggers it, what it returns, what it refuses, who acts and what enforces it, what the human sees;
   - each object: where it lives, what it holds and excludes, its life cycle;
   - each change: where the rule is decided, what enters there, what breaks.

   For a project: the areas (5 to 9, codes like `BIL`), the project case, the 3 to 5 threshold notions. Deduce what you can. Write each choice in the report.
2. **Truth.** Read the accepted owners (`context-room docs search`, `docs read`), then the code and tests. Keep a fact list with sources. For each object, note what happens when it is created, changed, deleted and left waiting. Mark an unknown "Not verified". Never guess. When the owner contradicts the code, the page says what the code does now, with a "Doc says / Code does" block ([writing.md](references/writing.md)); never edit the owner silently.
3. **Outline.** Write `outline.md` ([small-set.md](references/small-set.md); areas: [set-architecture.md](references/set-architecture.md)). Then go on.
4. **Proposal.** Start `context-room changes begin --scope local|shared` and edit only its `editRoot`. You got an output folder instead: no proposal, read the files directly. An exact fact with no owner: write its Markdown owner first, or declare the page its owner. A read-only subject: keep the IDs on the pages, each with its Source.
5. **Write.** Copy the start folder: `set.css` and one template per page. Write the Start path first, then one area at a time. Read each template in full; delete a block that has nothing true to say. Take set blocks from the templates and guide patterns from `context-room docs visual-guide --pattern <id>`; never from memory. Keep the `<!-- nav … -->` markers in pairs and write nothing between them.
6. **Generate and check.** Run `check-set.mjs <set> --write-nav`, then `check-set.mjs <set>`. Fix every error; read every warning. Render with `render-set.mjs` and look at the images. Then G9.
7. **Reading test.** Before delivery, test each question of `## Questions` against the pages. With a sub-agent: a fresh reader answers them from the pages only (G5, [upkeep.md](references/upkeep.md)). Alone: read only the target of each question and fix the page when it does not answer. Write the result in `## Self-test` of `outline.md`: one line per question, ok or fixed. G8, the human round ([trials.md](references/trials.md)), runs once per new set and once per new area. It does not block; the delivery says whether it ran.
8. **Submit.** Run `context-room changes submit`. Report your choices, the "Doc says / Code does" cases, the files whose only change is generated, the changed exact rows (old → new) and the gates not run. Never accept, reject, verify or trust for the human.

| Gate | Pass when |
|---|---|
| G1 Checker | 0 errors after `--write-nav`; each warning read |
| G2 Static | Every `<details>` closed, no script, no hover: each page answers |
| G3 One truth | Each exact row has `canonical_for` or a Source; other mentions name the ID |
| G4 Facts | Each fact from an owner, code or test you read; else "Not verified" |
| G5 Reading test | `## Self-test` has one line per question, ok or fixed; with a sub-agent, its answers come from the pages only |
| G6 Render | Images made and looked at; no `cut` line; In short on the first 480-px screen |
| G7 Navigation | Checker clean on paths, hubs, Find, IDs; 2 clicks from home at most |
| G8 Human round | [trials.md](references/trials.md); once per new set or area; not blocking |
| G9 Fact audit | Sample: 5 registry IDs, 5 glossary entries, every value in a visual. A fresh agent checks each against the code and writes `fact-audit.md` in the set folder; alone: the same list after a pause, marked "solo" |

G1 to G7 and G9 pass before submit; the report lists each gate not run.

**Later.** The human asks a question that the set should have answered: answer it, then repair the page that failed. A fact changes: change its owner first, then every page that `--cites` its ID, in the same proposal.

## Rules that hold on every page

1. **Teach the model, not the inventory.** A page is done when a new reader can predict a new case and name the thing to change.
2. **One question.** Under the `h1`, in the reader's words. Two questions make two pages.
3. **Answer first.** "In short" gives the true coarse model on the first 480-px screen.
4. **Example before rule.** One real case with real names and values. One project case runs through the set.
5. **One picture, one question.** Only for 3 relations or more; a question before it, one Rule note after it, one zoom level.
6. **One word per notion.** Define it at first use. No synonym in the set.
7. **Name the wrong idea when it is real.** An error seen, or a confusable pair named in the outline.
8. **Make the reader predict.** "What happens if" checks on new cases; each answer in `<details>` gives the result, the reason and a link.
9. **Exact conditions stay visible.** `<details>` holds depth only, never core content. The exception to "only", "never" or "always" sits in the same card, visible. Tabs show alternatives, never steps.
10. **Mark the status of a fact.** "Example:", "Planned", "Not verified", "Simplified:".
11. **Never a dead end.** `--write-nav` writes the frame, the legend, the pager and Used by from `outline.md`. You write content only.
12. **Stay small.** Budgets are ceilings. Split by meaning. Never pad; never delete a fact for a count: move it.
13. **Keep the addresses.** File names, IDs, heading texts and anchors never change after acceptance.
14. **Items people change carry an ID.** Rules, states, decisions, failures: `BIL-R03`, born in its owner.
15. **A value has one owner.** The page declares `canonical_for`, or each row names its Source. Every other mention names the ID.
16. **Every path ends in a check.** Check yourself, Check this area or the Project review.
17. **One language per set** (`<html lang>`). Code names stay verbatim in `<code>`. Codes, IDs, file names and anchors stay ASCII.

A rule that the checker enforces is not repeated in the references: `check-set.mjs --rules` lists it with its fix.

## Page types

| The reader asks | Type | Template |
|---|---|---|
| What is the project? Where do I start? | Home | `index.view.html` (small set: `small/index.view.html`) |
| What does this area do? Where do I start in it? | Hub | `hub.view.html` |
| What happens in one real case? | Tour | `tour.view.html` |
| What is X? When is X allowed? | Concept | `concept.view.html` (small set: `small/two-versions.view.html`) |
| How does X work? What happens when…? | Mechanism | `mechanism.view.html` |
| What is part X, what does it own, what touches it? | Component | `component.view.html` |
| Why this way? When do we revisit? | Decision | `decision.view.html` |
| It failed: why, and what do I do? | Troubleshooting | `troubleshooting.view.html` |
| What does this word mean? | Glossary | `glossary.view.html`, `small/glossary.view.html` |
| Which page answers my question? | Find (generated) | `find.view.html` (markers only) |
| Can I answer without the pages? | Review | `review.view.html` |
| What exactly is the value, the field, the command? | No page: the owner, linked | — |
| How do I do this task step by step? | No page: a Markdown procedure, linked | — |

Each answer has one place, and a list of cases (refusals, ends, limits) is complete, one case per line. Write an exact name (command, field, file) when it answers a question; long lists stay with their owner. If a question fits no type, it is probably two questions. What each type contains: [small-set.md](references/small-set.md) (notion pages) and [set-architecture.md](references/set-architecture.md) (home, hub, Find, review).

## Tools

All in this skill folder. Exit 1 = errors, exit 2 = usage or setup problem ("not rendered", never "passed").

```sh
S=<this skill folder>; SET=<set folder>; SUBJECT=<repo the set explains>
node $S/scripts/check-set.mjs $SET --write-nav                      # fill the nav regions
node $S/scripts/check-set.mjs $SET --repo $SUBJECT --commit $(git -C $SUBJECT rev-parse --short HEAD)
node $S/scripts/check-set.mjs $SET --uses <symbol> --repo $SUBJECT  # the files for "Also touches"
PLAYWRIGHT_CORE=<dir>/node_modules/playwright-core node $S/scripts/render-set.mjs $SET --out /tmp/render
node $S/scripts/check-set.mjs $SET --render /tmp/render              # a page that scrolls sideways = error
```

No `playwright-core`? In an empty folder: `npm i playwright-core && node node_modules/playwright-core/cli.js install chromium-headless-shell`, then point `PLAYWRIGHT_CORE` at it. A missing or wrong-revision Chromium: `render-set.mjs` prints the exact install command.

- `check-set.mjs <set>` checks markup, structure, budgets, addresses and `outline.md`; it prints a table (words, content/budget, minutes, path) and term candidates. `--rules` lists every code with its fix. `--write-nav` writes the `<!-- nav … -->` regions. `--repo <path>` checks code paths, symbols, owner IDs, tests and Ask IDs (a subject without its own `.git` is read as files). `--commit <sha>` names the subject's commit for the footer. `--uses <symbol>` lists the source and test files that hold it. `--render <dir>` warns on a page with no image and errors on sideways scroll and on text cut inside a block. `--cites <ID>`, `--stale <ref|recorded>`, `--against <ref>`, `--text <out>`, `--json`, `--allow-placeholders` (templates only).
- It imports Context Room's `sectionRecords`: from `CONTEXT_ROOM_SRC`, a checkout above the script, or `~/.local/share/context-room/current/runtime/src/`; else exit 2.
- `render-set.mjs <set> --out <images>` makes 4 images per page and `render.json` ([visuals.md](references/visuals.md), "Look at the render"). `--only <page>`, `--sample`. It needs a Context Room runtime and `playwright-core` with Chromium (`PLAYWRIGHT_CORE`, or found upward); it installs nothing.

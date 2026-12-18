---
name: context-room-html-docs
description: Design and write multi-page HTML documentation in Context Room that a human understands fast, from one topic to a whole project: outline.md, Start path, areas and hubs, page types, generated navigation, rule cards, visuals, item IDs and "Change this" requests for agents, an independent question test and a set checker. Use when asked to explain a project, a site, a feature or a notion to a human in Context Room, to create or improve `.view.html` pages or a documentation set, or when a human says the documentation is hard to follow.
---

# Context Room HTML documentation

The human directs the agents, and can direct only what they understand. Their attention is the scarce resource. So write these pages for the human. The same words and addresses then serve the agents. This skill adds to `context-room-documentation`, which owns document IDs, dependencies, proposals and review.

Markdown stays the default for exact facts, lists, contracts and procedures. Make HTML pages when a human must build a mental model: parts, flows, states, reasons. Never create an empty page or an empty area.

## Choose the path, then read its files

| Path | When | Start from | Read before you write |
|---|---|---|---|
| Small set | One topic, about 15 pages at most, no areas | `templates/small/` | SKILL.md, [small-set.md](references/small-set.md), [writing.md](references/writing.md), [visuals.md](references/visuals.md), [quality.md](references/quality.md), [question-test.md](references/question-test.md), then the templates you copy |
| Whole project | 2 areas or more, or more than about 15 pages | `templates/` (one area, REL) | The Small set files, then [set-architecture.md](references/set-architecture.md) and [navigation.md](references/navigation.md) |
| One page | One notion or one mechanism | The project's set: add one row to its `outline.md`. No set: a lone page next to its owner, with no `outline.md`, no frame and no pager; delete the `<!-- nav … -->` markers. The checker checks sets only. | The Small set files |

Read on demand, never by default: [method.md](references/method.md) (a notion is hard to explain, or a reader missed it), [diagram.md](references/diagram.md) (a `cr-diagram`, a guide pattern or a simulation), [upkeep.md](references/upkeep.md) (page and set tests, anti-patterns, upkeep after delivery, the question loop), [trials.md](references/trials.md) (G8, the human round), [medium.md](references/medium.md) (the reader's limits), [evidence.md](references/evidence.md) (why these rules).

## Workflow

By default you run to the end without a human. You stop at stage 0 (the outline alone) only when the user asks. Your choices go to the report and to the Project review page; the human reviews the whole proposal.

1. **Readers and questions.** Write who reads, what they know, and their language. Then launch the question author of [question-test.md](references/question-test.md): a fresh agent that gets only the request and the repository. Its 10 questions go to `## Questions` of `outline.md`, each with a target; their keys stay out of the set. No agent can be launched: write the questions from the request and the code before the outline, and mark the test "not independent". For a project, also choose the areas (5 to 9, codes like `BIL`), the project case and 3 to 5 threshold notions. Deduce what you can; write each choice in the report.
2. **Truth: follow each call to its end.** Read the accepted owners (`context-room docs search`, `docs read`), then the code and tests. For each mechanism, follow each call to its end, helpers and libraries included. For each step, note what it returns on success and on failure, what it writes (files, index, state) and what does not happen. You may run the subject in a throwaway copy only (a temporary folder or a Git worktree), never in the live copy, and never a human gesture on real data (step 8). Write each run in `fact-audit.md`: `Run: <command> → <seen>`. A fact neither followed to its end nor run stays "Not verified". Never guess. When the owner contradicts the code, the page says what the code does now, in a "Doc says / Code does" block ([writing.md](references/writing.md)); never edit the owner silently.
3. **Outline.** Write `outline.md` ([small-set.md](references/small-set.md); areas: [set-architecture.md](references/set-architecture.md)). Then go on.
4. **Proposal.** Start `context-room changes begin --scope local|shared` and edit only its `editRoot`. You got an output folder instead: no proposal, write the files there. An exact fact with no owner: write its Markdown owner first, or declare the page its owner. A read-only subject: keep the IDs on the pages, each with its Source.
5. **Write.** Copy the start folder: `set.css` and one template per page. Write the Start path first, then one area at a time. Read each template in full; delete a block that has nothing true to say. Take set blocks from the templates and guide patterns from `context-room docs visual-guide --pattern <id>`; never from memory. Keep the `<!-- nav … -->` markers in pairs and write nothing between them.
6. **Generate and check.** Run `check-set.mjs <set> --write-nav`, then `check-set.mjs <set>`. Fix every error; read every warning. Render and look at the images. Then G9.
7. **Question test.** A fresh reader gets only the pages and answers the 10 questions. Score the answers against the keys, fix each gap in a page (never in the question), run the reader once more on the gaps, and write `selftest.md` ([question-test.md](references/question-test.md)). G8, the human round ([trials.md](references/trials.md)), runs once per new set and once per new area; it does not block, and the delivery says whether it ran.
8. **Submit.** Run `context-room changes submit`. Report your choices, the "Doc says / Code does" cases, the facts marked "Not verified", the files whose only change is generated, the changed exact rows (old → new), the render result, the gates not run and the 10 riskiest rows of G9. Never accept, reject, verify or trust for the human, and never say the pages are accepted.

| Gate | Pass when |
|---|---|
| G1 Checker | 0 errors after `--write-nav`; each warning read |
| G2 Static | Every `<details>` closed by default, Change this included; no script, no hover: each page answers |
| G3 One truth | Each exact row has `canonical_for` or a Source; other mentions name the ID |
| G4 Facts | Each fact followed in the code or run in a copy; else "Not verified" |
| G5 Question test | `selftest.md`: 10 rows, Score 9/10 or more, independent; else the report says why |
| G6 Render | Images made and looked at; no overflow, `cut` or path-bar error; In short on the first 480-px screen |
| G7 Navigation | Checker clean on paths, hubs, Find, IDs; 2 clicks from home at most |
| G8 Human round | [trials.md](references/trials.md); once per new set or area; not blocking |
| G9 Fact audit | See below |

G1 to G7 and G9 pass before submit. Exit 2 of a tool means "not run": say so, never "passed".

**G9 Fact audit.** Sample 5 registry IDs, 5 glossary entries and every value in a visual. A fresh agent with code access, who did not write the set, checks each against the code and adds to `fact-audit.md`: fact, source `file:line`, verdict (right, wrong, not verifiable). Alone: the same list after a pause, marked "solo". Never a verdict without reading the source. Fix wrong rows; an unverifiable row gets "Not verified". Pick the 10 riskiest rows (money, rights, deletion, no test) for the human to spot-check.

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
11. **Never a dead end.** `--write-nav` writes the frame, legend, pager and Used by from `outline.md`.
12. **Stay small.** Budgets are ceilings. Split by meaning. Never pad; never delete a fact for a count: move it.
13. **Keep the addresses.** File names, IDs, heading texts and anchors never change after acceptance.
14. **Items people change carry an ID.** Rules, states, decisions, failures: `BIL-R03`, born in its owner.
15. **A value has one owner.** The page declares `canonical_for`, or each row names its Source. Every other mention names the ID.
16. **Every path ends in a check.** Check yourself, Check this area or the Project review.
17. **One language per set** (`<html lang>`). Code names stay verbatim in `<code>`. Codes, IDs, file names and anchors stay ASCII.

A rule that the checker enforces is not repeated in the references: `check-set.mjs --rules` lists it with its fix.

## Page types

The reader's question decides the type: the table of types, templates and contents is in [small-set.md](references/small-set.md); hub, Find and review are in [set-architecture.md](references/set-architecture.md). Each answer has one place. If a question fits no type, it is probably two questions.

## Tools

All in this skill folder. Exit 1 = errors, exit 2 = usage or setup problem ("not run", never "passed").

```sh
S=<this skill folder>; SET=<set folder>; SUBJECT=<repo the set explains>
node $S/scripts/check-set.mjs $SET --write-nav                      # fill the nav regions
node $S/scripts/check-set.mjs $SET --repo $SUBJECT --commit $(git -C $SUBJECT rev-parse --short HEAD)
node $S/scripts/check-set.mjs $SET --uses <symbol> --repo $SUBJECT  # the files for "Also touches"
node $S/scripts/render-set.mjs $SET --out /tmp/render                # 4 images per page and render.json
node $S/scripts/check-set.mjs $SET --render /tmp/render
```

- `render-set.mjs` finds `playwright-core` in `PLAYWRIGHT_CORE` or upward, and its Chromium; when the pinned revision is missing, it takes the newest one on disk (`PLAYWRIGHT_BROWSERS_PATH`, then the usual caches). It installs nothing: exit 2 prints what is missing. It needs a Context Room runtime (`--runtime`, `CONTEXT_ROOM_RUNTIME` or the installed one). `--only <page>`, `--sample`.
- `check-set.mjs --rules` lists every code with its fix, the labels that `--write-nav` writes in both languages, the colours and what the reader renders. Other options: `--cites <ID>`, `--stale <ref|recorded>`, `--against <ref>`, `--text <out>`, `--json`, `--allow-placeholders` (templates only). It imports Context Room's `sectionRecords` (`CONTEXT_ROOM_SRC`, a checkout above the script, or the installed runtime); else exit 2.

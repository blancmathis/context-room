---
name: context-room-html-docs
description: Design and write multi-page HTML documentation in Context Room that a human understands fast, from one topic to a whole project: outline.md, Start path, areas and hubs, page types, generated navigation, rule cards, animated models that show a mechanism, visuals, item IDs and "Change this" requests for agents, an independent question test and a set checker; or an atlas, one page with a map of the whole system and a custom drawing to handle per mechanism. Use when asked to explain a project, a site, a feature or a notion to a human in Context Room, to create or improve `.view.html` pages or a documentation set, or when a human says the documentation is hard to follow.
---

# Context Room HTML documentation (v4.1)

The human directs the agents, and can direct only what they understand. Their attention is the scarce resource. So write these pages for the human. The same words and addresses then serve the agents. This skill adds to `context-room-documentation`, which owns document IDs, dependencies, proposals and review.

Markdown stays the default for exact facts, lists, contracts and procedures. Make HTML pages when a human must build a mental model: parts, flows, states, reasons. Never create an empty page or an empty area.

## Choose the path, then read its files

| Path | When | Start from | Read before you write |
|---|---|---|---|
| Small set | One topic, about 15 pages at most, no areas | `templates/small/` | SKILL.md, [small-set.md](references/small-set.md), [writing.md](references/writing.md), [models.md](references/models.md), [visuals.md](references/visuals.md), [question-test.md](references/question-test.md), then the templates you copy |
| Whole project | 2 areas or more, or more than about 15 pages | `templates/` (one area, REL) | The Small set files, then [set-architecture.md](references/set-architecture.md) and [navigation.md](references/navigation.md) |
| Atlas | A human wants to understand a whole system by seeing it work, or says the pages are heavy or hard to follow | `templates/atlas/`: one page, a map, then one custom drawing per mechanism | SKILL.md, [atlas.md](references/atlas.md), [writing.md](references/writing.md). Its work order and gates replace the workflow below |
| One page | One notion or one mechanism | The project's set: add one row to its `outline.md`. No set: a lone page next to its owner, with no `outline.md`, no frame and no pager; delete the `<!-- nav … -->` markers. The checker checks sets only. | The Small set files |

On demand only: [method.md](references/method.md) (a hard notion), [diagram.md](references/diagram.md) (diagrams, patterns), [upkeep.md](references/upkeep.md) (tests, upkeep), [trials.md](references/trials.md) (G8), [medium.md](references/medium.md) (reader limits), [evidence.md](references/evidence.md) (why).

## Workflow

By default you run to the end without a human. You stop at stage 0 (the outline alone) only when the user asks. Your choices go to the report and to the Project review page; the human reviews the whole proposal.

1. **Readers and questions.** Write who reads, what they know, and their language. Then launch the question author of [question-test.md](references/question-test.md): a fresh agent that gets only the request and the repository. It works from the code and the docs, lists the gestures, modes, inputs, states and causes on its own, and writes 10 questions on a fixed profile (4 demand, 3 branch, 1 resume, 2 change) with keys of 3 complete points. They go to `## Questions` of `outline.md`, each with a target; their keys stay out of the set. No agent can be launched: write the questions from the request and the code before the outline, and mark the test "not independent". For a project, also choose the areas (5 to 9, codes like `BIL`), the project case and 3 to 5 threshold notions. Deduce what you can; write each choice in the report.
2. **Truth: from each entry, follow each call to its end.** Read the accepted owners (`context-room docs search`, `docs read`), then the code and tests. Start from each entry the actor uses (command, route, button, what they read first); for each human gesture, read the code that draws the screen (each screen slot comes from that UI code, cited path:line), what the person sees after it, and the code that handles empty or odd input. The first entry follows the documented procedure, cited path:line. Follow each call from there to its end, helpers and libraries included. Follow every mode of the requested flow. For each step, note what it returns on success and on failure, what it writes (files, index, state) and what does not happen. You may run the subject in a throwaway copy only (a temporary folder or a Git worktree), never in the live copy, and never a human gesture on real data (step 8). Run each entry with its real command, not the library under it. Write each run in `fact-audit.md`: `Run: <command> → <seen>`, with each output field explained: blocking or indicative, the function that sets it, the moment. An entry without its `Run:` line is a checker error. A fact neither followed to its end nor run stays "Not verified". Never guess. When the owner contradicts the code, the page says what the code does now, in a "Doc says / Code does" block ([writing.md](references/writing.md)); never edit the owner silently.
3. **Outline.** Write `outline.md` ([small-set.md](references/small-set.md); areas: [set-architecture.md](references/set-architecture.md)), with its Coverage table: each actor entry in the order of the procedure (its exact name in backticks; the first one opens the tour and cites its doc as path:line), each human decision (Kind decision: its page holds a decision screen), each branch of each function a path gesture calls, 2 levels deep (Kind branch: "If X, Y." with its exact name), each refusal code of the main path (Kind refusal), each created object (Kind object, under an h2 question), each mode of a switch read on the path (else `Modes: none — why`) and each cause of a problem named in the request at a `page#anchor`, or Not covered with its reason, only for what lies outside the request. List each edge case per page in `## Edge cases`. Then go on.
4. **Proposal.** Start `context-room changes begin --scope local|shared` and edit only its `editRoot`. An exact fact with no owner: write its Markdown owner first, or declare the page its owner. Code only, or an output folder: [small-set.md](references/small-set.md).
5. **Write.** Copy the start folder: `set.css` and one template per page. Write the Start path first, then one area at a time. Text says what a sentence says best; what moves, stops, fills or opens is a model, drawn from `models/<id>.model.json` ([models.md](references/models.md)). Read each template in full; delete a block that has nothing true to say. Take set blocks from the templates and guide patterns from `context-room docs visual-guide --pattern <id>`; never from memory. Keep the `<!-- nav … -->` markers in pairs and write nothing between them.
6. **Generate and check.** Run `check-set.mjs <set> --write-nav`, then `check-set.mjs <set>`. Fix every error; read every warning. `open-words` counts what the reader sees with every block closed: over its aim, go back to calm rules 2 and 5. Render and look at the images, and at the sheet of each model (its cases, 4 moments each). Then the second look (calm rule 5), then G9.
7. **Question test.** A fresh reader gets only the pages and answers the 10 questions. A fresh grader, neither the builder nor the author, gets only the keys and the answers and gives the verdicts: the first full pass is the score of the round. Fix each gap in a page (never in the question), and write the round in `selftest.md`. The test finds gaps; it never says ready. The indicative score is round 1: it ranks sets, it does not predict the blind score. After a round with a miss: a fresh author writes 10 new questions on the same profile, missed ones come back as recheck, 4 rounds at most ([question-test.md](references/question-test.md)). G8, the human round ([trials.md](references/trials.md)), runs once per new set and once per new area; it does not block, and the delivery says whether it ran.
8. **Submit.** Run `context-room changes submit`. Report your choices, the "Doc says / Code does" cases, the facts marked "Not verified", the files whose only change is generated, the changed exact rows (old → new), the render result, the gates not run and the 10 riskiest rows of G9. Never accept, reject, verify or trust for the human, and never say the pages are accepted.

| Gate | Pass when |
|---|---|
| G1 Checker | 0 errors after `--write-nav`; each warning read |
| G2 Static | Every `<details>` closed by default, Change this and Sources of truth included; with all of them closed the page still answers its question; no script, no hover; a model shows the end of its first case with no press |
| G3 One truth | Each exact row has `canonical_for` or a Source; other mentions name the ID |
| G4 Facts | Each fact, and each end of a model, followed in the code or run in a copy; else "Not verified" |
| G5 Question test | `selftest.md`: 10 rows per round on the profile, a Coverage row number per row, a Roles line (grader ≠ builder, author); independent. Each miss is fixed in a page, then a new round asks new questions, 4 at most. The report gives the round 1 score as indicative |
| G6 Render | Images made and looked at; no overflow, `cut` or path-bar error; In short on the first 480-px screen; the 10 calm rules read against the images, one more round of deleting done, no `open-words` or `said-twice` warning left without a reason in the report |
| G7 Navigation | Checker clean on paths, hubs, Find, IDs; 2 clicks from home at most |
| G8 Human round | [trials.md](references/trials.md); once per new set or area; not blocking |
| G9 Fact audit | See below |

G1 to G7 and G9 pass before submit. Exit 2 of a tool means "not run": say so, never "passed".

**G9 Fact audit.** A fresh agent with code access who did not write the set (alone: you after a pause, "solo") first checks each sentence that says something does not happen or is absent ("never", "no", "does not") against the code line that makes it so, then reads the source of 5 registry IDs, 5 glossary entries and every value in a visual, and adds to `fact-audit.md`: fact, `file:line`, right / wrong / not verifiable; never a verdict unread. Fix wrong rows; unverifiable ones get "Not verified". The 10 riskiest (money, rights, deletion, no test) go to the human.

## Rules that hold on every page

1. **Teach the model, not the inventory.** A page is done when a new reader can predict a new case and name the thing to change.
2. **One question.** Under the `h1`, in the reader's words. Two questions make two pages.
3. **Answer first.** "In short" gives the true coarse model on the first 480-px screen.
4. **Example before rule.** One real case with real names and values. One project case runs through the set.
5. **Show the mechanism, tell the rest.** One picture, one question. A model for one mechanism (what moves, what stops it, what limits it), a static visual for 3 relations or more, text for all the rest. When a rule changes, its model changes with it: the checker stops until someone read both.
6. **One word per notion.** Define it at first use. No synonym in the set.
7. **Name the wrong idea when it is real.** An error seen, or a confusable pair named in the outline.
8. **Make the reader predict.** "What happens if" checks on new cases; each answer in `<details>` gives the result, the reason and a link.
9. **Short on the screen, exact one press away.** Open: what the reader decides on, the exception, the refusals, what cannot be undone. Closed: exact tables, rare cases, addresses, each behind the question the reader would ask ([writing.md](references/writing.md), Open and closed). The exception to "only", "never" or "always" sits in the same card as the word. Tabs show alternatives, never steps.
10. **Mark the status of a fact.** "Example:", "Planned", "Not verified", "Simplified:".
11. **Never a dead end.** `--write-nav` writes the frame, cards, pager and Used by from `outline.md`.
12. **Stay small.** Budgets are ceilings. Split by meaning. Never pad; never delete a fact for a count: move it.
13. **Keep the addresses.** File names, IDs, heading texts and anchors never change after acceptance.
14. **Items people change carry an ID.** Rules, states, decisions, failures: `BIL-R03`, born in its owner.
15. **A value has one owner.** The page declares `canonical_for`, or each row names its Source. Every other mention names the ID.
16. **Every path ends in a check.** Check yourself, Check this area or the Project review.
17. **One language per set** (`<html lang>`). Code names stay verbatim in `<code>`. Codes, IDs, file names and anchors stay ASCII.

## The calm screen: 10 rules

The set keeps every fact, and the noise leaves: a fact is said once, in its place, and the screen shows the short part. Apply them while you write, then once more on the images. They come from the skill `unslop-ui` (for app screens), said here for pages.

| # | Rule | On a documentation page |
|---|---|---|
| 1 | No coloured left bar | A tint, a dot, a full frame or nothing. `set.css` draws none; your own `<style>` adds none |
| 2 | Delete extra text | Each idea once per page. The line that repeats its title, its picture or In short goes: conclusion, caption, legend, lead-in, "none" row. If the page is then unclear, fix the title |
| 3 | Never a window over a window | One closed block at a time: no `<details>` in a `<details>`, no dialog. A second level is a page |
| 4 | Plain words | The sentence a friend would say. A percentage never stands alone: "63 people out of 100" |
| 5 | Look again, delete more | On each image, ask of each element: "if it goes, who misses it?" Merge two blocks that say one thing. Close the table that only a precise question needs. One more round, then stop |
| 6 | A mark is for the exception | In a list or a table, the normal state is silent. Write stopped, waiting, planned, not verified |
| 7 | Nothing moves while it opens | `width` and `height` on each image, `viewBox` on each SVG, the final text in the HTML |
| 8 | The whole row is the link | A card or a row that leads somewhere is one link with a quiet arrow. Never a small "Open" at its end |
| 9 | Learn from real pages | No block fits the question: see how 2 or 3 good documentations show it. Take the structure, not the style. Name them in the report |
| 10 | One skeleton, the real shape | A page has nothing to load. Only an explorable ("Run JavaScript") waits: its place shows the still version, at the same size |

**Never "extra":** a fact, an edge case, a refusal and its exact message, an exception, what cannot be undone, a source, "Not verified". Close it or move it, never delete it. An agent reads closed blocks as it reads the rest.

A rule that the checker enforces is not repeated in the references: `check-set.mjs --rules` lists it with its fix.

## Page types

The reader's question decides the type: the table of types, templates and contents is in [small-set.md](references/small-set.md); hub, Find and review are in [set-architecture.md](references/set-architecture.md). Each answer has one place. If a question fits no type, it is probably two questions.

## Tools

All in this skill folder. Exit 1 = errors, exit 2 = usage or setup problem ("not run", never "passed").

```sh
S=<this skill folder>; SET=<set folder>; SUBJECT=<repo the set explains>
node $S/scripts/check-set.mjs $SET --write-nav                      # fill the nav regions, draw the models
node $S/scripts/check-set.mjs $SET --repo $SUBJECT --commit $(git -C $SUBJECT rev-parse --short HEAD)
node $S/scripts/check-set.mjs $SET --uses <symbol> --repo $SUBJECT  # the files for "Also touches"
node $S/scripts/render-set.mjs $SET --out /tmp/render                # 4 images per page, 1 sheet per model
node $S/scripts/check-set.mjs $SET --render /tmp/render
node $S/scripts/check-set.mjs $SET --seen <model>                   # after you read a model next to its rules
```

The checker imports the resolver of Context Room; outside a checkout, run it with `CONTEXT_ROOM_SRC=<checkout>/src`. `check-set.mjs --rules` lists every code with its fix, the labels of `--write-nav` and what the reader renders; `--help` lists the other options and what `render-set.mjs` needs.

# Outline: Slipway

The one source of structure for this set. `check-set.mjs --write-nav` reads it and writes the frame, the pager, the hub lists, the areas of the home page, Coverage (Project review), Find and Used by. Keep one row per page, in map order. Empty cell: `—`.

This template is a whole-project set with one area (REL). A real project has 5 to 9 areas, each with its hub. A row whose file does not exist is "not written yet": the home page names its area in one muted line, and the checker warns. A small set on one topic starts from `small/`.

## Questions

Fill this table before you write a page, from the questions.md of the question author (references/question-test.md). One row per reader question. Kind: learn, find or change. Target: `page.view.html#id`, or `Not covered`.

| Question | Kind | Target |
|---|---|---|
| Who decides what my visitors see? | learn | `index.view.html#in-short` |
| What happens when an agent changes a price? | learn | `tour.view.html#the-steps` |
| Why is a built change not live? | learn | `concept.view.html#two-versions-at-the-same-moment` |
| Who can open a preview? | find | `concept.view.html#rel-r02` |
| What do Approve and Send back do? | find | `mechanism.view.html#how-a-change-ends` |
| A check stopped my change. What now? | find | `troubleshooting.view.html#rel-f01` |
| How do I let a teammate open previews? | change | `concept.view.html#change-this` |
| How do I let one approval cover more builds? | change | `mechanism.view.html#change-this` |
| How do I add a second approver? | change | `decision.view.html#change-this` |
| How do I pay for Slipway? | find | Not covered |

## Coverage

One row per entry the actors use (command, route, button, what they read first), in the order of the procedure: the first one opens the tour and cites the doc of the documented procedure as path:line. Then one row per human decision, per mode and per cause of a problem named in the request. Kind: entry, decision (a button or choice on a screen: its page holds a decision screen), mode (each value of a switch read on the path: an option, an environment variable, a settings file, a cache or session type, the origin of a message) problem (one row per cause: "<cause>, so <effect>"), input (each input form of a decision function, at its Input → result table), state (each persisted state of multi-step work: "stop right after <X> → what comes back", at the resume table), object (a created object: what goes in, what does not and where it goes, under an h2 question), branch (each branch of a function a path gesture calls: "If X, Y." at its anchor; a function with no branch: Not covered) or refusal (a refusal code of the main path, its message quoted on the gesture page). Rows count C1, C2… in table order; the selftest cites them by number. With no switch, one line `Modes: none — why`; with no saved state, one line `States: none — why`. An entry, decision or mode gives its exact visible name in backticks; the checker finds it at the anchor. Covered in: `page.view.html#anchor`, or `Not covered: reason` that says, in plain words, where the reader would look. Not covered is only for what lies outside the request, never an option of a covered entry. `--write-nav` lists the Not covered rows on the Project review and in Find.

| Kind | Item | Covered in |
|---|---|---|
| entry | Agent reads `docs/release-flow.md` (docs/release-flow.md:12), then edits | `tour.view.html#1-agent-edits-the-fee` |
| entry | Agent runs `slipway push` | `mechanism.view.html#1-agent-pushes` |
| decision | You press `Approve` or `Send back` | `mechanism.view.html#how-a-change-ends` |
| entry | You press `Roll back` | `troubleshooting.view.html#rel-f04` |
| problem | A check fails, so the change never reaches you | `troubleshooting.view.html#rel-f01` |
| input | Approve pressed twice | `mechanism.view.html#what-if-you-press-twice-or-a-push-lands-meanwhile` |
| state | Stop right after your approval → the release runs again, same build | `mechanism.view.html#it-stops-halfway-what-comes-back` |
| object | The preview: the built site files go in, server settings stay on the server | `mechanism.view.html#excludes` |
| problem | Pay for Slipway | Not covered: billing is in the Slipway account settings, outside this project |
| branch | `swapLive`: If the build has no approval record, the swap stops | `mechanism.view.html#what-does-approve-write` |
| branch | `ReleaseRecord` | Not covered: a record type, it has no branch |

Modes: none — `slipway push` takes no option, and the release path reads no setting.

## Edge cases

One line per page with edge cases, named as on the page: `- page.view.html: case; case`. The checker finds each one on its page. At the word cap, split the page; never drop a case.

- mechanism.view.html: Nothing to release; Approve pressed twice; Push cut halfway; A check fails

## Pages

| Area | Code | Path order | Page | Type | Question | IDs | depends_on | Answers |
|---|---|---|---|---|---|---|---|---|
| — | — | Start 1 | `index.view.html` Home | home | Who decides what your visitors see? | — | {{owner.id}} | — |
| — | — | Start 2 | `tour.view.html` Tour | tour | What happens, step by step, when an agent changes a price? | — | {{owner.id}} | — |
| Releases | REL | Start 3 | `concept.view.html` Two versions | concept | Why do visitors not see a change that is already built? | REL-R02 | {{owner.id}} | is-isnt #what-is-easy-to-get-wrong; example #example; seen-in #go-deeper |
| — | — | Start 4 | `review.view.html` Project review | review | Can you answer without the pages? | — | {{owner.id}} | — |
| — | — | — | `glossary.view.html` Glossary | glossary | What does a word of these pages mean? | — | {{owner.id}} | — |
| — | — | — | `find.view.html` Find | find | Which page answers my question? | — | — | — |
| Releases | REL | REL 1 | `hub.view.html` Releases | hub | What does the release area do, and where do I start? | — | {{owner.id}} | — |
| Releases | REL | REL 2 | `mechanism.view.html` Going live | mechanism | What happens between an agent's push and a new live version? | REL-R01 | {{owner.id}} | trigger #1-agent-pushes; steps #one-change-from-push-to-live; screen #screen; returns #returns; edge-cases #edge-cases; excludes #excludes; mid-change #mid-change; on-failure #on-failure; limits #limits; who n/a: the steps name each actor |
| Releases | REL | REL 3 | `component.view.html` Release gate | component | What does the release gate hold, and what touches it? | — | {{owner.id}} | where #what-touches-it; in-out #in-out; depends #depends; change-safely #change-this |
| Releases | REL | REL 4 | `decision.view.html` Approval | decision | Why can an agent not release its own change? | REL-D01 | {{owner.id}} | — |
| Releases | REL | — | `troubleshooting.view.html` Stuck change | troubleshooting | A change is stuck. What do you check first? | REL-F01, REL-F02, REL-F03, REL-F04 | {{owner.id}} | — |

Answers: one anchor per kind of question of the page type (`kind #anchor`, or `kind n/a: reason`), separated by `;`.

## Code

Where the code of each area lives. `--write-nav` lists it under the home map. The map itself holds no code path.

- REL: slipway:src/gate/release.ts, slipway:src/approve.ts
- Serving: slipway:src/serve/site.ts

## ID registry

| ID | Name | Status | Retired | Replaced by |
|---|---|---|---|---|
| REL-D01 | Only you approve a release | active | — | — |
| REL-R01 | One approval, one build | active | — | — |
| REL-R02 | Preview stays private | active | — | — |
| REL-R03 | Approval lasts one day | retired | 2026-11-02 | REL-R01 |
| REL-F01 | Change stopped by a check | active | — | — |
| REL-F02 | Preview waits | active | — | — |
| REL-F03 | Old fee after approval | active | — | — |
| REL-F04 | Wrong live version | active | — | — |

## Terms

The words a new reader does not know. Forms, then the id of the glossary entry. The first use on each page links to it. Plain words stay out.

- preview, previews -> preview
- live version -> live-version
- Send back -> send-back
- Roll back -> roll-back

## Not covered

- Agent tools: how an agent writes and tests a change
- Serving: how the live version reaches each visitor
- Billing of the Slipway service

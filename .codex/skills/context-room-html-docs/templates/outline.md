# Outline: Slipway

The one source of structure for this set. `check-set.mjs --write-nav` reads it and writes the frame, the pager, the hub lists, Coverage, Find and Used by. Keep one row per page, in map order. Empty cell: `—`.

This template is a whole-project set with one area (REL). A real project has 5 to 9 areas, each with its hub. A small set on one topic drops the Area and Code values, the hub, Find and the Project review (see "Small set" in the skill's set-architecture.md).

## Pages

| Area | Code | Path order | Page | Type | Question | IDs | depends_on |
|---|---|---|---|---|---|---|---|
| — | — | Start 1 | `index.view.html` Home | home | Who decides what your visitors see? | — | {{owner.id}} |
| — | — | Start 2 | `tour.view.html` Tour | tour | What happens, step by step, when an agent changes a price? | — | {{owner.id}} |
| Releases | REL | Start 3 | `concept.view.html` Two versions | concept | Why do visitors not see a change that is already built? | REL-R02 | {{owner.id}} |
| — | — | Start 4 | `review.view.html` Project review | review | Can you answer without the pages? | — | {{owner.id}} |
| — | — | — | `glossary.view.html` Glossary | glossary | What does a word of these pages mean? | — | {{owner.id}} |
| — | — | — | `find.view.html` Find | find | Which page answers my question? | — | — |
| Releases | REL | REL 1 | `hub.view.html` Releases | hub | What does the release area do, and where do I start? | — | {{owner.id}} |
| Releases | REL | REL 2 | `mechanism.view.html` Going live | mechanism | What happens between an agent's push and a new live version? | — | {{owner.id}} |
| Releases | REL | REL 3 | `component.view.html` Release gate | component | What does the release gate hold, and what touches it? | — | {{owner.id}} |
| Releases | REL | REL 4 | `decision.view.html` Approval | decision | Why can an agent not release its own change? | REL-D01 | {{owner.id}} |
| Releases | REL | — | `troubleshooting.view.html` Stuck change | troubleshooting | A change is stuck. What do you check first? | REL-F01, REL-F02, REL-F03, REL-F04 | {{owner.id}} |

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

## Not covered

- Billing of the Slipway service

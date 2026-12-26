# Small set: the core of every set

One topic, 15 pages at most. A whole project adds areas, hubs, Find and the Project review ([set-architecture.md](set-architecture.md)) and the full frame ([navigation.md](navigation.md)).

## Start

- Copy `templates/small/`: home, glossary, `outline.md`, `set.css` (a copy of `templates/set.css`) and an example `selftest.md`.
- To add a page, copy its type from `templates/`, remove `data-area` and add its row to `outline.md`. A page with a model also needs `templates/model.css` and its file in `models/` ([models.md](models.md)).
- A set with a mechanism page has a tour page: one real case, step by step.
- No hub, no Find, no Project review, no `data-area`. Area and Code are `—`.
- One Start path: one page per tour step that creates an object or passes a gate (a floor, not a ceiling; 2 actor steps per page at most, checked), its first h2 the question it answers; an object page is linked from the step where the object appears. Every fact page is on it; glossary and troubleshooting may sit off it, with Up = home. A page outside the request is removed or reduced to a link. The last page of the path holds "Check yourself"; its Next goes back home.
- Home: In short, one picture of the topic, "Start here" cards. No Find-and-change door, no Areas, no Coverage.
- A question marked Not covered shows on no page: list it in the report.
- Above about 15 pages, or with a second area, move to the whole-project shape. IDs keep their code.

## outline.md

Column names stay English. Empty cell: `—`. A row whose file does not exist yet is "not written": the navigation skips it, and home and the review list it under "Not written yet".

- `## Questions`: `| Question | Kind | Target |`, from the question author ([question-test.md](question-test.md)), before you write a page. Kind: learn, find, change (apprendre, trouver, changer). Target: `page.view.html#id`, or Not covered / Non couvert.
- `## Coverage`: `| Kind | Item | Covered in |`. One row per entry the actors use (command, route, button, what they read first), in the order of the procedure: the first one is the first step of the documented procedure (a reading included), cited as path:line (`README.md:42`), and opens the tour, which says what it returns. Then one row per human decision, per mode and per cause of a problem named in the request. Kind: entry, decision, mode, problem, input, state or object (entrée, décision, mode, problème, input, état, objet). A mode is each value of a switch read on the path: an option, an environment variable, a settings file, a cache or session type, the origin of a message. With no switch: one line `Modes: none — <why>`. An input row is one input form of a decision function, at its Input → result table (6 rows at most). A state row is one persisted state of multi-step work, "stop right after <X> → what comes back, the ID reused", at the resume table; with no saved state, one line `States: none — <why>`. An object row is a created object: what goes in, what does not and where it goes. A problem row is one cause with its effect: "<cause>, so <fallback> is never reached". An entry, decision or mode gives its exact visible name in backticks (`slipway push`, `Approve`); the checker finds it at the anchor. A decision (a button or choice on a screen) is covered on a page with a decision screen. Covered in: `page.view.html#anchor`, or `Not covered: <reason>` that says in plain words where the reader would look; only for what lies outside the request, never an option of a covered entry. A mode of the requested flow you did not run is covered from the code, marked "Not verified". `--write-nav` lists the Not covered rows on the Project review and in Find.
- `## Pages`: `| Area | Code | Path order | Page | Type | Question | IDs | depends_on | Answers |`, one row per page, in map order. Page: `` `file.view.html` Short name ``; the short name (4 words at most) shows in the frame and Find. Question: the page question, verbatim. IDs: the IDs whose heading is on this page. Path order: `Start <n>`, `Start 1` is `index.view.html`.
- `## Edge cases`: `- page.view.html: case; case`, each case named as on its page. The checker finds each one there: at the word cap, split the page; never drop a case.
- `## ID registry`: `| ID | Name | Status | Retired | Replaced by |`. Status `active` or `retired`; Retired is a date.
- `## Terms`: one line per term a new reader does not know, `forms, separated by commas -> glossary id`. Plain words stay out.
- Answers (column of `## Pages`, concept, mechanism and component rows): one item per kind of question, `kind #anchor` or `kind n/a: reason`, joined by `;`. Each anchor is on the page, in a short form (table row, list item, card), not a paragraph. Each kind, in one line:
  - Mechanism. `trigger`: what starts it, and who. `steps`: the steps with one followed value. `screen`: the decision screen of each human decision, a `ul.set-screen` with three `data-key` parts in reading order: skip (what can be skipped, folded, and why that is safe: how the screen knows it is unchanged or moved), read (what is really read, and each button and what it does), aids (each aid and what it does not decide; no part when the screen has no aid); or `screen n/a: no human decision` (`sees` still reads). `returns`: what the caller gets back, what is written, and what does not happen. `edge-cases`: the refusal table Message · Cause · Action from the code, one row per refusal, empty, double, cut or odd input; a notice that does not block says so; visible, 4 at most, the others on a When it stops page (`refused` still reads). `screen`, `returns` and `edge-cases` take one item per gesture or command (`edge-cases #edge-cases-approve; edge-cases #edge-cases-send-back`); a mechanism without `screen` or `edge-cases` fails. `excludes`: what it does not handle, and who does (`left-out` still reads). `mid-change`: what happens when the input changes during the run. `on-failure`: what to free or undo when a step fails, and what the caller receives (`breaks-kept` still reads). `limits`: counts, sizes, times. `who`: who acts at each step, and what enforces it.
  - Component. `where`: where it lives. `in-out`: what enters and what leaves. `depends`: what it needs, what needs it. `change-safely`: Change this.
  - Concept. `is-isnt`: the notion and what readers confuse it with. `example`: the case. `seen-in`: where the reader meets it.
- `## Code` (optional): `- <area code or name>: repo:path, repo:path`. `<!-- nav code -->` on home writes "Where the code is" from it; the home map keeps meaning, no paths.
- `## Not covered` (optional): bullets.

The checker enforces the tables, targets, registry, terms and frame: `check-set.mjs --rules` lists each code and its fix.

## Page types

| The reader asks | Type | Template |
|---|---|---|
| What is the project? Where do I start? | Home | `small/index.view.html` (whole project: `index.view.html`) |
| What happens in one real case? | Tour | `tour.view.html` |
| What is X? When is X allowed? | Concept | `concept.view.html` |
| How does X work? What happens when…? | Mechanism | `mechanism.view.html` |
| What is part X, what does it own, what touches it? | Component | `component.view.html` |
| Why this way? When do we revisit? | Decision | `decision.view.html` |
| It failed: why, and what do I do? | Troubleshooting | `troubleshooting.view.html` |
| What does this word mean? | Glossary | `small/glossary.view.html` |
| The exact value, field or command? A task step by step? | No page: the owner or a Markdown procedure, linked | — |

A list of cases (refusals, ends, limits) is complete, one case per line.

## Files and metadata

- One flat folder. Names: lower case, hyphens, suffix `.view.html`. A name never changes after acceptance. Follow the project's convention if it has one; else a topic set goes in a `guide/` folder next to its owners, and a lone page sits next to its owner with the same base name.
- `context_room.id`: `guide.<notion>` (`guide.home`). The project code is in IDs only: never in file names or `context_room.id`.
- `depends_on`: the owner document IDs (4 at most), the same list as in `outline.md`, including each owner you link; `[]` when code is the only owner. Code is no document ID: it stays in Source lines.
- A page that owns its rule rows declares `canonical_for` (one key; two current pages with one key conflict). The templates carry its owner keys pre-filled (`kind`, `scope`, `status`, `last_verified`, `sources` with document paths only): keep all of them.

## Item IDs

- `<CODE>-<kind><nn>`: R rule, S state, D decision, F failure, zero-padded (`SLP-R01`, `BIL-R03`). A small set takes a 3-letter project code.
- Born in the owner: a heading in the Markdown owner or the owning page, and a comment or test name in the code that applies it (`// BIL-R03`). Never changed, never reused.
- A step gets no ID. Outside its own page, cite a step by its name, never by its number.

## The running case

- One case runs through the set: real names, IDs and values (`booking B-1042, room 12, 2 nights`). Never `foo` or `User A`.
- One failure case. Mark values "Example:" when a reader could take them for the specification.

## What each notion page contains

A template shows every block its type may hold. **A block with nothing true to say is removed, never filled.** Do not write "Not verified" only to keep a block.

- **Tour**: the scenario (who, what, which values) in an Example note; it starts at the first command of the documented procedure; 5 to 9 steps, one `h3` each, with what the human sees and the example value, and a link to the exact rule when there is one; no track above them (the steps are the track). No Change this.
- **Concept**: the notion and what readers confuse it with, side by side; rule cards; the wrong idea only when no rule card says it; Change this.
- **Mechanism**: the steps with one followed value; the end states as one fork, or a state table (one row per state) when there are more than 3; then "Exact cases": one closed question per table (inputs, resume, what is written); Change this.
- **Component**: a structure view first (what it holds and owns, no arrows); Does · Owns the truth for · Does not do · Starts when · Calls · Called by (verbs and links). For an entity: relations as sentences, the lifecycle, a field table, closed. Then Change this.
- **Decision**: the ID in the `h1` (`REL-D01 …`, `id="rel-d01"`); the question and its constraints; 2 to 4 real options with the case where each wins, as a fork (the chosen one "✓ In effect", the others "Not chosen"); the choice, its reason and its cost; Revisit when; Replaced by. Never rewritten: a new decision replaces it. Then Change this.
- **Troubleshooting**: a filtered list. Each case is an `h3` "BIL-F04 <symptom name>" with `id="bil-f04"`, then Message, Cause (a step by its name, or a rule ID), Do, Fix (the function to change, its owner, the test).
- **Check yourself** (tour, concept, mechanism, component): 1 or 2 predictions about new cases, each a `<details data-check="…">` ([method.md](method.md)). A mechanism has a `steer` or `impact` question; component and decision pages too.
- **Glossary**: an entry is the term as `h3`; what it is in 1 or 2 sentences; Name in the code · Name in the UI · Also called; "Explained in:" a link. "Not the same as:" only for a pair readers confuse. A word that needs more than 2 sentences needs a page.

## Every page ends with its sources

Glossary, Find and review excepted, `footer.set-foot` holds a closed `<details>` whose `summary` is `h2#sources-of-truth`: one line per owner, its name as a link, then what it owns. A source outside Context Room is named in plain text. Then one line, exactly `Checked 2026-12-16 at 74f21e4.` (French: `Vérifié le 2026-12-16 à 74f21e4.`): the date and the short sha of the subject's commit, never the enclosing repository's. `--stale recorded` reads it. Then the pager markers.

## A subject with code only

No owner document (an output folder, a copy, no Context Room project): the code owns the rules. `depends_on: []`; each ID is born on its page, its Source a code address; write in the given folder, never `changes submit`; a copy without `.git` passes `--commit <sha>`; `fact-audit.md` sits next to `set/`, never inside.

## What lives in a page, what stays with the owner

The page holds the model, the case, the reasons, wrong ideas, limits, checks, the exact rows it owns (`canonical_for`) or rows with a Source line, and the exact name that answers a question. The owner keeps complete lists, schemas, contracts, procedures, commands and values that change often, linked.

- An owner is a Markdown document, a schema file, or the code (`hicharlie:src/billing/refund.ts#canRefund`).
- Outside its own section, a value appears only with its ID and link: "BIL-R03: refund within 14 days". `check-set.mjs --cites BIL-R03` lists those pages.

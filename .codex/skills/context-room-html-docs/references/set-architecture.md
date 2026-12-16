# The set: levels, paths, page types, files

## The question decides the page

| The reader asks | Page type | Main visual |
|---|---|---|
| What is the project? Where do I start? | Home | Project map: structure view, no arrows |
| What does this area do? Where do I start in it? | Hub | Area map: structure view, 12 nodes at most |
| What happens in one real case? | Tour | Track and steps, `actor-sequence` |
| What is X? When is X allowed? | Concept | Two facts side by side; rule table |
| How does X work? What happens when…? | Mechanism | Steps with one followed value; transition table |
| What is part X, what does it own, what touches it? | Component | Structure view; field table |
| Why this way? When do we revisit? | Decision | Fork of the options; `data-decision-matrix` |
| It failed: why, and what do I do? | Troubleshooting | Filtered list |
| What does this word mean? | Glossary | Filtered list |
| Which page answers my question? | Find | Generated filtered list |
| Can I answer without the pages? | Review | Questions in `<details>` |
| What exactly is the value, the field, the command? | No page: the owner, linked | — |
| How do I do this task step by step? | No page: a Markdown procedure, linked | — |

If a question fits no type, it is probably two questions. A rule set uses the concept pattern, a state machine the mechanism pattern, an entity the component pattern ([method.md](method.md)).

## Levels

```text
L0  Home ── "Learn the project" → Start path: Home › Tour › 3-5 threshold pages › Project review
         ── "Find and change"   → 8-12 question cards · Find
         ── body: project map (5-9 areas) · area cards in map order · Coverage
L1  Hub, one per area, never a hub in a hub
L2  Notion pages: concept · mechanism · component · decision · troubleshooting · area glossary · scenario tour
L3  Owners: Markdown (data-cr-document or cr://id) and code (text address repo:path#symbol)
Any page → Home, its hub, Find: 1 click.   Home → any page: 2 clicks.
```

A diagram never mixes levels. A node that has its own page carries the exact title of that page.

## Small set, whole project

`templates/` is a whole-project set with one area (REL): home, tour, a threshold concept, Project review, glossary, Find, then the REL hub, mechanism, component, decision and troubleshooting.

**Small set.** One topic, 15 pages at most. It keeps the same tools and the same frame.
- `outline.md`: one row per page, Area and Code `—`, one Start path, the glossary off the path. No hub, no Find, no Project review, no `data-area`.
- IDs: choose a 3-letter project code (`SLP`). It appears in IDs only (`SLP-R01`), never in file names, `context_room.id` (`guide.<notion>`) or `data-area`.
- Home: keep the Learn door with "Start here" cards; delete the Find-and-change door, Areas and Coverage (the comment in `index.view.html` marks them).
- The Start path ends on its last page, which holds "Check yourself".

```text
| Area | Code | Path order | Page | Type | Question | IDs | depends_on |
| — | — | Start 1 | `index.view.html` Home | home | Who decides what your visitors see? | — | slipway.release-flow |
| — | — | Start 2 | `tour.view.html` Tour | tour | What happens when an agent changes a price? | — | slipway.release-flow |
| — | — | Start 3 | `two-versions.view.html` Two versions | concept | Why is a built change not live? | SLP-R02 | slipway.release-flow |
| — | — | — | `glossary.view.html` Glossary | glossary | What does a word of these pages mean? | — | slipway.release-flow |
```

**Growing.** Above about 15 pages, or as soon as a second area appears, switch to the whole-project shape: split the topic into 2 areas or more, give each a hub, add Find and the Project review. Codes in IDs never change: a small-set ID keeps its project code after the split.

## Paths

- A page sits on 0 or 1 path.
- **Start path**: Home, Tour, 3 to 5 threshold pages, Project review. 8 pages and 60 minutes of reading at most. Its last Next goes to `index.view.html#areas`.
- **Area path**: the hub is page 1, then 6 pages at most. Its last Next goes to the hub's `#check-this-area`.
- **Off-path page**: Up is the hub. Next is the next off-path page of the area, then "Back to the hub".
- The pager follows these rules. `--write-nav` writes it.

Threshold notions: the 3 to 5 ideas without which nothing else makes sense. Readers stall on them. Each gets its own page on the Start path.

## The running case

- One project case runs through the tour: real names, IDs and values (`booking B-1042, room 12, 2 nights`). Never `foo` or `User A`.
- An area case zooms on one step of it, with the same names and values. An area outside that case reuses the same customer and entities.
- One failure case per area.
- Mark values "Example:" when a reader could take them for the specification.

## Core flows and scenario tours

- A project has 3 to 5 core flows. Each has one mechanism page with the exact conditions. The home map line and the tour step link to it.
- 0 to 3 scenario tours sit off the path. Each follows one case across areas. Its steps link to the pages with the exact rules.

## What each type contains

Every type uses the frame of [navigation.md](navigation.md). A template shows every block its type may hold. **A block with nothing true to say is removed, never filled.** Do not write "Not verified" only to keep a block.

**Home** (`index.view.html`)
- In short: what the project is, for whom, what it refuses to do.
- Project map: 5 to 9 areas (up to 16 under 3 to 5 district headings), structure view, no arrows. Area cards under it, in map order. Borders between areas go in a relation strip with verbs.
- Two doors. "Learn the project": the Start path. "Find and change": 8 to 12 question cards and Find.
- Follow a case: 0 to 3 scenario tours.
- Coverage (generated): written, partly, not yet, and the Not covered list of `outline.md`.
- `details#how-these-pages-work`: the legend, the address grammar (page · #section · ID · term), "Ctrl/Cmd-click opens a new tab".
- A small set has no areas: Start here cards replace the doors, and Coverage is optional.

**Hub** (one per area)
- In short: the job of the area, what it owns the truth for, what it does not do.
- Area map, Borders (relation strip), Start this area ("After this area you can": 3 tasks; "Skip if you can answer": one question → `#check-this-area`).
- Common changes: 3 to 6 requests, each → page#section.
- More in this area (generated cards). Recent changes: 5 lines at most, `date · ID · old → new · page#section`; older lines go to the project's Markdown journal.
- Check this area (`#check-this-area`): 8 to 12 questions, answers in `<details>` with page#section.

**Tour**: the scenario (who, what, which values); one overview track; 5 to 9 steps, one `h3` each, with what the human sees, the example value and "Why:" → the page with the exact rule; what the tour left out.

**Concept**: the concept or rule-set pattern of [method.md](method.md), then Change this.

**Mechanism**: the flow or state-machine pattern, one failure fork, rare branches in `<details>`, then Change this.

**Component**: Does · Owns the truth for · Does not do · Starts when · Calls · Called by (verbs and links); for an entity, relations as sentences, the lifecycle and a field table; then Change this.

**Decision**: the ID in the `h1` (`REL-D01 …`, `id="rel-d01"`); the question and its constraints; 2 to 4 real options with the case where each wins; the choice, its reason and its cost; revisit when; Replaced by. Never rewritten: a new decision replaces it. Then Change this.

**Troubleshooting** (one per area): a filtered list. Each entry is an `h3`; in a set with IDs, "BIL-F04 <symptom name>" with `id="bil-f04"`. Under it: the exact message, then Cause (step or rule ID) · Check · Fix · Owner.

**Glossary**: a root glossary (40 shared terms at most) and an area glossary when an area has more than 10 own terms. An entry: the term as `h3`; what it is in 1 or 2 sentences; Name in the code · Name in the UI · Also called; "Explained in:" a link. "Not the same as:" only for a pair readers confuse. The root glossary holds a "Same word, different meaning" table. A word that needs more than 2 sentences needs a page.

**Find**: a skeleton page. `--write-nav` fills its `find` region from the page words: questions, sections, IDs, terms, symptoms, one `h2` per area, filters by area and kind, the address as text.

**Review** (Project review, end of the Start path): 12 to 20 mixed questions, answers in `<details>` with page#section, and "answer again in 1 day and in 1 week". Test items for reader trials stay outside the Hub ([quality.md](quality.md)).

## Budgets

| Item | Target | Limit |
|---|---|---|
| Questions per page | 1 | 1 |
| Content sections (`h2` outside fixed blocks) | 2 or 3 | 4 |
| Main visuals | 1 or 2 | 3 |
| Nodes: home map / area map / flow / track / fork | 5 to 9 areas / — / — / — / — | 16 grouped / 12 / 5 / 6 / 3 |
| New terms | 4 | 6 |
| Reading time | 5 minutes | 7 minutes |
| Areas | 5 to 9 | 16 under district headings |
| Pages per area | — | 15, then split the area |
| Start path | 6 pages | 8 pages, 60 minutes |
| Area path | hub + 4 | hub + 6 |
| Glossary entries | — | 40 each |
| Page size | 10 to 20 KB | 40 KB |
| Find | — | 300 KB |

No page cap for a set: the Hub limit is per file ([medium.md](medium.md)). Build in slices: root, then one area per proposal.

Split a page when the question needs "and", when it needs two levels of zoom, when a budget is over, or when other pages often link to one section. Keep the summary on the parent. Merge a page of under 150 words and no visual into its parent or the glossary.

## Files and IDs

```text
docs/guide/
  outline.md                  structure, ID registry (read in the Hub)
  set.css
  index.view.html             home
  tour.view.html  find.view.html  glossary.view.html  review.view.html
  bil-hub.view.html           hub of area BIL
  bil-refunds.view.html       area code, then the notion
```

- Follow the project's convention if it has one. Else: a whole-project set in `docs/guide/`; a topic set in a `guide/` folder next to its owners; a single page next to its owner with the same base name.
- One flat folder. Names: lower case, hyphens, `<area>-<notion>.view.html`, suffix `.view.html`. A name never changes after acceptance.
- `context_room.id`: `guide.<area>.<notion>` (`guide.home`, `guide.bil.refunds`).
- `data-area="BIL"` on `main` for every page of an area.
- `depends_on`: required, 1 to 4 owner document IDs, the same list as in `outline.md`. Code is no document ID: it stays in Source cells. The app queues a dependent page as needs-review when an owner changes.
- A page that owns its rule rows declares `canonical_for` in its metadata. This switches the page to the app's legacy metadata contract: the app counts the page as an owner only with all of these keys (`concept.view.html` carries them).

```text
context_room:
  id: guide.bil.refunds
  depends_on:
    - billing.policy
  kind: canonical
  scope: billing
  status: current
  canonical_for: billing.refund-window   # one key; two current pages with one key conflict
  last_verified: 2026-12-16
  sources:
    - docs/billing.md                    # document paths only; code stays in Source cells
```

**Item IDs.** `<CODE>-<kind><nn>`: R rule, S state, D decision, F failure, zero-padded (`BIL-R03`). Born in the owner: a heading in the Markdown owner or the owning page, and a comment or test name in the code that applies it (`// BIL-R03`). Never reused. Steps keep page numbers ("step 5"), not IDs.

**Born codes.** The code in a file name or an ID is where the item was born. It never changes. After a split, `data-area` may differ: list the move in `outline.md` (`## Moves`).

## outline.md: the one source of structure

`templates/outline.md` shows the format. Markdown, so the human reviews it in the Hub. Empty cell: `—`. Column names stay English.

- `## Pages`: `| Area | Code | Path order | Page | Type | Question | IDs | depends_on |`, one row per page, in map order.
  - Code: 3 capitals, or `—` in a small set. Path order: `Start <n>`, `<CODE> <n>` or `—`. `Start 1` is `index.view.html`; `<CODE> 1` is that area's hub.
  - Page: `` `file.view.html` Short name ``. The short name (4 words at most) shows in the breadcrumb, the stepper and Find.
  - Question: the page question, verbatim. IDs: the IDs whose heading is on this page.
- `## ID registry`: `| ID | Name | Status | Retired | Replaced by |`. Status `active` or `retired`; Retired is a date. Every page ID is listed active.
- `## Moves` (optional): `| Page | Born | Now | Date |`.
- `## Not covered` (optional): bullets, copied to the home Coverage.

A row whose file does not exist yet counts as "not yet": the navigation skips it. So the outline can hold the whole project while you build one slice. Stage 0 of a project is the outline alone (100 to 150 lines), tested before any HTML ([quality.md](quality.md)).

## What lives in a page, what stays with the owner

| In the page | With the owner, linked |
|---|---|
| The model, the case, the reasons | Complete lists, schemas, contracts |
| Exact rows the page owns (`canonical_for`), or rows with a Source cell | Procedures and commands |
| Wrong ideas, limits, checks | Values that change often |

- An owner is a Markdown document, a schema file, or the code (`hicharlie:src/billing/refund.ts#canRefund`).
- Outside its own section, a value appears only with its ID and link: "BIL-R03: refund within 14 days". `check-set.mjs --cites BIL-R03` lists those pages.
- An HTML page is the only place of an exact value only when it declares `canonical_for`.

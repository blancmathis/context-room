# Small set: the core of every set

A small set covers one topic in 15 pages at most. Its files and rules are the core of every set. A whole project adds areas, hubs, Find and the Project review ([set-architecture.md](set-architecture.md)) and the full frame ([navigation.md](navigation.md)).

## Start

- Copy `templates/small/`: home, one concept, glossary, `outline.md`, `set.css` (a copy of `templates/set.css`).
- To add a page, copy its type from `templates/`, remove `data-area` and add its row to `outline.md`.
- No hub, no Find, no Project review, no `data-area`. Area and Code are `—`.
- One Start path, 8 pages at most; other pages sit off it, with Up = home. The last page of the path holds "Check yourself"; its Next goes back home.
- Home: In short, one picture of the topic, "Start here" cards. No Find-and-change door, no Areas, no Coverage.
- A question marked Not covered shows on no page: list it in the report.
- **Growing.** Above about 15 pages, or with a second area, move to the whole-project shape. IDs keep their code.

## outline.md

Markdown, so the human reviews it in the Hub. Column names stay English. Empty cell: `—`. A row whose file does not exist yet is "not written": the navigation skips it, and home and the review list it under "Not written yet".

- `## Questions`: `| Question | Kind | Target |`. Fill it before you write a page. Kind: learn, find, change (apprendre, trouver, changer). Target: `page.view.html#id`, or Not covered / Non couvert.
- `## Pages`: `| Area | Code | Path order | Page | Type | Question | IDs | depends_on | Answers |`, one row per page, in map order. Page: `` `file.view.html` Short name ``; the short name (4 words at most) shows in the frame and Find. Question: the page question, verbatim. IDs: the IDs whose heading is on this page. Path order: `Start <n>`, `Start 1` is `index.view.html`.
- `## ID registry`: `| ID | Name | Status | Retired | Replaced by |`. Status `active` or `retired`; Retired is a date.
- `## Terms`: one line per term a new reader does not know, `forms, separated by commas -> glossary id`. Plain words stay out.
- Answers (column of `## Pages`, concept, mechanism and component rows): one item per kind of question, `kind #anchor` or `kind n/a: reason`, joined by `;`. Each anchor is on the page, in a short form (table row, list item, card), not a paragraph. Each kind, in one line:
  - Mechanism. `trigger`: what starts it, and who. `steps`: the steps with one followed value. `returns`: what the caller gets back. `refused`: every refusal, one case per line. `excludes`: what it does not handle, and who does (`left-out` still reads). `mid-change`: what happens when the input changes during the run. `breaks-kept`: what stays safe when a step fails. `limits`: counts, sizes, times. `who`: who acts at each step, and what enforces it.
  - Component. `where`: where it lives. `in-out`: what enters and what leaves. `depends`: what it needs, what needs it. `change-safely`: Change this.
  - Concept. `is-isnt`: the notion and what readers confuse it with. `example`: the case. `seen-in`: where the reader meets it.
- A budget counts the visible words of the main content, rule cards included, but not anchored answers, Change this, Sources, generated navigation or the hidden answers of Check yourself; never remove a case to fit it.
- `## Code` (optional): `- <area code or name>: repo:path, repo:path`. `<!-- nav code -->` on home writes "Where the code is" from it; the home map keeps meaning, no paths.
- `## Not covered` (optional): bullets.
- `## Self-test`: before you submit, one line per question of `## Questions`, `ok` or `fixed: <what you fixed>`, after you read only its target (or a fresh reader answered from the pages only). The checker requires the section, not its content.

Each page with IDs has one `change` question. The checker enforces the tables, targets, registry, terms and frame: `check-set.mjs --rules` lists each code and its fix.

## Files and metadata

- One flat folder. Names: lower case, hyphens, suffix `.view.html`. A name never changes after acceptance. Follow the project's convention if it has one; else a topic set goes in a `guide/` folder next to its owners, and a lone page sits next to its owner with the same base name.
- `context_room.id`: `guide.<notion>` (`guide.home`). The project code is in IDs only: never in file names or `context_room.id`.
- `depends_on`: 1 to 4 owner document IDs, the same list as in `outline.md`, including each owner you link. Code is no document ID: it stays in Source lines.
- A page that owns its rule rows declares `canonical_for`. Context Room then reads its owner keys, which the templates carry pre-filled: keep all of them (`concept.view.html`, `small/two-versions.view.html`):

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
    - docs/billing.md                    # document paths only; code stays in Source lines
```

## Item IDs

- `<CODE>-<kind><nn>`: R rule, S state, D decision, F failure, zero-padded (`SLP-R01`, `BIL-R03`). A small set takes a 3-letter project code.
- Born in the owner: a heading in the Markdown owner or the owning page, and a comment or test name in the code that applies it (`// BIL-R03`). Never changed, never reused.
- A step gets no ID. Outside its own page, cite a step by its name, never by its number.

## Object grid

In step 2, fill one grid per object the reader acts on. Its rows feed the pages and the questions of step 1; a row you cannot fill is "Not verified".

| Object | Lives in | Holds, excludes | Created when | Changed by | Refused when (every case) | Waiting state | What the human sees to decide |
|---|---|---|---|---|---|---|---|

## The running case

- One case runs through the set: real names, IDs and values (`booking B-1042, room 12, 2 nights`). Never `foo` or `User A`.
- One failure case. Mark values "Example:" when a reader could take them for the specification.

## What each notion page contains

A template shows every block its type may hold. **A block with nothing true to say is removed, never filled.** Do not write "Not verified" only to keep a block.

- **Tour**: the scenario (who, what, which values); one overview track; 5 to 9 steps, one `h3` each, with what the human sees, the example value and "Why:" → the page with the exact rule; what the tour left out. No Change this.
- **Concept**: the notion and what readers confuse it with, side by side; the case; rule cards; the wrong idea; Change this.
- **Mechanism**: the steps with one followed value; the end states as one fork, or a state table (one row per state) when there are more than 3; rare branches in `<details>`; Change this.
- **Component**: Does · Owns the truth for · Does not do · Starts when · Calls · Called by (verbs and links). For an entity: relations as sentences, the lifecycle, a field table. Then Change this.
- **Decision**: the ID in the `h1` (`REL-D01 …`, `id="rel-d01"`); the question and its constraints; 2 to 4 real options with the case where each wins; the choice, its reason and its cost; Revisit when; Replaced by. Never rewritten: a new decision replaces it. Then Change this.
- **Troubleshooting**: a filtered list. Each case is an `h3` "BIL-F04 <symptom name>" with `id="bil-f04"`, then Message, Cause (a step by its name, or a rule ID), Do, Owner (where to change the behaviour).
- **Check yourself** (tour, concept, mechanism, component): 2 or 3 predictions about new cases, each a `<details data-check="…">` ([method.md](method.md)). A mechanism has a `steer` or `impact` question; component and decision pages too.
- **Glossary**: an entry is the term as `h3`; what it is in 1 or 2 sentences; Name in the code · Name in the UI · Also called; "Explained in:" a link. "Not the same as:" only for a pair readers confuse. A word that needs more than 2 sentences needs a page.

## Every page ends with its sources

Glossary, Find and review excepted, `footer.set-foot` holds `h2#sources-of-truth`: one line per owner, its name as a link, then what it owns. A source outside Context Room is named in plain text. Then one line, exactly `Checked 2026-12-16 at 74f21e4.` (French: `Vérifié le 2026-12-16 à 74f21e4.`): the date and the short sha of the subject's commit, never the enclosing repository's. A copy without `.git`: pass `--commit <sha>`. `--stale recorded` reads it. Then the pager markers.

## What lives in a page, what stays with the owner

| In the page | With the owner, linked |
|---|---|
| The model, the case, the reasons | Complete lists, schemas, contracts |
| Exact rows the page owns (`canonical_for`), or rows with a Source line | Procedures and commands |
| Wrong ideas, limits, checks | Values that change often |
| The exact name (command, field, file) that answers a question | Long lists of names |

- An owner is a Markdown document, a schema file, or the code (`hicharlie:src/billing/refund.ts#canRefund`).
- Outside its own section, a value appears only with its ID and link: "BIL-R03: refund within 14 days". `check-set.mjs --cites BIL-R03` lists those pages.

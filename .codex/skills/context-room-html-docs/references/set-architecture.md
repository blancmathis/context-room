# The set: pages, levels, budgets, files

## The question decides the page

| The reader asks | Page type | Main visual |
|---|---|---|
| What is this? What exists? Where do I start? | Home, area hub | `system-landscape`, `data-tree` |
| What happens from start to end in one real case? | Tour | `actor-sequence`, `data-flow` |
| What is X? | Concept | Example, then `data-before-after` or `data-comparison` |
| How does X work? What happens when…? | Mechanism | Trace table, then `actor-sequence`, `data-swimlane`, `data-cycle`, `branching-decision` |
| Why is it this way? Which option? | Decision | `data-decision-matrix`, `data-pros-cons`, `reasoning-map` |
| What can go wrong? What do I do then? | Troubleshooting | `causal-chain`, `branching-decision`, filtered list |
| What does this word mean? | Glossary | Filtered list |
| What exactly is the value, the field, the command? | No page: a Markdown or schema owner, linked | — |
| How do I do this task step by step? | No page: a Markdown procedure, linked | — |

If a question fits no type, it is probably two questions.

## Levels of zoom

| Level | Page | Shows |
|---|---|---|
| L0 | Home | The whole system on one screen: 5 to 9 parts |
| L1 | Area hub (only for an area of 4 pages or more) | One part and its pages |
| L2 | Concept, mechanism, decision, troubleshooting | One notion |
| L3 | The owner: Markdown, schema, code | The exact truth |

A diagram never mixes levels. A node is a part of the system; a node that has its own page carries the exact title of that page. The breadcrumb goes up; the map and the links go down.

## The spine

The spine is the path of first understanding: home, tour, glossary, and the 3 or 4 notions without which nothing else makes sense. 7 pages at most. A new reader who reads only the spine can follow a conversation about the project. All other pages are depth, reached from the spine.

Write the spine first. If the spine is not clear, more pages do not help.

The reading order of the spine is the **main path**: the home page is page 1, the tour is page 2, then the notions. The glossary is on the spine but not on the main path: nobody reads it in sequence. The guide line and the pager show the main path (see [navigation.md](navigation.md)).

## What each type contains

Every type uses the frame in [navigation.md](navigation.md). The blocks below sit between "In short" and "Check yourself".

A template shows every block that its type may hold. **A block with nothing true to say is removed, never filled**: no "Planned" list when no source says what is planned, no "Not the same as" when no term is near, no "Decide again when" when no source names the fact. Do not write "Not verified" only to keep a block. The fixed blocks of the table in [navigation.md](navigation.md) stay.

**Home** (`index.view.html`)
- "In short": what the system is, for whom, and what it refuses to do.
- The map: one `system-landscape` or `data-tree`, 5 to 9 nodes, each a part of the system. Under it, the same parts in the same order: one line each, and a link to the page that explains the part. Two parts may share a page.
- Start here: one line that sends a new reader to the tour, then "By question": the reader questions of the workflow, each linked to the page that answers it. The parts are already under the map.
- State today: what works now. Add what is "Planned", kept apart, only when a source says it.
- In `<details>`: how these pages work (the fixed blocks, what the hues and the marks mean, the status marks).

**Area hub**: a small home for one area. "In short", the map of the area, its pages.

**Tour** (`tour.view.html`)
- The scenario: who, what, which values. This is the anchor case of the set.
- One overview picture of the whole path.
- 5 to 9 steps, one `h3` each: what happens, what the human sees, the example value, and a link "Why:" to the page of the notion. When the human acts in a step, say where on the screen, the exact label and the key. The steps carry the same numbers and the same words as the overview picture.
- What the tour left out, with links.

**Concept**: the ladder of [method.md](method.md). Parts, example, picture if needed, rule, wrong ideas, contrast.

**Mechanism**: the ladder with a trace. Parts, trace of the normal path, picture, rule, one failure branch, edge cases in `<details>`.

**Decision**
- The question that had to be decided, and the constraints that made it hard.
- 2 to 4 real options, each with the case where it wins.
- The choice, its reason, what it costs.
- When to decide again: the fact that would change the choice, when a source names it.

**Troubleshooting**
- Symptoms as the human sees them, with the exact text of each message.
- For each symptom: cause, how to check, what to do, who owns the fix.
- 8 symptoms or more: a filtered list with search.

**Glossary** (`glossary.view.html`)
- One entry per term, in alphabetical order, in a filtered list with search and one filter per area.
- An entry: the term as `h3`; what it is in 1 or 2 sentences; "Explained in:" a link to its page. Add "Not the same as:" only for a near term that readers really confuse with it, and "Name in the code:" only when that name differs.
- A term gets an entry when a page uses it and it is not plain language: a word of the interface, a command, a code name, a common word that the project uses in its own sense. A page uses every entry. A word that needs more than 2 sentences needs a page.
- 40 terms at most. Beyond that, one glossary per area.

## Budgets

| Item | Target | Limit |
|---|---|---|
| Questions per page | 1 | 1 |
| Words of main content | inside the budget of the page type ([writing.md](writing.md)) | its maximum |
| Content sections (`h2` outside the fixed blocks) | 2 or 3 | 4 |
| Main visuals | 1 or 2 | 3 |
| Nodes in a diagram | 5 to 9 | 12 |
| New terms | 4 | 6 |
| Prerequisites ("Before this page") | 0 or 1 | 2 |
| Reading time | 5 minutes or fewer | 7 minutes |
| Levels in the tree | 2 | 3 |
| Clicks from home | 1 | 2 |
| Pages in the spine | 5 | 7 |
| Pages in a set | — | 25 |
| Size of a page | 10 to 20 KB | 40 KB |

The targets are ceilings, not goals. A short page that answers its question is right: never add words to reach a number, and never delete a fact to reach one.

Split when:
- the question needs "and";
- the page needs two levels of zoom;
- a budget is over its limit;
- other pages often link to one section.

Keep the summary on the parent page and link to the new page.

Merge when a page has fewer than 150 words and no visual: it is a section of its parent or a glossary entry.

Glossary and troubleshooting pages are lookup pages: nobody reads them from top to bottom. The word limit does not apply to them; their limit is 40 entries.

## Files, IDs, dependencies

```text
docs/guide/
  set.css
  index.view.html                home
  tour.view.html
  glossary.view.html
  review.view.html               area hub, only for 4 pages or more
  review-acceptance.view.html    area prefix, then the notion
```

- Follow the convention of the project if it has one. If not: a set for the whole project goes in `docs/guide/`; a set for one topic goes in a `guide/` folder next to the owners it explains; a single page sits next to its owner with the same base name (`review.md`, `review.view.html`).
- Keep the folder flat. All links between pages are then one file name.
- Names: lower case, hyphens, the suffix `.view.html`. A name never changes after acceptance.
- `context_room.id`: the set, then the page (`guide.home`, `guide.tour`, `guide.review-acceptance`).
- `depends_on`: the 1 to 4 owners whose change can make this explanation wrong. Not the other pages of the set: links are enough.

## The outline

Show it before writing. One line per page.

```text
Set: docs/guide/    Reader: the owner of the project; knows the product, not the code
After reading: can predict what an agent reads, and can name the rule to change
Running case: an agent edits pricing.md after the owner accepted it

# | File                         | Type      | Question                                      | Parent | Before | Main visual      | Sources
1 | index.view.html              | home      | What is Context Room and where do I start?    | -      | -      | system-landscape | product.overview
2 | tour.view.html               | tour      | What happens between an edit and what agents read? | 1 | -      | actor-sequence   | system.flows.review
3 | accepted-version.view.html   | concept   | What is an accepted version?                  | 1      | 2      | data-before-after| system.review.acceptance
4 | glossary.view.html           | glossary  | What does this word mean?                     | 1      | -      | list             | -

Reading path: 1, 2, 3. Depth: none yet.
Stays in Markdown: CLI reference, deployment.
Not verified yet: what happens to a file deleted during a review.
```

## What lives in a page, what stays with the owner

| In the page | With the owner, linked |
|---|---|
| The model, the story, the reasons | Complete lists |
| The example and its values | Exact limits and defaults |
| The wrong ideas and the limits | Contracts and schemas |
| The checks | Procedures and commands |

- An owner is a Markdown document, a schema file, or the code itself.
- A page may quote a value when the explanation needs it. It then says where the value lives.
- A value that changes often is linked, not quoted.
- An HTML page is never the only place where an exact value lives.

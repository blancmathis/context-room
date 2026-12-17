# Whole project: areas, paths, slices

A whole project adds to the small set ([small-set.md](small-set.md)): areas with a 3-letter code, one hub per area, a Start path and area paths, Find, a root glossary and the Project review. `templates/` is such a set with one area (REL): home, tour, a threshold concept, Project review, glossary, Find, then the REL hub, mechanism, component, decision and troubleshooting.

## Levels

```text
L0  Home ── project map: areas in 2-4 groups, one verb between groups
         ── "Learn the project" → Start path: Home › Tour › 3-5 threshold pages › Project review
         ── "Find and change"   → 8-12 question cards · Find
         ── Areas: cards of the written areas, one muted line for the others
L1  Hub, one per area, never a hub in a hub
L2  Notion pages: concept · mechanism · component · decision · troubleshooting · area glossary · scenario tour
L3  Owners: Markdown (data-cr-document or cr://id) and code (text address repo:path#symbol, path from the repo root)
Any page → Home, its hub, Find: 1 click.   Home → any page: 2 clicks.
```

A diagram never mixes levels. A node that has its own page carries the exact title of that page.

## Areas and slices

- 5 to 9 areas (up to 16 under 3 to 5 district headings), each a code like `BIL` and a name. 15 pages per area at most, then split the area.
- Build in slices: the root slice first, then one area per proposal (8 to 10 pages at most).
- The root slice holds the home, the tour, the threshold pages, the Project review, Find, the root glossary, and the hub of each area that owns a Start-path page. So threshold pages stay in their area.
- Unwritten areas show in one pale "Not written yet (N)" block of the home (generated). Coverage, with its own "Not written yet" list of core flows, lives on the Project review only.

## Paths

- A page sits on 0 or 1 path.
- **Start path**: Home, Tour, 3 to 5 threshold pages, Project review. 8 pages and 60 minutes at most. Its last Next goes to `index.view.html#areas`.
- **Area path**: the hub is page 1, then 6 pages at most. Its last Next goes to the hub's `#check-this-area`.
- **Off-path page**: Up is the hub. Next is the next off-path page of the area, then "Back to the hub". When Up and Next reach the same page, the pager shows one link.
- **Threshold notions**: the 3 to 5 ideas without which nothing else makes sense. Readers stall on them. Each gets its own page on the Start path.

## Cases, core flows, tours

- The project case runs through the tour. An area case zooms on one of its steps, with the same names, IDs and values. An area outside that case reuses the same customer and entities. One failure case per area.
- A project has 3 to 5 core flows. Each has one mechanism page with the exact conditions; the home map and the tour step link to it.
- 0 to 3 scenario tours sit off the path. Each follows one case across areas; its steps link to the pages with the exact rules.

## Home, hub, Find, review, root glossary

**Home** (`index.view.html`)
- In short: what the project is, for whom, what it refuses to do.
- Optional: one line "Runs on: … Data: …" under In short, when the reader needs it. Project map first: areas in 2 to 4 groups, one verb between groups (HTML blocks, `set-flow`), no code path in a node, parts not covered muted. Under the map, the generated "Where the code is" stays closed and discreet (`<!-- nav code -->`, from `outline.md ## Code`). Then the two doors: "Learn the project" (the Start path, with its duration) and "Find and change" (8 to 12 question cards and Find). Then the area cards, in map order (`areas`, generated). No coverage table.
- Follow a case: 0 to 3 scenario tours. `details#how-these-pages-work`: colour says who acts, a mark says a state, an address goes to an agent as it is.

**Hub** (one per area)
- In short: the job of the area, what it owns the truth for, what it does not do.
- Area map: a structure view (`set-facts`), never a flow or steps. Borders (relation strip).
- Common changes: 3 to 6 requests, each → page#section. More in this area (generated cards).
- Recent changes: 5 lines at most, `date · ID · old → new · page#section`; older lines go to the project's Markdown journal.
- Check this area (`#check-this-area`): "After this area you can" (3 tasks; skip the area if you can answer), then 8 to 12 questions, answers in `<details>` with page#section. Link each item ID once on the hub.

**Find**: a skeleton page. `--write-nav` fills its `find` region from the page words: one `h2` per area; in it each page's question, then its sections (not the home's, nor a heading several pages share), IDs, terms and symptoms, indented. Filters of the written areas on one line, kind filters on the next, each row with its label.

**Project review** (end of the Start path): 12 to 20 mixed questions, answers in `<details>` with page#section, and "answer again in 1 day and in 1 week". Its Coverage section (`<!-- nav coverage -->`, generated) lists the areas, Not covered and the questions marked Not covered.

**Glossary**: the root glossary is always in the root slice (40 shared terms at most) and holds a "Same word, different meaning" table. An area glossary only when an area has more than 10 own terms.

## outline.md with areas

Same file as the small set, plus:
- Code: 3 capitals. Path order: `Start <n>`, `<CODE> <n>` or `—`; `<CODE> 1` is that area's hub.
- `data-area="BIL"` on `main` for every page of an area; it matches the row and the home map (error).
- `## Moves` (optional): `| Page | Born | Now | Date |`. The code in a file name or an ID is where the item was born and never changes. A file that sits in another area needs its move listed (error).
- Answers column and `## Code`: as in the small set ([small-set.md](small-set.md), "outline.md"); one line per area in `## Code`.
- The checker errors on: a page on 2 paths, a broken path chain, a hub that misses pages of its area, an area whose hub is not written.

## Budgets

| Item | Target | Limit |
|---|---|---|
| Questions per page | 1 | 1 |
| Content sections (`h2` outside fixed blocks) | 2 or 3 | 4 |
| Main visuals | 1 or 2 | 3 |
| Nodes: home map / area map / flow / track / fork | 5 to 9 areas / — / — / — / — | 16 grouped / 12 / 5 / 6 / 3 |
| New terms | 4 | 6 |
| Reading time | 5 minutes | 7 minutes |
| Start path | 6 pages | 8 pages, 60 minutes |
| Area path | hub + 4 | hub + 6 |
| Glossary entries | — | 40 each |
| Page size | 10 to 20 KB | 40 KB (warning), 750 000 bytes (error) |
| Visible words per page (the checker counts) | — | 900 (warning), 1 200 (error) |
| Find | — | 300 KB (warning), 600 000 bytes (error) |

No page cap for a set ([medium.md](medium.md)). Split a page when the question needs "and", when it needs two levels of zoom, when a budget is over, or when other pages often link to one section. Keep the summary on the parent.

## Files

```text
docs/guide/
  outline.md  set.css  index.view.html
  tour.view.html  find.view.html  glossary.view.html  review.view.html
  bil-hub.view.html           hub of area BIL
  bil-refunds.view.html       area code, then the notion
```

A whole-project set goes in `docs/guide/` unless the project has its own convention. Names: `<area>-<notion>.view.html`. `context_room.id`: `guide.<area>.<notion>` (`guide.bil.refunds`).

# Navigation: the frame of every page

## Three ways to move

| Axis | The reader asks | Device |
|---|---|---|
| Structure | Where am I? What is next to this? | Breadcrumb, home map, area hub |
| Path | What do I read next? | The tour, "Before this page", Previous and Next |
| Association | What is this word? What is related? | Glossary links, "Go deeper" |

Most documentation has only the first axis. A set needs the three.

A reader can land on any page: from a search, from a link, from an agent's answer. So every page says where it is, what it needs, and where to go next. Do not count on a Back button between pages. Each page carries its own way up and its own way on.

## The frame

Copy it from the template of the page type. This is its shape:

```html
<!doctype html>
<!--
context_room:
  id: guide.review-acceptance
  depends_on:
    - system.review.acceptance
-->
<html lang="en">
<head>
<meta charset="utf-8">
<title>How a change becomes accepted</title>
<link rel="stylesheet" href="set.css">
</head>
<body>
<main class="cr-page" data-page-type="mechanism">
  <nav class="set-crumb" aria-label="Breadcrumb">
    <a href="index.view.html">Home</a> ›
    <a href="review.view.html">Review</a> ›
    <span aria-current="page">How a change becomes accepted</span>
  </nav>

  <header class="cr-header"><div>
    <p class="cr-kicker">Review</p>
    <h1>How a change becomes accepted</h1>
    <p>What happens between an agent's edit and the text that agents read?</p>
    <p class="set-guide">Mechanism · 4 min · Main path: page 4 of 6 · Before this page:
      <a href="accepted-version.view.html">Accepted version (concept, 3 min)</a></p>
  </div></header>

  <section class="cr-callout">
    <h2 id="in-short">In short</h2>
    <p>Two or three sentences. The last one is the invariant.</p>
  </section>

  <section>
    <h2 id="one-edit-followed-from-save-to-acceptance">One edit, followed from save to acceptance</h2>
    <!-- content sections: 2 or 3, headings that state or ask something -->
  </section>

  <section>
    <h2 id="check-yourself">Check yourself</h2>
    <details><summary>A prediction about a new case?</summary><p>The result, then the reason.</p></details>
  </section>

  <section class="cr-callout" data-tone="positive">
    <h2 id="remember">Remember</h2>
    <ul><li>Three lines at most.</li></ul>
  </section>

  <footer class="set-foot">
    <h2 id="sources-of-truth">Sources of truth</h2>
    <ul>
      <li><a href="../system/review.md" data-cr-document="system.review.acceptance">Review acceptance</a> owns the exact states and limits.</li>
    </ul>
    <p>Checked on 2026-12-16 against the accepted documents.</p>
    <details><summary>Where it lives</summary><p>Code paths, names in the code, commands.</p></details>
    <nav class="set-pager" aria-label="Page sequence">
      <a rel="prev" href="accepted-version.view.html">Previous: Accepted version (concept, 3 min)</a>
      <a rel="up" href="review.view.html">Up: Review</a>
      <a rel="next" href="review-rejection.view.html">Next: What a rejection does (mechanism, 3 min)</a>
    </nav>
  </footer>
</main>
</body>
</html>
```

## Which block on which page

| Block | Home | Tour | Concept | Mechanism | Decision | Troubleshooting | Glossary |
|---|---|---|---|---|---|---|---|
| Breadcrumb | no | yes | yes | yes | yes | yes | yes |
| Question under the `h1` | yes | yes | yes | yes | yes | yes | yes |
| Guide line | no | yes | yes | yes | yes | yes | no |
| "In short" | yes | yes | yes | yes | yes | yes | no |
| "Check yourself" | no | yes | yes | yes | optional | no | no |
| "Remember" | no | yes | yes | yes | yes | no | no |
| "Sources of truth" | yes | yes | yes | yes | yes | yes | no |
| Pager | Next only | yes | yes | yes | yes | yes | Up only |

`data-page-type` on `main` holds the type: `home`, `hub`, `tour`, `concept`, `mechanism`, `decision`, `troubleshooting`, `glossary`. The checker reads it and applies this table. A hub follows the home column, with a breadcrumb.

## Two kinds of headings

- **Fixed headings** have the same text on every page of the set: "In short", "Check yourself", "Remember", "Sources of truth". The human finds them by habit. An agent reads one of them on every page for a few hundred tokens: `context-room docs read guide/tour.view.html#in-short`.
- **Content headings** state or ask something about this page: "One edit, followed from save to acceptance", "Why the check uses the text, not the file name". Never "Overview", "Introduction", "Details", "Architecture", "Misc".

Every `h2` has an `id` equal to the slug of its text. An `h3` has one when a link may point to it: a tour step, a glossary entry, a symptom. A heading inside a pattern copied from the visual guide stays as the guide gives it. The slug: lower case, accents removed, each run of other characters becomes one hyphen, no hyphen at the ends. "At 14:02, the agent saves" gives `at-14-02-the-agent-saves`. The link in the page and the address an agent uses are then the same. Reading only the headings must give the outline of the answer: the reader's Contents panel shows exactly that, so do not write a table of contents by hand.

## The blocks

**Breadcrumb.** Home, then the area hub if there is one, then the current title as plain text with `aria-current="page"`. One parent per page.

**Guide line.** Type, reading time, place on the main path if the page is on the spine ("Main path: page 4 of 6"; the home page is page 1, the glossary is not counted), then "Before this page:" with 0 to 2 links. Say "page" here, never "step": the steps belong to the tour. The time is the visible words divided by 200, plus 30 seconds per visual, rounded up to a whole minute. Do not count by hand: the checker prints the time and the place of every page, and warns when a guide line or a link text says something else. Write these numbers last, from its table.

**Pager.** Previous and Next follow the reading path: the main path on the spine, the order of the hub for the other pages. Up is the parent. The last page of a path sends Next to the home page. Each link carries the title, the type and the time of its target.

**Go deeper** (optional, above "Sources of truth"). 3 links at most. Each says when to read it: "Read this if you change the review scope".

**Sources of truth.** One line per owner: its name as a link, then what it owns. A source outside Context Room is named in plain text. Then "Checked on" with the date and the state that you read: "Checked on 2026-12-16 against the accepted documents", or "against commit 9e9bcce" when you read code that no accepted document covers. Then "Where it lives" in `<details>`: code paths, names in the code, commands. This block lets the human name the thing to change, and lets the agent find it without a search.

**Ask your agent** (on mechanism and decision pages, and on any page where the human is likely to ask for a change). One sentence that the human can copy. It names the owner, the section, and the page to update after. Put it at the end of the last content section:

```html
<pre id="ask-timeout">In docs/system/review.md, section "Limits", change the review timeout. Then update "How a change becomes accepted" (guide/review-acceptance.view.html#in-short).</pre>
<button data-cr-copy="ask-timeout">Copy</button>
```

## Links

- Between pages of the set: a relative `href` to the file, with `#anchor` when the target is a section.
- To an owner outside the set: a relative `href` and `data-cr-document="owner.id"` together. The link then survives a file move. When the owner has no stable relative path (another project, a Shared document), use `href="cr://owner.id"`. The checker sees only the folder that you give it: a relative link that leaves this folder gets a warning when the file is absent, not an error. Check the set in its place in the project.
- To the web: no link. The reader removes it. Name the source in the text.
- The link text is the title of the target, with its type and time for a page: "How a change becomes accepted (mechanism, 4 min)". Never "here", "this page", "read more".
- In running text, link only the first use of a glossary term and the prerequisites. Every other link pulls the reader out of the explanation: put it in "Go deeper".
- A link to a section that sits in a closed `<details>` or a hidden tab works: the reader opens it.

## Glossary links

- The first use of a term on a page is a link to its entry: `<a href="glossary.view.html#accepted-version">accepted version</a>`. Once per page.
- Follow it with a gloss of 3 to 6 words in the same sentence: "the accepted version, the last text you approved, …". The reader then rarely needs the click.
- An entry links back to the page that explains the term ("Explained in:").

## Tabs and details

- `<details>` holds depth only: edge cases, proofs, code paths, answers to checks. Never a fixed block, never a step of the main path.
- Tabs (`data-cr-tabs`) show alternatives of the same thing: per provider, per role, before and after. Never a sequence. The first tab must be enough for the main path.

## A map that navigates

- A node is a part of the system, named with its glossary word. Pages answer questions, so one page may explain several nodes. Do not force page titles into the nodes. Only a node that has its own page (an area hub, the concept page of that part) carries the title of that page.
- Under the map, list the same nodes in the same order: the name, one line, and a link to the page that explains the part. Two nodes may link to the same page. A reader on a small screen and an agent both use this list.
- A node may itself be a link to that page. Its link text is then the name of the part; the list carries the title, the type and the time.
- Read each arrow of the map aloud, "source, verb, target", before you keep it (see [visuals.md](visuals.md)).
- Keep positions and tones stable in the whole set: the human on the left, the store at the bottom, accent for the subject of the current page. On an area or notion page, the same map with a different node in accent says "you are here".

## Labels

| Block | English | French |
|---|---|---|
| Home link | Home | Accueil |
| Summary | In short | En bref |
| Prerequisites | Before this page | Avant cette page |
| Wrong ideas | What is easy to get wrong | Ce qu'on comprend souvent mal |
| Correction | You may think… In fact… because… | On pourrait croire… En fait… parce que… |
| Checks | Check yourself | Testez-vous |
| Summary at the end | Remember | À retenir |
| Related | Go deeper | Pour aller plus loin |
| Owners | Sources of truth | Sources de vérité |
| Code paths | Where it lives | Où c'est dans le projet |
| Date | Checked on | Vérifié le |
| Copy block | Ask your agent | À demander à votre agent |
| Pager | Previous · Up · Next | Précédent · Niveau supérieur · Suivant |
| Place on the path | Main path: page 4 of 6 | Parcours principal : page 4 sur 6 |
| Marks | Example: · Simplified: · Planned · Not verified | Exemple : · Simplifié : · Prévu · Non vérifié |

Use one language per set. Set `<html lang>` to it: the checker chooses the labels from it.

## set.css

`templates/set.css` does two things. It gives prose its rhythm, which the base style of the reader does not give: space between sections and between paragraphs, lines of 72 characters at most, body text in the text colour, links in the accent colour, a `pre` that wraps. It also styles the blocks that have no `cr-*` class: `set-crumb`, `set-guide`, `set-pager`, `set-foot` and `set-wire` (see [visuals.md](visuals.md)). Copy it once into the set folder. Each page links it with a relative `<link rel="stylesheet">`, which the reader puts inline. It uses only the theme variables, so it follows the light and the dark theme. Add a class to it only when the whole set needs it; prefix it `set-`. Never use the `cr-` prefix for your own classes. Without this file a page is dense but complete: the order and the words never depend on it. Do not put `cr-footer` on the page footer: the reader shows that class as one row of small notes.

# Navigation: the frame of every page

## Three ways to move

| Axis | The reader asks | Device |
|---|---|---|
| Structure | Where am I? What is next to this? | Stepper of the main path, breadcrumb, home page, area hub |
| Path | What do I read next? | The tour, the stepper, Previous and Next |
| Association | What is this word? What is related? | Glossary links, link cards, "Go deeper" |

Most documentation has only the first axis. A set needs the three.

A reader can land on any page: from a search, from a link, from an agent's answer. So every page says where it is, what it needs, and where to go next. Do not count on a Back button between pages. Each page carries its own way up and its own way on.

## The frame

Copy it from the template of the page type. This is its shape:

```html
<!doctype html>
<!--
context_room:
  id: guide.release-mechanism
  depends_on:
    - system.release.flow
-->
<html lang="en">
<head>
<meta charset="utf-8">
<title>How a change goes live</title>
<link rel="stylesheet" href="set.css">
</head>
<body>
<main class="cr-page" data-page-type="mechanism">
  <nav class="set-crumb set-path" aria-label="Main path">
    <p class="set-guide"><span class="set-type">Mechanism</span> 3 min · Main path: page 4 of 6</p>
    <ol>
      <li><a href="index.view.html"><b>1</b><span>Home</span></a></li>
      <li><a href="tour.view.html"><b>2</b><span>Tour</span></a></li>
      <li><a href="concept.view.html"><b>3</b><span>Two versions</span></a></li>
      <li><span aria-current="page"><b>4</b><span>Going live</span></span></li>
      <li><a href="decision.view.html"><b>5</b><span>Approval</span></a></li>
      <li><a href="troubleshooting.view.html"><b>6</b><span>Stuck change</span></a></li>
    </ol>
  </nav>

  <header class="cr-header"><div>
    <p class="cr-kicker">Slipway</p>
    <h1>How a change goes live</h1>
    <p>What happens between an agent's push and a new live version?</p>
  </div></header>

  <section class="set-answer">
    <h2 id="in-short">In short</h2>
    <p>Two or three sentences, 35 words. The last one is the rule that always holds.</p>
  </section>

  <section>
    <h2 id="one-change-from-push-to-live">One change, from push to live</h2>
    <!-- content sections: 2 or 3; each one is a heading, one visual, one Rule note -->
  </section>

  <section>
    <h2 id="check-yourself">Check yourself</h2>
    <details><summary>A prediction about a new case?</summary><p>The result, then the reason.</p></details>
  </section>

  <section class="set-remember">
    <h2 id="remember">Remember</h2>
    <ul><li>Three lines at most.</li></ul>
  </section>

  <footer class="set-foot">
    <h2 id="sources-of-truth">Sources of truth</h2>
    <ul>
      <li><a href="../system/release.md" data-cr-document="system.release.flow">Release flow</a> owns the build, the two checks and the swap.</li>
    </ul>
    <p>Checked on 2026-12-16 against the accepted documents.</p>
    <details><summary>Where it lives</summary><p>Code paths, names in the code, commands.</p></details>
    <nav class="set-pager" aria-label="Page sequence">
      <a rel="prev" href="concept.view.html"><small>Previous</small> Live version and preview</a>
      <a rel="up" href="index.view.html"><small>Up</small> Home</a>
      <a rel="next" href="decision.view.html"><small>Next · Decision · 2 min</small> Why only you approve a release</a>
    </nav>
  </footer>
</main>
</body>
</html>
```

First screen: the stepper, the title, the question, "In short", and the top of the first visual. Nothing else goes above the first visual.

## Which block on which page

| Block | Home | Tour | Concept | Mechanism | Decision | Troubleshooting | Glossary |
|---|---|---|---|---|---|---|---|
| Stepper of the main path | yes | yes | yes | yes | yes | yes | no: breadcrumb |
| Question under the `h1` | yes | yes | yes | yes | yes | yes | yes |
| Guide line | yes | yes | yes | yes | yes | yes | no |
| "In short" | yes | yes | yes | yes | yes | yes | no |
| "Check yourself" | no | yes | yes | yes | optional | no | no |
| "Remember" | no | yes | yes | yes | yes | no | no |
| "Sources of truth" | yes | yes | yes | yes | yes | yes | no |
| Pager | Next only | yes | yes | yes | yes | yes | Up only |

`data-page-type` on `main` holds the type: `home`, `hub`, `tour`, `concept`, `mechanism`, `decision`, `troubleshooting`, `glossary`. The checker reads it and gives an error for a required block that is missing. A hub follows the home column, with a breadcrumb. A page that is not on the main path has a breadcrumb in place of the stepper.

## Two kinds of headings

- **Fixed headings** have the same text on every page of the set: "In short", "Check yourself", "Remember", "Sources of truth". The human finds them by habit. An agent reads one of them on every page for a few hundred tokens: `context-room docs read guide/tour.view.html#in-short`.
- **Content headings** state or ask something about this page: "One edit, followed from save to acceptance", "Why the check uses the text, not the file name". Never "Overview", "Introduction", "Details", "Architecture", "Misc".

Every `h2` has an `id` equal to the slug of its text. An `h3` has one when a link may point to it: a tour step, a glossary entry, a symptom. A heading inside a pattern copied from the visual guide stays as the guide gives it. The slug: lower case, accents removed, each run of other characters becomes one hyphen, no hyphen at the ends. "At 14:02, the agent saves" gives `at-14-02-the-agent-saves`. The link in the page and the address an agent uses are then the same. Reading only the headings must give the outline of the answer: the reader's Contents panel shows exactly that, so do not write a table of contents by hand.

## The blocks

**Stepper.** On each page of the main path: `nav.set-crumb.set-path`. It holds the guide line, then an `ol` with one item for each page of the path, in order. An item is a link with the number in `<b>` and a short name in `<span>`. The current page is a `span` with `aria-current="page"`, not a link. A short name has 1 or 2 words and is the same on every page: "Home", "Tour", "Two versions". On a narrow screen only the current name shows; the numbers stay. The stepper replaces the breadcrumb and "Before this page": the pages before are the prerequisites.

**Breadcrumb.** On a page that is not on the main path (the glossary, a depth page under a hub): `<nav class="set-crumb" aria-label="Breadcrumb">` with Home, then the area hub if there is one, then the current title as plain text with `aria-current="page"`. One parent for each page. Such a page puts its guide line in the header, under the question, with "Before this page:" and 0 to 2 links.

**Guide line.** `p.set-guide`: the type in a `span.set-type` badge, the reading time, then the place on the main path ("Main path: page 4 of 6"; the home page is page 1, the glossary is not counted). Say "page" here, never "step": the steps belong to the tour. The type badge has no hue: a hue says who acts. Do not count by hand: the checker prints the time and the place of every page, and warns when a guide line or a link says something else. Write these numbers last, from its table.

**Link cards.** A group of links to other pages: on the home page ("Start here"), under "What the tour left out", under "Go deeper".

```html
<div class="set-links">
  <a class="set-link" data-primary href="tour.view.html"><strong>See one change go from an edit to your visitors</strong><span><span class="set-type">Tour</span> 2 min · From an edit of the delivery fee to what visitors see</span></a>
  <a class="set-link" href="concept.view.html"><strong>Why do visitors not see a change that is already built?</strong><span><span class="set-type">Concept</span> 2 min · Live version and preview</span></a>
</div>
```

- The title in `<strong>` is the question of the reader, in their words. Then come the type badge, the minutes and the title of the page.
- One `data-primary` card at most on a page: the best next page.
- The cards sit in a `div`, not in a `nav`. The words of the cards are not in the word budget.
- Under "Go deeper": 3 cards at most.

**Pager.** Previous and Next follow the reading path: the main path on the spine, the order of the hub for the other pages. Up is the parent. Each link has a small line (`<small>`) and the title of its target. The small line of Next carries the type and the time: `<small>Next · Concept · 2 min</small>`.

- When Previous and Up go to the same page, keep Up only (tour template). The checker warns about the double link.
- The home page has Next only. The glossary has Up only.
- The last page of the path sends Next to the home page ("Back to the start").

**Sources of truth.** One line for each owner: its name as a link, then what it owns. A source outside Context Room is named in plain text. Then "Checked on" with the date and the state that you read: "Checked on 2026-12-16 against the accepted documents", or "against commit 9e9bcce" when you read code that no accepted document covers. Then "Where it lives" in `<details>`: code paths, names in the code, commands. This block lets the human name the thing to change, and lets the agent find it without a search.

**Ask your agent** (on mechanism, decision and troubleshooting pages, and on any page where the human is likely to ask for a change). One sentence that the human can copy. It names the owner, the section, and the page to update after. Put it at the end of the last content section:

```html
<pre id="ask-fee">In docs/system/release.md, section "Checks", add a check of the delivery fee. Then update "How a change goes live" (guide/mechanism.view.html#in-short).</pre>
<button data-cr-copy="ask-fee">Copy</button>
```

## Links

- Between pages of the set: a relative `href` to the file, with `#anchor` when the target is a section.
- To an owner outside the set: a relative `href` and `data-cr-document="owner.id"` together. The link then survives a file move. When the owner has no stable relative path (another project, a Shared document), use `href="cr://owner.id"`. The checker sees only the folder that you give it: a relative link that leaves this folder gets a warning when the file is absent, not an error. Check the set in its place in the project.
- To the web: no link. The reader removes it. Name the source in the text.
- A link to a page says the type and the time of its target. Three forms do it: a link card, the small line of Next, or a text link "How a change goes live (mechanism, 3 min)". The checker compares the type and the time with the target. Never "here", "this page", "read more".
- A link is ink-coloured and underlined. No hue says "link".
- In running text, link only the first use of a glossary term. Every other link pulls the reader out of the explanation: put it in a link card.
- A link to a section that sits in a closed `<details>` or a hidden tab works: the reader opens it.

## Glossary links

- The first use of a term on a page is a link to its entry: `<a href="glossary.view.html#accepted-version">accepted version</a>`. Once per page.
- Follow it with a gloss of 3 to 6 words in the same sentence: "the accepted version, the last text you approved, …". The reader then rarely needs the click.
- An entry links back to the page that explains the term ("Explained in:").

## Tabs and details

- `<details>` holds depth only: edge cases, proofs, code paths, answers to checks. Never a fixed block, never a step of the main path.
- Tabs (`data-cr-tabs`) show alternatives of the same thing: per provider, per role, before and after. Never a sequence. The first tab must be enough for the main path.

## A map that navigates

- On the home page, the map is "The system on one screen": the facts "who does what", then one flow of 5 nodes at most ([visuals.md](visuals.md)). A system with more parts or with borders uses the `system-landscape` guide pattern.
- A node is a part of the system, named with its glossary word. Pages answer questions, so one page may explain several nodes. Do not force page titles into the nodes.
- Under the map, the link cards lead to the pages. Each card asks one question of the reader. A reader on a small screen and an agent both use these cards.
- Read each arrow of the map aloud, "source, verb, target", before you keep it.
- Keep the same roles, the same state words and the same order of the actors in the whole set. The reader learns them once, on the home page.

## Labels

| Block | English | French |
|---|---|---|
| Home link | Home | Accueil |
| Summary | In short | En bref |
| Prerequisites | Before this page | Avant cette page |
| Wrong ideas | What is easy to get wrong | Ce qu'on comprend souvent mal |
| Correction | You may think · In fact | On pourrait croire · En fait |
| Checks | Check yourself | Testez-vous |
| Summary at the end | Remember | À retenir |
| Related | Go deeper | Pour aller plus loin |
| Owners | Sources of truth | Sources de vérité |
| Code paths | Where it lives | Où c'est dans le projet |
| Date | Checked on | Vérifié le |
| Copy block | Ask your agent | À demander à votre agent |
| Pager | Previous · Up · Next | Précédent · Niveau supérieur · Suivant |
| Place on the path | Main path: page 4 of 6 | Parcours principal : page 4 sur 6 |
| Notes | Rule · Watch · Example · Not verified | Règle · Attention · Exemple · Non vérifié |
| Status | ✓ Works · ○ Planned · ? Not verified | ✓ Fonctionne · ○ Prévu · ? Non vérifié |

Use one language for each set. Set `<html lang>` to it: the checker chooses the labels from it.

## set.css

`templates/set.css` does three things. It gives prose its rhythm: space between sections and paragraphs, lines of 72 characters at most, a `pre` that wraps. It styles the frame: `set-crumb`, `set-path`, `set-guide`, `set-links`, `set-pager`, `set-foot`. It carries the visual language: the roles, the states and the blocks of [visuals.md](visuals.md), and `set-wire`.

- Copy it once into the set folder. Each page links it with a relative `<link rel="stylesheet">`, which the reader puts inline. The checker gives an error when the file is absent.
- It uses the theme variables for text and surfaces, and 5 fixed hues for the roles and the states. It follows the light and the dark theme. Render the set to make sure ([visuals.md](visuals.md)).
- Add a class to it only when the whole set needs it; prefix it `set-`. Never use the `cr-` prefix for your own classes. Never add a hue.
- Without this file a page is dense but complete: the order and the words never depend on it.
- Do not put `cr-footer` on the page footer: the reader shows that class as one row of small notes.

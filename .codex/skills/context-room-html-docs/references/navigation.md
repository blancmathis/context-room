# Navigation: the frame of every page

A reader can land on any page: from Find, a link, or an agent's answer. So every page says where it is and where to go next. Do not count on a Back button between pages.

## Three ways to move

| Axis | The reader asks | Device |
|---|---|---|
| Structure | Where am I? What is next to this? | Top line (breadcrumb), home map, hub |
| Path | What do I read next? | Guide line, compact stepper, pager |
| Association | What is this word? What is related? | Glossary links, Find, related links with verbs |

## The frame

```text
Home › BIL Billing › Refund rule                  Find · Glossary   ← top line (generated)
Concept · 4 min · Billing path page 3 of 6   1 2 [3 Refund rule] 4 5 6   ← guide line + compact stepper (generated)
Refund rule                                                         ← h1
When does a family get money back?                                  ← page question = Find key
In short · 2-3 content sections · Check yourself · Remember · Change this · Sources of truth · pager
```

Names are illustrative.

- You write content only. You place empty marker pairs, `<!-- nav NAME -->` then `<!-- /nav -->`, where a block goes. `check-set.mjs --write-nav` fills them from `outline.md`. The templates carry the markers in place.
- Regions: `frame` (every page, top of `main`, before the header), `pager` (every page, in `footer.set-foot`), `hub` (hub pages: cards of every page of the area), `areas` (home: hub cards), `coverage` (home; required when there are areas), `find` (the Find page), `used-by` (inside the Change this list).
- The top line: Home › area code and name › current page when it is off the path; then Find · Glossary.
- The guide line: type · minutes · "<path> page k of N". The compact stepper: one number per page of the path, and the short name of the current page only.
- Frame budget: 15 words before In short (h1 and page question not counted). Short names count: keep them short.
- Off a path, the guide line holds type and minutes only, with no stepper; the top line ends with the short name of the page.
- The Start path ends at `index.view.html#areas` when the home has an "Areas" heading, else at home. An area path ends at the hub's `#check-this-area` when it exists, else at the hub.
- Words between markers do not count in the word budget.
- First screen: frame, title, question, In short, top of the first visual. In short shows on the first 480-px screen.

## Which block on which page

| Block | Home | Hub | Tour | Concept · Mechanism · Component | Decision | Troubleshooting | Glossary | Find | Review |
|---|---|---|---|---|---|---|---|---|---|
| Frame (generated) | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| Question under the `h1` | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| In short | yes | yes | yes | yes | yes | yes | no | no | no |
| Check yourself | no | Check this area | yes | yes | optional | no | no | no | the page |
| Remember | no | no | yes | yes | yes | no | no | no | no |
| Change this | no | Common changes | no | yes | yes | per entry: Owner | no | no | no |
| Sources of truth | yes | yes | yes | yes | yes | yes | no | no | no |
| Pager (generated) | Next | yes | yes | yes | yes | yes | yes | yes | yes |

`data-page-type` on `main` holds the type. The checker reports a missing required block.

## Headings

- **Fixed headings** have the same text on every page: In short, Check yourself, Remember, Change this, Sources of truth. An agent reads one on every page for a few hundred tokens: `context-room docs read guide/tour.view.html#in-short`.
- **Content headings** state a claim without a value: "Why a refund needs the original card". Never "Overview", "Details". A value in a heading moves its address when the value changes.
- **ID headings**: an `h3` or `h4` whose text is the ID and a name, `<h3 id="bil-r03">BIL-R03 Refund window</h3>`. No other heading holds the ID's text. A decision page puts its ID in the `h1`.
- Every `h2` has an `id` equal to the slug of its text: lower case, accents removed, each run of other characters one hyphen. An `h3` gets one when a link may point to it. A duplicate slug gets "-2" from `docs read` and breaks the address.
- The reader's Contents panel lists the headings: do not write a table of contents.

## The blocks you write

**Link cards.** `div.set-links` with `a.set-link`: the title in `<strong>` is the reader's question; then the type badge, minutes and page title, plus the area code when the target is in another area. One `data-primary` card at most per page. Under "Go deeper": 3 cards at most.

**Related links with verbs.** 5 at most, inside Change this or Go deeper: guarded by, owned by, used by, decided in, fails as, compare with. A relation strip (`set-rel`) holds the same on the home and hubs: verb + link.

**Change this** (`section.set-change`, `h2#change-this`, `ul.cr-list`; copy it from `concept.view.html`). Each `li` starts with its key in `span.set-key`. Lives in and Ask your agent are required:
- Lives in: owner#section, code addresses as text, screens and commands.
- Depends on (optional): IDs and pages, with a verb.
- If you change it (optional): what else moves.
- Ask your agent: one request in `<code>`, in the fixed grammar ([writing.md](writing.md)).
- Used by: the `used-by` region; `--write-nav` fills it from links and `depends_on`.

**Sources of truth** (`footer.set-foot`, `h2#sources-of-truth`). One line per owner: its name as a link, then what it owns. A source outside Context Room is named in plain text. Then one line, exactly `Checked 2026-12-16 at 74f21e4.` (French: `Vérifié le 2026-12-16 à 74f21e4.`), with the date and the short sha of the commit you checked against. `--stale recorded` reads it; the checker warns when it is missing. Then the pager markers.

**Ask your agent on other pages.** A troubleshooting page may hold a `<pre id>` with a `data-cr-copy` button: a request the human copies.

## Links

- Between pages: a relative `href` to the file, with `#anchor` for a section.
- To an owner: a relative `href` with `data-cr-document="owner.id"`, or `href="cr://owner.id"`. Each owner you link must be in `depends_on`.
- To code: no link. Write the address as text in `<code>`: `hicharlie:src/billing/refund.ts#canRefund`.
- To the web: no link. The reader removes it. Name the source in text.
- An address a human gives an agent is text too: `bil-refunds.view.html#bil-r03`.
- A link to a page says its type and time: a link card, the small line of Next, or "How a change goes live (mechanism, 3 min)". Never "here", "read more".
- In running text, link only the first use of a glossary term, with a 3 to 6 word gloss: "the live version, the last build you approved". Other links go in cards.
- Links are ink-coloured and underlined. No hue says "link".
- A link into a closed `<details>` or a hidden tab works: the reader opens it.

## Tabs and details

- `<details>` holds depth: rare cases, proofs, answers to checks. Never a fixed block, never an exact condition of the main case.
- Tabs (`data-cr-tabs`) show alternatives of one thing: per provider, per role. Never a sequence. The first tab is enough for the main path.

## The map

- Home: the project map is a structure view: areas as boxes, containment, owners. No arrows. Flows live on mechanism pages.
- A node is an area or a part, named with its glossary word and its code. Cards under the map lead to the hubs, in the same order.
- Keep the same roles, state words and actor order in the whole set.

## Labels

`<html lang>` picks the labels; `--write-nav` and the checker use the same table.

| Block | English | French |
|---|---|---|
| Home · Find · Glossary | Home · Find · Glossary | Accueil · Trouver · Glossaire |
| Doors | Learn the project · Find and change | Apprendre le projet · Trouver et modifier |
| Summary | In short | En bref |
| Not here | Not here | Pas ici |
| Wrong ideas | What is easy to get wrong | Ce qu'on comprend souvent mal |
| Correction | You may think · In fact | On pourrait croire · En fait |
| Checks | Check yourself | Testez-vous |
| End summary | Remember | À retenir |
| Related | Go deeper | Pour aller plus loin |
| Owners | Sources of truth · Checked | Sources de vérité · Vérifié le |
| Change this | Change this · Lives in · Depends on · Used by · If you change it · Ask your agent | Pour changer ceci · Se trouve dans · Dépend de · Utilisé par · Si vous le changez · Demandez à votre agent |
| Hub | Start this area · After this area you can · Skip if you can answer · Common changes · Borders · Recent changes · Check this area | Commencer cette zone · Après cette zone, vous saurez · Passez si vous savez répondre · Changements fréquents · Frontières · Changements récents · Testez cette zone |
| Home | Areas · Project review | Zones · Révision du projet |
| Rule rows | Only when · Not when · Source · Also called | Seulement si · Pas si · Source · Aussi appelé |
| Pager | Previous · Up · Next · Back to the hub | Précédent · Remonter · Suivant · Retour à la zone |
| Path | Start path page 3 of 6 · Billing path page 3 of 6 | Parcours de départ page 3 sur 6 · Parcours Facturation page 3 sur 6 |
| Notes | Rule · Watch · Example · Not verified | Règle · Attention · Exemple · Non vérifié |
| Status | ✓ Works · ○ Planned · ? Not verified | ✓ Fonctionne · ○ Prévu · ? Non vérifié |

## set.css

- Copy `templates/set.css` once into the set folder. Each page links it with a relative `<link rel="stylesheet" href="set.css">`; the reader inlines it.
- It gives prose its rhythm (lines of 72 characters, wrapping `pre`), styles the frame and carries the visual language of [visuals.md](visuals.md). It follows the light and the dark theme.
- Add a class only when the whole set needs it; prefix it `set-`. Never use `cr-` for your own classes. Never add a hue.
- Without the file a page is dense but complete: order and words never depend on it.
- Do not put `cr-footer` on the page footer: the reader shows that class as one row of small notes.

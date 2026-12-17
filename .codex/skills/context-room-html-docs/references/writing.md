# Writing

## Numbers

Every cap of the set, in one place. French gets the second number, or × 1.2. The checker counts; `check-set.mjs --rules` lists each code with its fix.

| What | Cap |
|---|---|
| Sentence · paragraph | 20 words · 4 sentences |
| Page question, under the `h1` | 12 words (FR 14) |
| In short | 35 words (FR 42), 3 links at most |
| Rule card: If, Then, Otherwise · Why | 15 words each (FR 18) · 12 (FR 14) |
| If you change it · Ask your agent | 20 words (FR 24) · 35 (FR 42) |
| Lives in | 2 addresses, then "+N"; one row per ID when the page has 2 rules or more |
| Links | 3 per paragraph |
| New terms per page | 4; a fifth needs a prerequisite page |
| Labels | actor node 3 words, starts with a verb; arrow 1 to 3 words |
| Page words (content) | home 100–180, hub 120–220 (+30 per check question), tour 180–320, concept and component 140–260, mechanism 200–380, decision 150–290 |
| Entries | glossary 15–35, troubleshooting 30–55, review 10–30 per question |

A budget counts the visible words of the main content, rule cards included, but not anchored answers, Change this, Sources, generated navigation or the hidden answers of Check yourself; never remove a case to fit it.

Above a ceiling: split the page by meaning, or move a fact to the page that owns it. More than 3 end states: a state table, one row per state. Under a floor: check that the case and the Rule are there; never pad. A page under about 150 words with no visual merges into its parent or the glossary.

## Two layers per notion

- **Plain layer**: the question, In short, the case. "You".
- **Exact layer**: conditions, thresholds, the owner. Visible, never only in `<details>`.

Shorten sentences, not reasoning. Keep the connectives: because, so, only if, unless, before, after. Fragments only in labels and cells.

## Sentences

- One idea per sentence. Active voice, present tense: "The checker rejects a changed text".
- Condition first, one condition per sentence: "When the text changes, the file waits for you."
- Simple words. No "leverage", "robust", "seamless", "simply".
- Rules: must, must not, can. Never "should" ("devrait", "il faudrait").
- A closed word (only, never, always, all, the two, none; seul, jamais, toujours, tous, les deux, aucun) in a rule card or a Rule note: enumerate the cases from the code, or start with "Simplified:" / "Simplifié :".

## Titles and headings

- The page title names the answer or the notion: "How a change goes live", "Refund rule".
- A content heading states a claim and holds no value: "Why a refund needs the original card". Never "Overview", "Details".
- Fixed headings keep their text on every page (table below): an agent reads `#in-short` of each page for a few hundred tokens.
- An ID heading is an `h3` or `h4` "BIL-R03 Refund window" with `id="bil-r03"`. Only the `h1` of its decision page may repeat it.
- Every `h2` has an `id`: the slug of its text. Lower case, accents removed, each run of other characters one hyphen, elision included: "Ce qu'on comprend souvent mal" → `ce-qu-on-comprend-souvent-mal`.
- Test: read only the headings. They give the outline of the answer. No table of contents.

## Words and terms

- One term per thing, set-wide and in requests. Use the word of the interface when one exists.
- At its first use on a page, the code name follows, verbatim in `<code>`: "the exact-text check (`verifyHash`)".
- A term of `## Terms` links to its glossary entry at its first use on each page, with a 3 to 6 word gloss. The checker prints term candidates: add each real one to `## Terms`.
- The glossary holds aliases: Name in the code · Name in the UI · Also called.

## Rule cards in words

- Each line of a rule card and each table cell is a full fact: "Order total is above 100 EUR". Never "yes", "same", "see above". Keys read "Key: value"; French "Clé : valeur".
- Why names the reason (law, client, decision ID). Source is `owner#section` or a code address.
- Under a fork that already says If / Then / Otherwise, the card keeps Why and Source; the branch carries the ID.
- An exact value lives in one place. Elsewhere it appears with its ID: "BIL-R03: refund within 14 days".

## Addresses and links

Where a human must tell an agent where to act, write the address as text in `<code>`:
- page and section `bil-refunds.view.html#bil-r03`; owner and section `docs/billing.md#refunds`; code `hicharlie:src/billing/refund.ts` `#canRefund` (path and symbol in two neighbouring `<code>`).
- Between pages: a relative `href`, with `#anchor` for a section. To an owner: `href="cr://owner.id"`. To code or the web: no link; name the source in text.
- A link says its type and time: "How a change goes live (mechanism, 3 min)". Never "here", "read more". One link per item ID on a page, outside Change this.

## Change this

The keyed card that ends a concept, mechanism, component or decision page. Copy it from the template: a `<details>` with the `h2` in its `summary`, open on component and mechanism pages only. Keys in the table below, in this order: first what is true today (Lives in, Decision point, Also touches), then the example (Example change, Ask your agent). Each once, except Lives in.

| Key (`data-key`) | Holds |
|---|---|
| `lives-in` | `owner#section` and `path` `#symbol`, repo-relative |
| `depends-on` | IDs and pages, with a verb |
| `decides` | Decision point, the current state first: the one `path#symbol` that applies the rule, then what it checks there today, each check (error on a mechanism or component when the set cites code) |
| `touches` | Also touches: what calls the Decision point today, and its tests, from `check-set.mjs --uses <symbol> --repo`; 5 files at most, or "none" |
| `if-change` | What else moves, and the test command |
| `plain` | Example change: one example request in one sentence, no code. It is a wish, never the current state |
| `ask` | One request in `<code>`, in the grammar below; it names the Decision point symbol, and the owner's gesture when the rule guards a human decision |
| `used-by` | Generated by `--write-nav` |

Request grammar. Every noun is a term or an address; the rule name lets an agent search when the ID is missing from the code:

```text
In <owner>#<section> and <path>#<symbol>, change <ID> "<name>" from <A> to <B>. Keep <IDs>. Then update <page>#<id>. Check: <command>.
Dans <owner>#<section> et <path>#<symbol>, change <ID> « <nom> » de <A> à <B>. Garde <IDs>. Puis mets à jour <page>#<id>. Vérifie : <commande>.
```

The code address, the name, "Keep" and "Then update" are optional. Without an ID: "…, change <what>. … Check: <command>."
## When the owner and the code disagree

Write what the code does now, in a visible block: `<ul class="set-status"><li><b>Doc says</b> … <code>docs/x.md#y</code></li><li><b>Code does</b> … <code>repo:path#symbol</code></li></ul>`. List it in the report. Never edit the owner silently.

## Gestures, numbers, examples

- When the human must act, give the gesture: "On (screen), press "(label)" (key X)." A command goes in `<code>`, complete, once.
- A number has a unit and a scale: "3 400 tokens, about 2 % of the window". Never "fast", "many", "often" when a number exists.
- Real names and values of the running case. One Allowed and one Rejected case, with the exact result. A wrong way starts with "Wrong:".
- Never mix what works today and what is planned in one paragraph or one visual.

## Do not say it twice

- Do not write in a paragraph what a visual shows. The actor tag replaces the subject: `<span class="set-who">Agent</span> pushes`.
- One Rule note after a visual replaces a paragraph of conclusion.
- A fork branch is "If …", one chip, one sentence; a step heading is number, actor tag, verb of the track node; a table header is one or two words, with the unit; a link card title is the reader's question.

## Language and labels

One language per set, in `<html lang>`. Say what the system does, not how the code is built: "The Hub keeps the accepted text", not "The `acceptedStore` module persists a blob". No history of the writing, no praise. `--write-nav` and the checker use these labels:

| Block | English | French |
|---|---|---|
| Frame | Home · Find · Glossary · Start path page 3 of 6 · Billing path page 3 of 6 | Accueil · Trouver · Glossaire · Parcours de départ page 3 sur 6 · Parcours Facturation page 3 sur 6 |
| Fixed headings | In short · Check yourself · Remember · Change this · Sources of truth · Checked | En bref · Testez-vous · À retenir · Pour changer ceci · Sources de vérité · Vérifié le |
| Home | Runs on · Data (optional) · Learn the project · Find and change · Areas · Not written yet · Project review | Tourne sur · Données · Apprendre le projet · Trouver et modifier · Zones · Pas encore écrit · Révision du projet |
| Page blocks | Not here · What is easy to get wrong · You may think · In fact · Go deeper | Pas ici · Ce qu'on comprend souvent mal · On pourrait croire · En fait · Pour aller plus loin |
| Hub | What the area holds · Common changes · Borders · Recent changes · Check this area · After this area you can | Ce que contient la zone · Changements fréquents · Frontières · Changements récents · Testez cette zone · Après cette zone, vous saurez |
| Change this | Lives in · Decision point · Also touches · Depends on · If you change it · Example change · Ask your agent · Used by | Se trouve dans · Point de décision · Touche aussi · Dépend de · Si vous le changez · Exemple de changement · Demandez à votre agent · Utilisé par |
| Other blocks | More in this area · Coverage · Answer first, then open · Not the same as · Explained in · Where the code is | Plus dans cette zone · Couverture · Répondez d'abord, puis ouvrez · Différent de · Expliqué dans · Où est le code |
| Find | Search a question, a section, an ID, a term · No results | Chercher une question, une section, un ID, un terme · Aucun résultat |
| Rule card | If · Then · Otherwise · Why · Source · Also called | Si · Alors · Sinon · Pourquoi · Source · Aussi appelé |
| Pager | Previous · Up · Next · Back to the hub | Précédent · Remonter · Suivant · Retour à la zone |
| Notes, status | Rule · Watch · Example · Not verified · Simplified · ✓ Works · ○ Planned | Règle · Attention · Exemple · Non vérifié · Simplifié · ✓ Fonctionne · ○ Prévu |
| Legend | You · Agent · System · ✓ done · … waiting · ✕ stopped | Vous · Agent · Système · ✓ fait · … en attente · ✕ arrêté |

# Writing

## Two layers per notion

- **Plain layer**: the question, In short, the case. "You", 20 words a sentence at most.
- **Exact layer**: conditions, thresholds, the owner. Visible, never only in `<details>`.

Shorten sentences, not reasoning. Keep the connectives: because, so, only if, unless, before, after. Fragments only in labels and cells.

## Sentences

- One idea per sentence, 20 words at most, in French too. A paragraph has 4 sentences at most.
- Active voice, present tense. "The checker rejects a changed text", not "A changed text is rejected".
- Condition first, one condition per sentence: "When the text changes, the file waits for you."
- Simple words. No "leverage", "robust", "seamless", "simply".
- Rules: must, must not, can. The checker warns on "should" (French: "devrait", "il faudrait").
- A closed word (only, never, always, all, the two, none; seul, jamais, toujours, tous, les deux, aucun) in a rule card or a Rule note: enumerate the cases from the code, or start with "Simplified:" / "Simplifié :" (`closed-word`, warning).

## Titles and headings

- The page title names the answer or the notion: "How a change goes live", "Refund rule".
- The page question: the reader's words, 12 words at most (French 14), right under the one `h1`.
- A content heading states a claim and holds no value: "Why a refund needs the original card". Never "Overview", "Details" (the checker warns).
- Fixed headings keep their text on every page (labels below): an agent reads `#in-short` of each page for a few hundred tokens.
- An ID heading is an `h3` or `h4` "BIL-R03 Refund window" with `id="bil-r03"`; no other heading holds it, except the `h1` of its decision page (error).
- Every `h2` has an `id` equal to the slug of its text: lower case, accents removed, each run of other characters one hyphen (error without `id`). A duplicate slug gets "-2" from `docs read`.
- Test: read only the headings. They give the outline of the answer. Do not write a table of contents: the reader lists the headings.

## Words and terms

- One term per thing, set-wide and in requests. Use the word of the interface when one exists.
- At its first use on a page, the code name follows, verbatim in `<code>`: "the exact-text check (`verifyHash`)".
- A term of `## Terms` links to its glossary entry at its first use on each page, with a 3 to 6 word gloss (`term-link`, warning). Titles, code, nav, footers and Change this do not count as a use.
- The glossary holds aliases: Name in the code · Name in the UI · Also called. 4 new terms per page; a fifth means the page needs a prerequisite.

## Rule cards in words

- Each line of a rule card and each table cell is a full fact: "Order total is above 100 EUR". Never "yes", "same", "see above". Keys read "Key: value"; French "Clé : valeur" (space before the colon).
- Why names the reason (law, client, decision ID). Source is `owner#section` or a code address.
- Caps (`rule-cell`, error): If, Then, Otherwise 15 words each, Why 12 (French 18 and 14).
- An exact value lives in one place. Elsewhere it appears with its ID: "BIL-R03: refund within 14 days". The gist may repeat across levels; exact conditions do not.

## Word budgets

The checker counts. Over budget is a warning: split by meaning or cut words; never hide core content in `<details>`.
- Budgets: home 100 to 180, hub 120 to 220 (+ 30 per check question), tour 180 to 320, concept and component 140 to 260, mechanism 200 to 380, decision 150 to 290; entries: glossary 15 to 35, troubleshooting 30 to 55; review 10 to 30 per question; French × 1.2. The checker warns above the ceiling. Under the floor, check that the case and the Rule are there; never pad.
- `answer-long` (error): In short has 35 words at most (French 42).
- A page of under about 150 words and no visual merges into its parent or the glossary.

## Addresses and links

Where a human must tell an agent where to act, write the address as text in `<code>`:
- page and section `bil-refunds.view.html#bil-r03`; owner and section `docs/billing.md#refunds`; code `hicharlie:src/billing/refund.ts#canRefund` (repo, path, symbol).

- Between pages: a relative `href`, with `#anchor` for a section. Every address must resolve (error).
- To an owner: `href="cr://owner.id"` or `data-cr-document="owner.id"`.
- To code or the web: no link (an external link is an error). Name the source in text.
- A link says its type and time: "How a change goes live (mechanism, 3 min)". Never "here", "read more" (warning). 3 links per paragraph at most (warning).

## Change this

The keyed card that ends a concept, mechanism, component or decision page (copy it from `concept.view.html`). One row per key, each once; FR keys in brackets.

| Key (`data-key`) | Holds |
|---|---|
| Lives in (`lives-in`) [Se trouve dans] | `owner#section` and `path#symbol`, repo-relative |
| Depends on (`depends-on`) [Dépend de] | IDs and pages, with a verb |
| If you change it (`if-change`) [Si vous le changez] | The other uses and the tests, found by searching the symbol |
| Ask your agent (`ask`) [Demandez à votre agent] | One request in `<code>`, in the grammar below |
| Used by (`used-by`) [Utilisé par] | Generated by `--write-nav` |

- `change-row` (error): a row without a known key, or a key twice.
- A notion page without Lives in and Ask your agent (error). `change-impact` (error): a mechanism, component or decision without If you change it.
- `change-code` (error): a mechanism or component whose Lives in and Ask your agent name no code address while the set cites code.
- `change-lives` (warning): Lives in has 2 addresses at most, then "+N".
- `change-long` (warning): If you change it 20 words, Ask your agent 35 (French 24 and 42).

Request grammar (the checker warns outside it). Every noun is a term or an address; the rule name lets an agent search when the ID is missing from the code:

```text
In <owner>#<section> and <path>#<symbol>, change <ID> "<name>" from <A> to <B>. Keep <IDs>. Then update <page>#<id>. Check: <command>.
Dans <owner>#<section> et <path>#<symbol>, change <ID> « <nom> » de <A> à <B>. Garde <IDs>. Puis mets à jour <page>#<id>. Vérifie : <commande>.
```

The code address, the name, "Keep" and "Then update" are optional. Without an ID: "…, change <what>. … Check: <command>."

## When the owner and the code disagree

Write what the code does now. Add a visible status block with both sources: `<ul class="set-status"><li><b>Doc says</b> … <code>docs/x.md#y</code></li><li><b>Code does</b> … <code>repo:path#symbol</code></li></ul>`. List it in the report. Never edit the owner silently.

## Gestures, numbers, examples

- When the human must act, give the gesture: "On (screen), press "(label)" (key X)." A command goes in `<code>`, complete, once.
- A number has a unit and a scale: "3 400 tokens, about 2 % of the window". Never "fast", "many", "often" when a number exists.
- Real names and values of the running case. One Allowed and one Rejected case, with the exact result. A wrong way starts with "Wrong:".
- Never mix what works today and what is planned in one paragraph or one visual.

## Do not say it twice

- Do not write in a paragraph what a visual shows. The actor tag replaces the subject: `<span class="set-who">Agent</span> pushes`.
- One Rule note after a visual replaces a paragraph of conclusion.
- Labels: an actor node starts with a verb, 3 words at most; an arrow is a verb, 1 to 3 words; a fork branch is "If …", one chip, one sentence; a step heading is number, actor tag, verb of the track node; a table header is one or two words, with the unit; a link card title is the reader's question.

## Language and labels

One language per set, in `<html lang>`. Say what the system does, not how the code is built: "The Hub keeps the accepted text", not "The `acceptedStore` module persists a blob". No history of the writing, no praise. `--write-nav` and the checker use these labels:

| Block | English | French |
|---|---|---|
| Frame | Home · Find · Glossary · Start path page 3 of 6 · Billing path page 3 of 6 | Accueil · Trouver · Glossaire · Parcours de départ page 3 sur 6 · Parcours Facturation page 3 sur 6 |
| Fixed headings | In short · Check yourself · Remember · Change this · Sources of truth · Checked | En bref · Testez-vous · À retenir · Pour changer ceci · Sources de vérité · Vérifié le |
| Home | Learn the project · Find and change · Areas · Project review | Apprendre le projet · Trouver et modifier · Zones · Révision du projet |
| Page blocks | Not here · What is easy to get wrong · You may think · In fact · Go deeper | Pas ici · Ce qu'on comprend souvent mal · On pourrait croire · En fait · Pour aller plus loin |
| Hub | Start this area · After this area you can · Skip if you can answer · Common changes · Borders · Recent changes · Check this area | Commencer cette zone · Après cette zone, vous saurez · Passez si vous savez répondre · Changements fréquents · Frontières · Changements récents · Testez cette zone |
| Rule card | If · Then · Otherwise · Why · Source · Also called | Si · Alors · Sinon · Pourquoi · Source · Aussi appelé |
| Pager | Previous · Up · Next · Back to the hub | Précédent · Remonter · Suivant · Retour à la zone |
| Notes, status | Rule · Watch · Example · Not verified · ✓ Works · ○ Planned | Règle · Attention · Exemple · Non vérifié · ✓ Fonctionne · ○ Prévu |
| Legend | You · Agent · System · ✓ done · … waiting · ✕ stopped | Vous · Agent · Système · ✓ fait · … en attente · ✕ arrêté |

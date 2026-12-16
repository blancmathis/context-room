# Writing

## Two layers per notion

- **Plain layer**: the question, In short, the case. "You", 20 words a sentence at most.
- **Exact layer**: "Only when", "Not when", thresholds, the owner. Visible, never only in `<details>`.

Shorten sentences, not reasoning. Keep the connectives: because, so, only if, unless, before, after. Fragments only in labels and table cells.

## Sentences

- One idea per sentence. 20 words at most, in French too.
- Active voice, present tense. "The checker rejects a changed text", not "A changed text is rejected".
- Condition first, one condition per sentence: "When the text changes, the file waits for you."
- Three rules or more: a table ([visuals.md](visuals.md)).
- Simple words. No "leverage", "robust", "seamless", "simply".
- A paragraph has 4 sentences at most.

## Modal and status words

- Rules: must, must not, can. Never "should". French: doit, ne doit pas, peut; never "devrait", "il faudrait".
- Status: Works, Planned, Not verified, Simplified.

## Titles, headings, page questions

- The page title names the answer or the notion: "How a change goes live", "Refund rule".
- The page question: the reader's words, 12 words at most (French 14), unique in the set. It is the Find key.
- A content heading states a claim and holds no value: "Why a refund needs the original card". A value in a heading moves its address.
- An ID heading: the ID, then a name without values: "BIL-R03 Refund window".
- Fixed headings keep their text ([navigation.md](navigation.md)).
- Test: read only the headings. They give the outline of the answer.

## Words

- One page term per thing, set-wide and in requests. Never "proposal" on one page and "change set" on the next.
- Use the word of the interface when one exists.
- At its first use on a page, the code name follows, verbatim in `<code>`: "the exact-text check (`verifyHash`)".
- Define a term at first use on each page in 3 to 6 words and link it to the glossary.
- Interface words, commands and code names are terms too, also inside `<details>`, tables and diagrams.
- The glossary holds aliases: Name in the code · Name in the UI · Also called.
- 4 new terms per page. A fifth means the page needs a prerequisite.

## Rules and their rows

- Every rule has a Why (law, client, decision ID) and a Source: `owner#section` or a code address.
- Each table cell is a full fact: "Order total is above 100 EUR". Never "yes", "same", "see above".
- Key-value rows read "Key: value". French: "Clé : valeur" (space before the colon).
- An exact value lives in one place: the owner, or the page that declares `canonical_for`. Elsewhere it appears with its ID: "BIL-R03: refund within 14 days".
- The gist may repeat across levels: map line, hub line, In short. Exact conditions do not.

## Addresses as text

Where a human must tell an agent where to act, write the address as text in `<code>`:

- page and section: `bil-refunds.view.html#bil-r03`;
- owner and section: `docs/billing.md#refunds`;
- code: `hicharlie:src/billing/refund.ts#canRefund` (repo, path, symbol).

## Ask your agent

One request, 1 to 3 lines, in `<code>` under "Ask your agent:". Every noun is a term or an address. The rule name lets an agent search when the ID is missing from the code.

```text
In <owner>#<section>, change <ID> "<rule name>" from <A> to <B>. Keep <IDs>. Then update <page#section>. Check: <test or command>.
Dans <owner>#<section>, change <ID> « <règle> » de <A> à <B>. Garde <IDs>. Puis mets à jour <page#section>. Vérifie : <commande>.
```

"Keep" and "Then update" are optional. The checker warns about a request outside the grammar of the page language.

## Gestures and commands

- When the human must act, give the gesture: "On (screen), press "(label)" (key X)."
- When someone must run something, give the complete command in `<code>`, once. The reference stays with its owner.
- A page about an object says what happens when it is created, changed, deleted and left waiting. Mark a case with no source "Not verified".

## Numbers

- A number has a unit and a scale: "3 400 tokens, about 2 % of the window".
- Never "fast", "many", "often" when a number exists.
- "Example:" before a value that only illustrates.

## Examples

- Real names and values of the project case ([set-architecture.md](set-architecture.md)).
- One Allowed and one Rejected case, with the exact result.
- An example of a wrong way says so in its first word: "Wrong:".
- Mark the example once with an Example note.

## Word budgets

The budget per page type is in SKILL.md ("Visual language and budgets"); `check-set.mjs` warns above it.

- Main content is what the reader sees with every `<details>` closed: title, question, In short, sections, Remember. Tags, step numbers and chips count.
- Generated regions, the footer, link cards, Change this, the keys of table cells and closed `<details>` do not count.
- French: budgets × 1.2 (heuristic).
- Under the minimum: check that the case and the Rule are there. Never add words to reach a number. Never delete a fact for a count: move it.

## Do not say it twice on a page

- Do not write in a paragraph what a visual shows.
- The actor tag replaces the subject: `<span class="set-who">Agent</span> pushes`.
- One Rule note after a visual replaces a paragraph of conclusion.

## Marks

| Mark | Form | Use |
|---|---|---|
| Rule | `p.set-note[data-kind=rule]` | The one thing a visual proves |
| Example | `p.set-note[data-kind=example]` | A value or case that illustrates |
| Watch | `p.set-note[data-kind=watch]` | A trap to know before acting |
| Not verified | `p.set-note[data-kind=unverified]` | A fact with no checked source |
| Simplified: | first word of a sentence | A layer that leaves something out; say what, link the full rule |
| ✓ Works · ○ Planned · ? Not verified | rows of `ul.set-status` | What the product does today |
| ✓ · … · ✕ | `span.set-state` | State of a thing ([visuals.md](visuals.md)) |

Never mix what works today and what is planned in one paragraph or one visual.

## Labels in visuals

- An actor node: a verb first, 3 words at most ("Edits the fee"). A thing node: its name and state chip.
- A flow arrow: a verb, 1 to 3 words. A fork branch: "If …", one chip, one sentence.
- A step heading: number, actor tag, verb of the track node.
- A short name in `outline.md`: 4 words at most. A link card title: the reader's question.
- A table header: one or two words, with the unit.

## Language and tone

- The readers' language, one per set, set in `<html lang>`. Code names stay verbatim; codes, IDs, file names and anchors stay ASCII.
- Say what the system does, not how the code is built. "The Hub keeps the accepted text", not "The `acceptedStore` module persists a blob".
- No history of how the page was written. No praise of the system.

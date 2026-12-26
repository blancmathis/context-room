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
| Open words (aim, warns) | home 170, hub 220, tour 240, concept 220, component 200, decision 220, mechanism 400 |
| Entries | glossary 15–35, troubleshooting 30–55 open on the screen, review 10–30 per question |

Two counts, navigation and hidden answers left out of both. Open words: what the reader sees with every block closed; they give the minutes of the page and the open-words aim. All words, closed blocks included: above 900 a warning, above 1 200 an error: split the page in two, never cut a fact or an edge case.

At the cap: split the page in two by meaning (a mechanism by sub-question), a new row in outline.md, linked from this page; or move a fact to the page that owns it. `## Edge cases` in outline.md lists each case per page; the checker finds each one on its page. More than 4 on a page: the others move to a When it stops page (troubleshooting template) on the path. Why and If you change it over their cap only warn: split the rule, never drop a fact. More than 3 end states: a state table, one row per state. A page is never too short when its question has its answer; never pad. A page under about 150 words with no visual merges into its parent or the glossary.

## Two layers per notion

- **Plain layer**: the question, In short, the case. "You".
- **Exact layer**: conditions, thresholds, tables, the owner. The part the reader decides on is open; the rest is one press away.

Shorten sentences, not reasoning. Keep the connectives: because, so, only if, unless, before, after. Fragments only in labels and cells.

## Open and closed

A human reads the open part. An agent reads all of it. So the open part is short, and nothing is lost.

| Open on the screen | Closed, behind the reader's question |
|---|---|
| The answer, the case, the steps, the possible ends | Tables of exact inputs, fields, states and resumes |
| The rule card, with its exception | Modes and branches outside the case |
| The decision screen: what to read, each button | What a created object holds, what a gesture writes |
| Each refusal of the gesture, what cannot be undone, a known defect | Change this, Sources of truth |
| A troubleshooting case: Message, Cause, Do, what it blocks | In the same case, one block "How do I change this in the code?": where, the fix, what to keep, its tests, the internal order |

- The `summary` is the question, as an `h2` or `h3` with its slug as `id`: "What if you press twice?". A link to the anchor opens the block. Never "Details", "More", "See the table".
- Several closed questions sit under one `h2` ("Exact cases"), one line each. Never a closed block in a closed block.
- An open sentence never depends on a closed one. When the closed table changes what the reader does, its one-line consequence is open.
- Over the aim: first cut what is said twice, then close exact tables, then split the page. Never cut a fact.

## Sentences

- One idea per sentence. Active voice, present tense: "The checker rejects a changed text".
- Condition first, one condition per sentence: "When the text changes, the file waits for you."
- Simple words. No "leverage", "robust", "seamless", "simply".
- Rules: must, must not, can. Never "should" ("devrait", "il faudrait").
- A closed word (only, never, always, all, the two, none; seul, jamais, toujours, tous, les deux, aucun) in a rule card or a Rule note: enumerate the cases from the code, or start with "Simplified:" / "Simplifié :".

## Titles and headings

- The page title names the answer or the notion: "How a change goes live", "Refund rule".
- A content heading states the fact or asks the reader's question, and holds no value: "Why a refund needs the original card". Never "Overview", "Details". Two pages never share an `h2` (the checker warns): a template slot that repeats the steps is removed.
- Fixed headings keep their text on every page (table below): an agent reads `#in-short` of each page for a few hundred tokens.
- An ID heading is an `h3` or `h4` "BIL-R03 Refund window" with `id="bil-r03"`. Only the `h1` of its decision page may repeat it.
- Every `h2` has an `id`: the slug of its text, lower case, ASCII, hyphens (`ce-qu-on-comprend-souvent-mal`).
- Test: read only the headings. They give the outline of the answer. No table of contents.

## Words and terms

- One term per thing, set-wide and in requests. Use the word of the interface when one exists.
- At its first use on a page, the code name follows, verbatim in `<code>`: "the exact-text check (`verifyHash`)".
- A term of `## Terms` links to its glossary entry at its first use on each page, with a 3 to 6 word gloss. The checker prints term candidates: add each real one to `## Terms`.
- The glossary holds aliases: Name in the code · Name in the UI · Also called.

## Rule cards in words

- Each line of a rule card and each table cell is a full fact: "Order total is above 100 EUR". Never "yes", "same", "see above". Keys read "Key: value"; French "Clé : valeur".
- Why names the reason (law, client, decision ID). Source is `owner#section` or a code address; the line goes when Lives in of Change this gives the same address.
- Under a fork that already says If / Then / Otherwise, the card keeps Why and Source; the branch carries the ID.

## Addresses and links

Where a human must tell an agent where to act, write the address as text in `<code>`:
- page and section `bil-refunds.view.html#bil-r03`; owner and section `docs/billing.md#refunds`; code `hicharlie:src/billing/refund.ts` `#canRefund` (path and symbol in two neighbouring `<code>`).
- Between pages: a relative `href`, with `#anchor` for a section. To an owner outside the set: its name in plain text with its path in `<code>` (`docs/x.md`); never a `cr://` link (checked). To code or the web: no link; name the source in text.
- A link says where it goes: the reader's question, and the minutes in a card. Never "here", "read more". One link per item ID on a page, outside Change this.

## Change this

The keyed card that ends a concept, mechanism, component or decision page. Copy it from the template: a `<details>` with the `h2` alone in its `summary`, closed on every page type; Sources of truth is the same kind of line under it. Keys in the table below, in this order: first what is true today (Lives in, Decision point, Also touches), then the example (Example change, Ask your agent). Each once, except Lives in.

| Key (`data-key`) | Holds |
|---|---|
| `lives-in` | `owner#section` and `path` `#symbol`, repo-relative |
| `depends-on` | IDs and pages, with a verb |
| `decides` | Decision point, the current state first: the one `path#symbol` that applies the rule, then what it checks there today, each check (error on a mechanism or component when the set cites code) |
| `touches` | Also touches, from the trace of the callers: each entry that reaches the Decision point (command, button, route, hook), each in `<code>` or `<kbd>` (files alone fail); the guards already in place on each other path to this rule (routes, pre-checks, nonces): the agent must keep them; each doc of the project that describes the behaviour today, as path#anchor (an error when the page has owners and names none); the state that survives a run; the function that computes each notice. `check-set.mjs --uses <symbol> --repo` completes the list, never replaces it; 5 files at most, or "none". Follow each sister entry to its end |
| `if-change` | What else moves, and the test command. A test that does not exist yet: `new test: <path>`, never a command that cannot run |
| `plain` | Example change: one example request in one sentence, no code. It is a wish, never the current state |
| `ask` | One request in `<code>`, in the grammar below; it names the Decision point symbol, and the owner's gesture when the rule guards a human decision |
| `used-by` | Generated by `--write-nav` |

Request grammar. Every noun is a term or an address; the rule name lets an agent search when the ID is missing from the code:

```text
In <owner>#<section> and <path>#<symbol>, change <ID> "<name>" from <A> to <B>. Keep <IDs>. Then update <page>#<id>. Check: <command>.
Dans <owner>#<section> et <path>#<symbol>, change <ID> « <nom> » de <A> à <B>. Garde <IDs>. Puis mets à jour <page>#<id>. Vérifie : <commande>.
```

The code address, the name, "Keep" and "Then update" are optional. Without an ID: "…, change <what>. … Check: <command>."

- A named problem: trace it from the human route or screen, in call order, through each layer (route or UI, handler, library), to each point where the flow stops, repeats or misses its fallback; list its refusals by layer. Each guard met before the fallback says "so <fallback> is never reached when <input>". The first such point is the Decision point. Change this names the list of protected routes and the rule. Example change gives the fix in one sentence, then 2 or 3 cases "input → expected state".
- A gesture only a human may make: Also touches names the registry of protected gestures, and every repo doc found by searching its key phrase.
- Each agent command that writes state, and each check that leads to a send or a human gesture, has its own Change this, with its sister entries (and the list of protected routes for a human gesture). `<!-- nav changes -->` lists them on home.
## When the owner and the code disagree

Write what the code does now, in a visible block: `<ul class="set-status"><li><b>Doc says</b> … <code>docs/x.md#y</code></li><li><b>Code does</b> … <code>repo:path#symbol</code></li></ul>`. List it in the report. Never edit the owner silently.

## Gestures, numbers, examples

- When the human must act, give the gesture: "On (screen), press "(label)" (key X)." A command goes in `<code>`, complete, once.
- A number has a unit and a scale: "3 400 tokens, about 2 % of the window". Never "fast", "many", "often" when a number exists.
- Each limit, default or rule gives its exact value: a bound its side and unit ("< 6 s", "≤ 120"), a default its value, a message word for word.
- Two operations follow or compete: say which comes first. A failure halfway: say what is shown, kept and cleaned. Put these in the steps or the rule card, not in a long list.
- Real names and values of the running case. One Allowed and one Rejected case, with the exact result. A wrong way starts with "Wrong:".
- Never mix what works today and what is planned in one paragraph or one visual.
- Refusals of a gesture: one table Message · Cause · Action, from the code, one row per guard; each guard cited in Change this has a row. Each refusal code of the main path (`Refusal:` in fact-audit.md, Coverage Kind refusal) shows on its gesture page, and its Cause quotes its message word for word (checked). What makes a gesture fail is open text; what is kept or excluded may be closed, under its question. Beyond 5 codes, group them by kind of cause. A notice that does not block says "does not block", names the function that computes it in `<code>`, and says whether it runs before or after the write.
- After an internal value, say "so …" in visible terms. A mode or filter says what it writes and what it does not write. An exclusion says where the item goes. A size limit says, for each part, what is kept, cut (to how much) or removed. A guard lists every entry that closes it. Never "when present", "if any", "may be": name the entry that creates the item, or say each case. A created object gives its real place, its content, what it does not hold, and what happens to the original. Each If / Then / Otherwise branch gives its result.
- Latent defects: for each side effect (send, launch, state write), name the flag that stops a resume from redoing it; a block that redoes it without testing that flag is a candidate. For each event, list its identity sources and their place against the gate; a fallback after the gate that needs it is dead code. Check each candidate in a copy, for each entry (hooks and non-human events too). Prove each defect by a run; when the subject cannot run, by a file:line chain marked "Traced". Each proved defect gets a section "X can fail when Y" on the page of its object, with its consequence. It ends with a Fix line: the function to change, the change in one sentence, the guard modes kept, 2 or 3 test cases; it replaces any "Why no …" paragraph. An external service is missing: replace it by a fake in the copy and run the path; "Traced" without a Fix is not enough. Each troubleshooting case ends with a Fix line too.
- A cell or a bullet with two outcomes or more says each as a sentence: "If X, Y." (the checker warns at 3 colons). List each branch (if, return, catch) of the functions the tour gesture calls: each becomes "If X, Y." with its exact name and a Coverage row of Kind branch, or a Not covered line with its reason (a function named in a step or Change this with no branch row is a warning).
- Multi-step work: one resume table, real saved states only, 4 rows at most, waits included: stopped right after · what comes back (what reruns, the object the next step waits for) · the ID each retry reuses. Each row checked in the code, else "Not verified". Coverage: one row of Kind state each; none saved: `States: none — why`.
- A decision function (code that sorts inputs): one Input → result table on the mechanism page, 4 rows at most, from the hard forms: double, split, empty right after a transition, concurrent during a wait, invalid, exact threshold. A function that reads a stream or a queue has a double or split row and an empty row. No row that only moves a threshold. Coverage: Kind input.
- A created object (copy, summary, export, preview): what it holds and what it excludes in one sentence, under an `h2` or `h3` that ends with "?" (checked); where the excluded items go, and what happens to the original. Coverage: Kind object. Each "excluded", "dropped" or "skipped" says where the item goes.
- A code name (function, field, flag): define it by its effect at its first use. Several modes: one contrast table, one row per decision, from the entry to a last row "Final gesture"; an absent step says none. The final gesture of each mode has its own question ("What does Approve write?"), closed: one operation or several, what it writes, what it checks after, what invalidates the review.
- Code in text: set.css keeps a short code whole and breaks one wider than the column; `--write-nav` writes only between its markers. Outside `<code>`, an item ID or a hyphenated term of `## Terms` sits in `<span class="set-nobr">` (an ID link takes the class), unless it opens its block. A troubleshooting Cause names its rule or decision ID, or says "no rule".
- All modes of the requested flow. A branch you did not run: describe it from the code and mark it "Not verified".

## Do not say it twice

- Do not write in a paragraph what a visual shows. The actor tag replaces the subject: `<span class="set-who">Agent</span> pushes`.
- A Rule note after a visual only gives a fact that the visual and In short lack (`said-twice`). Else no note: the visual is the conclusion.
- A wrong idea, a rule card and a check question that carry one fact: keep the rule card. One check question on a new case is enough.
- Do not write the empty case: no "none" row, no "nothing else" line. The outline holds it.
- One subject, one link per page. Next, a card and a sentence to the same page: keep one.
- A subtitle, a caption or a card line that says its title again goes. So does a line about the page itself ("this section explains…", "updated recently").
- A percentage gets its people or its things: "63 people out of 100", "3 files out of 40".
- In short, Check yourself and Remember hold a fact the steps lack; else remove them. A Remember line often says In short again.
- Tags, numbers and chips count as words. A fork branch is "If …", one chip, one sentence; a step heading is number, actor tag, verb of the track node; a table header is one or two words, with the unit; a link card title is the reader's question.

## What the checker does not see

It reads markup, not sense. Check these while you write; the question test finds the rest.
- **Split answer**: one question answered in two places. One answer, one anchor: it holds the whole short answer and links to the detail (the selftest warns past 2 pages). Split pages by actor or mode, never by code phase; never split a gesture from its refusals, end states or resume. Menu labels are the page titles.
- **Incomplete cases**: a list of refusals, ends or limits misses a case. Walk the code, one case per line, and list each in `## Edge cases`.
- **Missing exact name**: a paraphrase where the reader needs the command, field or file. Write the name.

## Language

One language per set, in `<html lang>`: every sentence, label and summary. Code names stay verbatim in `<code>`, never translated. In short uses no term the reader has not met: link it to its entry, or add its plain words in parentheses (`inshort-term`). Say what the system does, not how the code is built: "The Hub keeps the accepted text", not "The `acceptedStore` module persists a blob". No history of the writing, no praise. `check-set.mjs --rules` lists the labels that `--write-nav` writes, in English and French.

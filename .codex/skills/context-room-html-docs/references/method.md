# Method: explain a hard notion

## Why these rules

Grades: strong = meta-analysis or replicated; moderate = several experiments or reviews; weak = one small study; heuristic = practice, no controlled test. No study tests a page set that teaches a whole software project. Each rule transfers from short lessons, interface studies or practice.

- Guided learning beats unassisted discovery (strong, 164 studies). So a Start path comes first; free links stay as the second door.
- Retrieval builds memory; rereading is rated low utility (strong, short passages). So every page and every path ends in questions.
- Worked examples help novices (moderate; school-maths evidence, transfer untested). So one real case comes before the rule.
- Naming the parts first helps (moderate, mostly from one lab: the medians give direction, not size).
- A refutation text removes a wrong belief better than a plain statement (moderate, small effect).
- Only a few new things fit in mind at once (heuristic). So 4 new terms per page and one zoom level per picture.
- Decoration lowers recall (moderate). So every element carries a fact.

## The rules, in order of effect

| # | Rule | Grade | Reason |
|---|---|---|---|
| 1 | Guided path first: Start path, then areas. | strong | Discovery alone loses most readers. |
| 2 | Make the reader predict; answer in `<details>`. | strong (effect), untested at project scale | Retrieval builds memory. Reading again does not. |
| 3 | Answer first: title, question, In short. | heuristic | A true coarse model in 10 seconds; an expert stops here. |
| 4 | Whole first: name the parts before you show them move. | moderate | Nobody follows a flow of unknown names. |
| 5 | Concrete before abstract: one named case, then the rule. | moderate | A beginner generalises from a case. |
| 6 | Exact layer visible: In short is plain; conditions sit in "Only when / Not when" or a rule table. | moderate | Experts skip plain versions; limits are the most skipped part. |
| 7 | Name a real wrong idea, then correct it with a reason. | moderate | A correct statement alone keeps the wrong belief. |
| 8 | Contrast confusable pairs in a Compare section. | moderate, depends on material | A boundary is learned from both sides. |
| 9 | Words next to the thing: labels inside, verbs on arrows. | moderate | The eye must not travel to a far legend. |
| 10 | One new idea per section, 4 new terms per page. | heuristic | Working memory is small. |
| 11 | Remove the rest. | moderate | Decoration costs attention and recall. |

## The ladder

Climb it for each concept or mechanism page. Each step makes one part of the page.

| Step | Do | On the page |
|---|---|---|
| 1. Question | Write the mistake the human makes without this notion. Turn it into their question. | Under the `h1` |
| 2. Answer | 2 or 3 sentences. End with the invariant: one sentence that is always true, 25 words at most. | In short |
| 3. Parts | 3 to 5 parts, one line each. | A short list, or the opening of the case |
| 4. Case | One real case with names, IDs, values, in 4 to 6 beats. | Steps or a trace |
| 5. Picture | The one visual that answers the question, if 3 relations or more. | One block between two sentences |
| 6. Rule | The rule in words, with its exact conditions, ID, Why and Source. | ID heading and rule row |
| 7. Limits | What the notion is not; a real wrong idea; rare cases in `<details>`. | "What is easy to get wrong" |
| 8. Contrast | The nearest notion, in 2 or 3 lines or a Compare section. | Step 7, or its own section |
| 9. Check | 2 or 3 predictions about new cases. | Check yourself |
| 10. Remember | 3 lines at most, never a copy of In short. | Remember, then Change this |

If you cannot write step 2, you do not understand the notion yet. Read more code, tests or owners first.

## Pattern per kind of notion

| Kind | Page | Opens with | Exact layer, visible | Check that fits |
|---|---|---|---|---|
| Concept | concept | X and what readers confuse it with, side by side, each with its state; then the case | Definition in 1 sentence; Not the same as; invariant ≤ 25 words | Is this new case an X? |
| Rule set | concept | An Allowed and a Rejected case with real values and the exact outcome (fork ✓ / ✕) | One ID heading per rule (`BIL-R03 Refund window`), then one row: If · Then · Otherwise · Why · Source | Predict the result of a case at the threshold |
| Process, flow | mechanism | Parts named; track and steps with one followed value; one failure fork | Step numbers shared by track, steps and rules ("guarded by BIL-R03"); rare branches in `<details>` | Step 4 hidden: what happens? |
| State machine | mechanism | Track of the normal life; 7 named states at most, as neutral labels | States as `h4` `BIL-S02 Paid` with a one-line meaning; transition table From · Event (who) · Only if · To · Source; terminal and "left waiting" states | State S, event E: next state, and who acts? |
| Component | component, hub | Structure view: boxes, containment, owns the truth for; no arrows | Starts when · Calls · Called by (verbs and links); invariants as Rule notes | What else changes if X changes? |
| Data, entity | component | Relations as sentences ("An order has 1 or more lines"); lifecycle: created, changed, deleted, left waiting, and by whom | Field table, 5 rows at most: Field · Means · Written by · Read by · Source | Who may change field F? |
| Decision | decision | Fork of the options: ✓ In effect, ✕ Not chosen | Context, consequences (bad ones too), revisit when, Replaced by | Which option if constraint C changes? |
| Failure | troubleshooting; fork in mechanism | The symptom with its exact message and screen | Cause (step or rule ID) · Check · Fix · Owner | Message M appears: what do you check first? |
| Confusable pair | Compare section | Two facts side by side | The 2 or 3 features that tell them apart | Which one is this case? |

Order on every notion page: In short → case → picture (3 relations or more) → rule → limits → Check yourself → Remember → Change this.

Outside the rule's own section (check answers, tour steps, review, hub lines, Common changes), a value appears only with its ID and link, in one sentence: "BIL-R03: refund within 14 days".

## Allowed and Rejected

A rule set opens with two real cases. One passes, one is refused, each with the exact result ("✓ Refund of 42 EUR", "✕ Refused: day 15"). Put the Rejected case at the threshold. The reader sees the boundary before the rule.

## Threshold notions

3 to 5 ideas change how a reader sees the rest of the project. Readers stall on them. Find them in the outline and in stage-0 stalls. Each gets its own page on the Start path.

## Before and after

Abstract first (do not write this):

> The acceptance subsystem implements hash-based validation of document versions to guarantee integrity between the review layer and the context layer.

The same notion with the ladder:

> **If an agent edits a file after I reviewed it, do agents read the edited text?**
> In short: No. You accept one exact text, and the tool keeps its fingerprint. If one character changes, the file waits for you again.
> Example: you accept `pricing.md` at 14:02 (fingerprint `9a4f`). At 14:10 an agent adds one line (`c81d`). A read of `pricing.md` still returns the 14:02 text.

The second names no subsystem. The reader can already predict the next case.

## A mechanism: follow one thing

Follow one thing across the system: a request, a file, a euro. Write its trace before any diagram: step, who acts, what changes, example value.

- The normal path first, complete. Then one failure branch. Other branches in `<details>`.
- Name each state as the interface or the code names it. Plain name first, code name second: "the exact-text check (`verifyHash`)".
- One level of zoom.

## Depth in layers

| Layer | Content | Time |
|---|---|---|
| Glance | Title, question, In short | 10 seconds |
| Model | Case, picture, rule with its exact conditions | 3 minutes |
| Depth | Rare cases and proofs in `<details>` | On demand |
| Owner | The owner: Markdown, schema or code | A link |

A deeper layer refines the one above; it never contradicts it. When the Model layer leaves something out on purpose, say so: "Simplified: this ignores retries. Full rule: (link)".

## The wrong idea

Only for an error seen (in a reader test, a question, a bug) or for a confusable pair named in the outline. A straw man costs words.

> **You may think** a review covers the file for good. **In fact** it covers one exact text, **because** the tool compares fingerprints, not file names.

## Check yourself

A check asks for a prediction in a new case. It never asks to recite.

| Kind | Form |
|---|---|
| Prediction | "State S, then event E. What does the reader of the file get?" |
| Limit | "Which of these two cases breaks the rule, and why?" |
| Reason | "Why not the simpler option B?" |
| Impact | "You change BIL-R03. Which other pages and parts move?" |
| Steer | "You want agents to stop doing X. What do you ask, and in which owner#section?" |

Each answer gives the result, the reason in 1 to 3 sentences, and a link to its section. Put at least one Steer or Impact check on a mechanism, component or decision page.

**Predict first** (optional, reader tests only): from page 2 of an area path, a `<details>` "Predict first" before the trace asks the reader to guess the outcome.

## Analogy

One per page at most. Write what maps and what does not map: "Like a draft folder: maps to 'nobody else sees it'; does not map to 'it saves itself'". Never the only explanation.

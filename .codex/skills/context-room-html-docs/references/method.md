# Method: explain a hard notion

## Why these rules

A human holds about four new things in mind at once. A beginner learns a rule from a worked case, not from its statement. A reader keeps what they had to predict, and drops a wrong idea only when it is named and corrected. A picture helps only when its words sit inside it. The rules below follow from these four facts.

## The rules, in order of effect

| # | Rule | Reason |
|---|---|---|
| 1 | Answer first: title, question, "In short". | The reader gets a true coarse model in 10 seconds and files the rest under it. An expert stops here. |
| 2 | Big picture before parts. | A map given first makes each later detail easy to place. |
| 3 | Concrete before abstract: one named case with real values, then the rule. | A beginner generalises from a case. A rule without a case does not stay. |
| 4 | One new idea per section, 4 new terms per page, one zoom level per picture. | Working memory is small. |
| 5 | Name the parts before you show them move. | Nobody follows a flow of unknown names. |
| 6 | Words next to the thing: labels inside the diagram, verbs on arrows, a sentence before and after. | The eye must not travel between a picture and a distant legend. |
| 7 | Name the wrong idea, then correct it and give the reason. | A correct statement alone does not remove a wrong belief. |
| 8 | Contrast with the nearest notion. Show one wrong way and why it fails. | A boundary is learned from both sides. |
| 9 | Make the reader predict; put the answer in `<details>`. | Retrieval builds memory. Reading again does not. |
| 10 | Layer the depth. Each layer is true alone. | The beginner is not drowned. The expert is not slowed. |
| 11 | Remove the rest. | Each decorative element costs attention and lowers recall. |

## The ladder

Climb it in order for each concept or mechanism page. Each step produces one part of the page.

| Step | Do | On the page |
|---|---|---|
| 1. Question | Write the mistake the human makes without this notion. Turn it into a question in their words. | The paragraph under the `h1`. |
| 2. Answer | Write the answer in 2 or 3 sentences. End with the invariant: the one sentence that is always true, 25 words at most. | "In short". |
| 3. Parts | Reduce the notion to 3 to 5 parts. Name each in one line. | A short list, or the opening of the example. |
| 4. Example | Take one real case with names, IDs and values. Follow it in 4 to 6 beats: who acts, what changes, which value. | A trace table or numbered steps. |
| 5. Picture | Choose the one visual that answers the question, if 3 relations or more need space. | One pattern between its two sentences. |
| 6. Rule | State the general rule in words. Link the exact values to their owner. | One short paragraph after the example. |
| 7. Limits | Say what the notion is not. Correct the 1 to 3 likely wrong ideas. Put 3 to 5 edge cases in `<details>`. | "What is easy to get wrong". |
| 8. Contrast | Compare with the nearest notion in 2 or 3 lines or a small comparison. | Inside step 7, or its own section. |
| 9. Check | Write 2 or 3 predictions about new cases. | "Check yourself". |
| 10. Remember | 3 lines at most. Then next, deeper, sources. | "Remember" and the footer. |

If you cannot write step 2, you do not understand the notion yet. Read more code, tests or owners before you write anything else.

Steps 3 to 6 take most of the page. Steps 7 to 10 are short.

## Before and after

Abstract first (do not write this):

> The acceptance subsystem implements hash-based validation of document versions to guarantee integrity between the review layer and the context layer.

The same notion with the ladder (illustration, a review tool):

> **If an agent edits a file after I reviewed it, do agents read the edited text?**
> In short: No. You accept one exact text, and the tool keeps its fingerprint. If one character changes, the file waits for you again. Agents only ever read a text that you accepted.
> Example: you accept `pricing.md` at 14:02 (fingerprint `9a4f`). At 14:10 an agent adds one line (`c81d`). A read of `pricing.md` still returns the 14:02 text. The home page shows "1 file to review".

The second version names no subsystem. The reader can already predict the next case.

## The anchor case

- Choose one real case of the project: a real file, a real customer action, a real request. Give it a name, an ID and values (`booking B-1042, room 12, 2 nights`). Never `foo`, `User A` or `item 1`.
- Use the same case on every page of the set. The reader then learns each page as a new view of a story they know.
- Prefix its values with "Example:" when a reader or an agent could take them for the specification.
- Show one normal case and one case at the limit that breaks the rule.

## A mechanism: follow one thing

Follow one thing across the system: a request, a file, a token, a euro. Write its trace before any diagram.

| Step | Who acts | What changes | Example value |
|---|---|---|---|
| 1 | The agent | Writes a new text of `pricing.md` | fingerprint `c81d` |
| 2 | The watcher | Sees that the text differs from the accepted one | state: to review |

Rules:
- The normal path first, complete. Then one failure branch. Other branches go in `<details>`.
- Name each state exactly as the interface or the code names it. Plain name first, identifier second: "the exact-text check (`verifyHash`)".
- One level of zoom. A table column never sits next to a user persona.

## Depth in layers

| Layer | Content | Time |
|---|---|---|
| L0 | Title, question, "In short" | 10 seconds |
| L1 | Example, picture, rule | 3 minutes |
| L2 | Limits and edge cases in `<details>` | On demand |
| L3 | The owner: Markdown, schema or code | A link |

A deeper layer refines the layer above. It never contradicts it. When L1 leaves something out on purpose, say so: "Simplified: this ignores retries. Full rule: (link)".

## The wrong idea

Ask: what would a clever reader wrongly conclude from the example? Write the answer in this form:

> **You may think** a review covers the file for good. **In fact** it covers one exact text, **because** the tool compares fingerprints, not file names.

One to three per page. A page with none has not looked for them.

## Check yourself

A good check asks for a prediction in a new case. It never asks to recite.

| Kind | Form |
|---|---|
| Prediction | "State S, then event E. What does the reader of the file get?" |
| Limit | "Which of these two cases breaks the rule, and why?" |
| Reason | "Why not the simpler option B?" |
| Naming | "You want agents to stop doing X. Which document do you ask to change?" |

Each answer gives the result and the reason in 1 to 3 sentences, inside `<details>`. Put at least one naming check on a mechanism or decision page: it trains the human to direct the agent.

## Analogy

At most one per page. Say where it stops being true. Never let it be the only explanation.

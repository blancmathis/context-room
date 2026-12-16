# Quality: gates, tests, blind reader

## Gates

All six must pass before `changes submit`.

| Gate | Pass when |
|---|---|
| G1. Checker | `check-set.mjs` reports 0 errors, and you have read each warning. |
| G2. Complete when static | With every `<details>` closed, scripts off and no hover, each page still answers its question. |
| G3. One truth | No exact list, limit or contract is copied from an owner. Illustrative values carry "Example:". |
| G4. Facts | Each fact comes from an owner, the code or a test that you read. The rest carries "Not verified". |
| G5. Blind reader | The blind reader test below passes. |
| G6. Render | `render-set.mjs` made the images at 1280 px, 480 px, in grey levels and in the dark theme, and you looked at each image. Exit 2 means "not rendered": say so at delivery, never "passed". |

## Page tests

Answer yes or no. Repair each no.

1. **10 seconds.** Do the title, the question and "In short" alone give a true and useful model?
2. **One question.** Does everything on the page serve the question under the title?
3. **Example first.** Does a real case with names and values come before the rule?
4. **Visuals.** Does each visual have its question before and one Rule note after? Is it inside its limit (flow: 5 nodes; track and steps: 6; fork: 3 branches; guide diagram: 12 nodes)? Does each arrow have a verb? Is there one level of zoom?
5. **Terms.** Is each new term defined at first use and linked, interface words, commands and code names included? Is there no synonym?
6. **Wrong idea.** Does the page name at least one likely wrong idea and correct it with a reason?
7. **Prediction.** Do the checks ask to predict a new case, not to recite?
8. **Headings.** Do the headings alone give the outline of the answer?
9. **Way on.** Do the stepper or the breadcrumb, the link cards and the pager lead somewhere true? Does each card title ask a question of the reader?
10. **Sources and gestures.** Can the human name, from the page, the document and the section to change? Does each thing the page tells them to do have its screen label or its complete command?
11. **Budgets.** Is the main content inside the word budget of its page type ([writing.md](writing.md))? Are visuals, new terms and time inside the limits? Did no fact disappear for the count?
12. **Events.** On a concept or mechanism page: does the page say what happens for each thing that can be done to its object (create, change, delete, leave waiting)?
13. **Arrows.** Read each arrow aloud, "source, verb, target". Is each sentence true? Do the numbers in the diagram match the steps next to it?
14. **Channels.** Does each hue say who acts (`you`, `agent`, `system`) and nothing else? Does each mark sit on the fact that has this state? Is no value in effect marked ✕?
15. **One value.** Does the page follow one quantity? Do the bands and `.set-val` show it only where it appears and where it changes?
16. **Text only.** Remove the tags and read. Are the actors, the numbers, the marks, the values and "Rule" still there, in reading order?
17. **No empty block.** Is each block there because it says something true? A status row that says "nothing" is removed.

## What the checker sees, and what it does not

`check-set.mjs` reads the markup. For the visual language it gives:

| Level | Case |
|---|---|
| Error | A `data-role` that is not `you`, `agent` or `system`; a `data-state` that is not `ok`, `waiting` or `stopped` |
| Error | In a `.set-flow`: two nodes with no `.set-verb` between them, or an empty one |
| Error | A required block that is missing; an `h2` without `id`; a link to a page that is absent from the set; no `set.css` |
| Warning | Main content above the word budget of the page type; a case or an entry above its budget |
| Warning | An empty status row; the same `.set-val` on more than 2 steps in a row |
| Warning | Previous and Up to the same page; a time, a type or a place that does not match the table |

It does not see: a state on the wrong fact, a hue used as decoration, a sentence that repeats a visual, a Rule that is false, contrast, order on the screen. The page tests, the render and the blind reader cover these.

## Set tests

1. A new reader who reads only the spine can follow a conversation about the project.
2. The map of the home page names every part, and the list under it links each part to the page that explains it.
3. The same case runs through the tour and the notion pages.
4. The same thing has the same word, the same role, the same state word and the same place everywhere. The stepper has the same short names on every page.
5. No page is an orphan. No page is more than 2 clicks from home.
6. Each reader question of the workflow has a page that answers it, linked from the home page.
7. Every term that a page uses without a definition in place has a glossary entry, and a page uses every entry.

## The blind reader test

It is the strongest test. It measures what the pages teach, not what you know.

1. Produce the text of the set as an agent receives it: `node <this skill folder>/scripts/check-set.mjs <set folder> --text <output folder>`. Each link shows its target, as `link text [-> target]`, so the reader can follow the links as a human does.
2. Give a fresh agent that text and nothing else: no code, no other document, no part of your conversation. If you cannot start a fresh agent, ask the human to try questions 1 to 3.
3. Ask the reader questions of the workflow, and these five:

| Kind | Question |
|---|---|
| Model | "Explain in 3 sentences how this works, and give the rule that is always true." |
| Prediction | "Here is a new case: (state and event not shown on the pages). What happens next, step by step?" |
| Limit | "What does this part not do, and which document owns that?" |
| Naming | "You want to change (a behaviour). Which document and which section do you ask an agent to change?" |
| Way | "From the home page, which links lead to the term T and to the failure F?" |

4. Use this instruction:

```text
You are a new reader. You have only the pages in this folder.
Answer each question from these pages alone. For each answer, give the page and the heading that you used.
When the pages do not say, answer "Not in the pages". Never guess and never use outside knowledge.
At the end, give four lists: each term that you met before its definition; each place where you had to read twice;
the 3 things that helped you most; what you would still need to direct an agent on this subject (a command, a screen, a case).
```

5. Compare each answer with your fact list. A wrong answer, a "Not in the pages" for a covered question, or an answer that needed more than 2 pages is a defect of the pages. Name its cause: a missing fact, a wrong order, a term with no definition, an unclear picture, a missing link. The last two lists guide the repair: keep what helped, and add or link what the reader needs to direct an agent.
6. Repair the pages. Test again with a new fresh reader: the first one has learned.

Pass: every prediction is right, no answer is guessed, and each answer comes from 2 pages at most.

## Anti-patterns

| Name | Looks like | Repair |
|---|---|---|
| Mirror of the code | One page per folder or module | One page per reader question |
| Inventory | A list of parts with no story | A tour of one real case; the list stays with its owner |
| Abstract first | Definitions, then maybe an example | Example first, then the rule |
| Wall of boxes | A diagram of 20 nodes or more | A parent map and child views |
| Second copy | The complete table of an owner, pasted | The 3 rows the explanation needs, and a link |
| Empty overview | A summary that restates the title | "In short" that a reader can act on |
| Decorated dashboard | Metrics and gauges for qualities | Remove them |
| Hidden core | The answer inside `<details>` or the second tab | The answer visible; only depth is folded |
| Synonyms | Two words for one notion | One word, in the glossary |
| Mixed times | What works and what is planned, together | Two blocks; "Planned" marked |
| Orphan | A page with no parent and no way on | Breadcrumb and pager |
| Link fog | Ten links in a paragraph | Glossary terms inline; the rest in "Go deeper" |
| Colour as decoration | A hue on a page type, a heading or an emphasis | A hue only for who acts; a mark and a fill only for a state |
| State on the wrong fact | "✕ Visitors see 4 EUR" | "✕ Change sent back", then "Visitors see 4 EUR" with no mark |
| Echo | The same value on each step; a paragraph that repeats the visual | The value where it changes; one Rule note |
| Drawn link | An SVG line or a border between two blocks | Position: a track for time, side by side for the same moment, a fork for options |
| Empty block | "Planned: nothing", a "Go deeper" with no page | Remove the block |

## Maintenance

- A fact changes: change its owner first, then the pages that explain it. `depends_on` tells you which pages.
- Keep file names, IDs, heading texts and anchors. A changed address breaks links and the words the human uses.
- Make small changes. The human reviews each one. No cosmetic rewrite.
- The map changes: update the home page in the same proposal.
- Update "Checked on" only when you checked the facts of the page again.
- Run the checker after each change.

## The question loop

A question that the human asks in a conversation about the project shows where the set failed. Answer it. Then find the page that should have answered it, name the cause (missing fact, wrong order, term with no definition, page not found), and repair that page in a proposal. With time, the set takes the shape of the human's real questions.

## What to say at delivery

In your reply to the human: the outline, the reading path, the facts marked "Not verified", the result of the blind reader test, the result of the render (the folder of the images, or "not rendered" with the reason), and where to review. Never say that the pages are accepted.

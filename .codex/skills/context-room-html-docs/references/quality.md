# Quality: gates, tests, readers, upkeep

## Gates

G1 to G7 and G9 pass before `changes submit`. G8 runs once per new set and once per new area ([trials.md](trials.md)). The report lists every gate not run.

| Gate | Pass when |
|---|---|
| G1. Checker | `check-set.mjs --write-nav` then `check-set.mjs` report 0 errors, and you read each warning. |
| G2. Complete when static | With every `<details>` closed, scripts off and no hover, each page answers its question. |
| G3. One truth | Every exact row sits in a page that declares `canonical_for`, or has a Source cell. Every other mention of a value names its ID. Illustrative values carry "Example:". |
| G4. Facts | Each fact comes from an owner, the code or a test that you read. The rest carries "Not verified". |
| G5. Agent reader | The agent reader test below passes. |
| G6. Render | `render-set.mjs` made the images and you looked at them. In short shows on the first 480-px screen. Exit 2 means "not rendered": say so, never "passed". |
| G7. Navigation | The checker is clean on paths, hubs, Find, IDs, addresses and the frame. Each page is 2 clicks from home at most. |
| G8. Human round | The human trial of [trials.md](trials.md). |
| G9. Fact audit | Every exact row (rules, transitions, fields, thresholds, case values) is checked against its Source, by another agent when subagents exist, else by the solo checklist. |

**G9 in detail.** With subagents, a separate agent with code access audits. It reports per area: rows checked, wrong, not verifiable. Without subagents, run the solo checklist after writing:
1. Re-read the source file:line of each rule card.
2. For each closed word (only, never, all…), enumerate the cases from the code, or write "Simplified:".
3. Trace the page's case through the code, from the entry point to the error or the success.

Fix wrong rows. Give unverifiable rows "Not verified". The delivery lists the 10 riskiest rows (money, rights, deletion, rows with no test) for the human to spot-check. G4 stays the writer's own check.

## Page tests

Answer yes or no. Repair each no.

1. **10 seconds.** Do the title, the question and In short alone give a true, useful model?
2. **One question.** Does everything on the page serve the question?
3. **Case first.** Does a real case with names and values come before the rule? Is it the project case or a zoom on one of its steps?
4. **Visuals.** Does each visual have a question before and one Rule after? One zoom level? A verb on each arrow?
5. **Terms.** Is each new term defined at first use and linked? No synonym?
6. **Wrong idea.** If the page has a myth block, is it an error seen or a pair named in the outline?
7. **Prediction.** Do the checks ask to predict a new case? Does each answer link to its section?
8. **Exact layer.** Are "Only when", "Not when" and thresholds visible with `<details>` closed?
9. **Headings.** Do the headings alone give the outline? Does no heading hold a value?
10. **Change this.** Can the human name, from the page, the owner#section to change, and copy one request in the grammar?
11. **Rules.** Is each rule a card with a Why and a Source? Is each line and each cell a full fact?
12. **Events.** For a concept, mechanism or component: what happens when the object is created, changed, deleted and left waiting?
13. **Arrows.** Read each arrow aloud: "source, verb, target". Is each sentence true?
14. **Channels.** Does each hue say a kind of actor, and nothing else? Is each mark on the fact that has the state, true at that point of the story? Are domain states neutral labels? Is red only "stopped"?
15. **One value.** Does the page follow one quantity, shown only where it appears and changes?
16. **Text only.** Remove the tags and read. Are actors, numbers, marks, values, table keys and "Rule" still there, in order?
17. **No empty block.** Is each block there because it says something true?
18. **Visual to rule.** Does a fork branch or step that a rule details end with its ID? Are the end states of a process one fork? Outside its page, is a step cited by its name?

## What the checker does not see

`check-set.mjs` reads markup, `outline.md` and addresses; its messages say what to fix. It does not see: a state on the wrong fact or at the wrong moment, a hue used as decoration, a sentence that repeats a visual, a false Rule, a copied value without its ID, a step cited by its number on another page, end states not shown as a fork, the shape of the Watch note, the groups of the home map, a missing "Doc says / Code does" block, contrast, order on the screen, the BOOX render. The page tests, the render, G9 and the readers cover these.

## Set tests

1. A new reader who reads only the Start path can follow a conversation about the project, and ends at the Project review.
2. The home map names every area; the area cards link each one to its hub.
3. Each area has a hub, a path of 7 pages at most and a Check this area section.
4. Each core flow has one mechanism page, linked from the home map and the tour.
5. Each threshold notion is on the Start path.
6. The project case runs through the tour; each area case zooms on one of its steps.
7. The same thing has the same word, role, state word and place everywhere.
8. Find lists every page, ID, term and symptom. Every page is 2 clicks from home, through a hub or Find.
9. Every term a page uses without a definition in place has a glossary entry, and a page uses every entry.

A small set (no areas) skips tests 2 to 4 and Find.

## The agent reader test (G5)

It measures what the pages teach, not what you know.

1. Run `check-set.mjs <set> --text <out>`. Each link shows its target as `text [-> target]`.
2. A separate agent writes the questions from the owners and the code, never from the pages. Never one model as writer, question author and judge.
3. A fresh agent gets only the text. It answers closed-book first (no pages), then open-book.
4. Questions: the reader questions of the workflow, at least 2 counterfactual items (a case the pages do not show), and these kinds:

| Kind | Question |
|---|---|
| Model | "Explain in 3 sentences how this works, and give the rule that is always true." |
| Prediction | "State S, event E (not shown on the pages). What happens next?" |
| Limit | "What does this part not do, and which document owns that?" |
| Impact | "You change BIL-R03. Which pages and parts move?" |
| Request | "Write the request for your agent to change X." |
| Orientation | "From this page: which area, which next page, which way home?" |
| Row | One per area: "Restate the Otherwise of BIL-R03" from the `--text` output. |

5. Instruction:

```text
You are a new reader. You have only the pages in this folder.
Answer each question from these pages alone. For each answer, give page#section.
When the pages do not say, answer "Not in the pages". Never guess and never use outside knowledge.
At the end, list: each term met before its definition; each place you read twice;
the 3 things that helped most; what you still need to direct an agent here.
```

6. Pass: every prediction right open-book; counterfactual items right only open-book; each answer from 2 pages at most, with page#section.
7. Each miss gets one named cause: missing fact, wrong order, undefined term, unclear picture, missing link, weak label, no address. Fix the page or the skill rule. Retest with a new reader: the first one has learned.

An LLM reader is a filter, never the proof. Never a clarity score: judge by answers.

## Anti-patterns

| Name | Looks like | Repair |
|---|---|---|
| Mirror of the code | One page per folder or module | One page per reader question |
| Inventory | A list of parts with no story | A tour of one real case |
| Abstract first | Definitions, then maybe an example | Case first, then the rule |
| Wall of boxes | A diagram of 20 nodes | A parent map and child views |
| Copied truth | An owner's value pasted on several pages | The owner row once; elsewhere the ID and a link |
| Unaddressable rule | A rule only in a table row or a paragraph | A rule card with its ID heading |
| Value without ID | "Refunds within 14 days" on a tour step | "BIL-R03: refund within 14 days" + link |
| Impact in prose | "This may affect billing" | Depends on, Used by, If you change it |
| Hidden core | The exact condition inside `<details>` | Conditions visible; only depth folded |
| Hub of hubs | A hub that lists hubs | One hub level; home lists the hubs |
| Map as menu | A map whose only job is links | Structure view with facts; cards for links |
| Recap as review | A check that restates In short | Predictions on new cases |
| Clarity vote | "Was it clear?" as the test | Delayed task answers |
| Hand-written navigation | Breadcrumbs, pagers, legends or Used by typed by hand | `--write-nav` |
| Synonyms | Two words for one notion | One word; aliases in the glossary |
| Mixed times | What works and what is planned, together | Two blocks; "Planned" marked |
| Colour as decoration | A hue on an area, a type or an emphasis | Hue only for the kind of actor |
| State on the wrong fact | "✕ Visitors see 4 EUR" | "✕ Change sent back", then "Visitors see 4 EUR" |
| Echo | The same value on each step | The value where it changes |
| Drawn link | An SVG line between two blocks | Position: track, side by side, fork |
| Empty block | "Planned: nothing" | Remove the block |

## Upkeep

- A fact changes: change its owner first. In the same proposal, fix or re-check every page that the app marks needs-review (`depends_on`) and every page that `check-set.mjs --cites <ID>` lists. Outdated references left for later linger.
- One rule change that touches more than 8 pages means the set copies too much: turn copies into ID mentions.
- Drift signals, precise to broad: an owner changed (`depends_on`, the app queue); a cited code path is gone (`--repo`: error); an ID or symbol has no occurrence (`--repo`: warning, exact match misses renames); a cited file or owner changed since the recorded sha (`--stale`: a list to review, not a verdict).
- Update "Checked <date> at <sha>" only when you checked the facts again. `--repo` reports missing IDs per owner and missing symbols per page.
- Keep file names, IDs, heading texts and anchors. `--against <ref>` shows breaks. A retired ID goes to the registry with its date and "Replaced by"; never reuse it.
- Each hub keeps Recent changes (5 lines). One area (8 to 10 pages at most) per proposal. No cosmetic rewrite.

## The question loop

A question the human asks about the project shows where the set failed. Answer it. Then find the page that should have answered it, name the cause, and repair that page in a proposal.

## What to say at delivery

Your choices (areas, cases, threshold notions, questions marked Not covered), the "Doc says / Code does" cases, the gates not run, the outline (or its changes), the reading paths, the facts marked "Not verified", the agent reader numbers (open-book and closed-book, per kind), the G9 counts per area and the 10 riskiest rows, the render result (image folder, or "not rendered" with the reason), the files whose only change is generated, the changed exact rows (old → new), and where to review. Never say that the pages are accepted.

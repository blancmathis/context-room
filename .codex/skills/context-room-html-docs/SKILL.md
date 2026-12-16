---
name: context-room-html-docs
description: Design and write multi-page HTML documentation in Context Room that a human understands fast, even for complex systems and notions. Covers the page set (home map, tour, concept, mechanism, decision, troubleshooting, glossary), navigation between pages, the method to explain a hard notion, visuals, self-checks, and a set checker. Use when asked to explain a project, a site, a feature or a notion to a human in Context Room, to create or improve `.view.html` pages or a documentation set, or when a human says the documentation is hard to follow.
---

# Context Room HTML documentation

The human directs the agents, and can direct only what they understand. An agent can read anything. The human's attention and working memory are the scarce resource. So write these pages for the human. Pages that are clear for the human stay exact and cheap for agents, because both use the same words and the same addresses.

**The rule above all.** Teach the model, not the inventory. Each page answers one question that a human really asks. It shows one real example before the rule. It uses a picture only where relations need space. It links to the exact truth and does not copy it. A page is done when a reader who knew nothing can **predict** what the system does in a new case and can **name** the thing they want to change.

This skill adds to `context-room-documentation`, which owns document IDs, dependencies, proposals and review. Follow both.

## Choose the size first

Markdown stays the default for exact facts, lists, contracts and procedures. Make HTML pages when a human must build a mental model: parts, flows, states, reasons.

| Need | Make |
|---|---|
| One notion or one mechanism | One page next to its owner. Same frame, no set. |
| A feature or a small project | 3 to 5 pages: home, tour, 1 to 3 notions. The glossary is a section of the home page. |
| A product or a large system | A full set: home, tour, glossary, the 3 or 4 notions that everything else needs, then depth. 25 pages at most; beyond that, make a second set. |

Never create an empty page or an empty area.

## Workflow

1. **Reader and questions.** Write who reads, what they know, and what they must predict or decide after reading. List 5 to 10 questions in the reader's words. Deduce them from the request and the project. Ask the human only what you cannot deduce: 3 questions at most, once.
2. **Truth.** Read the accepted owners with `context-room docs search` and `docs read`, then the code and the tests where the documents are silent. Keep a fact list with its sources. For each object, note what happens when it is created, changed, deleted and left waiting: the reader will ask. Mark an unknown "Not verified". Never guess.
3. **Outline.** One line per page: question, type, parent, prerequisites, main visual, sources. Show the outline in your reply. Continue unless the scope is unclear. Format: [set-architecture.md](references/set-architecture.md).
4. **Proposal.** Start `context-room changes begin --scope local|shared` and edit only its `editRoot`. If an exact fact has no owner, write its Markdown owner first.
5. **Write.** Copy `templates/set.css` and one template per page. Write the spine first (home, tour, glossary), then the pages in reading order. For each notion, climb the ladder in [method.md](references/method.md). Read in full each template that you use, and delete a block that has nothing true to say. Get the exact markup of a visual from `context-room docs visual-guide --pattern <id>`: it is the string `data.example.html` of the JSON ([visuals.md](references/visuals.md)). Never write a pattern from memory.
6. **Wire and check.** Run `node <this skill folder>/scripts/check-set.mjs <set folder>`. Fix every error. Read every warning. Take the reading times and "page k of N" from its table (columns `min` and `path`). If you can open the pages in a browser, look at each diagram once.
7. **Blind test.** A fresh reader with only the pages answers the reader questions. Fix the pages, not the reader. Procedure: [quality.md](references/quality.md).
8. **Submit.** Run `context-room changes submit`. Point the human to the review. Never accept, reject, verify or trust for them.

Later: when the human asks a question that the set should have answered, answer it, then repair the page that failed. When a fact changes, change its owner first, then the page that explains it.

## Rules that hold on every page

1. **One question.** It is written under the title. Two questions make two pages.
2. **Answer first.** "In short" gives the true coarse model in 2 or 3 sentences. An expert can stop there.
3. **Example before rule.** One real case of the project, with real names and values. The same running case serves the whole set.
4. **One picture, one question.** No visual under 3 relations. One sentence before says what to look at. One sentence after says what to conclude. 9 nodes, 12 at most. One level of zoom.
5. **One word per notion.** Define it at first use and link it to the glossary. No synonym anywhere in the set. Interface words, commands and code names count as terms.
6. **Say what is easy to get wrong.** "You may think A. In fact B, because C."
7. **Make the reader predict.** 2 or 3 "what happens if" questions, with each answer in `<details>`.
8. **Depth is optional.** The page is complete with every `<details>` closed and scripts off. Tabs show alternatives, never steps, never essentials.
9. **Link the truth.** Exact lists, limits and contracts stay with their owner. Quote only what the explanation needs. Mark illustrative values "Example:", future behaviour "Planned", unsure facts "Not verified".
10. **Never a dead end.** Every page shows where it is, what to read before, and where to go next. No page is more than 2 clicks from home.
11. **Stay small.** 900 visible words or fewer (1 200 is the limit), 2 main visuals, 4 new terms, about 5 minutes. Larger: split, and keep the summary. Shorter is fine: never add words to reach a number.
12. **Keep the addresses.** File names, IDs, heading texts and anchors do not change. The human and the agent use them to say what to change.
13. **Give the gesture.** When the reader must act or direct an agent, the page gives the screen label or the complete command, and the document and section to change.

## Page types

| The reader asks | Type | Template |
|---|---|---|
| What is this? Where do I start? | Home (map) | `templates/index.view.html` |
| What happens from start to end in one real case? | Tour | `templates/tour.view.html` |
| What is X? | Concept | `templates/concept.view.html` |
| How does X work? What happens when…? | Mechanism | `templates/mechanism.view.html` |
| Why is it this way? Which option? | Decision | `templates/decision.view.html` |
| What can go wrong? What do I do then? | Troubleshooting | `templates/troubleshooting.view.html` |
| What does this word mean? | Glossary | `templates/glossary.view.html` |

Procedures and exact reference stay in Markdown. The set links to them.

Write the pages in the language of the project's documentation. The fixed labels exist in English and French in [navigation.md](references/navigation.md).

## References

Load them in two calls: `set-architecture.md`, `navigation.md` and `method.md` before the outline; `visuals.md`, `writing.md` and `quality.md` before writing. `medium.md` once.

- [method.md](references/method.md): the ladder to explain a hard notion, and the learning rules with their reasons. Read before the first concept or mechanism page.
- [set-architecture.md](references/set-architecture.md): what each page type contains, zoom levels, the spine, budgets, files and IDs, the outline format. Read before the outline.
- [navigation.md](references/navigation.md): the frame of every page, the navigation blocks, link rules, labels. Read before writing HTML.
- [visuals.md](references/visuals.md): which visual answers which question, diagram rules, screen wireframes, simulations. Read before each visual.
- [writing.md](references/writing.md): sentences, headings, numbers, examples, status marks.
- [quality.md](references/quality.md): the gates, the page tests, the blind reader test, the anti-patterns, maintenance. Read before submitting.
- [medium.md](references/medium.md): what the Context Room reader renders, removes and gives for free, and what an agent receives. Read once.

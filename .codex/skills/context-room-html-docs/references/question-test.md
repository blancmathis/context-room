# Question test

The build closes its own gaps. Two fresh agents work on it, and neither writes pages: a question author before the outline, a reader before delivery. Launch each with your agent tool (a sub-agent, a spawned agent or a delegated task).

## 1. Question author (step 1, before the outline)

It gets only the user's request, the repository path and this prompt; never the outline or the pages.

```text
Read the repository at <path>. The user asked: "<request>".
Write questions.md with 10 questions a newcomer will ask:
- 6 "how does it work" questions, covering: before the first step; an empty, double or cut input; two rules at once, which one wins; a failure in the middle, what stays and what is cleaned up; what the person sees, and what decides nothing.
- 2 "where" or "why" questions.
- 2 change tasks: "I want to change X: where, which guards exist already, what to undo on failure, which test".
Under each question, a key: 2 to 4 points, each with its proof as path:line.
```

Put the 10 questions in `## Questions` of `outline.md`, each with its target `page#anchor`. Keep `questions.md` and its keys out of the set folder.

## 2. Reader (step 7, before delivery)

It gets only the folder of pages: no `outline.md`, no keys.

```text
Answer each question from these pages only. For each: the answer, the page#anchor where you found it, and sure / not sure / not found.
```

Score each answer against its key: right 1, partial 0.5, wrong or not found 0. Fix each gap in a page, never by rewriting the question. Change a key only when the code contradicts it, and write "key fixed: <proof>". Run the reader once more on the gaps.

## 3. selftest.md

In the set folder: one row per question, then the score line. Fixed is the `page.view.html#id` you changed, or `—`.

```text
| # | Question | Key points | Answer anchor | Verdict | Fixed |
|---|---|---|---|---|---|
| 1 | What happens before the first step? | 2/3 | mechanism.view.html#trigger | partial | mechanism.view.html#trigger |

Score: 9.5/10 (independent)
```

No agent can be launched: write the questions from the request and the code before any page, and end with `Score: x/10 (not independent: <reason>)`. The checker errors on a missing file, fewer than 10 rows, no Score line or a Fixed anchor that does not exist; it warns on "not independent" or a score under 9.

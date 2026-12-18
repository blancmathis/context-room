# Question test

The build closes its own gaps. Three fresh, distinct agents work on it, and none writes pages: a question author before the outline, a reader before delivery, a grader after the reader. Launch each with your agent tool (a sub-agent, a spawned agent or a delegated task).

## 1. Question author (step 1, before the outline)

It gets only the user's request, the repository path and this prompt; never the outline or the pages.

```text
Read the repository at <path>, its code and its docs. The user asked: "<request>".
First list, from the code, the docs and the request alone: each gesture or command, each mode (each value of an option, an environment variable, a settings file, a cache or session type, the origin of a message), each input form a decision function treats apart, each state that multi-step work saves, and each cause of each named problem.
Then write questions.md with 10 questions a newcomer will ask, in plain words. Each names a real case and asks for its result: a value, a state, a file, or who acts. Never "what happens with X?". Label each with its kind:
- mechanism (4 at least): what a gesture or command does, keeps or excludes, where the rest goes, who acts.
- input (2 at least): one input form of a decision function, and its result.
- resume (1 at least): a run stopped right after a step: what comes back, which ID is reused.
- change (2 at least): where and how to change a behaviour, which guards stay, and which test cases prove it.
- exact (1 at most): one exact string or value.
A kind the topic lacks: a line "n/a: <kind> — <why>"; its quota goes to mechanism.
Under each question, a key: 2 or 3 points, each complete (function, field, value) with its proof as path:line; 1 exact string per key at most. A mechanism key has one point on what is excluded or kept, and where it goes. A latent defect you did not run in a copy is "Not verified" and makes no question.
Return the list too.
```

Each item of its list that `## Coverage` lacks is a Coverage defect: add the row. Put the 10 questions in `## Questions` of `outline.md`, each with its target `page#anchor`. Keep `questions.md` and its keys out of the set folder.

## 2. Reader (step 7, before delivery)

It gets only the folder of pages: no `outline.md`, no keys.

```text
Answer each question from these pages only, in full. For each: the answer, the page#anchor where you found it, and sure / not sure / not found.
Then list where you got lost: page, line, and what you looked for.
```

A grader, a fresh agent that is neither the builder nor the author, from another model family when one is free, gets only the keys and the answers. It gives each verdict, on the scale of a blind test:
- right (1): every key point, nothing wrong;
- partial (0.5): one key point or more, nothing wrong on a key point; a wrong detail outside the keys caps it at partial;
- wrong (0): a key point is wrong;
- not covered (0): no key point. "Not found" or a guess is never right; a vague word is no key point.

Fix each gap in a page, never in the question. The author writes the keys; change one only when the code contradicts it, and note it in selftest.md under the table: "key fixed: Q<n> <proof>". The score of a round is its first full pass; run the reader again only to check the fixes. Deliver at 9/10 or more. Under 9: fix the pages, then run a new round: a fresh author (its own list, new questions) and a fresh reader that never wrote the pages nor saw earlier questions. 4 rounds at most: under 9 after round 4, deliver with `Status: not ready — <why>` and say so in the report.

## 3. selftest.md

In the set folder: one `## Round N` per round, each with one row per question, then its score line. Keys: key points found, x/y. Answer anchor: one anchor, two pages at most. Fixed: the `page.view.html#id` you changed, or `—`. Kind: as the author labelled it. Roles: the four agents; author, reader and grader are distinct, and the grader is neither the builder nor the author.

```text
## Round 1

| # | Question | Keys | Answer anchor | Verdict | Fixed | Kind |
|---|---|---|---|---|---|---|
| 1 | A run stops at step 3: which files stay? | 1/2 | mechanism.view.html#resume | partial | mechanism.view.html#resume | resume |

Roles: author <a> · reader <r> · grader <g> · builder <b>

Score: 9.5/10 (independent)
```

No agent can be launched: write the questions from the request and the code before any page, and end with `Score: x/10 (not independent: <reason>)`. The checker errors when the file, 10 rows or a Score line is missing, on an unknown verdict, a right without every key, a Score that is not the sum of the verdicts, an anchor that does not exist, a question of an earlier round, a missing Kind column or kind quota, a missing or shared role in an independent round, more than 4 rounds, or a last round under 9 (a warning after round 4 with `Status: not ready`). It warns on "not independent", a key outside 2 or 3 points, and an answer on more than 2 pages.

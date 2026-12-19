# Question test

The build closes its own gaps. Three fresh, distinct agents work on it, and none writes pages: a question author before the outline, a reader before delivery, a grader after the reader. Launch each with your agent tool (a sub-agent, a spawned agent or a delegated task).

## 1. Question author (step 1, before the outline)

It gets only the user's request, the repository path and this prompt; never the outline or the pages.

```text
Read the repository at <path>, its code and its docs. The user asked: "<request>".
First list, from the code, the docs and the request alone: each gesture or command, each mode (each value of an option, an environment variable, a settings file, a cache or session type, the origin of a message), each input form a decision function treats apart, each state that multi-step work saves, and each cause of each named problem.
Write this list under `## Inventory` in questions.md, one `- ` line per item. Then write 10 questions a newcomer will ask, in plain words. Each names a real case and asks for its result: a value, a state, a file, or who acts. Never "what happens with X?". Every round has the same profile; label each question with its kind:
- demand (4): the steps of a gesture in order, what an object holds and excludes, the effect of a gesture, a refusal.
- branch (3): a path gesture plus one variant: a limit ±1, a double or split input, empty right after a transition, a concurrent arrival, a lost source.
- resume (1): a run stopped right after a saved step: what comes back, which ID is reused.
- change (2): move a step's check or borrow a gesture from the other mode; or fix a latent defect the builder proved (writing.md): where, a fix that keeps each mode, 3 test cases at least. Kind defect counts as change.
A topic with no saved state: a line "n/a: resume — <why>"; its question goes to branch. 2 questions at most per round test Coverage rows of Kind input, state or problem.
Under each question, a key: 3 points, each complete (function, field, value) with its proof as path:line; one point says what is excluded, refused or kept; an exact name is worth 1 point at most. Partial needs the core right.
Return the list too.
```

Each item of `## Inventory` that `## Coverage` lacks is a Coverage defect: add the row, or a Not covered line with its reason (the checker compares them). Put the 10 questions in `## Questions` of `outline.md`, each with its target `page#anchor`. Keep `questions.md` and its keys out of the set folder.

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

Fix each gap in a page, never in the question. The author writes the keys; change one only when the code contradicts it, and note it in selftest.md under the table: "key fixed: Q<n> <proof>". The score of a round is its first full pass. The test finds gaps; it never says a set is ready. The indicative score is round 1: it ranks sets, it does not predict the blind score (calibration, 2026-12-19). After a round with a miss: fix the pages, then run a new round. A fresh author writes 10 new questions on the same profile, from the code and the request; after writing, it cites the Coverage row each one tests, or "outside Coverage" (a gap to fill). Each question an earlier round missed comes back word for word, Kind recheck: it checks the fix and never counts. A fresh reader never wrote the pages nor saw earlier questions. A miss outside Coverage becomes a Not covered line with its reason, never a new section. A fix may add words while its page stays at 1 200 words or less; above, split the page by object. 4 rounds at most. The report gives the indicative score and the gaps still open.

## 3. selftest.md

In the set folder: one `## Round N` per round, each with one row per question, then its score line. Keys: key points found, x/y. Answer anchor: one anchor, two pages at most. Fixed: the `page.view.html#id` you changed, or `—`. Kind: as the author labelled it. Coverage: the number of the Coverage row it tests (`C12`: rows count from 1 in table order, or by a `#` column), or `outside Coverage`. Roles: the four agents; author, reader and grader are distinct, and the grader is neither the builder nor the author. A grader of the builder's model family is marked "(same family)"; such rounds alone are not enough.

```text
## Round 1

| # | Question | Keys | Answer anchor | Verdict | Fixed | Kind | Coverage |
|---|---|---|---|---|---|---|---|
| 1 | A run stops at step 3: which files stay? | 2/3 | mechanism.view.html#resume | partial | mechanism.view.html#resume | resume | C7 |

Roles: author <a> · reader <r> · grader <g> · builder <b>

Score: 9.5/10 (independent)
```

No agent can be launched: write the questions from the request and the code before any page, and end with `Score: x/10 (not independent: <reason>)`. The checker errors when the file, 10 rows or a Score line is missing, on an unknown verdict, a right without every key, a Score that is not the sum of the verdicts, an anchor that does not exist, a question of an earlier round (a recheck of a miss excepted), a Coverage number with no row, a missing Kind column or a profile count that differs, a missing or shared role in an independent round, more than 4 rounds, or last rounds graded by the builder's family only. It notes the indicative score. It warns on "not independent", a key that is not 3 points, a question outside Coverage, a section tested in an earlier round, and an answer on more than 2 pages.

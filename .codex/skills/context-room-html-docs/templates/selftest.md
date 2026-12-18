# Self-test: Slipway

The question author listed the gestures, modes, inputs, states and causes from the code and the docs, then wrote questions.md before the outline, each question on a Coverage row; a fresh reader got only the pages; a grader got only the keys and the answers (references/question-test.md). A round scores its first full pass. The predicted score is the mean of the first passes of every new question, all rounds. Under 9: fix the pages at a constant word count, then a new author and a new reader write the next round; a missed question comes back as Kind recheck.

## Round 1

| # | Question | Keys | Answer anchor | Verdict | Fixed | Kind | Coverage |
|---|---|---|---|---|---|---|---|
| 1 | An agent pushes c-118, delivery 4 to 5 EUR. Who must act before visitors pay 5 EUR, and what do they pay meanwhile? | 3/3 | index.view.html#in-short | right | — | start | `slipway push` |
| 2 | c-118 passed both checks at 09:20. What does a visitor pay at 09:30? | 3/3 | tour.view.html#the-steps | right | — | mechanism | `Approve` |
| 3 | c-118 is built. Why do visitors still pay 4 EUR? | 3/3 | concept.view.html#two-versions-at-the-same-moment | right | — | mechanism | `Approve` |
| 4 | A teammate opens the preview address of c-118. What do they get? | 3/3 | concept.view.html#rel-r02 | right | — | input | The preview |
| 5 | You press Send back on c-118. What happens to the branch and to the live version? | 2/3 | mechanism.view.html#how-a-change-ends | partial | mechanism.view.html#how-a-change-ends | gesture | `Send back` |
| 6 | Check 2 fails on c-118. Who gets the report, what never happens, and what is the next step? | 3/3 | troubleshooting.view.html#rel-f01 | right | — | gesture | A check fails |
| 7 | The release of c-118 fails halfway. Which version do visitors get? | 3/3 | mechanism.view.html#on-failure | right | — | resume | Stop right after your approval |
| 8 | You press Approve on c-118. What does Slipway write, in how many operations, and what voids your review? | 3/3 | mechanism.view.html#approve-writes-the-approval-then-swaps | right | — | gesture | `Approve` |
| 9 | Approve in an old preview tab released a build nobody saw. Why, and what fixes it? | 2/3 | mechanism.view.html#approve-can-release-a-build-you-did-not-see | partial | mechanism.view.html#change-this | defect | `Approve` |
| 10 | I want a second approver. Where, and which guards stay? | 3/3 | decision.view.html#change-this | right | — | change | `Approve` |

Roles: author qa-author · reader qa-reader · grader qa-grader (other model family) · builder main

Words: 3349

Score: 9/10 (independent)

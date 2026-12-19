# Self-test: Slipway

The question author lists the gestures, branches and saved states from the code, writes 10 questions on one profile (4 demand, 3 branch, 1 resume, 2 change; defect counts as change), then cites the Coverage row of each, by number; a fresh reader gets only the pages; a grader gets only the keys and the answers (references/question-test.md). Each key has 3 points, one on what is excluded, refused or kept. A round scores its first full pass; round 1 gives the indicative score (it ranks sets, it does not predict the blind score). After a miss: fix the pages, then a new author and a new reader write the next round; a missed question comes back as Kind recheck.

## Round 1

| # | Question | Keys | Answer anchor | Verdict | Fixed | Kind | Coverage |
|---|---|---|---|---|---|---|---|
| 1 | An agent pushes c-118, delivery 4 to 5 EUR. Who must act before visitors pay 5 EUR, and what do they pay meanwhile? | 3/3 | index.view.html#in-short | right | — | demand | C2 |
| 2 | c-118 passed both checks at 09:20. What does a visitor pay at 09:30? | 3/3 | tour.view.html#the-steps | right | — | demand | C3 |
| 3 | c-118 is built. Why do visitors still pay 4 EUR? | 3/3 | concept.view.html#two-versions-at-the-same-moment | right | — | demand | C3 |
| 4 | A teammate opens the preview address of c-118. What do they get? | 3/3 | concept.view.html#rel-r02 | right | — | branch | C8 |
| 5 | You press Send back on c-118. What happens to the branch and to the live version? | 2/3 | mechanism.view.html#how-a-change-ends | partial | mechanism.view.html#how-a-change-ends | demand | C3 |
| 6 | Check 2 fails on c-118. Who gets the report, what never happens, and what is the next step? | 3/3 | troubleshooting.view.html#rel-f01 | right | — | branch | C5 |
| 7 | The release of c-118 fails halfway. Which version do visitors get? | 3/3 | mechanism.view.html#on-failure | right | — | resume | C7 |
| 8 | You press Approve on c-118. What does Slipway write, in how many operations, and what stops the swap? | 3/3 | mechanism.view.html#approve-writes-the-approval-then-swaps | right | — | branch | C10 |
| 9 | Approve in an old preview tab released a build nobody saw. Why, and what fixes it? | 2/3 | mechanism.view.html#approve-can-release-a-build-you-did-not-see | partial | mechanism.view.html#change-this | defect | C3 |
| 10 | I want a second approver. Where, and which guards stay? | 3/3 | decision.view.html#change-this | right | — | change | C3 |

Roles: author qa-author · reader qa-reader · grader qa-grader (other model family) · builder main

Score: 9/10 (independent)

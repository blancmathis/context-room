# Self-test: Slipway previews

## Round 1

| # | Question | Keys | Answer anchor | Verdict | Fixed | Kind | Coverage |
|---|---|---|---|---|---|---|---|
| 1 | What is a preview? | 3/3 | index.view.html#in-short | right | — | demand | C1 |
| 2 | c-118 is pushed. Who opens its preview, and what do visitors get until the approval? | 3/3 | index.view.html#in-short | right | — | demand | C1 |
| 3 | What happens between a push and a preview? | 3/3 | index.view.html#the-topic-in-one-picture | right | — | branch | C1 |
| 4 | An agent pushed c-118. What must happen before visitors get it? | 3/3 | index.view.html#the-topic-in-one-picture | right | index.view.html#the-topic-in-one-picture | demand | C1 |
| 5 | What do visitors get meanwhile? | 3/3 | index.view.html#in-short | right | — | branch | C1 |
| 6 | I want Send back to keep the branch. Where do I change it? | 3/3 | index.view.html#the-topic-in-one-picture | right | — | change | C1 |
| 7 | I want the preview address to name the branch. What do I ask my agent to change? | 3/3 | index.view.html#the-topic-in-one-picture | right | — | change | C1 |
| 8 | c-118 passed its checks. Why do visitors still get the old fee? | 3/3 | index.view.html#the-topic-in-one-picture | right | — | branch | C1 |
| 9 | A preview is opened after 8 days. What do I get? | 0/3 | — | not covered | — | branch | C2 |
| 10 | Where do I start? | 3/3 | index.view.html#start-here | right | — | demand | C1 |

n/a: resume — a preview is built in one step and saves no state between steps.

Roles: author qa-author · reader qa-reader · grader qa-grader · builder main

Score: 9/10 (independent)

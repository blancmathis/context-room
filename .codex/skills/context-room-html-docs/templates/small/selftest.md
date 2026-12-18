# Self-test: Slipway previews

## Round 1

| # | Question | Keys | Answer anchor | Verdict | Fixed | Kind | Coverage |
|---|---|---|---|---|---|---|---|
| 1 | What is a preview? | 3/3 | index.view.html#in-short | right | — | mechanism | `slipway push` |
| 2 | c-118 is pushed. Who opens its preview, and what do visitors get until the approval? | 3/3 | index.view.html#in-short | right | — | gesture | `slipway push` |
| 3 | What happens between a push and a preview? | 3/3 | index.view.html#the-topic-in-one-picture | right | — | gesture | `slipway push` |
| 4 | An agent pushed c-118. What must happen before visitors get it? | 3/3 | index.view.html#the-topic-in-one-picture | right | index.view.html#the-topic-in-one-picture | start | `slipway push` |
| 5 | What do visitors get meanwhile? | 3/3 | index.view.html#in-short | right | — | mechanism | `slipway push` |
| 6 | I want Send back to keep the branch. Where do I change it? | 3/3 | index.view.html#the-topic-in-one-picture | right | — | change | `slipway push` |
| 7 | Which word means the site visitors get? | 3/3 | glossary.view.html#live-version | right | — | exact | `slipway push` |
| 8 | c-118 passed its checks. Why do visitors still get the old fee? | 3/3 | index.view.html#the-topic-in-one-picture | right | — | mechanism | `slipway push` |
| 9 | A preview is opened after 8 days. What do I get? | 0/3 | — | not covered | — | input | How long a preview stays |
| 10 | Where do I start? | 3/3 | index.view.html#start-here | right | — | mechanism | `slipway push` |

n/a: defect — a preview is built in one step; the author found no guard or retry that fails.

Roles: author qa-author · reader qa-reader · grader qa-grader · builder main

Words: 203

Score: 9/10 (independent)

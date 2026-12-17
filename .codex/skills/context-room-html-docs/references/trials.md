# Trials: G8, the human round

G8 runs once per new set and once per new area. It never blocks a slice: the delivery says whether it ran. Run it when the human asks for it or agrees to it.

## Who

Minimum: the project owner and agents: two reader agents of different models, a coding agent that receives only a request copied from a page, and the G9 auditor. Newcomers when available.

## When

- **Stage 0**, only when the user asks for it: the outline alone (100 to 150 lines), before any HTML. 12 "where does X live / who owns Y" tasks. It feeds the area cut and the names.
- **Slices**: root first, then one area per proposal, G9 on each.

## The question bank

- A separate agent writes it from owners and code. A third agent removes items that paraphrase an in-page check. The project owner checks each item.
- 24 items plus 12 parallel items for day 7: Map, Where/Owner, Predict (2 counterfactual), States, Impact, Why, Failure; plus Orientation (5 cold pages) and Steer (change requests to the coding agent).
- **Test items stay outside the Hub**: agents read `<details>`.
- **Predict first** (optional): from page 2 of an area path, a `<details>` "Predict first" before the trace asks the reader to guess the outcome.

## Measure

Correct or not, first click, clicks against the minimum, time with success, page#section used. Confidence only for calibration. Humans: named failures, never rates. Agents: rates. Never a clarity vote: judge by answers.

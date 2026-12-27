# Models: one mechanism, shown

A model is a machine cut in half. The reader presses a case and sees the thing move, stop or pass. It runs in the reader and in the review with no script, before anyone accepts the page. An agent reads its cases and their ends as text.

For a whole system, or when the same parts redrawn would teach nothing, make a custom drawing: [atlas.md](atlas.md).

## A page mixes text and models

Text stays the best form for most of a page. A model goes where a movement explains better than a sentence.

| What the reader must understand | Form |
|---|---|
| Where it goes, what stops it, in which order | **Model** |
| A limit: how many at once, how long, how much | **Model** (places, dial, tanks) |
| What opens it: a proof, checks, a right | **Model** (key and door, gates) |
| Two causes, one effect the reader does not expect | **Model**, one case per cause |
| A name, a definition, a reason, an exact message | Text |
| 3 items or more to compare | Table ([visuals.md](visuals.md)) |
| Who does what, once, in a straight line | `set-steps` |
| A choice with no movement | `set-fork` |

- **One model, one mechanism, one question.** Two questions make two models. 1 to 3 models a page, each where its text is.
- A model replaces the steps, the fork or the sentence that said the same thing. Never both (calm rule 2). The rule card stays: it owns the fact.
- Each mechanism page has its model, or a comment that says why not: `<!-- no model: one step, nothing moves -->`.
- Before you draw, write one line: "Press X, then Y: the reader sees that …". If you cannot, write text.

## Make one

1. Read the rule cards the model shows. Choose 2 to 4 cases: the normal one first, then those that change the end. Each end is true in the code (G4).
2. Copy `templates/models/going-live.model.json` to `models/<id>.model.json` in the set, and `templates/model.css` next to `set.css`. Link `model.css` on the page.
3. In the page: `<!-- model <id> -->` then `<!-- /model -->`. `check-set.mjs <set> --write-nav` draws it there. Write nothing between the markers.
4. Read each case next to its rules, then `check-set.mjs <set> --seen <id>`.
5. `render-set.mjs` makes `<page>-model-<id>.png`: one row per case, 4 moments. Look at it.

**Look for:** the end is clear with no caption; the eye finds the part that decides; nothing covers a word; no empty third of the drawing; the cases differ at first sight; nothing on the drawing that no case uses.

## The file

```json
{
  "id": "refund-gate",
  "question": "Which refunds need a second person?",
  "facts": { "max": { "value": 50, "rule": "BIL-R03" } },
  "examples": ["40", "80"],
  "height": 240,
  "token": "coin",
  "blocks": [{ "at": [80, 14, 280, 212], "name": "Billy" }],
  "points": { "in": [34, 110], "stop": [186, 110] },
  "canals": [["in", "paid"]],
  "parts": {
    "clerk": { "is": "end", "at": "in", "icon": "person", "label": "Clerk" },
    "limit": { "is": "gate", "at": [226, 110], "dir": "right", "label": "{max} EUR or less" },
    "paid": { "is": "room", "at": [418, 110], "size": [104, 64], "states": { "no": ["Family", "waits"], "yes": ["Family", "paid"] }, "good": "yes" }
  },
  "cases": [
    { "id": "small", "label": "40 EUR", "path": ["in", "paid"],
      "play": [["say", "Billy reads the amount."], ["go", "limit"], ["set", "limit", "open"], ["go", "paid"], ["set", "paid", "yes"]],
      "end": "Paid at once.", "rule": "BIL-R03" }
  ]
}
```

- **Numbers.** A value of a rule lives in `facts` and is written `{max}`, `{max*2}` or `{max+1}`, in any text or field. A value of the example goes in `examples`. So a new value of the rule changes the drawing in one place.
- **Drawing.** 480 wide, `height` as small as it fits. A canal is 30 wide. Order of the layers: blocks, canals, parts. A point is a name in `points`, the name of a part, or `[x, y]`.
- **Blocks.** One per actor that holds parts: a product, a service. People and calls stay outside, at an `end`. The name goes bottom left; a part is there: `"name_at": [x, y]`.
- **Path.** The points the thing goes through in that case, in order. It stops where the last `go` ends: 34 before the part that blocks it. A `room` at the end takes it in.
- **Parts.** `node models.mjs --parts` lists them with their fields and states: end, valve, cell, tap, dial, room, door, key, tank, gate, plug, lamp, text. No part has the right form: `shape` takes your own paths.
- **start.** The states of a case before it plays: `"start": { "p1": "taken" }`.
- **touch.** A part the reader can press to go from one case to another: `{ "part": "p2", "from": "free", "to": "full" }`. Only when pressing that part is the idea itself.
- **Clean lines.** Canals run straight or at a right angle. The path ends in a room or goes beside it, never through it. A sliver of a block between two canals: move the block.

| Action | Effect |
|---|---|
| `["say", "…"]` | The caption, 14 words at most: what happens now, not what will |
| `["go", point, seconds?]` | The thing moves along the path |
| `["set", part, state]` | The part changes |
| `["sweep", dial, value]` | The delay runs to that value |
| `["fill", tank, 0 to 1]` | The tank fills |
| `["wait", seconds]` | A pause: before the part that decides |
| `["with", action, ["seq", action, …]]` | Several things at once |

Colours have one meaning and follow the theme: red-orange moves or blocks, green is done, brass is what you can press, steel is the product. A cross, a tick and a word repeat each of them for a grey screen. A reader who asked for less motion sees each end at once.

## When a rule changes, its model changes

- `seen` in the file holds a print of each rule the model shows. A rule card that changes makes the error `model-changed` until someone reads both and runs `--seen <id>`. Never run `--seen all` to silence it: it says "I read them".
- A value that leaves its rule makes `model-fact`. A drawing older than its file makes `model-stale`.
- Before you change a rule: `check-set.mjs <set> --cites BIL-R03` lists its pages and its models.
- A new branch in the code is a new case, or a new model when the drawing has 4 cases.

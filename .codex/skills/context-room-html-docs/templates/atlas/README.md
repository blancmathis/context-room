# Atlas starter

The code of an atlas. First read the method: `references/atlas.md` in the `context-room-html-docs` skill.

Billy is fictional. Its two regions are examples: **each mechanism needs its own drawing**.

## Commands

Copy the folder. You need Node 20 and a folder whose `node_modules` has Playwright.

```sh
export ATLAS_TOOLS=/path/to/a/folder-with-playwright   # or --tools DIR
node build.mjs    # atlas.html, 750 000 bytes at most
node freeze.mjs   # builds, writes the text read with no script, builds again
node check.mjs    # real presses in Chromium, then WebKit
node shots.mjs    # pictures in out/
node shots.mjs numbers --press "Send again"   # one region, in one state
```

- No Playwright: `npm i playwright && npx playwright install chromium webkit` in any folder.
- Every browser is opened through `mute.mjs`: no test makes a sound.
- Optional: `CHROMIUM_BIN`, another Chromium. esbuild in a folder of `ATLAS_TOOLS` (`DIR1:DIR2`) minifies the page.
- Run `freeze.mjs` last: `check.mjs` fails if the frozen text is old.

## Files

| File | What to do |
|---|---|
| `atlas.config.mjs` | Change all of it: name, regions, map, threads, neighbours, words. |
| `src/kit.css` | The colours, one per actor (same names in `check.mjs`, "Add your actors here"), and the fonts. |
| `src/regions/<id>.js`, `.css` | One mechanism each. Delete the two examples. |
| `checks/<id>.mjs` | Its real presses. Delete the two examples. |
| `atlas.html`, `frozen.html`, `out/` | Made by the commands. Never edit them. |

## Add a region

1. In `atlas.config.mjs`: its name and idea, its place in `map.wide` and `map.narrow`, 2 to 4 neighbours.
2. `src/regions/<id>.js`:

```js
REGION.<id> = (() => ({
  lead: "One or two sentences.",
  draw(host) { host.append(/* the drawing, made with h() */); }, // called once, when visible
  text: () => [["A case", "Its end"]],            // read with no script, 2 or more
  exact: [["Title", "One line", "<p>Detail</p>"]], // closed rows
  mini: () => svg(300, 150 /* shapes */),          // a true miniature, for the map
}))();
```

3. `src/regions/<id>.css`: put everything inside `.r-<id>{ }`, and start keyframe names with `r-<id>`.
4. A control that needs the script has the class `live` (`pill()` adds it). The frozen text leaves it out: the drawing at rest must be clear alone.
5. `checks/<id>.mjs`: each control, each case, its end.
6. Freeze, check, shots. Look at the pictures.

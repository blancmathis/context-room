// The long documents of the temporary Hub (juice-hub.mjs): the page of the approved design, and what a document must never do.
const FENCE = "```";
export const SYNC = `# How offline sync works

When you lose your connection, Atlas saves your edits on this device. When you reconnect, it sends them in the order you made them. The server keeps the shared copy current and tells other devices what changed.

Every change carries the version it was made from, so two edits to the same sentence are compared instead of silently overwriting one another.

## What happens if I edit on two devices?

Suppose you change the same paragraph on your laptop and on a phone while both are offline. Each device keeps its own change. When the phone reconnects first, the laptop receives the new version and compares it with the edit you made locally. If the two changes touch different sentences, Atlas combines them. If they touch the same sentence, it keeps both and asks you to choose.

![Local edits are replayed in order before broadcasting to other devices.](sync-order.svg)

## Retry schedule

Atlas retries every 30 seconds. If the connection is still down, it keeps trying at the same pace until the change is delivered. The full behaviour is described in [Retry rules](retry-rules.md).

| Attempt | Wait | What you see |
| --- | --- | --- |
| 1 – 3 | 30 seconds | Quiet indicator in the status line |
| 4 – 10 | 2 minutes | “Waiting to reconnect” with manual retry |
| 11+ | 5 minutes | Saved locally until network returns |

## What stays on this device

Until a connection is restored, Atlas keeps a small local record in the project folder so nothing is lost if you close the app:

- Pending text edits and their base version hash from [Data model](data-model.md).
- Local cursor position and scroll offset for each open document.
- Unpublished attachments queued for upload.

## Check it yourself

### Inspecting the local queue

1. Turn off Wi-Fi or switch the app to offline mode.
2. Edit any paragraph in an Atlas document and wait two seconds.
3. Run the status command in the project root to see queued operations:

${FENCE}sh
atlas sync status --verbose
# queue: 1 pending change (docs/engineering/offline-sync.md)
# base:  v42 · last retry 12s ago · next retry in 18s
${FENCE}

## Known limits

- [x] Markdown documents up to 5 MB sync automatically.
- [x] Offline edits survive app restarts and OS updates.
- [ ] Binary attachments larger than 25 MB require an active connection.

> Never discard a local edit silently. When in doubt, keep both versions and let the person reading decide.
`;
export const SYNC_CHANGE = ["Atlas retries every 30 seconds.", "Atlas tries again after 30 seconds, then waits twice as long each time."];

const box = (x, title, sub) => '<rect x="' + x + '" y="34" width="136" height="48" rx="7" stroke="#8a8a86" stroke-opacity=".6" stroke-width="1.2"/><text x="' + (x + 68) + '" y="55" text-anchor="middle" fill="#8a8a86" font-size="12" font-weight="500">' + title + '</text><text x="' + (x + 68) + '" y="71" text-anchor="middle" fill="#8a8a86" font-size="10">' + sub + '</text>';
const arrow = (x) => '<path d="M' + x + ' 58h58m-6-5 7 5-7 5" stroke="#8a8a86" stroke-width="1.2"/>';
export const SYNC_ORDER = '<svg xmlns="http://www.w3.org/2000/svg" width="560" height="116" viewBox="0 0 560 116" fill="none" font-family="sans-serif">' + box(12, "Local device", "Saves queue") + arrow(148) + box(212, "Shared server", "Compares version") + arrow(348) + box(412, "Other devices", "Receives update") + '</svg>\n';

export const READ_ONLY = `# AGENTS.md

This file defines how coding agents interact with the Atlas documentation repository. It is managed by the repository root and cannot be edited here.

## Documentation scope

Agents may propose updates to files inside \`docs/\`. Every proposed change waits for human review in Context Room before it is accepted.

## Review rules

Keep explanations concrete, use short sentences, and avoid marketing language.
`;

/** Everything a document could try: scripts, handlers, outside addresses. */
export const HOSTILE_PAGE = `# Hostile page

<script>window.hacked = 1</script>

<img src="https://evil.invalid/a.png" onerror="window.hacked=1"> and <iframe src="https://evil.invalid/"></iframe>

![Remote chart](https://evil.invalid/chart.png)

![Local chart](missing-chart.png)

[Run me](javascript:window.hacked=1) and [Data](data:text/html,<script>window.hacked=1</script>) and [Outside](https://example.invalid/page?a=1&b=2).

[A page that is not here](nowhere.md) and [quote"onmouseover="window.hacked=1](x.md)

<svg onload="window.hacked=1"></svg>

${FENCE}mermaid
flowchart LR
  A[Safe start] --> B[Safe end]
  click A "https://evil.invalid/"
  C["<img src=https://evil.invalid/m.png onerror=window.hacked=1>"] --> B
${FENCE}
`;

const LONG = Array.from({ length: 24 }, (_, i) => "## Step " + (i + 1) + "\n\n" + "The reader keeps the same place while the page is read again. ".repeat(8) + "\n").join("\n");
export const READING_PAGE = `---
context_room:
  id: orbit.reading-page
  depends_on:
    - orbit.reading-rules
---

# Reading page

This page is *plain* and **accepted**. It follows [the rules](reading-rules.md#second-rule), [by name](cr://orbit.reading-rules), and [its own end](#step-24).

A sentence with sYnc once, then sync and **sy**nc.

- One
  - Nested
    - Deeper
- Two

` + LONG;
export const READING_RULES = "---\ncontext_room:\n  id: orbit.reading-rules\n---\n\n# Reading rules\n\n## First rule\n\n" + "Short sentences. ".repeat(200) + "\n\n## Second rule\n\nOne idea in each.\n" + "\nMore text below.\n".repeat(40);

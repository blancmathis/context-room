---
context_room:
  id: product.hub.global
  depends_on:
    - product.model
    - domains.truth.layers
    - domains.shared.proposal-lifecycle
    - system.runtime-profiles
---

# Global Context Hub

## Summary

The Context Hub is always the global level. Starting Context Room from a project or worktree opens the global Hub, registers that location when needed, selects it, and leaves the global view reachable.

## Defines

This document defines Hub aggregation, project and worktree identity, selection, navigation, and observable unavailable or recovery states.

## Does not define

This document does not define registry JSON, filesystem transaction internals, Shared proposal algorithms.

## Launch behavior

`context-room`, `context-room start`, `context-room setup`, and `context-room ui open` resolve to the global Hub.

When invoked from or for a local project or worktree, Context Room:

1. initializes the local project when required;
2. registers the exact location in the private Hub registry;
3. groups it with locations that share the same logical Git identity;
4. opens or reuses the loopback Hub server;
5. selects the requested location.

The Hub host has no broad project allowlist. Project data is loaded through exact registered capabilities.

## Logical projects and locations

A logical project represents one project across one or more registered Git worktrees. Each location keeps its physical root, branch, revision, availability, local configuration, review state, and health state.

The logical group keeps shared product identity, display order, and one Shared binding. Connecting or disconnecting Shared Context applies to the exact registered locations through a capability-bound transaction.

Context Room does not discover every Git worktree implicitly. A worktree appears after explicit registration, launch, or a confirmed import from Codex Desktop.

The UI adds an existing folder with **Add a project…** (empty Hub welcome, empty Explorer, Manage projects). The folder must sit inside the Computer root and use no symbolic link. Context Room keeps an existing `.context-room/config.json`, infers one when it is missing, and never registers a known folder twice (`POST /api/context-hub/projects` with `existing: true` returns `alreadyRegistered`).

## Import from Codex Desktop

The Hub can list the projects Codex Desktop already knows and register the ones you choose. It reads `~/.codex/.codex-global-state.json` (`local-projects`, in `project-order`) and nothing else from `~/.codex`. A project with several folders gives one row per folder.

- **Preview.** `GET /api/context-hub/codex-import` and `context-room project import-codex` write nothing. Each row is `registered`, `ready` (has `.context-room/config.json`), `needs-init`, `missing`, or `refused`. The home folder, the filesystem root, `~/.codex`, `~/.ssh`, relative paths and symbolic links are refused. The preview carries a revision.
- **Apply.** Only folders you choose are imported, and only with that revision. If the Codex list or the Hub changed, the apply is refused (409) and you preview again. A registered folder is never registered again, so its Shared link stays. A `needs-init` folder gets `.context-room/` only when you choose it.
- **Two steps in the Hub.** **Import from Codex** lists the rows (ready rows ticked, needs-init rows not). **Import selected projects** shows the count: "registers N folders and creates .context-room/ in M of them". Nothing is written until **Confirm import**.
- **CLI.** `context-room project import-codex [--json]` previews. `--apply <folder>… --expected-revision <revision>` imports. The button and the route are absent on a hosted Hub.

## Global aggregation

The Hub aggregates local logical projects and locations, registered Shared repositories, accepted Shared projects, active proposals, local file reviews, Shared proposal reviews, and recovery/attention states.

Several Shared repositories can coexist. Repository identity remains part of project and proposal keys so equal project IDs or branch names do not collide.

## Selection

Selecting a local location immediately changes project-specific Explorer, Settings, Startup environment, effective-context queries, and actions. Background refresh cannot delay the visible selection; if the exact project cannot be opened, Context Room restores the previous selection and URL.

Selecting a Shared-only project exposes accepted Shared content but no local project Settings.

Selecting a proposal opens exact proposal review without making the proposal effective.

Clearing selection returns to the global Hub.

## Proposal opening

The Hub follows the proposal projection defined by [Shared Proposal Lifecycle](../domains/shared-proposal-lifecycle.md#hub-projection). `ready`, `in_review`, and `updated` proposals are active and openable. A proposal already integrated into accepted main, a terminal proposal, or a proposal whose branch no longer exists is absent from the active list. Pending recovery remains visible only while a live, non-integrated proposal branch still requires action.

Opening an active proposal keeps the proposal surface visible while Context Room verifies and materializes the exact review. The surface shows the known repository, branch, and head immediately, reports preparation honestly, and does not claim readiness before exact review is available.

After a fresh local Hub snapshot, Context Room prepares the exact review authority, proposal-only DocQA projection, and response payload without creating a human decision. Proposal records expose `openReadiness` as `preparing`, `ready`, or `blocked`; the open action remains disabled until `ready`. A stale snapshot always reports an otherwise active proposal as `preparing`, including when an exact room was restored after restart.

Active review authorities are re-indexed from private persisted evidence after restart, so an unchanged exact room can be reused without a global proposal scan or rematerialization. Legacy active proposals that predate protected proposal-state refs use that fast path only after a fresh Hub snapshot has verified the exact main and proposal heads, conflict result, and absence of terminal or recovery evidence.

Opening stays in the current browser document. A stable proposal shell appears immediately, and the prepared review is adopted in place; Explorer and unrelated reports are not loaded as part of proposal verification. `POST /api/context-hub/review` reports `exact-ref`, `room`, `docqa`, and `payload` durations through `Server-Timing`.

If that snapshot becomes stale, terminal, unavailable, or recovery-required during opening, the proposal surface transitions inline and offers an explicit refresh, recovery, retry, or return action. An opening result or failure never silently clears selection or sends the user back to the Hub.

## Home

The local Hub home gives you three ways to start.

- Open a project by name to read its documents. The Explorer lists projects.
  When it is closed, the list moves to the page. A narrow screen shows the first
  five and a button for the full list. **Search projects, files or text** works
  across projects.
- **Resume** reopens the most recent file in this browser from a visible local
  project whose original location is available. If there is no such entry in
  the recent history, the shortcut stays hidden. It uses the same history as
  **Go to** and makes no extra file reads.
- **To review** jumps to the changes below. A count beside a project opens
  that project's reviews directly. **Enter review** on a group starts with
  the first visible file and keeps the review in that project. Proposals
  still open separately. The count beside a project adds its waiting files,
  its new images and one for its proposal, local and Shared together. The
  hosted Hub keeps its own count.

A project page puts document titles first and keeps filenames searchable.
Use **Add document** on a local project to name a Markdown file, check its
path in `docs/` and create it. The form stays tied to that location. An editable
document with a table of contents includes **Edit document**. You can also
click the text to start typing. **Manage** opens project options.
**Agent tools** opens **What agents load** and, for local projects, **Skills & MCP**.
**Projects** returns to the full list. A new project with no accepted versions
offers **Preview files to trust…**. Opening the preview makes no review decision.

Notes that belong to no project
stay in the Explorer: when at least one exists, the Projects list ends with the
row **No project · N notes**. It opens them, most recently changed first, the
first with **Resume**. **New note** is in that panel, in Go to (⌘K, "New note"),
and in the top bar of the home on a touch screen. The first New note creates the space
(`POST /api/context-hub/notebook-space`): a registry entry marked
`space: "notebooks"`, at most one, kept across re-registration and location
confirmation. The space is not a project: it has no Context, To review or
Shared, and the project list does not show it. Moves between the space and a
project use `POST /api/context-hub/notebooks/move` with a preview revision.

Project order follows the manual order, then the title. In the Explorer,
use a project's ⋯ menu to move it to the top, up or down. On a computer,
hover or focus the row to reveal the menu. You can also drag projects in
Settings › Project priority. Opening a project, new reviews and refreshes
preserve the order.

⌘K (Ctrl+K) opens "Go to": type, then press Enter. It lists projects, then Files (name or path matches) and In text (a word inside a file, with a short excerpt) from every local project, ignoring case and accents. Enter on a file opens it in its project. The server answers from `GET /api/context-hub/document-search?scope=all`, a read-only index that also covers files not reviewed yet.

Opening a project shows its own changes. **Projects** restores the cross-project
queue. A review-type filter stays visible under **Filter and clean up** while it
is active. The review count beside a project opens its queue with all types shown.

When the reviews of a project are fully known, the header also says what changed
since this browser last left Context Room: new, updated, and no longer pending
reviews, by project. Local reviews have no date, so the comparison uses each
review's identity and revision, stored in the browser only.

When the Hub stops answering for 8 s
(longer than the browser's own 3 to 5 s reconnect delay),
the dock status reads "Hub unreachable · reconnecting…" with a red dot, until
the event stream is back ("Hub reconnected"). If the browser gives up after an
HTTP error, the page reopens the stream itself, with a wait that grows from 1 s
to 30 s and resets once the stream is back. The red text shows only while that
message is shown.

## Recovery and unavailable state

Registry and Shared-binding mutations use private journals and exact capability checks. If recovery is ambiguous, Context Room blocks further mutation and surfaces recovery-required rather than guessing.

An unavailable worktree remains identifiable as a registered location. Context Room does not reinterpret another path as that location.

Open an **Unavailable** project to see what happened. When the Hub cannot
check a folder, the review queue names the project. Expand the message to see
the location. **Confirm location** only appears for a location the Hub has
identified as eligible for confirmation. A moved or linked Git folder cannot
be confirmed here. Restore access to the original folder, then refresh.

Shared-only rows name the absence
of a local folder. An available worktree represents a logical project before any
unavailable location, including a previously selected location.

An uninspected location has an unknown local review count (`—`), not zero. A group
with an uninspected worktree also has an unknown total. The global queue keeps known
reviews visible, names incomplete local coverage, and does not claim `All clear` or
`0 files` until every local location is inspected and the snapshot is current.

Registering a changed folder still requires an explicit new Shared connection: it
never inherits the previous folder's binding. The registration result identifies
the binding not carried over (repository, project ID and reason). Launch and project
registration commands print one warning and direct the owner to re-link it in Hub
project settings. Unavailable Shared-linked location details warn about this effect
before re-registration.

### Location continuity after a restart

macOS can give a disk a new device number after a restart. Each registered location
keeps a durable identity (inode and birth time) and a signed attestation stored
outside the project, in the review authority directory.

- **Same durable identity:** the location stays available. Context Room records the
  new device number as an observed alias. Notebooks, conversations, local proposals,
  workflow state and Shared accept it without a gesture.
- **Registered before durable identities:** a changed device number shows
  `Unavailable · identity to confirm`. The owner checks the folder and uses
  **Confirm location** once (owner-only `POST /api/context-hub/confirm-location`
  with the exact project ID, root and stored identity). Context Room adds the earlier
  identities found in the project's own records, at the same inode, as confirmed
  aliases. No project file is rewritten. Drawing grants accept only observed
  continuity: pair drawing tablets again.
- **Replaced folder:** a different inode, birth time or Git worktree membership
  shows `folder identity changed`. Confirmation refuses it; register the folder as a
  new location.

Registering an unconfirmed location again leaves the registry unchanged and reports
`identityUnconfirmed: true`. Notebook capabilities list `serverIdAliases`, so a
browser moves offline caches saved under an earlier identity to the current one. A
cache that cannot move, because a newer cache holds the current identity, stays in
the offline list and opens as itself.

Confirmation reads only the root identity field of each record kind, through paths
without links. If the attestation is lost while the registry's durable identity
still matches, the registry's previous identity becomes a confirmed alias.

## Local review

The global queue also includes submitted local proposals and changed image assets. Local drafts stay out of the queue until submitted. A file waits in one change of its project: files set aside are not in the queue, and an older version of a file that waits in a newer change is not counted. Each proposal opens an exact before/after file review. [Document workflow](document-workflow.md) owns acceptance, correction, cleanup and recovery behavior.

A selection keeps the exact version that was checked: its content, mode and accepted dependencies. If a refresh brings a newer version, the row shows "Changed since selected" and the selection actions skip it until it is selected again. Accepting a selection is all-or-nothing before the first write: if any selected file changed, nothing is accepted and the changed files are listed. Once writes start, accepted files stay accepted and each file that fails is listed with its reason. A failure to record the review event after a decision is saved is a warning, not a failed decision.

A click on a local file in the review queue starts the review in a row from that file. The row covers the pending local files of every project in a fixed order: instructions and hooks, then memory, then docs, then provider files; the files before the clicked one come last. A bar shows the position, why the file matters and what accepting does. Accept (A), Request changes (R) and Later (L) decide the open file and move to the next one; a held key makes one decision only. Each decision is the same human decision as in the file view. The order is frozen at the start; a file that changes meanwhile is marked and decided on the version shown. The end summary counts accepted, changes requested, later and not reached files. Shared and local proposals stay a separate step.

For a paragraph replacement, the reader shows the two versions side by side
on a wide screen and in sequence on a narrow one. A small edit can appear
within one line. The controls beside the text apply to **this change**.
The card on the right, or at the bottom on smaller screens, applies to the
**whole file**. **Later** keeps it in the queue.

## Action-changing errors

- **Location unavailable:** restore or explicitly remove the registered location.
- **Location to confirm:** check that it is the same folder, then confirm it once.
- **Registry recovery required:** resolve recorded recovery before another group mutation.
- **Shared repository unavailable:** mutations fail closed; permitted read surfaces may use exact verified cached state.
- **Stale selection:** the selection keeps the checked version; select the item again to act on the newer one.

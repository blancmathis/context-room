---
context_room:
  id: product.shared-context
  depends_on:
    - product.model
    - domains.truth.layers
    - domains.shared.proposal-lifecycle
    - assurance.review.human-authority
---

# Shared Context

## Summary

Shared Context is accepted, reviewable context stored in Git. Accepted truth lives on each repository's configured default branch; pending changes live in isolated proposals and never affect current context before human acceptance.

## Defines

This document defines the user-visible Shared model, repository and project relationships, connection behavior, and the distinction between accepted resources and proposals.

## Does not define

This document does not define Git ref algorithms, terminal locks, schema fields, provider destination internals, or deployment procedures.

## Repository model

A Shared repository contains one repository configuration, a project catalog, zero or more Shared projects, optional global and project skills, optional skill assignment manifests and preserved legacy instruction mappings, and optional accepted metadata profiles.

A device may register several repositories. Repository identity is part of every Shared project and proposal identity.

## Accepted truth

The configured default branch, normally `main`, owns current Shared truth. Each normal CLI document command refreshes main once and consumes that one immutable snapshot. Offline results identify their cached revision and lack of remote freshness.

A resource may become effective only when it exists in that accepted revision, has valid repository/project identity, passes native schemas and path checks, is projected without unmanaged conflict, and is proven discoverable when activation is claimed.

## Local connection

One local logical project can be connected to one Shared project at a time. The connection applies to explicitly registered worktree locations.

Connecting records exact repository/project identity, exposes accepted docs read-only, reconciles accepted managed skills and instructions, and records private binding evidence.

Disconnecting removes only Context Room-owned links and binding state. It does not delete the repository, accepted content, proposals, history, or unmanaged local files.

## Shared projects

A Shared project is catalogued on accepted main. Creating a new project is itself a proposal: the catalog append and initial Markdown document are reviewed and accepted atomically.

Adding a local project to a Shared repository does not make the local working tree Shared truth.

## Proposals

A proposal is an isolated Git worktree and live branch based on accepted main. It has one repository, scope, branch, base revision, head, file set, and review state. Acceptance atomically integrates the exact reviewed result into main, records terminal evidence, and deletes that proposal branch; it is no longer projected as a proposal afterward.

Several proposals may exist simultaneously, including for the same project. They remain independent until a human accepts or rejects each exact head.

When an agent opens or publishes a proposal, the answer can hold `alsoPending`: `path`, `proposal`, `title`, `author` and `updatedAt` of files that wait in the other active proposals of the same project. At opening it names all of them; at publication, only the files that both proposals change. It is a notice and never a refusal: the other branch can belong to a person who is away. An absent field means that the list could not be read. The hosted agent routes do not return it.

### Decisions when main moves

The review always compares with accepted main as it is now: before is the file on main, after is that file with the proposed change. When main moves, or when the agent sends a new version, the room is made again for what changed.

A decision is about two exact texts: the file on main and the proposed file, with their modes. When both are the same in the new room, the decision and the corrected text stay. Otherwise only that file waits again, and `review-files` gives it `again: "main"` or `again: "proposal"`. A file that had a decision which could not be kept for another reason has `again: "other"`: no decision disappears without a word. A renamed file keeps or loses its decision as one block; a proposal that creates a project keeps all its decisions or none.

A file whose proposed result is already on main needs no decision. `review-files` lists it in `closed` with the reason `already-in-project`, and it does not block the send. When every file is closed, a human rejects the proposal to close it; it never closes alone. The list of the team follows the same rule before the review is opened: `alreadyOnMain` names these files, and `fileCount` leaves them out.

A decided file can be closed this way, then wait again because main changed once more: it says `again: "main"`. When the human had corrected its text, main has the text of the agent and not that one. The entry in `closed` then has `corrected`: the text (`base64`), or for a drawing or a picture its path in the old room (`at`). The page says that this text is not on main and shows it in that file, until the human discards it. It decides nothing and is never sent alone. It stays with the file if it waits again, until the human decides.

Nothing is kept when the signed state of the old room is missing or altered, when the repository configuration changed, for a dependency review, from a room that was sent or rejected, or in hosted mode. Nothing is kept either when a newer room replaced the old one and its authority cannot be read: the last decisions are unknown then.

On this device, a new room replaces every room before it that was not sent or rejected. The old rooms stay readable, but take no more decisions, and only the last room is opened again. When the new room cannot be finished, the old one is current again. A partial send that is on main already still gives its result from a replaced room. A send never writes in the Git index of the room, so a send that fails or stops leaves every decision as it was.

### Send a part

The human can send the decided files while others still wait. `accept-challenge` and `accept` take `paths`, which must name exactly the decided files, accepted and refused. The accepted files go on main. The refused files leave the proposal. The files that wait stay on the same branch, at a new head, with the same author, title, description and session; they need a fresh review room. Without `paths`, or when no file waits, the whole proposal is sent as before.

`GET /api/shared-context/review-files` returns `partialSend: { available, reason }`. After a part is sent, the result carries `partial: { sent, rejected, remaining, head }`, where `head` is the new head; `proposalHead` stays the reviewed one. The old room returns the same facts in `accepted`, so a lost answer is found without sending again. The journal records `proposal.partially_sent`; `proposal.completed` is for a whole proposal only.

| Refusal | Cause |
| --- | --- |
| 400 `shared_context_partial_paths_invalid` | `paths` is not a valid list |
| 409 `shared_context_partial_unsupported` | Skills, instructions, a new project or hosted mode: they are sent whole |
| 409 `shared_context_partial_unsaved` | A file that waits was edited in the room, or has comments or drawings there. They would be lost with the room |
| 409 `shared_context_partial_selection_changed` | `paths` is not the exact list; `decided` gives it |
| 409 `shared_context_partial_nothing_to_send` | No decided file is accepted |

An agent whose copy is on an earlier version joins the current one when it opens or publishes the proposal: after a part is sent, and after another agent published. All its own work comes along: what it committed stays committed, and the rest comes back not committed. A sent or refused file does not come back. A conflict returns to the agent, and nothing is published before it is solved.

The agent can also merge accepted main into its copy. What the merge took from main as it is does not count as its work. A text of main that the agent took back does.

An agent that needs what another agent published opens the proposal again, or merges its branch. It does not copy that work with `git cherry-pick` or `git merge --squash`: Git then does not know who wrote it, and the text counts as the work of the agent that copied it.

### Refusals that protect the work of an agent

Opening and publishing refuse to go on when the next step would lose text, or publish something else than the copy of the agent. Nothing moves, and each message gives the commands that keep the work.

| Refusal | Cause |
| --- | --- |
| 409 `shared-proposal-ignored-file` | Git ignores a local file, and the revision to bring in has a file at the same path. Git would replace the local one without a word |
| 409 `shared-proposal-copy-deleted` | The folder of the copy was deleted by hand, and its last commit is on no branch. A new copy would lose this commit |
| 409 `shared-proposal-copy-moved-back` | The agent moved its copy back before the version it had, and files there are not committed. They can mean two things: take that version back, or go on from it |
| 409 `shared-proposal-copy-elsewhere` | The copy is on no branch or on another branch, and the proposal must follow the shared one |
| 409 `shared-proposal-rebase-conflict` | A rebase in the copy is not finished |
| 409 `shared-proposal-history-diverged` | The commits of the copy no longer follow the published version |
| 409 `shared-proposal-sent-part-missing` | A part of this proposal was sent, and accepted main no longer holds it |
| 409 `shared-proposal-case-only-rename` | Two paths differ only by case, and the file system of the review room cannot hold both |

The answer of a publication can hold `ignoredFiles`: at most 20 files inside the scope of the proposal that Git ignores, and that are therefore not sent. It is a notice, never a refusal.

A proposal can cover one Shared project, global Shared content, or skills. Legacy instruction proposals remain recoverable through compatibility commands. Scope checks reject unrelated paths.

## Resources

Accepted resources include documents, skills and optional metadata profiles. AGENTS.md and similar instruction files are ordinary documents. Existing legacy instruction mappings are preserved, without a separate category in Settings. Skills are associated with selected projects; native provider destinations are optional. Context Room never overwrites unmanaged destination content. Local provider preferences and destination overrides are local state, not Shared truth. Hooks are not Shared resources.

## Offline behavior

Read-only consumption may use the last verified immutable accepted snapshot when the operation explicitly permits it. A full content check of a cached snapshot is reused for up to 30 seconds while every file keeps the same inode, size, mode, mtime, and ctime; any write or mode change forces a new full check. `context bundle --allow-stale` and `agent prepare --allow-stale` are such operations: they skip the Shared network check and serve the last accepted local snapshot with a warning; without the flag, an unverifiable Shared revision fails and the error names `--allow-stale`. In the Hub, a Shared refresh runs in a child process, so a stalled remote never blocks other requests. Creating, publishing, accepting, rejecting, or delivering a mutation requires online verification and fails closed when exact remote state cannot be proved.

## Human authority

File review and terminal decisions are human-owned. Completing every file decision reveals the terminal action; it does not execute it.

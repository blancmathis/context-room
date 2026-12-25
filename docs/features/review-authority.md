---
context_room:
  id: assurance.review.human-authority
  depends_on:
    - strategy.context-room
    - domains.truth.layers
---

# Human Review Authority

## Summary

Humans own file review decisions and Shared proposal acceptance or rejection. Context Room preserves that authority through separated agent and owner surfaces, monotonic agent permissions, exact review evidence, and one-use terminal request binding.

## Defines

This document defines who may decide, what evidence a decision covers, the mandatory agent confirmation protocol, and limits of technical enforcement.

## Does not define

This document does not define queue ordering, diff rendering, Git delivery algorithms, identity-provider deployment, or conversational UX beyond the mandatory confirmation rule.

## Authority rules

1. A human decides whether each file change is accepted, rejected, or needs changes.
2. Individual file decisions are available only in the direct human interface.
3. A Shared proposal terminal decision is separate from its file decisions.
4. Agent-facing commands do not expose file decisions, proposal acceptance, proposal rejection, or verification.
5. Agent-controlled settings may widen review coverage but may not narrow owner-authorized coverage. One exception (Mathis, 2026-12-01): `context-room watch set <path> --mode off` takes one file or folder out of review at once. The reduction and its notice are one signed write; the Hub shows the owner a « Restore » notice (file, agent, time) until they restore or close it. The removal accepts nothing, and changes that already waited stay in « To review » while the notice is open. A file kept by a live parent folder rule, and narrowing a folder's mode, stay the owner's.
6. Snoozing changes visibility only; it does not change trust.
7. Recovered or damaged authority evidence is not silently trusted.

## Human corrections and cleanup

Saving a human correction through the document editor accepts that exact corrected file. It does not accept the rest of a proposal or perform the separate Shared terminal decision. Subsequent agent changes reappear in review.

Pending changes never expire by default. A human may request one-time rejection by age/project, or explicitly enable the same rule in the cleanup dialog. The stored rule is signed owner authority and is not an ordinary agent setting. Applying it performs real rejection with per-item receipts; unavailable, changed or conflicted revisions remain pending with an error.

## Agents never decide

An agent never accepts, rejects, verifies, trusts, or finalizes a file review, a multi-file batch, or a Shared proposal. A yes from the user does not change this (Mathis, 2026-11-30): the goal is that a human checks. The agent prepares the change, then points the user to the review in the Context Room UI.

Agents keep the rest: prepare changes, add watched files, hide projects, annotate. The CLI has no decision command; `capabilities` and every review payload carry `humanDecisionPolicy.agentMayDecide: false`.

This is a behavioral authority rule. The command surface reinforces it by withholding decision commands, and terminal HTTP decisions require the owner nonce of the open UI page. The runtime cannot prove physical human presence against same-user automation.

## Owner-authorized scope

Context Room stores the last owner-authorized review scope outside project configuration. Direct configuration changes that narrow the protected scope do not become effective automatically. They produce an authority issue (`doctor`: critical `review_authority_tamper`) until the owner saves the intended scope through the human Settings surface.

Where the owner decides: Hub, project selected, **Settings** > tab **Review and trust** > card **Documents to review**, field **Watched documents and folders**, then **Save settings**. When `config.json` was changed outside Settings (probably by an agent or a tool) and tries to reduce the scope, the card shows a notice that says so and names what the configuration drops: paths (`allowedPaths`, `watchAllow`, `watchRules`) and startup settings. The fields still show the owner-authorized (effective) scope.

A save never signs a reduction the owner did not accept in view. A save rewrites the configuration from the signed scope, and reduces it only where the owner acted:

- **Keep**: Save settings without removing anything, or save any other setting. Everything listed stays in review and the reduction is discarded. The status line says so. This holds for every save route, `/api/settings` included.
- **Accept**: remove the paths from the field, or press the notice button **Accept the reduction** (needed for a path that is not in the field, such as an `allowedPaths` entry), then Save settings. The save sends the accepted paths with the notice token; a token from an older notice is refused (409 `review_scope_decision_stale`). For a startup setting, change it in its own card, then Save settings.
- **Missing authority**: each signature also leaves a witness (`<id>.signed`) next to the signed file. When the signed file and its backup are gone but the witness remains, the authority counts as deleted, not as never created: `doctor` reports a critical `review_authority_tamper`, writers stay closed (`review_authority_unavailable`), `init` signs nothing, and Settings shows the configuration with **Confirm this scope**. A save without that confirmation is refused (409 `review_authority_confirmation_required`). Hub startup writes the witness for every registered project whose signed file (or backup) verifies, so a project signed before witnesses existed is covered too; a missing or invalid authority gets none. The confirmation token is bound to the project root and the configured scope: a save after the scope changed is refused (409). Only a project with neither file nor witness (a first `init`) signs its scope without a gesture. Limit: the witness sits in the same `review-authority/` folder, so deleting the witness too (or the whole folder) makes the project look never initialized, and the next `init` signs its configuration.
- Until the owner saves, the footer says **Your decision is needed** and **Save settings** stays enabled, even with an unchanged form.

`init` and `setup --allow`, and both Settings save routes, refuse a scope path with a `.` or `..` segment (`.`, `./`, `..`, `docs/..`): it matches no file. One leading `./` is dropped first, so `./docs/` is saved as `docs/`. A configuration edited by hand with such a path gets a high `review_scope_path_matches_nothing` issue in `doctor`.

The first `init` without `--allow` puts every discovered document in the scope, Git-ignored ones included. It reports how many discovered documents Git ignores, and under which folders (`gitIgnoredDocumentation` with `init --format json`). Pass `--allow` on the first `init` to choose the scope.

## File review evidence

Trusted evidence binds to exact resource state, including canonical path, content hash or absence, file mode where relevant, resource version, dependency versions where required, and owner-authority integrity.

A changed hash, restored deletion, changed mode or changed proposal head invalidates the old decision. Dependency links provide navigation; unchanged dependent documents are not added to review.

A review base write (`POST /api/docqa/review-baseline`) may carry `expectedContentHash`, the hash of the version the reviewer saw. When the file changed since, the write fails with 409 `review_revision_conflict` and the base stays as it was, so the newer change still shows in review. The review flow always sends it, because it saves decisions after the next file opens.

A local proposal file closed by "Compare with current file" is not a decision. When the project file already holds the agent's version, or the file is deleted on both sides, nothing is left to decide: the proposal records the file in `settledFiles` (who: the human, via `compare-current`; when; why: `already-in-project` or `deleted-both-sides`), writes no file and no review evidence. The record is stored with the proposal in `settledFiles`; the review queue item carries it and the proposal view shows it under "Closed without a decision" as soon as it opens. A proposal whose files were all closed this way gets the status `settled`, never `accepted`, `rejected` or `resolved`. A `settled` proposal leaves the review queue.

Setting a local proposal file aside is not a decision either: it writes no project file and no review evidence, and the bytes stay in the change. An agent can only assemble its own version with a waiting one, replace a version it has received, or withdraw undecided files with a reason. Each leaves a `setAside` record (`by: "agent"`). `POST /api/docqa/local-proposal-set-aside` and `POST /api/docqa/local-proposal-restore` need the owner-interface nonce; no agent command puts a file back. A human decision on a file sets the older waiting versions of that file aside (`newer-decided`). A version that was assembled is a new version: the human decides on its exact revision, never on the revision read before.

## Receipts and undo

Each local file decision writes a signed receipt in the private review authority, outside the project. The receipt holds the exact version decided and the evidence it replaced. Writing the receipt index commits the decision. A decision interrupted before that point is undone by the next review writer. Until then, readers see the evidence from before the interrupted decision. A journal that cannot be verified closes review writes until it is repaired.

"Undo this acceptance" restores the evidence from before one local acceptance: the previous review entry, its baseline and the global ledger key, or their absence. It never changes the file or the Git index. The file goes back to review against the previous accepted version.

One gesture can write up to three times: the text (when a change is refused), the review base, then the decision. A closing page sends the last two together, so they can arrive in either order. The evidence from before the first write is kept, signed and private, one record per file, and the receipt of the decision takes it. The record serves only a decision on the exact version and base it was written for; otherwise the receipt holds what the decision itself replaced. A base sent for a version that is already accepted changes nothing. After a file where some changes were refused, Undo compares the rewritten file with the earlier accepted version: the accepted changes come back in review, the refused ones are no longer in the file. After a file refused as a whole, the file already holds the earlier accepted text, and the answer says `inReview: false`.

Undo is offered only for the latest decision on that file, within 30 days, for acceptances made in the file review or the Hub queue. It is refused when a newer decision exists, when the file, its mode, its Git index entry or its dependencies changed, or when a receipt or a kept baseline is missing or altered. Rejections, corrections, proposals, assets, Shared decisions and decisions made before receipts existed are not undoable. A bare "unverified" request to the local review route is refused. Retrying a request with the same request id returns its first result.

## Trust the current versions

A project with no accepted version yet can accept all its current files in one explicit human gesture: "Trust the current versions". It is never a default. The Hub offers it after "Add a project" and under "First review" on the project page while no file has an accepted version. "Preview files to trust…" opens the list without accepting anything. `project register` only reports the offer (`trustCurrentVersions`); agents cannot perform it.

- The person first sees the exact list and count of files: present in the project, with no review entry, not an asset, not already accepted in the review ledger of the Git top level (a parent location's acceptance is never replaced), and with staged Git content equal to the file. Files with different staged content stay in review. The dialog names each file it leaves out with its own reason: different staged content, unreadable, or already accepted from the Git top level. This list is the only count shown: the project page only says that the gesture is offered, and `project register` reports the same list's count. The dialog opens with the focus on Cancel.
- The confirmation sends that exact list with each content hash. The route needs the owner-interface nonce, like any review decision. If any listed file changed, or a new file joined the list, nothing is written and the request fails with `trust_current_stale`.
- The gesture accepts each file as it is now, in one review transaction. The baseline bundle that keeps the full text of every file is split into parts of about 4 MiB, each a complete bundle file; each accepted entry names its own part. It writes ONE signed receipt (`action: "trust-current"`) that names every part (`bundles`) and lists each file, its content hash, its ledger key and the ledger value it replaced. The receipt index stays at version 1: the receipt becomes the head of every ledger key it covers.
- A request id already used by a trust that was undone is refused with `trust_current_undone`: it never replays a receipt that no longer accepts anything.
- "Undo this trust" removes every acceptance of that gesture at once and restores each ledger key, or its absence. Files are not changed. Undo is refused after 30 days, or when a newer decision covers any of the files, or when any entry differs from the receipt. A file edited after the gesture does not block undo: there is no earlier accepted version to restore. The bundle parts are removed after the undo commits, once no entry names them; a part left by a crash names no accepted version and is removed by the next trust that writes it.
- One gesture takes at most 5 000 files. Above that, the list is refused before any file is read, with a sentence that says to shorten "Documents to review" in Settings or review the files one by one. The banner of the project page has a direct link to that setting.

## Size of the review records

Review control files have their own bound, 8 MiB per file, larger than the 750 KB limit for project files. `.context-room/review-state.json` and the review ledger at the Git top level grow by about 1 KB per accepted file, so they hold several thousand accepted files per location. Baseline bundles hold the full text of the files they keep; a trust splits its bundle into parts of about 4 MiB, so the text of the trusted files has no total bound (a file is at most 750 KB). Every review write refuses to pass the bound with `review_control_file_too_large` (413) before anything is written; the message says the review records would grow past 8 MB and what to do. Every rollback snapshot, rollback, undo and recovery reads these files up to that bound. The review journal holds a copy of up to three such files and is read up to 33 MiB: a trust journals its new parts as absent (small), and an undo keeps the parts out of the journal.

## Terminal request binding

The terminal UI requests a short-lived, one-use challenge bound to principal, review authority, action, repository, proposal branch, and exact head. The challenge is consumed before mutable terminal work begins. A retry requires a new challenge.

The loopback runtime proves continuity with the current owner-interface instance. Context Room does not introduce an additional Shared administrator role.

## Security limit

A nonce, challenge, and separated CLI block accidental or raw unauthorized requests. They do not prove physical human presence against an unrestricted process or browser automation running as the same OS user. Product claims must state this limit.

## Failure behavior

Missing, altered, replayed, expired, mismatched, recovered, or stale authority evidence fails closed. The user must reopen or rematerialize the review and establish fresh exact decisions.

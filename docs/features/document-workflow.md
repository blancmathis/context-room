---
context_room:
  id: product.document-workflow
  depends_on:
    - product.model
    - assurance.review.human-authority
    - domains.shared.proposal-lifecycle
---

# Document workflow

## Summary

Agents read accepted documentation and prepare isolated changes through the CLI. Humans compare, correct, accept or reject files in Context Room. Local proposals use ordinary directories without requiring Git; Shared proposals use isolated Git worktrees and a separate final Git acceptance.

## Defines

Accepted local reads, local proposal behavior, direct-change recovery, editable notebooks, supported review formats, reader continuity, state migration and native drawing recovery and exact PNG corrections.

## Does not define

Shared Git delivery internals, authority protocol, required authoring conventions for other projects, or unimplemented universal document editing.

## Accepted reads

Normal `docs search` and `docs read` consume accepted versions. A modified or deleted accepted document remains readable at its previous accepted version. A new unaccepted document is absent. Being outside a watch rule does not make a file accepted. Drafts and submitted proposals are inspected through their explicit change handle, not injected into normal search.

Shared refresh resolves one immutable accepted revision per command. Offline responses disclose cached provenance. No model or background documentation researcher runs. Maintenance instructions belong in the user's agent prompt, such as AGENTS.md.

The CLI returns a generic reader token. Pass it through `--reader` to receive bounded updates for documents this reader previously encountered. An omitted token starts an independent reader; an unknown supplied token fails explicitly. An existing `--session` is optional. One agent never receives another reader's consumption history.

Context Room cannot hide physical files from programs reading the project directly. Its accepted-only guarantee applies to Context Room's normal documentation commands and projections.

### Drift from code

`docs drift [path]` checks each accepted Markdown or HTML document against the code it cites: links and `code` paths that exist in the project, documents excluded. The reference is the last first-parent commit at or before the acceptance. The answer counts the commits after it that touched a cited path, per path, and lists cited paths with uncommitted changes: "The cited code changed 14 times since you accepted this document." Without git or an acceptance date the status is `unknown`, never unchanged. It judges no text and calls no model.

## Local proposals

`changes begin` creates a full directory tree of accepted, editable, watched documentation and returns its path and change handle. It excludes unknown pending content and read-only resources. The agent edits normally inside that directory. Content-addressed base objects are shared across proposals. On filesystems that support it, independent copy-on-write files avoid copying unchanged disk blocks; there is an ordinary copy fallback. Drafts never share writable hard links with originals.

`changes status` reads current proposal state. `changes submit` freezes a manifest and puts its changed files in the Review Queue. A draft with existing file decisions cannot be silently resubmitted as another version.

### One proposal per project

The undecided files of all submitted changes of one location form the project's proposal. It is computed from the changes, never stored: each change keeps its own title, files and decisions, and a file waits in one change only. `changes begin` and `changes list` return these files in `pending` (`path`, `change`, `title`), so an agent adds to what waits instead of proposing it again.

`changes submit` assembles a file that already waits in another change, all or nothing:

| The two versions | Result |
| --- | --- |
| Same content, or both delete the file | The newest change holds the file |
| Text, different passages | One text with both, in the submitted version and in the agent's folder (`assembled`). A JSON file must still be valid JSON |
| Same passage, binary files, a deletion against a change, a new file made twice, or different starting versions | Nothing is submitted: 409 `local_proposal_same_passage` |

The refusal lists `conflicts`: the path, the kind, the other change and a file holding its version. It changes no project file, no other change and no file in the agent's folder. The agent puts both versions together in its own file and submits again; its file then takes the place of the version it received. To replace the other version with a file it did not modify, it repeats `--replaces <path>` for each such file. A version that changed after the agent received it goes through the same table again.

The human can accept another version of a file while the agent still works from the earlier one. `changes submit` then applies the same table to that accepted version first: different passages give one text (`ontoAccepted` lists the files), and the same passage goes back to the agent, with `other.change` set to `null` and `other.title` to "Accepted version". The human then compares the submitted text with the version they accepted. An edit of the project file that nobody accepted is not assembled: the human sees both texts and decides.

`changes withdraw <id> [--path <file>]... --reason "..." [--into <id>]` takes undecided files out of the proposal, for example when newer work makes them useless.

A file that left the proposal is **set aside**. Its bytes stay in its change, with who set it aside, why, and the change that holds the file now. A change with no waiting file and no decision gets the status `set-aside`. A set-aside version cannot be decided or compared (409 `local_proposal_newer_version`). Only the human can put it back, and only while no other change holds the file.

This assembly is for local changes. Shared proposals are Git branches: an agent hears in `alsoPending` what waits in the others, and the human can send the decided files and keep the rest. See [Shared Context](shared-context.md#proposals).

Changes submitted before this behavior can still hold the same file twice. The newest one counts; deciding it sets the older ones aside.

The Hub also lists saved **Working drafts** separately from submitted reviews.
Open one to edit Markdown or plain text, save its working version, or preview
HTML visually. Saving never changes the ordinary document or accepted baseline.
**Submit for review** checks the exact saved workspace revision. A concurrent
edit or changed scope blocks replacement or submission, keeping the author's
unsaved text in the editor. The draft editor has Undo, Redo, and Find and replace (Cmd/Ctrl+F; "Exact" matches case and accents); Replace all counts its matches and is one undo step, and typing within one second is one undo step. Closing with unsaved changes requires saving or
undoing those unsaved edits. The connected owner tablet uses the same interface.
The integrated editor bounds a proposal to 256 working files and 64 MiB and an
opened text file to 16 MiB. Larger workspaces remain available to the CLI.

The review of a local proposal starts with a block check for Markdown and text files. Each block (a heading, a fenced code block, or text between blank lines) gets a fingerprint before and after, across every file of the proposal. A block found again unchanged, in the same file or another, stays folded. The reviewer reads only removed blocks and new or rewritten blocks; nothing is lost silently. A matching fingerprint explains a move; it accepts nothing. Other formats are reviewed as whole versions.

Accepting applies only the selected exact file delta. Saving a correction applies and accepts those corrected bytes. Rejecting an isolated file leaves its original unchanged. The remaining files retain their own pending decisions. The local proposal completes when all its files have decisions; it does not have an additional remote delivery step.

Application checks the project identity, scope, exact base, file mode, paths and staged Git state where relevant. The exact reviewed mode is explicitly applied to the new file descriptor, independently of the process umask; a concurrent permission-only origin change still blocks application. A conflicting external edit blocks application. A journal precedes the filesystem change; replaced bytes remain recoverable. Publication does not overwrite a file created concurrently at the destination. An interrupted application either resumes idempotently or reports recovery required.

### Moving a document

`docs move <from> <to>` moves one accepted Markdown or HTML document inside one submitted local proposal. It adds `to`, deletes `from`, rewrites every accepted inbound relative link (inline and reference links, with their `#section`), and rebases the moved document's own relative links. Code spans and code blocks stay unchanged. No model is called. `--dry-run` reports the same plan without creating a proposal.

Each file still gets its own human decision. Accept every file of the move together: a partial decision leaves dead links, and `doctor` reports them. Pending documents are outside the proposal and keep their old links; the result lists them in `notRewritten`.

### Documentation map

`docs map` prints one line per accepted Markdown or HTML document: title, path, and the declared summary or first sentence. Lines are grouped as Reference, Plans, and History by the truth model. Unreviewed documents are counted, never listed. The output is deterministic.

`docs map --propose` writes the map between the `context-room:docs-map` markers of `AGENTS.md` (or `--file`), as one submitted local proposal built on the accepted version. Text outside the markers is unchanged. When the block is already current, no proposal is created.

### Tidy orders

`docs tidy [path]` lists the documentation findings that `doctor` reports (too large, outside the map, dead link, duplicated block, log in a state document, no summary). Each finding carries one deterministic order of at most 15 lines: the finding, its rule, the files, the steps and the expected result. The steps always go through `changes begin` and `changes submit`, so the result arrives in the Review Queue; the agent never decides a review. `--order <id>` prints one order. `--skill split|merge|archive` prints a gardening method in skill format; a log moves to `docs/records/journal/YYYY-MM.md`, which is history. Context Room calls no model: the user's own agent does the work.

The block starts with six default rules for agents: read the map first; rewrite state and append logs to a monthly journal; one decision per file; list each new document in `docs/index.md`, under 100,000 characters, with a summary; Markdown by default, visual HTML through `docs visual-guide`; change documents only through `changes begin` / `changes submit`, and never decide a review. The project owner edits them like any other text in the proposal.

### Checks before review

`changes submit` returns `documentation.findings` for the Markdown files it changes: a document missing from `docs/index.md`, a dead relative link, a document over 100,000 characters. `guard` prints the same checks for pending direct changes. These checks are advisory: they never block submission or review, and they decide nothing.

## Direct changes

Existing workflows may still edit original files outside a proposal. Context Room detects changed watched files and keeps their accepted baseline separately. Human rejection restores that baseline, removes a newly added file, or restores a deletion/rename as appropriate, while preserving rejected content for recovery. It blocks a stale decision or incompatible staged Git state before changing bytes.

Keeping the UI closed does not authorize those edits. They are detected on the next scan. An ordinary filesystem read can still see them before review; agents needing isolation should use proposals.

## Review and formats

| Format | Human view | Human correction |
| --- | --- | --- |
| Markdown and plain document text | Accepted/proposed text and existing document view | Edit and save the exact file |
| HTML/HTM | Sandboxed rendered page; local proposal images and linked CSS are resolved from that exact proposal version | Agent edits source; human reviews the rendering, with no HTML source editor |
| Mermaid `.mmd` / `.mermaid` | Rendered diagram beside editable source | Edit diagram source; executable directives and external resources are blocked |
| Editable notebook `.crnb` | Frozen objects, pressure-aware ink and embedded raster assets, with author provenance | Correct the frozen scene, then decide that exact document |
| PNG, JPEG, WebP | Before/after image; shared viewer with zoom to 32x and remembered "Whole image" | Draw at native resolution, undo/redo strokes, save and accept; "Annotate" opens a notebook with the image as a locked background |
| GIF, SVG and other recognized image assets | Before/after image where the browser decoder supports it | Review existing bytes; no animation or vector editing claim |
| PDF | Page reader (pdf.js, served locally): pages, zoom to 32x, remembered "Whole page" | Read only; "Annotate" opens a new notebook with the current page as a locked background image |
| DOCX, XLSX, PPTX | Changed binary resource and size; no integrated renderer | Accept/reject exact bytes; office content editing is not implemented |

A Markdown document opens for reading. Reading never writes the file. Prose keeps a column of about 72 characters. A document with two or more sections shows Contents: open beside the text on wide screens, folded above it on narrow ones. Above 40 entries, Contents gets a search box and pages of 40, opens on the page of the heading you are reading, and handles tens of thousands of headings. An HTML document has a Contents button that lists its headings in a dialog. **Aa** sets the text size (15 to 26) for this device only, keeps your place, and zooms an HTML page as a whole. **Page** buttons (shown by default on touch screens, optional elsewhere through Aa) move one screen at a time without smooth scrolling, for e-ink. Search in the interface ignores case and accents, so `memo` finds `Mémo`. Each heading has a GitHub-style anchor (`#second-part`, then `#setup-1` for a repeated heading). Links to `#anchor` and `doc.md#anchor` go to that section. Front matter stays folded. In the Hub, "Referenced by" lists the documents that link to this one. It loads only when opened. Markdown above 120,000 characters or 2,500 lines is still rendered, one section per H1/H2; editing such a file uses plain text.

The project page shows the Documents map. It follows the links of the accepted `docs/index.md` (or `docs/README.md`, then `README.md`) in order, grouped as Reference, Plans, and History; History stays folded. An accepted document the index does not link is Unfiled. Linking it from the index files it; the file does not move. At the end of a mapped document, Previous and Next follow the index order. Default `docs search` already leaves plans and history out and counts them in `excluded.notCurrent`; a `--status` filter (`target`, `record`, `historical`) brings them back.

A text review shows **Check before accepting** when the proposed version adds something hard to see: an invisible or bidirectional character, a shell command (shell code block, `$ ` line, hook `command`), a URL, or an environment variable. Each item gives its line. The signals compare the accepted and proposed text without a model. They never block, accept, reject or change watch rules.

Drawing is bounded to 16 million pixels; assets to 20 MiB. Larger or unsupported resources return an explicit limit, not a silent conversion. Supported binary changes use the same exact file decisions in Shared, followed by the separate proposal acceptance.

HTML resources are intentionally local and non-executable. Nested CSS resource URLs and arbitrary interactive HTML applications are not supported by the proposal preview. Missing resources are identified.

## Editable notebooks

The notebook action opens a retained working scene in an authorized ordinary
folder. A notebook can also belong to no project: the Hub home's **New
notebook** opens one at once in the Notebooks space, a registered folder
(default `~/Documents/Context Room/Carnets`) whose notebooks live under
`Carnets/`. **Move to project…** on a space notebook, and **Move to
Notebooks** in a project's notebook chooser, move one working notebook with a
preview: the destination is copied and verified, then the source scene is
retired (kept, never deleted). An occupied path or identity, a published
`.crnb` or a pending submission is refused; nothing is overwritten. The
undo history does not follow; a device with pending ink sees the notebook as
moved and keeps that ink as a conflict copy. Drawing, autosave and synchronization do not accept documentation.
Objects retain stable identity, revision and authorship; selective gesture
undo preserves independent edits. The original editable file and embedded
images remain exportable. The notebook menu exports the editable `.crnb`, an
SVG, a PNG and a one-page PDF of the drawing (a JPEG at the page size, so the
same drawing gives the same bytes). Nothing is written next to the notebook
automatically.

Connectors can retain explicit attachment sides and a routed return; text can
retain explicit line spacing. These properties survive editable-file export,
native editing and browser rendering. Selection outlines do not change the
style of the saved shapes.

Submitting freezes one exact version into the existing local or Shared
proposal lifecycle. Shared requires an existing connection and displays its
repository, project and destination before publishing. A lost response resumes
the retained submission, and a changed connection or newer proposal correction
blocks replacement. Later working ink stays outside the frozen review.
Correcting or accepting a proposal does not silently overwrite that later ink.

The [connected-device guide](../system/connected-devices.md) describes the
native Android preview, offline retention and restricted drawing permission.
The connected owner and [original-source conversations](conversations.md)
have their own scoped workflows and recovery checks. The preview does not
establish physical BOOX performance.

## Cleanup

Pending changes remain indefinitely unless the human decides otherwise. The cleanup dialog can preview and reject changes older than a chosen number of days, across all or selected projects. Automatic cleanup is initially off and requires an explicit human setting.

Selection binds exact revisions. Unknown age starts at first observation, not a guessed filesystem timestamp. A changed revision starts a new age. Drafts, unavailable items and stale selections are excluded or reported; a partial failure is recorded and is not reported as full success. Cleanup rejects changes rather than merely hiding the rows.

## Native drawing and retained transfer recovery

The PNG review action **Draw in Context Room** asks for an explicit editable
`.crnb` path in an existing permitted directory. It opens the native notebook
editor and its normal conversation/co-drawing controls; no Lisière CLI or service
is called. Preparation and autosave create a working scene, never an accepted PNG
or an accepted notebook. Scope, worktree and original review revision remain
bound throughout the session.

**Use saved drawing** freezes the exact editable scene and renders an inert SVG
to PNG at the original image dimensions. The person inspects that raster before
**Save and accept file** accepts exactly its bytes. Later working gestures are
not added to the frozen correction. Objects outside the original PNG crop remain
in the complete editable notebook; the interface states that distinction. The
existing integrated raster correction remains available alongside this action.

Original `.context-room/lisiere/sessions/<id>/` transfers are not restarted.
`migrate --legacy-session ID` inventories retained source, preview and structured
frames. Recovery requires an explicit frame and an unused ordinary `.crnb` path;
missing assets, object identities or revisions require reconciliation rather
than guessed content. See [Lisière recovery](../system/lisiere-migration.md) for
preview/apply and retained provenance. Old task identities remain history.

## Migration

For Lisière data, see the [private recovery export](../system/lisiere-migration.md).
It is separate from the existing Context Room control-state migration below.

Run `context-room migrate --root /path/to/project --format json` to inspect the compatibility migration. Apply the returned exact revision with `--apply --revision REVISION`. It backs up control-file bytes under `.context-room/migrations/workflow-v1/`, records a journal and installs the versioned workflow marker. Repeating it is idempotent and finishes an interrupted completion journal.

Existing baselines, drafts, Shared worktrees, Hub registrations and managed native links stay in place. Unknown configuration fields survive settings writes. Historical pending reviews without a separately recoverable accepted version are reported, not promoted to accepted truth. The prior files and Git history remain available for recovery.

Legacy Shared instruction manifests and commands remain as compatibility readers/managers, while documents and skills form the public model. Hosted runtime and integrated `ask` researcher entry points have been retired. Existing local Startup and Prompt Center capabilities remain available.

## Implementation evidence

The repository verification record at `docs/lifecycle/changes/active/refactor/verification.md` identifies the tests actually run, failures, and remaining physical checks. This working branch has not been packaged as an installed release or deployed.

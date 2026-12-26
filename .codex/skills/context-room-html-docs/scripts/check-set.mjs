#!/usr/bin/env node
// check-set.mjs: checks a set of .view.html pages against the context-room-html-docs skill.
// Usage: check-set.mjs <folder> [--json] [--text <out-folder>] [--allow-placeholders]
//          [--write-nav] [--repo <path>] [--against <git ref>]
//        check-set.mjs <folder> --cites <ID>          list every page#section that cites an ID
//        check-set.mjs <folder> --stale <git ref|recorded> [--repo <path>]   list pages whose sources changed
// Exit code 1 when there is an error, 2 on a usage or setup problem.
// v3 mode: the folder holds outline.md (paths, areas, IDs, depends_on, Questions, Terms). --write-nav then writes the
// frame, pager, hub lists, areas, Coverage (review page), Find, Used by and duration between <!-- nav NAME -->
// and <!-- /nav --> markers, and the minutes announced by authored links. Markup contract: v3.1 interface (rule cards,
// keyed Change this, data-check); a new message starts with its code (rule-cap: …).
// Without outline.md the v2 rules apply (main path = chain of Next links from the home page).
// Addresses are resolved with the app's own sectionRecords and findSection (src/documentation.mjs).
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync, statSync, realpathSync } from "node:fs";
import { join, dirname, resolve, basename, sep, relative } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { homedir } from "node:os";
import { createHash } from "node:crypto";
import { REGION as MODEL, readModels, ruleHomes, drawModel, fillModels } from "./models.mjs";

const USAGE = "Usage: check-set.mjs <folder> [--json] [--text <out-folder>] [--allow-placeholders] [--write-nav] [--repo <path>] [--commit <sha>] [--render <images folder>] [--against <git ref>] [--cites <ID>] [--uses <symbol>] [--stale <git ref|recorded>] [--seen <model|all>]  |  check-set.mjs --rules";
const args = process.argv.slice(2);
const VALUE_OPTS = ["--text", "--cites", "--stale", "--repo", "--against", "--commit", "--uses", "--render", "--seen"];
// --rules: every message code, its level and its fix. The references do not repeat these lines.
// the indicative score of the selftest: change it here only. Calibration on frozen sets (2026-12-19): round 1 ranks sets
// best, but no statistic of the rounds predicts the blind score; the selftest finds gaps, it never says ready
const PREDICTION = { name: "round 1", of: (ns) => ns[0] };
const PROFILE = { demand: 4, branch: 3, resume: 1, change: 2 };
const RULES = [
  ["questions", "error", "outline.md has a ## Questions table (Question | Kind | Target); each row has a question and a kind: learn, find, change"],
  ["question-target", "error", "each question targets page.view.html#id on a written page, or says Not covered"],
  ["term-entry", "error", 'write a term as "- term, other form -> glossary-id"; the glossary has that entry'],
  ["term-link", "warning", "the first use of a term of ## Terms links to its glossary entry (headings, code, summary, link cards, nav, footer and Change this do not count)"],
  ["answer-long", "error", "In short has 35 words at most (French 42): keep the answer, move the detail into the page"],
  ["answer-links", "warning", "In short has 3 links at most"],
  ["rule-card", "error", 'a rule card has a heading "ID Name" and keyed rows: If, Then, Otherwise, Why; Source only when Lives in of Change this does not give the address of that rule. A card whose ID a fork branch links keeps only Why (and that Source)'],
  ["rule-mark", "error", "Then and Otherwise carry a state mark (span.set-state)"],
  ["rule-cell", "error", "If, Then, Otherwise 15 words each (French 18): cut words or split the rule"],
  ["rule-why", "warning", "Why 12 words (French 14): name the reason; never drop a fact to fit, split the rule instead"],
  ["rule-no-card", "error", "an owned R ID has its heading inside article.set-rule"],
  ["rule-table", "error", "a table with an If column is a rule: use a rule card"],
  ["rule-cap", "error", "own IDs per page: concept 2 R, mechanism 3 R, component 3 R, decision 1 D and no R: split by meaning"],
  ["fork-id", "warning", "a fork on a page with rule IDs ends the branch that a rule details with the ID as a link"],
  ["fork-branches", "warning", "a fork has 3 branches at most: more than 3 end states go in a state table (one row per state, none left out); more cases need a branching-decision (references/diagram.md)"],
  ["words", "error", "Two counts, navigation and hidden answers left out of both. Open words: what the reader sees with every block closed; they give the minutes of the page and the open-words aim. All words, closed blocks included: above 900 a warning, above 1 200 an error: split the page in two, never cut a fact or an edge case."],
  ["open-words", "warning", "words open on the screen with every closed block closed: home 170, hub 220, tour 240, concept 220, component 200, decision 220, mechanism 400 (French x 1.2). First cut what the page says twice, then close exact tables behind the reader's question; never cut a fact"],
  ["said-twice", "warning", "a Rule note or a Remember line gives a fact that In short lacks; else it goes"],
  ["closed-word", "warning", 'only, never, always, all, the two, none (seul, jamais, toujours, tous, les deux, aucun) in a rule card or a Rule note, code left out: enumerate the cases, write the exception visibly in the same card (except, unless; sauf), or start with "Simplified:". An exception inside <details> does not count'],
  ["unstyled-role / unstyled-state", "error", "use the data-role and data-state values set.css styles: you (person), agent, system; ok, waiting, stopped"],
  ["legend-authored", "warning", "never write a legend: each tag and each mark carries its own word (✓ live, … waiting)"],
  ["table-shape", "warning", "a table compares 3 items or more on 2 to 4 columns, each cell starting with its key"],
  ["steer-missing", "warning", 'a mechanism has a Steer or Impact question (<details data-check="steer">)'],
  ["change-row", "error", "each row of Change this has a known key (lives-in, depends-on, used-by, if-change, ask) once; Lives in once per rule ID"],
  ["change-impact", "error", "a mechanism, component or decision has If you change it"],
  ["change-code", "error", "Lives in or Ask your agent names a code address (repo:path#symbol) on a mechanism or component when the set cites code, and on a concept or decision whose rule card has a code Source"],
  ["change-lives", "warning", "Lives in gives 2 addresses at most, then +N"],
  ["change-lives-id", "error", "a page with 2 rule IDs or more has one Lives in row per ID, the ID first"],
  ["change-long", "warning", "If you change it 20 words, Ask your agent 35 (French 24 and 42); never drop a fact to fit"],
  ["change-test", "error", "(--repo) a test cited in Change this contains a symbol of Lives in: copy the files that --uses <symbol> lists"],
  ["ask-id", "error", "(--repo) the ID that Ask your agent changes has its heading on this page"],
  ["change-decides", "error", "where change-code applies, Change this has a Decision point row: the function, route or check that applies the rule, as path#symbol; with --repo the symbol is in that file"],
  ["change-touches", "warning", 'a Decision point comes with an Also touches row: callers and tests, 5 at most, from --uses <symbol>, or "none"'],
  ["touches-uses", "warning", "(--repo) a file of Also touches does not contain the symbol of the Decision point: right for a guard on another path, else list the files of --uses <symbol>"],
  ["change-plain", "warning", "one sentence Example change comes before Ask your agent: the request is an example, never the current state"],
  ["change-today", "warning", "the Decision point row says, after its path#symbol, what that point checks today (each check, blocking or advisory)"],
  ["ask-decides", "warning", "Ask your agent names the symbol of the Decision point"],
  ["unknown-owner", "error", '(--repo) each owner ID has a document with "id: <ID>"'],
  ["repo-ids", "warning", '(--repo) an ID of the set already heads something else in the repo ("ID other name"). An ID born in the set, absent from the repo, is a note'],
  ["repo-prefix", "error", "(--repo) the repo prefix of a code address (repo:path) is the name of the --repo repository: its folder, its package.json name or its git remote"],
  ["repo-symbols", "warning", "(--repo) a symbol has no exact occurrence in the repo: a rename hides it"],
  ["id-undefined", "error", "an ID cited on a page or in outline.md has its heading on a written page, or sits on the row of a page not written yet (or, with --repo, occurs in the repo)"],
  ["checked-sha", "error", '"Checked <date> at <sha>" names the subject\'s commit: --commit <sha> for a copy, never the sha of the enclosing repository'],
  ["coverage-place", "error", "the coverage region lives on the Project review only"],
  ["map-code", "warning", "the home map holds no code path and no not-written line: code addresses go in outline.md ## Code, listed under the map by --write-nav (<!-- nav code -->)"],
  ["answer-kinds", "warning", "a mechanism, component or concept row answers each kind in its Answers column (kind #anchor, or kind n/a: reason). Mechanism: trigger, steps, sees, returns, edge-cases, excludes, mid-change, on-failure, limits, who (left-out reads as excludes, breaks-kept as on-failure, refused as edge-cases); sees, returns and edge-cases may repeat, one item per gesture or command. Component: where, in-out, depends, change-safely. Concept: is-isnt, example, seen-in"],
  ["answer-anchor", "error", "each #anchor of the Answers column exists on its page"],
  ["answer-form", "warning", "an answer anchor is a short form (table row, list item, card, heading), not a paragraph"],
  ["term-candidates", "warning", "a <kbd> word or a quoted label, a CamelCase word or a rule name, in the prose of 2 pages or more and not in ## Terms: add it to ## Terms and the glossary, or say it in plain words"],
  ["hub-first-visual", "warning", "a hub opens with a structure map of the area (set-facts), not a flow or steps"],
  ["link-twice", "warning", "a page links each item ID (#bil-r03) once, outside Change this"],
  ["render-missing", "warning", "(--render) each page has its images in render.json: a set of 15 pages or less renders whole"],
  ["render-overflow", "error", "(--render) no image scrolls sideways and no block spills out of the page column, closed <details> opened for the measure (overflowX in render.json, every width): wrap the code or shorten the label, then render again"],
  ["render-cut", "error", "(--render) no block clips its text (clipped in render.json, at 480 and every width): let the text wrap, shorten it, or split the block, then render again"],
  ["selftest", "error", "selftest.md exists (references/question-test.md): one ## Round N per question set, 4 rounds at most; each round has 10 question rows or more; each verdict right, partial, wrong or not covered; right only with every key (Keys x/x); a line \"Score: x/10 (independent)\" or \"Score: x/10 (not independent: reason)\" equal to the sum of the verdicts of its first full pass; each page#anchor of the Answer anchor and Fixed columns exists"],
  ["selftest-score", "warning", "the selftest finds gaps; it never says a set is ready. The indicative score (" + PREDICTION.name + ", its first pass) is a note: it ranks sets, it does not predict the blind score. After a round with a miss, fix the pages; a new round asks new questions on the same profile (4 at most). Not independent: a warning"],
  ["selftest-repeat", "error", "a question of an earlier round comes back only as Kind recheck, and only when that round missed it (not right): it checks the fix and never counts in the score"],
  ["selftest-coverage", "error", "each row cites, in a Coverage column, the ## Coverage row it tests by its number (C12: row 12 of the table, or its # column), after the question is written; \"outside Coverage\" is a gap (a warning): add the row at its anchor, or Not covered: reason"],
  ["selftest-keys", "warning", "each key has 3 points (Keys x/3), one on what is excluded, refused or kept; an exact name is worth 1 point at most; partial only when the core is right"],
  ["selftest-profile", "error", "each round asks 10 new questions on one profile (Kind column): 4 demand (the steps of a gesture, what an object holds and leaves out, the effect of a gesture, a refusal), 3 branch (a gesture of the path with one variant: limit ±1, double or split input, empty after a transition, concurrent arrival, lost source), 1 resume (a stop right after a saved step), 2 change (move a step check, borrow a gesture of the other mode, or fix a latent defect: where, a fix that keeps each mode, 3 test cases or more; defect counts as change). Rows of Kind input, state or problem: 2 questions at most. No saved state: a line \"n/a: resume — <why>\" moves its question to branch"],
  ["selftest-topic", "warning", "a new round tests new subjects: an answer anchor of an earlier round is a repeated subject (rechecks excepted); the author gets the anchors already tested"],
  ["selftest-family", "error", "a round whose grader is marked (same family) as the builder is not enough alone: the last two rounds need one grader of another family; when none is free, mark the round not independent"],
  ["selftest-roles", "error", "an independent round names its agents: \"Roles: author <a> · reader <r> · grader <g> · builder <b>\"; author, reader and grader are three fresh agents; the grader is neither the builder nor the author"],
  ["selftest-pages", "warning", "an answer of the selftest cites 2 pages at most: one anchor carries the whole short answer, with links to the detail"],
  ["vague-if", "warning", "\"when present\", \"if any\", \"may be\" (le cas échéant, éventuel) names the entry that creates the item, in <code>, or says \"created by\": else say for each part kept, cut (to how much) or removed"],
  ["edge-notice", "warning", "a refusal row that does not block names the function that computes the notice, in <code>, and says before or after the write (or the freeze)"],
  ["touches-entry", "error", "Also touches names the entries that pass through the Decision point (a command, a button, a route, in <code> or <kbd>), not only files; or says none"],
  ["tour-missing", "error", "a set with a mechanism page has a tour page: one real case, step by step"],
  ["home-code", "warning", "the home page holds no code path in its own text (the generated Where the code is excepted): name the part, and let its page give the address"],
  ["details-open", "error", "every <details> is closed by default (G2), Change this included: the page answers without opening it"],
  ["side-bar", "warning", "no block has a coloured bar on its left edge (border-left or border-inline-start of 3 px or more, an inset shadow; in set.css, a <style> or a style attribute): a tint, a dot, a full frame or nothing. An arrow drawn by ::before or ::after is fine. An old set.css: copy the one of the skill"],
  ["details-nested", "warning", "one closed block at a time: no <details> inside a <details>, no <dialog>. A second level is a page of its own"],
  ["mark-repeat", "warning", "a list or a table of 3 rows or more does not give the same state mark to every row: the normal state is silent, the mark is for the exception"],
  ["img-size", "warning", "an <img> has its width and height, or an aspect-ratio: nothing moves while the page opens"],
  ["render-path", "error", "(--render) the path bar takes 2 rows at most at 480 (pathRows of the 480 image in render.json) and shows the name of the current step: shorten the short names in outline.md, or use the set.css of the skill"],
  ["render-word", "error", "(--render) no word is cut inside (cuts in render.json): a <code> on 2 lines whose text fits on one line of the column is a cut, whatever the character; a short code word (24 characters at most, with - . _ /) cut anywhere, in a link or a node, is a cut: put it in <code>; set.css keeps a code whole and a node as wide as its longest code; a number splits between its digit groups (a plain space); an item ID (CHG-R05) and an option (--thread) never break"],
  ["code-wbr", "warning", "a <code> under 30 characters holds no <wbr>: a short name stays on one line (set.css keeps a code that fits whole)"],
  ["nobr-name", "warning", "a hyphenated term of ## Terms outside <code>, a heading or a glossary link sits in <span class=\"set-nobr\">: it never breaks at its hyphen"],
  ["heading-repeat", "error", "two pages never share an h2 (fixed headings excepted): a heading says the fact or asks the reader's question; a slot that repeats the steps is removed"],
  ["touches-doc", "error", "Also touches names each doc of the project that describes the behaviour today (path#anchor), when the page has owners; the files of --uses complete it"],
  ["edge-many", "warning", "more than 4 edge cases on a page go to a When it stops page (troubleshooting template) on the path: move them, never drop one"],
  ["slot-repeat", "warning", "In short, Check yourself and Remember hold a fact the steps lack: a slot whose numbers and code names (2 or more) all sit in the steps of the page repeats them; remove it, or give the missing fact"],
  ["defect-fix", "warning", "each section \"X can fail when Y\" and each troubleshooting case end with a Fix line: the function to change, the change in one sentence, the guard modes kept, 2 or 3 test cases"],
  ["coverage-start", "error", "the first entry row of ## Coverage cites the doc of the documented procedure it starts from, as path:line (README.md:42), in its Item"],
  ["coverage-branch", "warning", "each function a step or a Change this cites (a path#symbol, or f()) has its branch rows in ## Coverage: for each function the gesture calls (2 levels), one row per branch (if, return, except, merge loop), \"| branch | `f`: If X, Y | page#anchor |\", where the page says \"If X, Y.\" with the exact name; or Not covered: reason"],
  ["coverage-object", "error", "a Coverage row of Kind object sits under an h2 or h3 that asks the reader's question (it ends with ?), then one sentence: what goes in, what stays out, where it lives; a key fact is a sentence, never a label line (Aids:, Excludes:)"],
  ["refusal-cited", "warning", "each refusal seen on the path (a line \"Refusal: `code` \\\"message\\\" path:line\" in fact-audit.md, or a Coverage row of Kind refusal) is visible in the set, at its anchor when it has one, and its cause quotes the message word for word"],
  ["tour-steps", "warning", "a page of the path carries 2 actor steps of the tour at most (data-role you, person or agent): each step that creates an object or passes a gate links its own page on the path (target 700 words, 1 200 at most)"],
  ["heading-id", "error", "docs read finds a section by the slug of its heading: an h2 to h4 has the id of its slug (an item ID heading keeps its lower-case ID; fixed headings excepted)"],
  ["mode-final", "error", "with 2 mode rows or more in ## Coverage, a contrast table has one row per decision and a row \"final gesture\" (geste final); a step a mode lacks says none"],
  ["label-value", "error", "a li of ul.cr-list (outside Change this) and a p of a troubleshooting case hold one label and one value, each an element (<b>Cause</b> <span>…</span>), no loose text: the reader lays them out as a grid; a list of sentences is a bare ul"],
  ["coverage-inventory", "error", "each item of ## Inventory in questions.md (next to the set) has a Coverage row or a Not covered line with its reason"],
  ["entry-run", "error", "each Coverage entry has a Run: line in fact-audit.md (next to the set): Run: <command> → <seen>, each output field blocking or indicative, its function, its moment"],
  ["off-path", "error", "in a small set every fact page is on the Start path (glossary and troubleshooting excepted): put it on the path, merge it, or reduce it to a link"],
  ["cell-fragments", "warning", "a cell or a bullet with 3 colons or more is a list of fragments: write each outcome as a sentence, \"If X, Y.\""],
  ["exclusion-dest", "warning", "a sentence that says excluded, dropped, skipped, not kept or left out says where the item goes (goes to, stays in, moves to, →)"],
  ["case-rule", "warning", "the Cause of a troubleshooting card names the ID of the rule or decision behind it (REL-R01), or says \"no rule\""],
  ["summary-words", "warning", "a <summary> says in plain words what its closed block holds, with no code path: Change this and Sources of truth need their fixed heading only (a count, when written, equals the items); any other summary is a question, or says more than its title"],
  ["number-space", "warning", "a number with thousands has a non-breaking space (&nbsp; or U+202F), never a plain space: 3 600 never splits over two lines"],
  ["table-class", "warning", "a <table> has class cr-table, in a cr-table-wrap: its cells start with their key, the header hides on a narrow screen"],
  ["render-stale", "error", "(--render) a page is newer than render.json: its images are old; run render-set.mjs again"],
  ["orphan-page", "error", "a page off every path has a link from the home page (whole project: from the home page or its hub)"],
  ["mechanism-slots", "error", "a mechanism row answers screen and edge-cases in its Answers column (sees reads as screen). screen: the decision screen of each human decision (skip, read, aids), or n/a: no human decision. edge-cases: the refusal table, message · cause · action, visible, 4 rows at most"],
  ["edge-fold", "warning", "the edge-cases anchor is visible text, never in a closed <details>: a case that makes a gesture fail is read; a closed block holds repetitions only"],
  ["screen-parts", "error", "a decision screen (class set-screen) has its parts in reading order, each a data-key: skip (what the person can skip, folded, and why that is safe: how the screen knows it is unchanged or moved), read (what they really read, and each button), then aids (each aid and what it does not decide) only when the screen has one. Old keys read: folds as skip, shows and buttons as read"],
  ["decision-screen", "error", "a Coverage row of Kind decision (a human decision: a button, a choice on a screen) is covered on a page that holds a decision screen (class set-screen)"],
  ["coverage-name", "error", "a Coverage row of Kind entry, decision or mode gives the exact visible name in backticks (`slipway push`, `Approve`, `--mode fast`); each name is in the text at its anchor. No backticks: a warning"],
  ["coverage-mode", "error", "## Coverage has a row of Kind mode for each value of a switch read on the requested path (an option --x a|b, an environment variable, a settings file, a cache or session type, the origin of a message), each at its anchor; with no switch, one line \"Modes: none — <why>\""],
  ["coverage-option", "error", "a Not covered row never names an option or a value of a covered entry: give it a mode row and an anchor"],
  ["coverage-cause", "warning", "a covered problem row is one cause of the named symptom, with its effect: \"… so <fallback> is never reached\", or what the person sees; one row per cause (each guard that closes before the fallback, each endless wait, each repeat)"],
  ["tour-start", "error", "the first entry row of ## Coverage (the first command of the documented procedure, a reading included) is in the first step of the tour: Coverage lists the entries in the order of the procedure"],
  ["edge-lost", "error", "each edge case of outline.md ## Edge cases (- page.view.html: case; case) is on its page: at the word cap, split the page, never drop a case"],
  ["change-newtest", "error", "(--repo) a test file cited in Change this exists in the repo, or is written new test: <path> (a test to create, absent from the repo); never a command that cannot run"],
  ["summary-space", "warning", "a <summary> keeps a space between its title and the phrase after it: Edge cases (4) <span>…</span>"],
  ["coverage", "error", "outline.md has a Coverage table (Kind | Item | Covered in): one row per actor entry, in the order of the documented procedure, per human decision, per mode and per cause of a problem named in the request (Kind entry, decision, mode or problem), per input of a decision function (input, at its Input → result table of 4 rows at most), per persisted state of multi-step work (state, at the resume table; or \"States: none — why\") and per created object (object), covered in page.view.html#anchor that exists, or Not covered: reason. --write-nav lists the Not covered rows on the Project review and in Find"],
  ["coverage-state", "error", "## Coverage has a row of Kind state per persisted state of multi-step work, \"stop right after <X> → what comes back, the ID reused, the object awaited\", covered at the resume table; with no saved state, one line \"States: none — <why>\""],
  ["double-escape", "error", "the text shows no escaped entity (&amp;amp;, &amp;#39;; &amp;lt; outside code): write the character, or one entity"],
  ["cr-link", "warning", "a cr:// link leads nowhere outside the Hub: link a page of the set by its relative href; an owner outside the set is plain text with its path in <code> (docs/x.md#section)"],
  ["code-count", "error", "Where the code is (N): N is the number of addresses in the block; --write-nav writes it, never by hand (a hand-written block is a warning)"],
  ["model-spec", "error", "each <!-- model <id> --> ... <!-- /model --> block has its models/<id>.model.json, valid (references/models.md)"],
  ["model-stale", "error", "the drawing on the page is the one of its file: run --write-nav, never edit between the markers"],
  ["model-fact", "error", "each value in the facts of a model is in the card of the rule it names, and each rule it names has its heading in the set"],
  ["model-changed", "error", "a rule that a model shows changed since someone last read them together: read the rule, then each case of the model; fix the model; then --seen <model>"],
  ["model-css", "error", "a page with a model links model.css after set.css (copy templates/model.css)"],
  ["model-number", "warning", "a number in a model comes from its facts ({max}, {price*2}) or is listed in its examples"],
  ["model-size", "warning", "one mechanism per model: 8 working parts, 12 s a case, captions of 14 words, an end of 16; a text fits its part"],
  ["model-rule", "warning", "each case of a model names the rule that decides it"],
  ["model-none", "warning", "a mechanism page shows its mechanism with a model, or says why not in a comment: <!-- no model: reason -->"],
  ["model-unused", "warning", "each file of models/ is shown on a page"],
  ["model-cut", "error", "(--render) no text of a model leaves the drawing, covers another text or sits under the thing that moves, in the first font or in the spare one"],
  ["inshort-term", "warning", "In short uses no undefined term: a <code> name or a term of ## Terms links to its entry, or comes with its plain words in parentheses"],
];
// --help: the options SKILL.md leaves out
const HELP = `

  --write-nav            fill the nav regions from outline.md; it writes nothing outside them
  --repo <path>          check code addresses, symbols, owners and tests against the subject's repository
  --commit <sha>         the subject's commit, for a copy without .git ("Checked <date> at <sha>")
  --uses <symbol>        the files that use a symbol, for "Also touches" (with --repo)
  --render <folder>      read render.json of render-set.mjs
  --cites <ID>           the pages and the models that name an ID
  --seen <model|all>     record that you read a model next to the rules it shows (after a model-changed error)
  --stale <ref|recorded> pages whose sources changed since a ref or since their Checked line
  --against <ref>        renamed or removed files, headings and IDs since a ref
  --text <out>           the visible text of each page;  --json  the report as JSON
  --allow-placeholders   templates only
  --rules                every message code, its level and its fix
It imports Context Room's sectionRecords (CONTEXT_ROOM_SRC, a checkout above the script, its real path or the current folder, the context-room command on PATH, or the installed runtime); else exit 2.

render-set.mjs <set> --out <dir> [--only <page>] [--sample] [--runtime <path>]
  needs playwright-core (PLAYWRIGHT_CORE or upward) and its Chromium; a missing pinned revision takes the newest on disk
  (PLAYWRIGHT_BROWSERS_PATH, then the usual caches); a Context Room runtime (--runtime, CONTEXT_ROOM_RUNTIME or the installed one).
  It installs nothing: exit 2 prints what is missing.`;
// --rules also prints what the references leave out: the labels --write-nav writes, the colours and what the reader renders
const RULES_MORE = `
Labels (--write-nav writes them; the checker reads them; one language per set, in <html lang>)
  Frame          Home · Find · Glossary · Start path · Billing path | Accueil · Trouver · Glossaire · Parcours de départ · Parcours Facturation
  Fixed headings In short · Check yourself · Remember · Change this · Sources of truth · Checked | En bref · Testez-vous · À retenir · Pour changer ceci · Sources de vérité · Vérifié le
  Home           Runs on · Data · Learn the project · Find and change · Areas · Not written yet · Project review · Change this, page by page | Tourne sur · Données · Apprendre le projet · Trouver et modifier · Zones · Pas encore écrit · Révision du projet · Pour changer ceci, page par page
  Page blocks    Not here · What is easy to get wrong · You may think · In fact · Go deeper | Pas ici · Ce qu'on comprend souvent mal · On pourrait croire · En fait · Pour aller plus loin
  Hub            What the area holds · Common changes · Borders · Recent changes · Check this area · After this area you can | Ce que contient la zone · Changements fréquents · Frontières · Changements récents · Testez cette zone · Après cette zone, vous saurez
  Change this    Lives in · Decision point · Also touches · Depends on · If you change it · Example change · Ask your agent · Used by | Se trouve dans · Point de décision · Touche aussi · Dépend de · Si vous le changez · Exemple de changement · Demandez à votre agent · Utilisé par
  Other blocks   Exact cases · More in this area · Coverage · Answer first, then open · Not the same as · Explained in · Where the code is | Cas exacts · Plus dans cette zone · Couverture · Répondez d'abord, puis ouvrez · Différent de · Expliqué dans · Où est le code
  Find           Search a question, a section, an ID, a term · No results | Chercher une question, une section, un ID, un terme · Aucun résultat
  Rule card      If · Then · Otherwise · Why · Source · Also called | Si · Alors · Sinon · Pourquoi · Source · Aussi appelé
  Pager          Previous · Up · Next · Back to the hub | Précédent · Remonter · Suivant · Retour à la zone
  Notes, status  Rule · Watch · Example · Not verified · Simplified · ✓ Works · ○ Planned | Règle · Attention · Exemple · Non vérifié · Simplifié · ✓ Fonctionne · ○ Prévu
  Tags, marks    You · Agent · System · ✓ done · … waiting · ✕ stopped | Vous · Agent · Système · ✓ fait · … en attente · ✕ arrêté

Colours (set.css)
  you     blue #0072b2, filled round tag, solid edge     ok       ✓ green #0a7d5a, filled
  agent   amber #e69f00, hollow dashed tag, dashed edge  waiting  … grey, dotted, no fill
  system  slate #64748b, tinted square tag, solid edge   stopped  ✕ red #c62828, outline
  Each colour has a second sign (form, mark, word): the page stays clear in grey. No fourth hue.

What the reader renders
  cr-* classes get the theme styles. Your <style>, classes, style attributes and inline SVG are kept: use the theme variables
  (--cr-bg, --cr-text, --cr-muted, --cr-line, --cr-accent, --cr-secondary, --cr-positive, --cr-negative, --cr-code, --cr-radius, --cr-gap), never fixed colours.
  <img> shows data: images only. https: and mailto: links, iframe, object, embed, on* attributes and forms are removed. Scripts are off.
  Nothing depends on hover or animation. Under 760 px the grids become one column. set.css declares a plain fallback before each
  color-mix() and no layout depends on :has() (BOOX tablet, not verified): keep it so when you add a set class.

render-set.mjs: 4 images per page (1280, 480, grey, dark) and render.json: overflowX (page or a block wider than the column,
closed <details> opened for the measure), clipped (text cut inside a block), cuts (a word or a code cut mid-word), pathRows (rows of the path bar; 2 at most at 480).`;
if (args.includes("--help")) { console.log(USAGE + HELP); process.exit(0); }
if (args.includes("--rules")) { for (const [c, l, t] of RULES) console.log(c.padEnd(32) + l.padEnd(9) + t); console.log(RULES_MORE); console.log("\nOther messages say their fix in full. Exit 1 = errors, 2 = usage or setup."); process.exit(0); }
const flag = (n) => args.includes(n);
const opt = (n) => { const i = args.indexOf(n); if (i < 0) return null; const v = args[i + 1]; if (!v || v.startsWith("--")) { console.error(n + " needs a value\n" + USAGE); process.exit(2); } return v; };
const textOut = opt("--text"), CITES = opt("--cites"), STALE = opt("--stale"), REPO = opt("--repo"), AGAINST = opt("--against"), COMMIT = opt("--commit"), USES = opt("--uses"), RENDER = opt("--render"), SEEN = opt("--seen");
const folder = args.find((a, i) => !a.startsWith("--") && !VALUE_OPTS.includes(args[i - 1]));
if (!folder || !existsSync(folder)) { console.error(USAGE); process.exit(2); }
if (REPO && !existsSync(REPO)) { console.error("--repo: no such folder: " + REPO); process.exit(2); }
const JSON_OUT = flag("--json"), ALLOW_PH = flag("--allow-placeholders"), WRITE_NAV = flag("--write-nav");
const dir = resolve(folder);
const OUTLINE_FILE = join(dir, "outline.md");
const V3 = existsSync(OUTLINE_FILE);
if (WRITE_NAV && !V3) { console.error("--write-nav needs " + OUTLINE_FILE + " (format: references/small-set.md, templates/outline.md)"); process.exit(2); }

const TYPES = ["home", "hub", "tour", "concept", "mechanism", "component", "decision", "troubleshooting", "glossary", "find", "review"];
const NOTION = ["concept", "mechanism", "component", "decision"];
// labels by <html lang>: the checker reads them, --write-nav writes them
const LABELS = {
  en: {
    home: "Home", inShort: "In short", check: "Check yourself", remember: "Remember", sources: "Sources of truth",
    find: "Find", glossary: "Glossary", changeThis: "Change this", livesIn: "Lives in", askAgent: "Ask your agent", usedBy: "Used by",
    checkArea: "Check this area", exactCases: "Exact cases", areas: "Areas", startPath: "Start path", areaPath: (a) => a + " path",
    prev: "Previous", up: "Up", next: "Next", backToHub: "Back to the hub", backHome: "Back to home", pager: "Page sequence", crumb: "Breadcrumb",
    written: "written", partly: "partly", notYet: "not yet", pagesOf: (k, n) => k + " of " + n + " pages", notCovered: "Not covered", wholeProject: "Whole project",
    search: "Search a question, a section, an ID, a term", kinds: { question: "Questions", section: "Sections", id: "IDs", term: "Terms", symptom: "Symptoms" },
    types: { home: "Home", hub: "Hub", tour: "Tour", concept: "Concept", mechanism: "Mechanism", component: "Component", decision: "Decision", troubleshooting: "Troubleshooting", glossary: "Glossary", find: "Find", review: "Review" },
    should: /\bshould(?:n['’]t)?\b/i, shouldWord: '"should"',
    ask: /^In \S+#\S+(?: and \S+#\S+)?, change (?:[A-Z]{3}-[RSDF]\d{2}(?: ["“][^"”]+["”])? from .+ to .+?|(?![A-Z]{3}-[RSDF]\d{2}\b).+?)\.(?: Keep [^.]+\.)?(?: Then update \S+#\S+\.)? Check: .+$/,
    grammar: 'In <owner>#<section> and <path>#<symbol>, change <ID> from <A> to <B> (or: change <what>). Then update <page>#<id>. Check: <test command>.',
    ruleKeys: { if: "If", then: "Then", otherwise: "Otherwise", why: "Why", source: "Source" },
    changeKeys: { "lives-in": "Lives in", decides: "Decision point", touches: "Also touches", "depends-on": "Depends on", "used-by": "Used by", "if-change": "If you change it", plain: "Example change", ask: "Ask your agent" }, whereCode: "Where the code is", changeIndex: "Change this, page by page",
    colon: ": ", notWritten: "Not written yet", offPath: "Off the path", uncovered: "Questions not covered", duration: (n, m) => n + (n === 1 ? " page" : " pages") + ", about " + m + " min", filterArea: "Area", filterKind: "Show",
  },
  fr: {
    home: "Accueil", inShort: "En bref", check: "Testez-vous", remember: "À retenir", sources: "Sources de vérité",
    find: "Trouver", glossary: "Glossaire", changeThis: "Pour changer ceci", livesIn: "Se trouve dans", askAgent: "Demandez à votre agent", usedBy: "Utilisé par",
    checkArea: "Testez cette zone", exactCases: "Cas exacts", areas: "Zones", startPath: "Parcours de départ", areaPath: (a) => "Parcours " + a,
    prev: "Précédent", up: "Remonter", next: "Suivant", backToHub: "Retour à la zone", backHome: "Retour à l'accueil", pager: "Suite des pages", crumb: "Fil d'Ariane",
    written: "écrit", partly: "en partie", notYet: "pas encore", pagesOf: (k, n) => k + " pages sur " + n, notCovered: "Non couvert", wholeProject: "Tout le projet",
    search: "Chercher une question, une section, un ID, un terme", kinds: { question: "Questions", section: "Sections", id: "ID", term: "Termes", symptom: "Symptômes" },
    types: { home: "Accueil", hub: "Zone", tour: "Visite", concept: "Concept", mechanism: "Mécanisme", component: "Composant", decision: "Décision", troubleshooting: "Dépannage", glossary: "Glossaire", find: "Trouver", review: "Révision" },
    should: /\bdevr(?:ait|aient|ais|ions|iez)\b|\bil faudrait\b/i, shouldWord: '"devrait" or "il faudrait"',
    ask: /^Dans \S+#\S+(?: et \S+#\S+)?, change (?:[A-Z]{3}-[RSDF]\d{2}(?: «\s?[^»]+?\s?»)? de .+ à .+?|(?![A-Z]{3}-[RSDF]\d{2}\b).+?)\.(?: Garde [^.]+\.)?(?: Puis mets à jour \S+#\S+\.)? Vérifie ?: .+$/,
    grammar: "Dans <owner>#<section> et <chemin>#<symbole>, change <ID> de <A> à <B> (ou : change <quoi>). Puis mets à jour <page>#<id>. Vérifie : <commande de test>.",
    ruleKeys: { if: "Si", then: "Alors", otherwise: "Sinon", why: "Pourquoi", source: "Source" },
    changeKeys: { "lives-in": "Se trouve dans", decides: "Point de décision", touches: "Touche aussi", "depends-on": "Dépend de", "used-by": "Utilisé par", "if-change": "Si vous le changez", plain: "Exemple de changement", ask: "Demandez à votre agent" }, whereCode: "Où est le code", changeIndex: "Pour changer ceci, page par page",
    colon: "&nbsp;: ", notWritten: "Pas encore écrit", offPath: "Hors parcours", uncovered: "Questions non couvertes", duration: (n, m) => n + (n === 1 ? " page" : " pages") + ", environ " + m + " min", filterArea: "Zone", filterKind: "Afficher",
  },
};
// block -> types where it is required
const REQ = {
  crumb: ["hub", "tour", "concept", "mechanism", "component", "decision", "troubleshooting", "glossary", "find", "review"],
  guide: ["tour", "concept", "mechanism", "component", "decision", "troubleshooting"],
  inShort: ["home", "hub", "tour", "concept", "mechanism", "component", "decision", "troubleshooting"],
  check: [],
  remember: [],
  sources: ["home", "hub", "tour", "concept", "mechanism", "component", "decision", "troubleshooting"],
};
const BANNED_TITLES = ["overview", "introduction", "details", "architecture", "misc", "aperçu", "apercu", "détails"];
const BANNED_LINKS = ["here", "click here", "read more", "ici"];
// visual language: who acts (person = alias of you), state of a fact, word budget of the main content.
// The values a page may use are the ones its stylesheet styles ([data-role=X], [data-state=X]); these lists are the
// fallback when no stylesheet is found.
const ROLES = ["you", "person", "agent", "system"], STATES = ["ok", "waiting", "stopped"];
// caps (French x1.2): words per rule cell, In short, Change this rows; own IDs per page type
const CAP = { cell: 15, why: 12, answer: 35, impact: 20, ask: 35 };
const capOf = (k, lang) => Math.round(CAP[k] * (lang === "fr" ? 1.2 : 1));
const RULE_CAP = { concept: ["R", 2], mechanism: ["R", 3], component: ["R", 3], decision: ["D", 1] };
const CLOSED = { en: /(?<![\p{L}\p{N}])(only|never|always|all|the two|none)(?![\p{L}\p{N}])/iu, fr: /(?<![\p{L}\p{N}])(seul|seule|seuls|seules|jamais|toujours|tous|toutes|les deux|aucun|aucune)(?![\p{L}\p{N}])/iu };
const SIMPLIFIED = /Simplified\s?:|Simplifié\s?:/i;
const RULE_KEYS = ["if", "then", "otherwise", "why", "source"];
const CHANGE_KEYS = ["lives-in", "decides", "fix", "touches", "depends-on", "used-by", "if-change", "plain", "ask"];
// the kinds of question a notion page answers, one anchor each (outline.md, Answers column)
const ANSWER_KINDS = { mechanism: ["trigger", "steps", "screen", "returns", "edge-cases", "excludes", "mid-change", "on-failure", "limits", "who"], component: ["where", "in-out", "depends", "change-safely"], concept: ["is-isnt", "example", "seen-in"] };
const EXCEPT = { en: /(?<![\p{L}\p{N}])(except|unless|but not|apart from|other than)(?![\p{L}\p{N}])/iu, fr: /(?<![\p{L}\p{N}])(sauf|hormis|excepté|à part|à moins)(?![\p{L}\p{N}])/iu };
const Q_KINDS = { learn: "learn", find: "find", change: "change", apprendre: "learn", trouver: "find", changer: "change" };
const SET_VISUAL = new Set(["set-model", "set-flow", "set-fork", "set-facts", "set-steps", "set-track", "set-wire"]);
const BUDGET = V3 ? { home: 180, hub: 220, tour: 320, concept: 260, mechanism: 380, component: 260, decision: 290 } : { home: 180, hub: 180, tour: 320, concept: 260, mechanism: 380, decision: 290 };
// words open on the screen, closed blocks closed (French x 1.2); lookup pages (glossary, Find, troubleshooting) are not read from top to bottom
const OPEN_AIM = { home: 170, hub: 220, tour: 240, concept: 220, component: 200, decision: 220, mechanism: 400 };
const ENTRY_BUDGET = { glossary: 35, troubleshooting: 55 };
const TYPE_WORDS = { home: "home", "home page": "home", hub: "hub", tour: "tour", concept: "concept", mechanism: "mechanism", component: "component", decision: "decision", troubleshooting: "troubleshooting", glossary: "glossary", find: "find", review: "review", accueil: "home", zone: "hub", visite: "tour", "mécanisme": "mechanism", composant: "component", "décision": "decision", "dépannage": "troubleshooting", glossaire: "glossary", trouver: "find", "révision": "review" };
const ID_RE = /^[A-Z]{3}-[RSDF][0-9]{2}$/, ID_ANY = /\b[A-Z]{3}-[RSDF][0-9]{2}\b/g, CODE_RE = /^[A-Z]{3}$/;
// a code address: repo:path/file.ext#symbol, or path/file.ext#symbol without the repo (not .md, not .html)
const CODE_ADDR = /^(?:([A-Za-z0-9][\w.-]*):)?((?:[\w.@-]+\/)*[\w.@-]+\.[A-Za-z0-9]+|(?:[\w.@-]+\/)*(?:s?bin|scripts?|cmd)\/[\w.@-]+)(?:#([\w$.-]+))?$/;
const PAGE_ADDR = /(?<![\w./-])([a-z0-9][\w.-]*\.view\.html)(?:#([\w-]+))?/gi;
// an owner address written as text: docs/billing.md#invoices (resolved with --repo)
const MD_ADDR = /(?<![\w./:-])((?:[\w.@-]+\/)*[\w.@-]+\.md)#([\w-]+)/g;
// the Sources line: "Checked 2026-12-16 at 74f21e4" (French: "Vérifié le 2026-12-16 à 74f21e4")
const CHECKED = /(?:Checked(?:\s+on)?|Vérifié\s+le)\s+(\d{4}-\d{2}-\d{2})\s+(?:at|à)\s+([0-9a-f]{7,40})\b/i;
const NOT_COVERED = /^(not covered|non couvert)$/i;
const EMPTY_ROW = /^(nothing|none|n\/a|rien|aucun|aucune|—|-)(\s|\.|$)/i;
const VISUAL_RE = /^cr-(diagram-scroll|metrics|kpi-grid|stat-strip|scorecard|progress-list|bullet-chart|gauge|ring|delta-grid|status-summary|comparison|before-after|pros-cons|decision-matrix|feature-matrix|quadrant|spectrum|ranking|benchmark|distribution|bar-chart|grouped-bars|stacked-bar|diverging-bars|lollipop-chart|dot-plot|histogram|sparkline|heatmap|waterfall|timeline|roadmap|swimlane)$/;
const KNOWN_CR = new Set("cr-actor-sequence cr-affinity-group cr-affinity-groups cr-analogy-bridge cr-analogy-link cr-analogy-row cr-analogy-side cr-answer cr-architecture-layer cr-architecture-layers cr-argument-branches cr-argument-claim cr-argument-map cr-argument-side cr-badge cr-balance-center cr-balance-side cr-bar-chart cr-bar-fill cr-bar-group cr-bar-track cr-before-after cr-benchmark cr-benchmark-row cr-benchmark-track cr-branching-decision cr-bullet cr-bullet-chart cr-bullet-track cr-callout cr-card cr-causal-chain-map cr-causal-loop cr-cause-effect cr-cause-node cr-change-arrow cr-chart-label cr-chart-row cr-claim cr-claim-evidence cr-cluster cr-cluster-map cr-cluster-tag cr-cluster-tags cr-comparison cr-concept-arrow cr-concept-context cr-concept-core cr-concept-map cr-concept-spotlight cr-correction cr-cycle cr-cycle-step cr-decision-branch cr-decision-branches cr-decision-matrix cr-decision-root cr-decision-row cr-decision-tree cr-definition-anatomy cr-definition-part cr-definition-parts cr-definition-term cr-delta cr-delta-grid cr-dependency-branch cr-dependency-branches cr-dependency-chain cr-dependency-map cr-dependency-node cr-dependency-root cr-diagram cr-diagram-boundary cr-diagram-edge cr-diagram-group cr-diagram-junction cr-diagram-lane cr-diagram-legend cr-diagram-node cr-diagram-note cr-diagram-scroll cr-distribution cr-distribution-range cr-distribution-row cr-distribution-track cr-diverging-bars cr-diverging-fill cr-diverging-row cr-diverging-side cr-dot cr-dot-plot cr-dot-row cr-dot-track cr-ecosystem-core cr-ecosystem-map cr-ecosystem-ring cr-entity cr-evidence cr-evidence-list cr-example-nonexample cr-example-side cr-feature-matrix cr-feedback-loop cr-flow cr-footer cr-funnel cr-funnel-step cr-gauge cr-gauge-head cr-gauge-track cr-grid cr-grid-3 cr-grouped-bars cr-header cr-heatmap cr-heatmap-cell cr-histogram cr-histogram-bar cr-hub cr-hub-spoke cr-hypothesis cr-hypothesis-test cr-index-group cr-influence-map cr-influence-node cr-influence-row cr-influence-sign cr-insight-ladder cr-insight-step cr-ipo cr-ipo-stage cr-kicker cr-knowledge-index cr-kpi cr-kpi-grid cr-layered-model cr-list cr-logic-chain cr-logic-node cr-lollipop-chart cr-lollipop-row cr-lollipop-track cr-loop-node cr-map-node cr-matrix-cell cr-matrix-map cr-metric cr-metrics cr-misconception cr-misconception-correction cr-model-layer cr-nested-scopes cr-option cr-overlap-center cr-overlap-circle cr-overlap-map cr-page cr-principle-stack cr-problem cr-problem-solution cr-progress cr-progress-fill cr-progress-list cr-progress-track cr-pros-cons cr-pyramid cr-pyramid-step cr-quadrant cr-quadrant-cell cr-question cr-question-answer cr-ranking cr-ranking-bar cr-reasoning-map cr-relationship-label cr-relationship-node cr-relationship-pairs cr-relationship-row cr-ring cr-roadmap cr-roadmap-grid cr-roadmap-item cr-roadmap-label cr-roadmap-lane cr-roadmap-period cr-scope cr-score cr-score-grade cr-scorecard cr-section cr-sequence-actor cr-sequence-lifeline cr-sequence-message cr-solution cr-sparkline cr-sparkline-bar cr-spectrum cr-spectrum-labels cr-spectrum-point cr-spectrum-track cr-spoke cr-stacked-bar cr-stacked-segment cr-stat cr-stat-strip cr-status cr-status-board cr-status-column cr-status-item cr-status-summary cr-step cr-swimlane cr-swimlane-item cr-swimlane-row cr-swimlane-track cr-system-core cr-system-landscape cr-system-map cr-system-side cr-table cr-table-wrap cr-taxonomy cr-taxonomy-group cr-test-evidence cr-test-side cr-test-verdict cr-timeline cr-timeline-item cr-topic-item cr-topic-items cr-topic-lane cr-topic-lanes cr-tradeoff-balance cr-tree cr-vis-label cr-vis-note cr-vis-value cr-waterfall cr-waterfall-bar".split(" "));
for (const c of ["cr-page","cr-header","cr-kicker","cr-badge","cr-section","cr-footer","cr-answer","cr-grid","cr-grid-3","cr-card","cr-option","cr-flow","cr-step","cr-list","cr-callout","cr-table-wrap","cr-table"]) KNOWN_CR.add(c);
const VOID = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
const RAW = new Set(["script", "style", "template"]);
// table cells are not blocks: the app joins them with spaces, a row per line
const BLOCK = new Set("address article aside blockquote body dd details div dl dt fieldset figcaption figure footer form header hr li main nav ol p pre section summary table tbody tfoot thead tr ul".split(" "));
const NAV_OPEN = /^<!--\s*nav\s+([a-z-]+)\s*-->$/i, NAV_CLOSE = /^<!--\s*\/nav\s*-->$/i;
const MODEL_OPEN = /^<!--\s*model\s+([a-z0-9-]+)\s*-->$/, MODEL_CLOSE = /^<!--\s*\/model\s*-->$/;
const REGION = /<!--\s*nav\s+([a-z-]+)\s*-->([\s\S]*?)<!--\s*\/nav\s*-->/gi;
const REGION_NAMES = ["frame", "pager", "hub", "areas", "code", "changes", "coverage", "find", "used-by", "legend", "duration", "start"];
// nav markers pair up: open, close, open, close. No region inside a region, a name once per page.
function navMarkerProblems(raw) {
  const probs = [], names = new Set();
  let open = null;
  for (const m of raw.matchAll(/<!--[\s\S]*?-->/g)) {
    const o = m[0].match(NAV_OPEN);
    if (o) {
      const n = o[1].toLowerCase();
      if (open) probs.push("<!-- nav " + n + " --> opens inside the " + open + " region (a <!-- /nav --> is missing)");
      if (names.has(n)) probs.push("region " + n + " occurs twice");
      names.add(n); open = n; continue;
    }
    if (NAV_CLOSE.test(m[0])) { if (!open) probs.push("a <!-- /nav --> closes no region"); open = null; }
  }
  if (open) probs.push("region " + open + " has no <!-- /nav -->");
  return probs;
}
// model markers pair up too
function modelMarkerProblems(raw) {
  let open = null; const probs = [];
  for (const m of raw.matchAll(/<!--[\s\S]*?-->/g)) {
    const o = m[0].match(MODEL_OPEN);
    if (o) { if (open) probs.push("model " + open + " has no <!-- /model -->"); open = o[1]; } else if (MODEL_CLOSE.test(m[0])) { if (!open) probs.push("a <!-- /model --> closes no model"); open = null; }
  }
  return open ? [...probs, "model " + open + " has no <!-- /model -->"] : probs;
}
// authored blocks inside a region mean the markers are wrong: --write-nav refuses to replace them
function unsafeInner(name, inner) {
  const bad = name === "find" ? /<h1\b|<\/?main\b|<header\b|<footer\b|<!--\s*\/?nav\b/i : /<h[1-6]\b|<\/?main\b|<header\b|<footer\b|<section\b|<!--\s*\/?nav\b/i;
  const m = inner.match(bad);
  return m ? "region " + name + " holds " + m[0] + "…: authored content inside nav markers" : null;
}

// ---- parser: small DOM, enough for well-formed pages. Nodes between nav markers get gen = true (generated).
function parse(html) {
  const root = { tag: "#root", attrs: {}, children: [], parent: null };
  let cur = root, gen = 0;
  const re = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|[^<]+|</gi;
  let m;
  while ((m = re.exec(html))) {
    const s = m[0];
    if (s.startsWith("<!--")) { if (NAV_OPEN.test(s) || MODEL_OPEN.test(s)) gen++; else if (NAV_CLOSE.test(s) || MODEL_CLOSE.test(s)) gen = Math.max(0, gen - 1); continue; }
    if (/^<!doctype/i.test(s)) continue;
    if (!m[2]) { cur.children.push({ text: s, parent: cur, gen: gen > 0 }); continue; }
    const tag = m[2].toLowerCase();
    if (m[1]) {
      let n = cur; while (n && n.tag !== tag) n = n.parent;
      if (n && n.parent) cur = n.parent;
      continue;
    }
    const attrs = {};
    const ar = /([^\s=/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
    let a; while ((a = ar.exec(m[3]))) attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? "";
    const node = { tag, attrs, children: [], parent: cur, gen: gen > 0 };
    cur.children.push(node);
    if (RAW.has(tag)) { const end = html.toLowerCase().indexOf("</" + tag, re.lastIndex); if (end < 0) break; node.raw = html.slice(re.lastIndex, end); re.lastIndex = html.indexOf(">", end) + 1 || html.length; continue; }
    if (!VOID.has(tag) && !m[3].trimEnd().endsWith("/")) cur = node;
  }
  return root;
}
const decode = (s) => s.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// a cell of outline.md: `name` becomes <code>name</code>
const escMd = (s) => esc(s).replace(/`([^`]+)`/g, (m, x) => "<code>" + x + "</code>");
const isEl = (n) => !!n.tag;
const classes = (n) => (n.attrs.class || "").split(/\s+/).filter(Boolean);
const hasClass = (n, c) => classes(n).includes(c);
function walk(n, fn) { for (const c of n.children || []) { if (isEl(c)) { fn(c); walk(c, fn); } } }
const all = (root, pred) => { const out = []; walk(root, (n) => pred(n) && out.push(n)); return out; };
const ancestor = (n, pred) => { for (let p = n.parent; p; p = p.parent) if (p.tag && pred(p)) return p; return null; };
const textOf = (n) => n.text !== undefined ? n.text : n.children.map(textOf).join("");
const authoredText = (n) => n.gen ? "" : n.text !== undefined ? n.text : n.children.map(authoredText).join("");
const norm = (s) => decode(s).replace(/\s+/g, " ").trim();
const slug = (s) => norm(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const isEmpty = (s) => !s || /^[—–-]$/.test(s.trim());
const safeDecode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
// One counting rule (D3). A word = a run of non-space characters with a letter or a digit.
// Hidden answers (details under Check yourself / Check this area, every details of the review page) carry answer = true.
const wordCount = (s) => (norm(s).match(/\S*[\p{L}\p{N}]\S*/gu) || []).length;
function markAnswers(root, L, type) {
  const secs = type === "review" ? [root] : all(root, (n) => n.tag === "h2" && [L.check, L.checkArea].includes(norm(textOf(n)))).map((h) => h.parent);
  for (const s of secs) for (const d of all(s, (n) => n.tag === "details")) d.answer = true;
}
// text as words: an inline tag (<wbr>, <b>, <code>) joins without a space, so it never splits a word (v3.13)
const INLINE = new Set("a abbr b cite code em i kbd mark q s small span strong sub sup time u var wbr".split(" "));
function flowText(n, skip) {
  if (n.text !== undefined) return n.text;
  if (skip(n)) return " ";
  const kids = n.tag === "details" && n.answer ? n.children.filter((c) => !(isEl(c) && c.tag !== "summary")) : n.children, s = INLINE.has(n.tag) ? "" : " ";
  return s + kids.map((c) => flowText(c, skip)).join("") + s;
}
const cellKey = (x) => hasClass(x, "set-key") && !!x.parent && x.parent.tag === "td"; // hidden on wide screens
// words a reader sees: no nav, no generated block, no hidden answer (the 900 / 1 200 limits); a lone ":" or "«" is no word
function visibleWords(n) { return wordCount(flowText(n, (x) => x.gen || x.tag === "nav" || cellKey(x))); }
// words open on the screen: the same count, with every closed block closed (reading time and the open-words aim)
function openWords(n) { return wordCount(flowText(n, (x) => x.gen || x.tag === "nav" || cellKey(x) || (x.tag !== "summary" && !!x.parent && x.parent.tag === "details"))); }
const textNoLinks = (n) => n.text !== undefined ? n.text : n.tag === "a" ? "" : n.children.map(textNoLinks).join("");
// words of the main content (the budget): all visible words, rule cards and link cards included, except generated
// blocks, nav, every footer (Sources, Checked, pager), Change this (section.set-change), rule Source rows,
// the key that starts a table cell (hidden on wide screens) and hidden answers
function contentWords(n) {
  // lists of cases, tables and code pointers are left out: the budget counts prose, never the cases (D8)
  return wordCount(flowText(n, (x) => x.gen || ["nav", "footer", "ul", "table", "code", "pre"].includes(x.tag) || hasClass(x, "set-change") || x.attrs["data-key"] === "source" || (hasClass(x, "set-key") && x.parent && x.parent.tag === "td")));
}
// words of a keyed row (rule cell, Change this row): the key and the state mark glyphs left out
const rowWords = (n) => wordCount(n.children.filter((c) => !(isEl(c) && hasClass(c, "set-key"))).map(textOf).join(" "));
// text as an agent receives it (documentation.mjs searchableHtml): cells joined by spaces, a row per line
function extractText(root) {
  let out = "";
  const go = (n) => {
    if (n.text !== undefined) { out += decode(n.text); return; }
    if (n.tag && /^h[1-6]$/.test(n.tag)) { out += "\n# "; n.children.forEach(go); out += "\n"; return; }
    if (n.tag === "a" && (n.attrs.href !== undefined || n.attrs["data-cr-document"])) {
      n.children.forEach(go);
      const h = (n.attrs.href || "").trim(), cr = n.attrs["data-cr-document"];
      out += " [-> " + ((!h || h === "#") && cr ? "cr://" + cr : h) + "]";
      return;
    }
    n.children.forEach(go);
    out += BLOCK.has(n.tag) ? "\n" : " ";
  };
  go(root);
  return out.split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n") + "\n";
}
const git = (cwd, a) => execFileSync("git", ["-C", cwd, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
const gitTry = (cwd, a) => { try { return git(cwd, a); } catch { return null; } };
// the names a code address may give as its repo prefix: the --repo folder, its git top folder, its package.json name, its origin remote
let repoNamesMemo = null;
function repoNames() {
  if (repoNamesMemo) return repoNamesMemo;
  const root = resolve(REPO), names = [basename(root)];
  const top = gitTry(root, ["rev-parse", "--show-toplevel"]); if (top) names.push(basename(top.trim()));
  try { const n = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).name; if (n) names.push(String(n).replace(/^@[^/]+\//, "")); } catch { /* none */ }
  const url = gitTry(root, ["remote", "get-url", "origin"]); if (url) names.push(basename(url.trim()).replace(/\.git$/, ""));
  return (repoNamesMemo = [...new Set(names.filter(Boolean))]);
}

// ---- outline.md: the one source of structure (v3)
// ## Pages table: Area | Code | Path order | Page | Type | Question | IDs | depends_on
// ## ID registry table: ID | Name | Status | Retired | Replaced by
// ## Moves table (optional): Page | Born | Now | Date
// ## Not covered (optional): one bullet per topic the set does not cover
// ## Questions table: Question | Kind (learn, find, change) | Target (page.view.html#id or Not covered)
// ## Terms (optional): "- term, other form -> glossary-id"
function cells(line) { return line.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").trim()); }
const list = (s) => isEmpty(s) ? [] : s.split(/[,;]/).map((x) => x.replace(/`/g, "").trim()).filter((x) => x && !isEmpty(x));
function readOutline(text) {
  const out = { rows: [], registry: [], moves: [], notCovered: [], questions: [], terms: [], code: [], cited: [], coverage: [], edges: [], errors: [], hasPages: false, hasQuestions: false, hasCoverage: false, hasSelfTest: false };
  const lines = text.split(/\r?\n/);
  let section = "";
  for (let i = 0; i < lines.length; i++) {
    const h = lines[i].match(/^#{1,6}\s+(.*)$/);
    if (h) { section = h[1].trim().toLowerCase(); if (/^(self-test|auto-test|autotest)\b/.test(section)) out.hasSelfTest = true; continue; }
    // ## Coverage: "Modes: none — <why>" when the requested path reads no switch
    const mn = /^(coverage|couverture)\b/.test(section) && lines[i].match(/^\s*(?:[-*]\s*)?\**modes?\**\s*:\s*(none|aucun)\b\s*[—–:-]*\s*(.*)$/i);
    if (mn) { out.modesNone = { line: i + 1, reason: mn[2].trim() }; continue; }
    const sn = /^(coverage|couverture)\b/.test(section) && lines[i].match(/^\s*(?:[-*]\s*)?\**(?:states?|états?)\**\s*:\s*(none|aucun)\b\s*[—–:-]*\s*(.*)$/i);
    if (sn) { out.statesNone = { line: i + 1, reason: sn[2].trim() }; continue; }
    if (/^not covered|^non couvert/.test(section) && /^\s*[-*]\s+\S/.test(lines[i])) { out.notCovered.push(lines[i].replace(/^\s*[-*]\s+/, "").trim()); continue; }
    // ## Terms: "- term, other form -> glossary-id"
    if (/^terms\b|^termes\b/.test(section) && /^\s*[-*]\s+\S/.test(lines[i])) {
      const tm = lines[i].match(/^\s*[-*]\s+(.+?)\s*(?:->|→)\s*`?#?([\w-]+)`?\s*$/);
      if (!tm) out.errors.push("outline.md line " + (i + 1) + ': term-entry: write a term as "- term, other form -> glossary-id"');
      else out.terms.push({ line: i + 1, forms: tm[1].split(",").map((s) => s.replace(/`/g, "").trim()).filter(Boolean), id: tm[2] });
      continue;
    }
    // ## Edge cases: "- page.view.html: case; case" (each case must stay on its page: edge-lost)
    if (/^edge cases\b|^cas limites\b/.test(section) && /^\s*[-*]\s+\S/.test(lines[i])) {
      const em = lines[i].match(/^\s*[-*]\s+`?([\w.-]+\.view\.html)`?\s*:\s*(.+)$/);
      if (!em) out.errors.push("outline.md line " + (i + 1) + ': edge-lost: write an edge case line as "- page.view.html: case; case"');
      else out.edges.push({ line: i + 1, file: em[1], cases: em[2].split(";").map((s) => s.trim()).filter(Boolean) });
      continue;
    }
    // ## Code: "- <area code or name>: repo:path, repo:path" (listed under the home map by --write-nav)
    if (/^code\b/.test(section) && /^\s*[-*]\s+\S/.test(lines[i])) {
      const cm = lines[i].match(/^\s*[-*]\s+(.+?)\s*:\s+(.+)$/);
      if (!cm) out.errors.push("outline.md line " + (i + 1) + ': write a code line as "- <area code or name>: repo:path"');
      else out.code.push({ line: i + 1, key: cm[1].replace(/`/g, "").trim(), addrs: cm[2].split(/,\s*/).map((s) => s.replace(/`/g, "").trim()).filter(Boolean) });
      continue;
    }
    if (!lines[i].trim().startsWith("|")) { for (const m of lines[i].match(ID_ANY) || []) out.cited.push({ id: m, line: i + 1 }); continue; }
    const head = cells(lines[i]).map((c) => c.toLowerCase());
    if (!lines[i + 1] || !/^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) continue;
    const rows = [];
    let j = i + 2;
    for (; j < lines.length && lines[j].trim().startsWith("|"); j++) rows.push({ line: j + 1, c: cells(lines[j]) });
    const col = (r, name) => { const k = head.indexOf(name); return k >= 0 ? (r.c[k] ?? "") : ""; };
    const where = (r) => "outline.md line " + r.line + ": ";
    if (head.includes("path order") && head.includes("page") && head.includes("type")) {
      out.hasPages = true;
      for (const need of ["area", "code", "path order", "page", "type", "question", "ids", "depends_on"]) if (!head.includes(need)) out.errors.push("outline.md line " + (i + 1) + ": the Pages table has no " + need + " column");
      for (const r of rows) {
        const pageCell = col(r, "page");
        const fm = pageCell.match(/`([^`]+)`\s*(.*)$/) || pageCell.match(/^(\S+\.view\.html)\s*(.*)$/);
        const row = { line: r.line, area: isEmpty(col(r, "area")) ? "" : col(r, "area"), code: isEmpty(col(r, "code")) ? "" : col(r, "code"),
          pathCell: col(r, "path order"), file: fm ? fm[1].trim() : "", short: fm ? fm[2].trim() : "", type: col(r, "type").toLowerCase(),
          question: col(r, "question"), ids: list(col(r, "ids")), deps: list(col(r, "depends_on")), path: null, answers: [] };
        // Answers: "kind #anchor; kind n/a: reason"
        for (const item of isEmpty(col(r, "answers")) ? [] : col(r, "answers").split(";").map((s) => s.replace(/`/g, "").trim()).filter(Boolean)) {
          const am = item.match(/^([a-z][a-z-]*)\s*:?\s*(?:#([\w-]+)|(n\/a\b.*))$/i);
          if (!am) out.errors.push(where(r) + 'answer-kinds: "' + item + '": write kind #anchor or kind n/a: reason');
          else row.answers.push({ kind: ({ "left-out": "excludes", "breaks-kept": "on-failure", refused: "edge-cases", sees: "screen" })[am[1].toLowerCase()] || am[1].toLowerCase(), anchor: am[2] || null });
        }
        if (!row.file || !row.file.endsWith(".view.html")) { out.errors.push(where(r) + 'Page must read "`file.view.html` Short name"'); continue; }
        if (!row.short) out.errors.push(where(r) + "page " + row.file + " has no short name after the file name");
        else if (row.short.split(/\s+/).length > 4) out.errors.push(where(r) + 'short name "' + row.short + '" has more than 4 words (it shows in the frame)');
        if (!TYPES.includes(row.type)) out.errors.push(where(r) + "unknown type " + row.type + " (use " + TYPES.join(", ") + ")");
        if (row.code && !CODE_RE.test(row.code)) out.errors.push(where(r) + "area code " + row.code + " is not 3 capital letters");
        if (row.code && !row.area) out.errors.push(where(r) + "area code " + row.code + " has no area name");
        if (!row.code && row.area) out.errors.push(where(r) + "area " + row.area + " has no code");
        if (!row.question) out.errors.push(where(r) + "no question for " + row.file);
        const paths = isEmpty(row.pathCell) ? [] : row.pathCell.split(/[,;]/).map((s) => s.trim()).filter(Boolean);
        if (paths.length > 1) out.errors.push(where(r) + row.file + " is on " + paths.length + " paths (" + row.pathCell + "): a page sits on one path at most");
        if (paths.length) {
          const pm = paths[0].match(/^(start|[A-Z]{3})\s+(\d+)$/i);
          if (!pm) out.errors.push(where(r) + 'path order "' + paths[0] + '": write "Start <n>" or "<CODE> <n>"');
          else row.path = { name: /^start$/i.test(pm[1]) ? "Start" : pm[1], k: +pm[2] };
        }
        for (const id of row.ids) if (!ID_RE.test(id)) out.errors.push(where(r) + "badly formed ID " + id + " (" + ID_RE.source + ")");
        out.rows.push(row);
      }
    } else if (head.includes("id") && head.includes("status")) {
      for (const r of rows) {
        const e = { line: r.line, id: col(r, "id").replace(/`/g, ""), name: col(r, "name"), status: col(r, "status").toLowerCase(), retired: col(r, "retired"), replacedBy: col(r, "replaced by") };
        if (!ID_RE.test(e.id)) out.errors.push(where(r) + "badly formed ID " + e.id + " (" + ID_RE.source + ")");
        if (!["active", "retired"].includes(e.status)) out.errors.push(where(r) + "status of " + e.id + " must be active or retired");
        if (e.status === "retired" && !/^\d{4}-\d{2}-\d{2}$/.test(e.retired)) out.errors.push(where(r) + "retired ID " + e.id + " has no retired date (YYYY-MM-DD)");
        out.registry.push(e);
      }
    } else if (head.includes("question") && head.includes("kind") && head.includes("target")) {
      // ## Questions table: Question | Kind | Target
      out.hasQuestions = true;
      for (const r of rows) { out.questions.push({ line: r.line, question: col(r, "question"), kind: col(r, "kind").toLowerCase(), target: col(r, "target").replace(/`/g, "").trim() }); for (const m of r.c.join(" ").match(ID_ANY) || []) out.cited.push({ id: m, line: r.line }); }
    } else if (head.includes("covered in") || head.includes("couvert dans")) {
      // ## Coverage table: Kind (entry, problem) | Item | Covered in (page.view.html#anchor or Not covered: reason)
      out.hasCoverage = true;
      for (const r of rows) {
        const kind = (col(r, "kind") || col(r, "type")).toLowerCase(), where = (col(r, "covered in") || col(r, "couvert dans")).replace(/`/g, "").trim();
        const nc = where.match(/^(?:not covered|non couvert)\s*:?\s*(.*)$/i);
        out.coverage.push({ line: r.line, kind: ({ entry: "entry", "entrée": "entry", entree: "entry", decision: "decision", "décision": "decision", mode: "mode", problem: "problem", "problème": "problem", probleme: "problem", input: "input", state: "state", "état": "state", etat: "state", object: "object", objet: "object", branch: "branch", branche: "branch", refusal: "refusal", refus: "refusal" })[kind] || null, id: /^C\d+$/i.test(col(r, "#")) ? col(r, "#").toUpperCase() : "C" + (out.coverage.length + 1), rawKind: kind, item: col(r, "item") || col(r, "élément") || col(r, "element"), where, notCovered: nc ? nc[1].trim() || null : undefined });
      }
    } else if (head.includes("born")) {
      for (const r of rows) out.moves.push({ line: r.line, file: col(r, "page").replace(/`/g, "").trim(), born: col(r, "born"), now: col(r, "now"), date: col(r, "date") });
    }
    i = j - 1;
  }
  if (!out.hasPages) out.errors.push("outline.md: no Pages table (columns: Area | Code | Path order | Page | Type | Question | IDs | depends_on)");
  return out;
}

// ---- load pages
function parseDeps(t) {
  const m = t.match(/depends_on:\s*\[([^\]]*)\]/);
  if (m) return m[1].split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
  const out = [], lines = t.split(/\r?\n/), i = lines.findIndex((l) => /^\s*depends_on:\s*$/.test(l));
  if (i < 0) return out;
  for (let j = i + 1; j < lines.length; j++) { const mm = lines[j].match(/^\s*-\s*(\S.*?)\s*$/); if (!mm) break; out.push(mm[1].replace(/^["']|["']$/g, "")); }
  return out;
}
function findVisuals(root) {
  const v = [];
  const go = (n) => { for (const c of n.children) { if (!isEl(c)) continue; if (classes(c).some((k) => VISUAL_RE.test(k) || SET_VISUAL.has(k))) v.push(c); else go(c); } };
  go(root);
  return v;
}
const ID_HEAD = (h) => { const t = norm(authoredText(h)); const m = t.match(/^([A-Z]{3}-[RSDF][0-9]{2})\b/); return m ? m[1] : null; };
function loadPages() {
  const out = new Map();
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".view.html")).sort()) {
    const raw = readFileSync(join(dir, f), "utf8");
    const root = parse(raw);
    const ids = new Set(), authoredIds = new Set();
    all(root, (n) => n.attrs.id !== undefined || n.attrs.name !== undefined).forEach((n) => {
      const v = n.attrs.id !== undefined ? n.attrs.id : n.tag === "a" ? n.attrs.name : undefined;
      if (v === undefined || v === "") return;
      ids.add(v); if (!n.gen) authoredIds.add(v);
    });
    const html = all(root, (n) => n.tag === "html")[0];
    const lang = ((html && html.attrs.lang) || "").toLowerCase().startsWith("fr") ? "fr" : "en";
    const main = all(root, (n) => n.tag === "main" && hasClass(n, "cr-page"))[0];
    markAnswers(root, LABELS[lang], main && main.attrs["data-page-type"]);
    const h1s = all(root, (n) => n.tag === "h1");
    const h1 = h1s[0];
    let questionEl = null;
    if (h1 && h1.parent) { const sib = h1.parent.children.filter(isEl); const nx = sib[sib.indexOf(h1) + 1]; if (nx && nx.tag === "p") questionEl = nx; }
    const meta = raw.match(/^\s*<!doctype html>\s*<!--([\s\S]*?)-->/i);
    const metaId = meta ? (meta[1].match(/context_room:\s*[\s\S]*?\bid:\s*([^\s#]+)/) || [])[1] || null : null;
    const visualsList = findVisuals(root);
    const words = visibleWords(root), open = openWords(root);
    const heads = all(root, (n) => /^h[1-6]$/.test(n.tag) && !n.gen);
    const authoredLinks = all(root, (n) => n.tag === "a" && n.attrs.href !== undefined && !n.gen).map((a) => a.attrs.href.trim());
    out.set(f, { f, raw, root, ids, authoredIds, lang, L: LABELS[lang], hasLang: !!(html && html.attrs.lang), main, h1s, h1, questionEl,
      title: h1 ? norm(authoredText(h1)) : f, question: questionEl ? norm(textOf(questionEl)) : "",
      meta, metaId, deps: meta ? parseDeps(meta[1]) : [], visualsList, visuals: visualsList.length, words, open,
      min: Math.max(1, Math.ceil(open / 200 + 0.5 * visualsList.length - 1e-9)), heads, authoredLinks,
      declaredType: main && main.attrs["data-page-type"], errors: [], warnings: [], links: [], linkInfo: [] });
  }
  return out;
}
let pages = loadPages();
const setErrors = [], setWarn = [], notes = [];
// --repo reads git (tracked and untracked files) only when the folder is the top of its own repository; else plain files
function repoReader(root) {
  const top = (gitTry(root, ["rev-parse", "--show-toplevel"]) || "").trim();
  const isGit = !!top && realpathSync(top) === root;
  return { isGit, mode: isGit ? "git mode (its own repository)" : "file mode (no .git of its own, or an ignored folder)" };
}

// ---- the outline model (v3)
let O = null;
function model() {
  const o = readOutline(readFileSync(OUTLINE_FILE, "utf8"));
  const rows = o.rows, rowOf = new Map();
  for (const r of rows) { if (rowOf.has(r.file)) o.errors.push("outline.md line " + r.line + ": " + r.file + " is listed twice"); else rowOf.set(r.file, r); }
  const areas = [];
  for (const r of rows) if (r.code) {
    let a = areas.find((x) => x.code === r.code);
    if (!a) areas.push(a = { code: r.code, area: r.area, rows: [] });
    else if (a.area !== r.area) o.errors.push("outline.md line " + r.line + ": area " + r.code + " is named " + a.area + " above and " + r.area + " here");
    a.rows.push(r);
  }
  for (const a of areas) a.hub = a.rows.find((r) => r.type === "hub") || null;
  const W = (r) => !!(r && pages.has(r.file));
  const paths = new Map();
  for (const r of rows) if (r.path) { if (!paths.has(r.path.name)) paths.set(r.path.name, []); paths.get(r.path.name).push(r); }
  for (const list of paths.values()) list.sort((a, b) => a.path.k - b.path.k || a.line - b.line);
  return { ...o, rowOf, areas, W, paths, uncovered: o.questions.filter((q) => NOT_COVERED.test(q.target)),
    home: rowOf.get("index.view.html") || null,
    findRow: rows.find((r) => r.type === "find") || null,
    glossRow: rows.find((r) => r.type === "glossary" && !r.code) || null,
    hubOf: (code) => (areas.find((a) => a.code === code) || {}).hub || null,
    areaName: (code) => (areas.find((a) => a.code === code) || {}).area || code };
}
if (V3) O = model();
const pathRows = (r) => r.path ? O.paths.get(r.path.name).filter(O.W) : null;
const labelOf = (r) => r.type === "hub" ? r.code + " " + r.area : r.short;
const pathName = (r, L) => r.path.name === "Start" ? L.startPath : L.areaPath(O.areaName(r.path.name));
const key = (L, k) => '<span class="set-key">' + esc(k) + (L === LABELS.fr ? " :" : ":") + "</span>";
const link = (href, text) => '<a href="' + href + '">' + esc(text) + "</a>";
const fixedHeads = (L) => [L.inShort, L.check, L.remember, L.sources, L.changeThis];

// ---- generated blocks
// the width the path bar has at 1280 px in the reader, in px: above it the other steps show their number only
const PATH_PX = 720;
function genFrame(p, r) {
  // a path of one page has no bar
  const L = p.L, crumbs = [], rows = pathRows(r), pr = rows && rows.length > 1 ? rows : null;
  if (r.file !== "index.view.html") crumbs.push(link("index.view.html", L.home));
  if (r.code && r.type !== "hub") { const h = O.hubOf(r.code), t = r.code + " " + r.area; crumbs.push(O.W(h) ? link(h.file, t) : esc(t)); }
  if (!pr && r.file !== "index.view.html") crumbs.push('<span aria-current="page">' + esc(labelOf(r)) + "</span>");
  const tools = [];
  if (O.W(O.findRow) && O.findRow !== r) tools.push(link(O.findRow.file, L.find));
  if (O.W(O.glossRow) && O.glossRow !== r) tools.push(link(O.glossRow.file, L.glossary));
  const out = [];
  if (crumbs.length || tools.length) out.push('<nav class="set-crumb" aria-label="' + esc(L.crumb) + '">' + crumbs.join("&nbsp;› ") + (tools.length ? (crumbs.length ? " " : "") + '<span class="set-tools">' + tools.join("&nbsp;· ") + "</span>" : "") + "</nav>");
  // off a path the breadcrumb says it all; the minutes stay on the links that lead here
  if (!pr) return out.join("\n");
  let nav = '<nav class="set-path" aria-label="' + esc(pathName(r, L)) + '">';
  // every step shows its short name when the names fit with no word cut (2 lines a tab); else, and under 760 px,
  // set.css keeps the numbers and the name of the current step only (the name stays in title and aria-label); nothing depends on hover
  const name = (x) => "<span>" + esc(labelOf(x)) + "</span>";
  const need = pr.reduce((s, x) => { const t = labelOf(x); return s + 52 + 7.6 * Math.max(Math.ceil(t.length / 2), ...t.split(/\s+/).map((w) => w.length)); }, 0);
  const short = need > PATH_PX;
  if (short) nav = nav.replace('<nav class="set-path"', '<nav class="set-path set-path-short"');
  nav += "<ol>" + pr.map((x, i) => x === r ? '<li class="set-now"><span aria-current="page"><b>' + (i + 1) + '</b><small class="set-of">/ ' + pr.length + " ·</small>" + name(x) + "</span></li>" : '<li><a href="' + x.file + '" title="' + esc(labelOf(x)) + '"' + (short ? ' aria-label="' + (i + 1) + " " + esc(labelOf(x)) + '"' : "") + "><b>" + (i + 1) + "</b>" + name(x) + "</a></li>").join("") + "</ol>";
  out.push(nav + "</nav>");
  return out.join("\n");
}
function pagerPlan(r, L) {
  const home = O.home, hub = r.code ? O.hubOf(r.code) : null;
  const up = r.file === "index.view.html" ? null : r.code && r.type !== "hub" && O.W(hub) ? hub : home;
  let prev = null, next = null, end = null;
  const pr = pathRows(r);
  if (pr) {
    const i = pr.indexOf(r); prev = pr[i - 1] || null; next = pr[i + 1] || null;
    if (!next && r.path.name === "Start" && r.file !== "index.view.html") end = pages.get("index.view.html") && pages.get("index.view.html").authoredIds.has(slug(L.areas)) ? { href: "index.view.html#" + slug(L.areas), label: L.areas } : { href: "index.view.html", label: L.backHome };
    else if (!next && r.path.name !== "Start") { const h = O.hubOf(r.path.name); if (O.W(h) && h !== r) end = pages.get(h.file).authoredIds.has(slug(L.checkArea)) ? { href: h.file + "#" + slug(L.checkArea), label: L.checkArea } : { href: h.file, label: L.backToHub }; }
  } else if (r.type === "hub") {
    next = O.rows.find((x) => O.W(x) && x.code === r.code && x !== r) || null;
  } else if (r.file !== "index.view.html") {
    const group = O.rows.filter((x) => O.W(x) && !x.path && x.code === r.code && x.type !== "hub");
    const i = group.indexOf(r); prev = group[i - 1] || null; next = group[i + 1] || null;
    if (!next && up) end = { href: up.file, label: up.type === "hub" ? L.backToHub : L.backHome };
  }
  // Up and Next to the same page: one link only (Next); Previous to the page Up or Next goes to is left out
  const nextFile = next ? next.file : end ? end.href.split("#")[0] : null;
  const once = !!(up && nextFile === up.file);
  if (prev && ((up && prev.file === up.file) || prev.file === nextFile)) prev = null;
  return { prev, up: once ? null : up, next, end };
}
function genPager(p, r) {
  const L = p.L, { prev, up, next, end } = pagerPlan(r, L);
  const a = (rel, href, small, label) => '<a rel="' + rel + '" href="' + href + '"><small>' + esc(small) + "</small> " + esc(label) + "</a>";
  const out = ['<nav class="set-pager" aria-label="' + esc(L.pager) + '">'];
  const word = (rel, href, w, full) => '<a rel="' + rel + '" href="' + href + '" aria-label="' + esc(full) + '" title="' + esc(full) + '">' + esc(w) + "</a>";
  // the path bar and the breadcrumb already name the page before and the page above: one word here
  if (prev) out.push(word("prev", prev.file, L.prev, L.prev + ": " + pages.get(prev.file).title));
  if (up) out.push(word("up", up.file, up.type === "hub" ? up.area : L.home, L.up + ": " + (up.type === "hub" ? up.code + " " + up.area : L.home)));
  if (next) out.push(a("next", next.file, L.next + " · " + pages.get(next.file).min + " min", pages.get(next.file).title));
  else if (end) out.push(a("next", end.href, L.next, end.label));
  out.push("</nav>");
  return out.join("\n");
}
// a link card: the reader's question and the minutes; the name of the area only when the card opens an area
const card = (x, name = "", extra = "") => '<a class="set-link" href="' + x.file + '"' + extra + "><strong>" + esc(x.question) + "</strong><span>" + (name ? esc(name) + " · " : "") + pages.get(x.file).min + " min</span></a>";
function genHub(p, r) {
  if (r.type !== "hub") return "";
  const items = O.rows.filter((x) => O.W(x) && x.code === r.code && x !== r);
  return items.length ? '<div class="set-links">\n' + items.map((x) => card(x)).join("\n") + "\n</div>" : "";
}
// home: the written areas as cards, the unwritten ones in one muted line
function genAreas(p) {
  const items = O.areas.filter((a) => O.W(a.hub)), todo = O.areas.filter((a) => !O.W(a.hub)), out = [];
  if (items.length) out.push('<div class="set-links">\n' + items.map((a) => card(a.hub, a.code + " " + a.area, ' data-area="' + a.code + '"')).join("\n") + "\n</div>");
  if (todo.length) out.push('<p class="set-muted">' + esc(p.L.notWritten) + p.L.colon + todo.map((a) => esc(a.code + " " + a.area)).join(", ") + "</p>");
  return out.join("\n");
}
// home: "Where the code is", one line per written area from outline.md ## Code; unwritten areas in one line (unless the areas region has it)
function genCode(p) {
  const L = p.L, out = [], areaOf = (k) => O.areas.find((a) => a.code === k || a.area === k);
  let n = 0;
  for (const e of O.code) { const a = areaOf(e.key); if (a && !O.W(a.hub)) continue; n += e.addrs.length; out.push("<li><b>" + esc(a ? a.code : e.key) + "</b> " + (a ? esc(a.area) + " " : "") + e.addrs.map((x) => "<code>" + esc(x) + "</code>").join(", ") + "</li>"); }
  const todo = regionsOf(p.raw).some((r) => r.name === "areas") ? [] : O.areas.filter((a) => !O.W(a.hub));
  if (todo.length) out.push('<li class="set-muted">' + esc(L.notWritten) + L.colon + todo.map((a) => esc(a.code + " " + a.area)).join(", ") + "</li>");
  return out.length ? '<details class="set-code"><summary>' + esc(L.whereCode) + ' (' + n + ')</summary>\n<ul class="set-areas">\n' + out.join("\n") + "\n</ul></details>" : "";
}
// Change this, page by page: each page with a Change this and its Decision point
function genChanges(p) {
  const out = [];
  for (const r of O.rows) { const t = O.W(r) && pages.get(r.file), ch = t && all(t.root, (n) => hasClass(n, "set-change") && !n.gen)[0]; if (!ch) continue;
    const h = all(ch, (n) => n.tag === "h2" && n.attrs.id)[0], d = all(ch, (n) => n.attrs["data-key"] === "decides")[0], c = d && all(d, (n) => n.tag === "code")[0];
    out.push("<li>" + link(r.file + "#" + (h ? h.attrs.id : "change-this"), labelOf(r)) + (c ? " <code>" + esc(decode(textOf(c))) + "</code>" : "") + "</li>"); }
  return out.length ? '<details class="set-code set-changes"><summary>' + esc(p.L.changeIndex) + " (" + out.length + ')</summary>\n<ul class="set-areas">\n' + out.join("\n") + "\n</ul></details>" : "";
}
// home: the Start path pages in order, then the written pages off every path, apart; the count lives in nav duration only
function genStart(p) {
  const st = (O.paths.get("Start") || []).filter((r) => O.W(r) && r.file !== p.f), off = O.rows.filter((r) => O.W(r) && !r.path && r.file !== p.f && r.type !== "find" && r !== O.glossRow), out = []; // Find and Glossary are in the top line of every page
  if (st.length) out.push('<ol class="set-start">\n' + st.map((r) => "<li>" + link(r.file, labelOf(r)) + ' <span class="set-muted">' + pages.get(r.file).min + " min</span></li>").join("\n") + "\n</ol>");
  if (off.length) out.push('<p class="set-muted">' + esc(p.L.offPath) + " (" + off.length + "): " + off.map((r) => link(r.file, labelOf(r))).join(", ") + "</p>");
  return out.join("\n");
}
// the Start path, home included: the same count as "page k of N" in the frame
function genDuration(p) {
  const st = (O.paths.get("Start") || []).filter(O.W);
  return st.length ? '<span class="set-time">' + esc(p.L.duration(st.length, st.reduce((s, r) => s + pages.get(r.file).min, 0))) + "</span>" : "";
}
function genCoverage(p) {
  const L = p.L;
  const groups = O.areas.length ? O.areas.map((a) => ({ label: a.code + " " + a.area, hub: a.hub, rows: a.rows })) : [{ label: L.wholeProject, hub: null, rows: O.rows }];
  const li = groups.map((g) => {
    const k = g.rows.filter(O.W).length, n = g.rows.length;
    const st = k === n ? L.written : k ? L.partly : L.notYet;
    return "<li>" + (O.W(g.hub) ? link(g.hub.file, g.label) : esc(g.label)) + ": " + st + " (" + L.pagesOf(k, n) + ")</li>";
  });
  let out = '<ul class="set-coverage">\n' + li.join("\n") + "\n</ul>";
  const gaps = O.coverage.filter((c) => c.notCovered);
  if (O.notCovered.length || gaps.length) out += "\n<p>" + key(L, L.notCovered) + (O.notCovered.length ? " " + O.notCovered.map(escMd).join("; ") : "") + "</p>";
  if (gaps.length) out += '\n<ul class="set-uncovered">\n' + gaps.map((c) => "<li>" + escMd(c.item) + " <small>" + escMd(c.notCovered) + "</small></li>").join("\n") + "\n</ul>";
  // core flows and questions whose page is planned but not written
  const todo = O.rows.filter((x) => !O.W(x) && ["tour", "mechanism"].includes(x.type)).map((x) => x.question);
  for (const q of O.questions) { const m = q.target.match(/^([\w.-]+\.view\.html)/); if (m && O.rowOf.has(m[1]) && !pages.has(m[1]) && !todo.includes(q.question)) todo.push(q.question); }
  if (todo.length) out += "\n<p>" + key(L, L.notWritten) + '</p>\n<ul class="set-uncovered">\n' + todo.map((t) => "<li>" + esc(t) + "</li>").join("\n") + "\n</ul>";
  if (O.uncovered.length) out += "\n<p>" + key(L, L.uncovered) + '</p>\n<ul class="set-uncovered">\n' + O.uncovered.map((q) => "<li>" + esc(q.question) + " <small>" + esc(Q_KINDS[q.kind] || q.kind) + "</small></li>").join("\n") + "\n</ul>";
  return out;
}
// a section heading that several pages share ("Go deeper") finds nothing: Find leaves it out, as it leaves out the home page sections
let sharedHeads = null;
function findEntries(x) {
  const t = pages.get(x.file), L = t.L, out = [], fixed = fixedHeads(L);
  if (!sharedHeads) {
    const seen = new Map();
    for (const r of O.rows.filter(O.W)) for (const h of new Set(pages.get(r.file).heads.filter((h) => h.tag === "h2").map((h) => norm(authoredText(h))))) seen.set(h, (seen.get(h) || 0) + 1);
    sharedHeads = new Set([...seen].filter(([, n]) => n > 1).map(([h]) => h));
  }
  out.push({ kind: "question", href: x.file, text: x.question });
  for (const h of t.heads) {
    const id = h.attrs.id, text = norm(authoredText(h));
    if (!id || h.tag === "h1" && !ID_HEAD(h)) continue;
    const idh = ID_HEAD(h);
    if (h.tag === "h2" && !idh) { if (!fixed.includes(text) && !sharedHeads.has(text) && x.type !== "home") out.push({ kind: "section", href: x.file + "#" + id, text }); continue; }
    if (!/^h[1-4]$/.test(h.tag)) continue;
    if (x.type === "troubleshooting" && h.tag === "h3") out.push({ kind: "symptom", href: x.file + "#" + id, text });
    else if (idh) out.push({ kind: "id", href: x.file + "#" + id, text });
    else if (x.type === "glossary" && h.tag === "h3") out.push({ kind: "term", href: x.file + "#" + id, text });
  }
  return out;
}
function genFind(p, r) {
  if (r.type !== "find") return "";
  const L = p.L;
  const groups = [{ code: "", label: L.wholeProject, rows: O.rows.filter((x) => !x.code) }].concat(O.areas.map((a) => ({ code: a.code, label: a.code + " " + a.area, rows: a.rows })));
  const kinds = ["question", "section", "id", "term", "symptom"], written = O.areas.filter((a) => a.rows.some((x) => O.W(x) && x.type !== "find"));
  const out = ["<section data-cr-list>", '<input type="search" data-cr-search aria-label="' + esc(L.find) + '" placeholder="' + esc(L.search) + '">',
    (written.length ? '<p class="set-filters">' + key(L, L.filterArea) + " " + written.map((a) => '<button data-cr-filter="' + a.code.toLowerCase() + '">' + a.code + "</button>").join(" ") + "</p>\n" : "") +
    '<p class="set-filters">' + key(L, L.filterKind) + " " + kinds.map((k) => '<button data-cr-filter="' + k + '">' + esc(L.kinds[k]) + "</button>").join(" ") + "</p>"];
  for (const g of groups) {
    const rows = g.rows.filter((x) => O.W(x) && x.type !== "find");
    if (!rows.length) continue;
    const tag = g.code ? g.code.toLowerCase() : "project";
    out.push('<h2 id="' + slug(g.label) + '">' + esc(g.label) + "</h2>", "<ul>");
    // one page = its question (with the page name), then its sections, IDs, terms and symptoms, indented
    for (const x of rows) for (const e of findEntries(x)) out.push('<li data-cr-item="' + tag + " " + e.kind + '"><a href="' + e.href + '">' + esc(e.text) + "</a>" + (e.kind === "question" ? ' <span class="set-muted">· ' + esc(labelOf(x)) + "</span>" : "") + "</li>");
    out.push("</ul>");
  }
  // the gestures and problems the set does not cover: a reader who looks for them here learns it
  const gaps = O.coverage.filter((c) => c.notCovered);
  if (gaps.length) out.push('<h2 id="' + slug(L.notCovered) + '">' + esc(L.notCovered) + "</h2>", "<ul>", ...gaps.map((c) => '<li data-cr-item="project question">' + esc(c.item.replace(/`/g, "")) + ' <span class="set-muted">· ' + esc(c.notCovered.replace(/`/g, "")) + "</span></li>"), "</ul>");
  out.push("</section>");
  return out.join("\n");
}
function usersOf(p) {
  return O.rows.filter((x) => O.W(x) && x.file !== p.f).map((x) => pages.get(x.file)).filter((q) =>
    q.authoredLinks.some((h) => { const path = h.split("#")[0]; return path && !/^[a-z][a-z0-9+.-]*:/i.test(path) && resolve(dir, path) === join(dir, p.f); }) || (p.metaId && q.deps.includes(p.metaId)));
}
function genUsedBy(p, r) {
  const users = usersOf(p);
  return users.length ? '<li data-key="used-by">' + key(p.L, p.L.usedBy) + " " + users.map((q) => link(q.f, labelOf(O.rowOf.get(q.f)))).join(", ") + "</li>" : "";
}
function generate(name, p, r) {
  switch (name) {
    case "frame": return genFrame(p, r);
    case "pager": return genPager(p, r);
    case "hub": return genHub(p, r);
    case "areas": return r.type === "home" ? genAreas(p) : "";
    case "code": return r.type === "home" ? genCode(p) : "";
    case "changes": return r.type === "home" ? genChanges(p) : "";
    case "coverage": return r.type === "review" ? genCoverage(p) : "";
    case "legend": return ""; // v3.17: every tag and mark carries its own word, so an old region is emptied
    case "duration": return genDuration(p);
    case "start": return r.type === "home" ? genStart(p) : "";
    case "find": return genFind(p, r);
    case "used-by": return genUsedBy(p, r);
    default: return undefined;
  }
}
const regionsOf = (raw) => [...raw.matchAll(REGION)].map((m) => ({ name: m[1].toLowerCase(), inner: m[2] }));
const fill = (name, c) => "<!-- nav " + name + " -->\n" + (c ? c + "\n" : "") + "<!-- /nav -->";

// minutes announced by an authored link (a link card, a pager line, "Name (type, N min)") follow the target page
function fixMinutes(p) {
  const target = (href) => { const path = href.split("#")[0]; if (!path || /^[a-z][a-z0-9+.-]*:/i.test(path)) return null; const abs = resolve(dir, path); return dirname(abs) === dir ? pages.get(basename(abs)) || null : null; };
  return p.raw.split(/(<!--\s*nav\s+[a-z-]+\s*-->[\s\S]*?<!--\s*\/nav\s*-->)/i).map((s, i) => i % 2 ? s : s.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (whole, attrs, inner) => {
    const hm = attrs.match(/\bhref\s*=\s*"([^"]*)"/i), t = hm && target(hm[1]);
    if (!t) return whole;
    const n = (m, a, _, b) => a + t.min + b;
    const fixed = inner.replace(/(<span class="set-type">[^<]*<\/span>\s*)(\d+)(\s*min\b)/, n).replace(/(<small>[^<]*·\s*)(\d+)(\s*min\b)/, n).replace(/(<span>\s*)(\d+)(\s*min\s*<\/span>)/, n).replace(/(\([a-zà-ÿ ]+?,\s*)(\d+)(\s*min\))/i, n);
    return "<a" + attrs + ">" + fixed + "</a>";
  })).join("");
}

// ---- models: one mechanism drawn from models/<id>.model.json (references/models.md)
const MODELS = readModels(dir), HOMES = ruleHomes(dir);
// the text that states a rule: its card, its closed block or its row, else what follows its heading; the Source line may move alone
function ruleText(id) {
  const p = pages.get(HOMES[id]), h = p && all(p.root, (n) => /^h[1-4]$/.test(n.tag) && !n.gen && ID_HEAD(n) === id)[0];
  if (!h) return null;
  const say = (n) => n.text !== undefined ? n.text : n.attrs["data-key"] === "source" ? "" : " " + n.children.map(say).join("") + " ";
  const box = ancestor(h, (n) => n.tag === "article" || n.tag === "details" || n.tag === "tr" || n.tag === "li");
  if (box) return norm(say(box));
  const sib = h.parent.children, out = [say(h)];
  for (const n of sib.slice(sib.indexOf(h) + 1)) { if (n.tag && /^h[1-6]$/.test(n.tag)) break; out.push(say(n)); }
  return norm(out.join(" "));
}
const printOf = (text) => createHash("sha1").update(text).digest("hex").slice(0, 8);
if (SEEN) {
  const ids = SEEN === "all" ? Object.keys(MODELS) : [SEEN];
  for (const id of ids) {
    const m = MODELS[id]; if (!m || m.error) { console.error("--seen: " + (m ? m.file + ": " + m.error : "no models/" + id + ".model.json")); process.exit(2); }
    const { rules } = drawModel(m, "", "en", HOMES), marks = rules.map((r) => [r, ruleText(r)]).filter(([, t]) => t);
    const src = readFileSync(join(dir, m.file), "utf8").replace(/\n?[ \t]*"seen"\s*:\s*\{[^}]*\},?/, "");
    writeFileSync(join(dir, m.file), src.replace("{", () => '{\n  "seen": { ' + marks.map(([r, t]) => '"' + r + '": "' + printOf(t) + '"').join(", ") + " },"));
    console.log(m.file + ": read with " + (marks.map(([r]) => r).join(", ") || "no rule"));
  }
  process.exit(0);
}
const modelsUsed = new Set();
function checkModels(p, type) {
  for (const m of modelMarkerProblems(p.raw)) err(p, "model-spec: " + m);
  const blocks = [...p.raw.matchAll(MODEL)];
  if (!blocks.length) { if (type === "mechanism" && V3 && !/<!--\s*no model:\s*\S/.test(p.raw)) warn(p, "model-none: the mechanism is told, not shown: draw it as a model (references/models.md), or write <!-- no model: reason -->"); return; }
  if (!all(p.root, (n) => n.tag === "link" && /(^|\/)model\.css$/.test((n.attrs.href || "").trim())).length) err(p, 'model-css: add <link rel="stylesheet" href="model.css"> after set.css');
  for (const [whole, id] of blocks) {
    const m = MODELS[id], first = !modelsUsed.has(id); modelsUsed.add(id);
    if (!m) { err(p, "model-spec: no models/" + id + ".model.json"); continue; }
    const d = drawModel(m, p.f, p.lang, HOMES);
    for (const e of d.errors) err(p, "model-spec: " + m.file + ": " + e);
    if (d.errors.length) continue;
    if (fillModels(whole, p.f, MODELS, HOMES, p.lang) !== whole) err(p, "model-stale: the drawing of " + id + " is not the one of " + m.file + ": run check-set.mjs --write-nav");
    if (!first) continue;
    for (const w of d.warnings) warn(p, w.replace(/^([a-z-]+): /, (x) => x + m.file + ": "));
    for (const r of d.rules) {
      const t = ruleText(r), seen = (m.raw.seen || {})[r];
      if (t === null) { err(p, "model-fact: " + m.file + " names " + r + ", and no page of the set has its heading"); continue; }
      if (!seen) err(p, "model-changed: nobody recorded that " + m.file + " was read next to " + r + ": read the rule, then each case, then run check-set.mjs --seen " + id);
      else if (seen !== printOf(t)) err(p, "model-changed: " + r + " changed since " + m.file + " was last read next to it: read the rule, fix the cases, run --write-nav, then --seen " + id);
      const flat = (s) => String(s).replace(/(\d)[\s\u00a0\u202f](?=\d{3})/g, "$1");
      for (const [k, f] of Object.entries(m.raw.facts || {})) if (f.rule === r && !new RegExp("(?<![\\d.,])" + flat(f.value).replace(/[.*+?^$()[\]{}|\\]/g, "\\$&") + "(?![\\d])").test(flat(t))) err(p, "model-fact: " + k + " is " + f.value + " in " + m.file + ", and " + r + " does not say " + f.value);
    }
  }
}

// ---- --write-nav: fill every region from outline.md, deterministic
const navWritten = [], navRefused = new Map();
const WRITE_NAV_BLOCKED = (list) => { for (const p of list) navRefused.set(p.f, "nav markers unbalanced"); return list.length > 0; };
if (WRITE_NAV) {
  if (O.errors.length) { for (const e of O.errors) console.error("ERROR   " + e); console.error("--write-nav: fix outline.md first"); process.exit(1); }
  // a lost or misplaced marker would make a region swallow authored content, and it hides the page from the
  // blocks of the other pages (Find, hub cards): then --write-nav writes no page at all
  const unbalanced = [...pages.values()].filter((p) => O.rowOf.get(p.f) && navMarkerProblems(p.raw).length);
  const blocked = WRITE_NAV_BLOCKED(unbalanced), wrote = (f, s) => { writeFileSync(join(dir, f), s); if (!navWritten.includes(f)) navWritten.push(f); };
  // the models first: each one counts in the minutes that the navigation gives
  if (!blocked) for (const p of pages.values()) if (O.rowOf.get(p.f) && !modelMarkerProblems(p.raw).length) { const next = fillModels(p.raw, p.f, MODELS, HOMES); if (next !== p.raw) wrote(p.f, next); }
  if (navWritten.length) { pages = loadPages(); sharedHeads = null; O = model(); }
  for (const p of blocked ? [] : pages.values()) {
    const r = O.rowOf.get(p.f);
    if (!r) continue;
    let refused = null;
    const next = fixMinutes(p).replace(REGION, (whole, name, inner) => {
      const c = generate(name.toLowerCase(), p, r);
      if (c === undefined) return whole;
      const why = unsafeInner(name.toLowerCase(), inner);
      if (why) { refused = refused || why; return whole; }
      return fill(name, c);
    });
    if (refused) { navRefused.set(p.f, refused + ", nothing written"); continue; }
    if (next !== p.raw) wrote(p.f, next);
  }
  pages = loadPages(); sharedHeads = null;
  O = model();
}

// ---- --cites <ID>: every page#section that names the ID (generated blocks left out)
const codeAddr = (t) => {
  const m = t.match(CODE_ADDR);
  if (!m || (m[1] && /^(cr|https?|mailto)$/i.test(m[1]))) return null;
  // without a repo: a symbol or a folder, and no owner or page file
  if (!m[1] && (!(m[3] || m[2].includes("/")) || /\.(md|html?)$/i.test(m[2]))) return null;
  return { text: t, repo: m[1] || null, path: m[2], symbol: m[3] || null };
};
// a path and its #symbol may sit in two neighbouring <code> (nothing but spaces between): read them as one address
const codeAddrsIn = (node) => {
  const cs = all(node, (n) => n.tag === "code" && !n.gen), out = [];
  for (let i = 0; i < cs.length; i++) {
    let t = norm(textOf(cs[i]));
    const nx = cs[i + 1], sib = cs[i].parent ? cs[i].parent.children : [];
    if (nx && nx.parent === cs[i].parent && !t.includes("#") && norm(textOf(nx)).startsWith("#") && sib.slice(sib.indexOf(cs[i]) + 1, sib.indexOf(nx)).every((x) => x.text !== undefined && !decode(x.text).trim())) { t += norm(textOf(nx)); i++; }
    const c = codeAddr(t);
    if (c) out.push(c);
  }
  return out;
};
const TEST_FILE = (f) => /(^|[\/._-])(tests?|spec|__tests__)([\/._-])/.test(f);
const codeAddrs = (p) => codeAddrsIn(p.root);
// ---- --uses <symbol>: the source and test files that contain the symbol (pages and node_modules left out)
if (USES) {
  const root = realpathSync(resolve(REPO || (gitTry(dir, ["rev-parse", "--show-toplevel"]) || dir).trim())), rr = repoReader(root);
  let out = "";
  try { out = rr.isGit ? git(root, ["grep", "--untracked", "-l", "-w", "-F", "-e", USES, "--", ".", ":(exclude,glob)**/*.view.html", ":(exclude,glob)**/node_modules/**"]) : execFileSync("grep", ["-r", "-l", "-w", "-F", "--exclude=*.view.html", "--exclude-dir=node_modules", "--exclude-dir=.git", "-e", USES, root], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }); } catch (x) { out = x.stdout ? String(x.stdout) : ""; }
  const files = [...new Set(out.split("\n").filter(Boolean).map((f) => (rr.isGit ? f : relative(root, f)).split(sep).join("/")))].sort();
  for (const f of files.filter((f) => !TEST_FILE(f))) console.log("source  " + f);
  for (const f of files.filter(TEST_FILE)) console.log("test    " + f);
  console.log((files.length ? "" : "no file contains " + USES + "\n") + "note    read " + root + " in " + rr.mode);
  process.exit(0);
}
if (CITES) {
  if (!ID_RE.test(CITES)) { console.error("--cites needs an ID like BIL-R03 (" + ID_RE.source + ")"); process.exit(2); }
  const re = new RegExp("\\b" + CITES + "\\b"), hits = [];
  for (const p of pages.values()) {
    let at = "";
    const seen = new Set(), owner = !!(O && O.rowOf.get(p.f) && O.rowOf.get(p.f).ids.includes(CITES));
    const go = (n) => {
      if (n.gen) return;
      if (n.text !== undefined) { if (re.test(decode(n.text)) && !seen.has(at)) { seen.add(at); hits.push({ file: p.f, section: at || null, owner: owner && at === CITES.toLowerCase() }); } return; }
      if (/^h[1-4]$/.test(n.tag) && n.attrs.id) at = n.attrs.id;
      n.children.forEach(go);
    };
    go(p.root);
  }
  for (const m of Object.values(MODELS)) if (m.raw && drawModel(m, "", "en", HOMES).rules.includes(CITES)) hits.push({ file: m.file, section: null, owner: false });
  if (JSON_OUT) console.log(JSON.stringify({ id: CITES, cites: hits }, null, 2));
  else { for (const h of hits) console.log(h.file + (h.section ? "#" + h.section : "") + (h.owner ? "  (owner)" : "")); console.log("\n" + new Set(hits.map((h) => h.file)).size + " files cite " + CITES); }
  process.exit(0);
}

// ---- --stale <git ref|recorded>: pages whose cited code, linked file or owner changed since the ref
if (STALE) {
  const root = REPO ? resolve(REPO) : (gitTry(dir, ["rev-parse", "--show-toplevel"]) || "").trim();
  if (!root || gitTry(root, ["rev-parse", "--git-dir"]) === null) { console.error("--stale needs a git repository: give --repo <path>"); process.exit(2); }
  const cache = new Map(), owners = new Map();
  const changed = (ref) => {
    if (!cache.has(ref)) { const out = gitTry(root, ["diff", "--name-only", ref, "--"]); if (out === null) { console.error("--stale: unknown git ref " + ref + " in " + root); process.exit(2); } cache.set(ref, new Set(out.split("\n").filter(Boolean))); }
    return cache.get(ref);
  };
  // a whole "id: <ID>" line, so owner.billing never matches owner.billing-v2
  const ere = (s) => s.replace(/[.[\]()*+?{}|^$\\]/g, "\\$&");
  const ownerFiles = (id) => { if (!owners.has(id)) owners.set(id, (gitTry(root, ["grep", "-l", "-E", "-e", "^[[:space:]]*id:[[:space:]]*[\"']?" + ere(id) + "[\"']?[[:space:]]*$"]) || "").split("\n").filter((f) => f && !f.endsWith(".view.html"))); return owners.get(id); };
  const hits = [];
  for (const p of pages.values()) {
    let ref = STALE;
    if (STALE === "recorded") {
      // only pages with a Sources of truth block record a sha (Find, glossary and review do not)
      if (!all(p.root, (n) => n.tag === "h2" && norm(textOf(n)) === p.L.sources).length) continue;
      const m = textOf(p.root).match(CHECKED);
      if (!m) { hits.push({ file: p.f, path: null, why: 'no recorded sha ("Checked <date> at <sha>")' }); continue; }
      ref = m[2];
      if (gitTry(root, ["rev-parse", "--verify", "--quiet", ref + "^{commit}"]) === null) { hits.push({ file: p.f, path: null, why: "recorded sha " + ref + " is not in " + root }); continue; }
    }
    const ch = changed(ref), seen = new Set();
    const add = (path, why) => { if (path && ch.has(path) && !seen.has(path)) { seen.add(path); hits.push({ file: p.f, path, ref, why }); } };
    for (const c of codeAddrs(p)) add(c.path, "code " + c.text);
    for (const h of p.authoredLinks) { const path = h.split("#")[0]; if (!path || /^[a-z][a-z0-9+.-]*:/i.test(path)) continue; const abs = resolve(dir, path); if (dirname(abs) !== dir && existsSync(abs)) add(relative(realpathSync(root), realpathSync(abs)), "link " + h); }
    const ids = new Set(p.deps.concat(all(p.root, (n) => n.tag === "a" && !n.gen).map((a) => (a.attrs.href || "").startsWith("cr://") ? a.attrs.href.slice(5).split("#")[0] : a.attrs["data-cr-document"]).filter(Boolean)));
    for (const id of ids) if (!id.includes("{{")) for (const f of ownerFiles(id)) add(f, "owner " + id);
  }
  if (JSON_OUT) console.log(JSON.stringify({ ref: STALE, repo: root, stale: hits }, null, 2));
  else { for (const h of hits) console.log(h.file + ": " + (h.path ? h.path + " changed since " + h.ref + " (" + h.why + ")" : h.why)); console.log("\n" + new Set(hits.map((h) => h.file)).size + " pages to review (a list, not a verdict)"); }
  process.exit(0);
}

// ---- the app's own address resolver (never a copy): dev worktree, CONTEXT_ROOM_SRC, or the installed runtime
async function loadResolver() {
  const here = dirname(fileURLToPath(import.meta.url)), cands = [], tried = [];
  if (process.env.CONTEXT_ROOM_SRC) cands.push(join(resolve(process.env.CONTEXT_ROOM_SRC), "documentation.mjs"));
  // above the script: only a Context Room checkout (package.json name "context-room"), never another project's src/
  const isCR = (d) => { try { return JSON.parse(readFileSync(join(d, "package.json"), "utf8")).name === "context-room"; } catch { return false; } };
  // a tree: each folder up to the root that is a Context Room checkout, or holds an installed runtime
  const tree = (start) => { for (let d = start; ; d = dirname(d)) { if (isCR(d)) cands.push(join(d, "src", "documentation.mjs")); cands.push(join(d, "runtime", "src", "documentation.mjs")); if (dirname(d) === d) break; } };
  const real = (d) => { try { return realpathSync(d); } catch { return null; } };
  tree(here);
  if (real(here) && real(here) !== here) tree(real(here)); // the skill is often a link into a checkout
  tree(process.cwd());
  // the context-room command on PATH, followed to its checkout or runtime
  for (const d of (process.env.PATH || "").split(process.platform === "win32" ? ";" : ":")) { const bin = d && real(join(d, "context-room")); if (bin) { tree(dirname(bin)); break; } }
  cands.push(join(homedir(), ".local", "share", "context-room", "current", "runtime", "src", "documentation.mjs"));
  for (const c of [...new Set(cands)]) {
    if (!existsSync(c)) continue;
    try {
      const m = await import(pathToFileURL(c).href);
      if (typeof m.sectionRecords === "function" && typeof m.findSection === "function") return { sectionRecords: m.sectionRecords, findSection: m.findSection, from: c };
      tried.push(c + ": no sectionRecords/findSection export (update Context Room)");
    } catch (e) { tried.push(c + ": " + String(e.message).split("\n")[0]); }
  }
  console.error("check-set: cannot import sectionRecords and findSection from Context Room, so addresses cannot be checked the way docs read reads them.\n" + (tried.length ? "Tried:\n  " + tried.join("\n  ") : "No src/documentation.mjs found above " + here + ", above the current folder, beside the context-room command, nor in ~/.local/share/context-room/current/runtime/src/") + "\nFix: CONTEXT_ROOM_SRC=<the src folder of a Context Room checkout> node check-set.mjs …, or run it from inside a Context Room checkout, or install Context Room (context-room on PATH).");
  process.exit(2);
}
const RES = V3 ? await loadResolver() : null;
const docCache = new Map();
const docsRead = (t, frag) => {
  if (!docCache.has(t.f)) docCache.set(t.f, { path: t.f, sections: RES.sectionRecords(t.raw, t.f, "html") });
  try { return RES.findSection(docCache.get(t.f), frag) ? null : "no section"; } catch (e) { return String(e.message); }
};

// ---- v3 checks of one page against outline.md
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// the first use of a term in the reading text: not in a heading, code, nav, footer, Change this, a key or the page question
function firstUse(p, re) {
  let found = null;
  const skip = (n) => /^h[1-6]$/.test(n.tag) || ["nav", "footer", "code", "pre", "kbd", "script", "style", "summary"].includes(n.tag) || (n.tag === "a" && hasClass(n, "set-link")) || hasClass(n, "set-change") || hasClass(n, "set-key") || n === p.questionEl;
  const go = (n, a, ans) => {
    if (found || n.gen) return;
    if (n.text !== undefined) { const s = decode(n.text), m = s.match(re); if (m) found = { a, match: m[0], inAnswer: ans, after: s.slice(m.index + m[0].length) }; return; }
    if (skip(n)) return;
    for (const c of n.children) go(c, n.tag === "a" ? n : a, ans || hasClass(n, "set-answer"));
  };
  go(p.main || p.root, null, false);
  return found;
}
// a word of code address in plain text ("In docs/a.md#b and app:src/a.ts#f, change …")
const codeInText = (s) => decode(s).split(/\s+/).some((t) => codeAddr(t.replace(/^[("'«]+/, "").replace(/[.,;:)"'»]+$/, "")));
// the key of a keyed row: data-key, or the text of its first span.set-key ("?" + text when unknown)
function keyOf(el, map) {
  if (el.attrs["data-key"]) return el.attrs["data-key"];
  const k = el.children.filter(isEl)[0];
  if (!k || !hasClass(k, "set-key")) return null;
  const t = norm(textOf(k)).replace(/\s*:$/, "").toLowerCase();
  return Object.keys(map).find((x) => map[x].toLowerCase() === t) || OLD_KEYS[t] || "?" + t;
}
// labels of earlier versions, still read as their key
const OLD_KEYS = { "in plain words": "plain", "en clair": "plain" };
function frameWords(p) {
  if (!p.main) return 0;
  let n = 0, done = false;
  const go = (x) => {
    if (done) return;
    if (x.text !== undefined) { n += (decode(x.text).match(/\S*\p{L}\S*/gu) || []).length; return; }
    if (x.tag === "h2") { done = true; return; }
    if (x === p.h1 || x === p.questionEl || RAW.has(x.tag) || hasClass(x, "set-legend") || (x.tag === "ol" && x.parent && hasClass(x.parent, "set-path"))) return;
    x.children.forEach(go);
  };
  go(p.main);
  return n;
}
function checkV3(p, row, type, h2) {
  const L = p.L, root = p.root;
  if (!row) { err(p, "page not in outline.md: add a row (Area | Code | Path order | Page | Type | Question | IDs | depends_on)"); return; }
  if (type && row.type !== type) err(p, "data-page-type " + type + " but outline.md says " + row.type);
  if (p.question && !(ALLOW_PH && hasPh(p.question))) {
    if (p.question !== row.question) err(p, 'page question differs from outline.md ("' + row.question + '")');
    const k = p.question.toLowerCase();
    if (seenQuestion.has(k)) err(p, "duplicate page question (also on " + seenQuestion.get(k) + "): it is the Find key");
    else seenQuestion.set(k, p.f);
  }
  // areas: a text code, the same in outline.md, data-area, the home map and the born file name
  if (O.areas.length && row.code) {
    const da = p.main && p.main.attrs["data-area"];
    if (!da) err(p, "data-area missing on main (outline.md: " + row.code + ")");
    else if (da !== row.code) err(p, "data-area " + da + " but outline.md puts the page in " + row.code);
    else if (!homeAreas.has(da)) err(p, "data-area " + da + " is absent from the home map (index.view.html)");
    const born = p.f.split("-")[0].toUpperCase();
    const codes = new Set(O.areas.map((a) => a.code).concat(O.moves.map((m) => m.born)));
    if (CODE_RE.test(born) && codes.has(born) && born !== row.code && !O.moves.some((m) => m.file === p.f && m.born === born && m.now === row.code)) err(p, "file born in " + born + " sits in area " + row.code + ": list the move in outline.md (## Moves: Page | Born | Now | Date)");
  }
  // generated blocks: present where required, and fresh
  const markerProblems = navMarkerProblems(p.raw);
  if (markerProblems.length) err(p, "nav markers unbalanced: " + markerProblems.join("; ") + ". Fix the markers: until then --write-nav writes no page");
  else if (navRefused.has(p.f)) err(p, navRefused.get(p.f));
  const regs = markerProblems.length ? [] : regionsOf(p.raw), names = regs.map((r) => r.name);
  for (const r of regs) if (!REGION_NAMES.includes(r.name)) err(p, "unknown nav region " + r.name + " (use " + REGION_NAMES.join(", ") + ")");
  // Coverage: on the Project review only
  const want = ["frame", "pager"].concat(row.type === "hub" ? ["hub"] : [], row.type === "find" ? ["find"] : [], row.type === "review" ? ["coverage"] : []);
  if (!markerProblems.length) for (const w of want) if (!names.includes(w)) err(p, "no <!-- nav " + w + " --> ... <!-- /nav --> markers: put them where the " + w + " goes, then run --write-nav");
  if (names.includes("hub") && row.type !== "hub") err(p, "nav hub region on a page that is not a hub");
  if (names.includes("find") && row.type !== "find") err(p, "nav find region on a page that is not the Find page");
  if (names.includes("coverage") && row.type !== "review") err(p, "coverage-place: nav coverage region on a " + row.type + " page: Coverage lives on the Project review page only");
  for (const r of regs) {
    if (!REGION_NAMES.includes(r.name)) continue;
    const c = generate(r.name, p, row);
    if (r.inner !== "\n" + (c ? c + "\n" : "")) err(p, r.name === "find" ? "Find is stale or misses an entry: run check-set.mjs --write-nav" : "generated " + r.name + " is stale: run check-set.mjs --write-nav");
  }
  // the frame budget: the Find page is left out (its search bar is generated)
  p.frameWords = frameWords(p);
  if (row.type !== "find" && p.frameWords > 15) err(p, "frame has " + p.frameWords + " words before the first h2 (limit 15, h1 and page question not counted): shorten the short name, the area name or the kicker");
  // Change this: keyed rows (5 at most, each key once), required rows per type, a code address when the set cites code
  // the section may fold its h2 into a <details> summary: the section is the .set-change around it
  const chH = h2(L.changeThis), chSec = chH ? ancestor(chH, (n) => hasClass(n, "set-change")) || chH.parent : null, seen = new Map(), livesRows = [];
  const rIds = row.ids.filter((x) => x[4] === "R");
  if (chSec) {
    for (const li of all(chSec, (n) => n.tag === "li")) {
      const k = keyOf(li, L.changeKeys);
      if (!CHANGE_KEYS.includes(k)) { err(p, 'change-row: a row of "' + L.changeThis + '" has no known key (' + (k ? k.replace(/^\?/, "") : norm(textOf(li)).slice(0, 30)) + "): use data-key " + CHANGE_KEYS.join(", ")); continue; }
      if (k === "lives-in") livesRows.push(li);
      if (seen.has(k) && !(k === "lives-in" && rIds.length > 1)) err(p, 'change-row: "' + L.changeKeys[k] + '" occurs twice in "' + L.changeThis + '"');
      if (!seen.has(k)) seen.set(k, li);
    }
    for (const [k, cap] of [["if-change", "impact"], ["ask", "ask"]]) { const li = seen.get(k); if (li && rowWords(li) > capOf(cap, p.lang)) warn(p, 'change-long: "' + L.changeKeys[k] + '" has ' + rowWords(li) + " words (limit " + capOf(cap, p.lang) + ")"); }
    for (const lives of livesRows) {
      const n = all(lives, (x) => x.tag === "code" && !norm(textOf(x)).startsWith("#")).length;
      if (n > 2) warn(p, 'change-lives: "' + L.changeKeys["lives-in"] + '" gives ' + n + ' addresses: keep 2, then write "+' + (n - 2) + '"');
    }
    // several rules on the page: one Lives in row per rule ID, so an agent edits the right place
    if (rIds.length > 1) { const miss = rIds.filter((id) => !livesRows.some((li) => authoredText(li).includes(id))); if (miss.length) err(p, 'change-lives-id: the page owns ' + rIds.length + ' rules: write one "' + L.changeKeys["lives-in"] + '" row per rule ID (missing: ' + miss.join(", ") + ")"); }
    // kept for --repo: the symbols of Lives in, the test files of If you change it, the IDs of Ask
    p.livesSyms = livesRows.flatMap((li) => codeAddrsIn(li)).map((c) => c.symbol).filter(Boolean);
    const ic = seen.get("if-change");
    p.testCites = ic ? [...new Set(codeAddrsIn(ic).map((c) => c.path).concat(decode(authoredText(ic)).split(/\s+/).map((t) => t.replace(/^[("'«]+/, "").replace(/[.,;:)"'»]+$/, "").replace(/^[\w.-]+:(?=[\w.-]*\/)/, "").split("#")[0])).filter((f) => /\.[a-z]{1,4}$/i.test(f) && TEST_FILE(f)))] : [];
    // D5(iv): "new test: <path>" names a test to create; any other cited test must exist (--repo: change-newtest)
    const testsIn = (li) => [...new Set(codeAddrsIn(li).map((c) => c.path).concat(decode(authoredText(li)).split(/\s+/).map((t) => t.replace(/^[("'«`]+/, "").replace(/[.,;:)"'»`]+$/, "").replace(/^[\w.-]+:(?=[\w.-]*\/)/, "").split("#")[0])).filter((f) => f && /\.[a-z]{1,4}$/i.test(f) && TEST_FILE(f)))];
    p.newTests = [...["if-change", "ask"].map((k) => seen.get(k)).filter(Boolean).map((li) => decode(authoredText(li))).join(" ").matchAll(/(?:new test|nouveau test)\s*:\s*`?([^\s`,;)]+)/gi)].map((m) => m[1].replace(/[.]+$/, "").replace(/^[\w.-]+:(?=[\w.-]*\/)/, "").split("#")[0]);
    p.testCites = p.testCites.filter((f) => !p.newTests.includes(f));
    const ak = seen.get("ask");
    p.askTests = ak ? testsIn(ak).filter((f) => !p.newTests.includes(f)) : [];
    p.askIds = ak ? [...new Set(decode(authoredText(ak)).match(ID_ANY) || [])] : [];
    // Decision point: one path#symbol; Also touches: callers and tests (5 at most) or "none"; Example change before Ask
    const dk = seen.get("decides"), tk = seen.get("touches");
    p.decides = dk ? codeAddrsIn(dk).find((c) => c.symbol) || null : null;
    if (p.decides && !p.livesSyms.includes(p.decides.symbol)) p.livesSyms.push(p.decides.symbol);
    if (dk && !p.decides && setHasCode) err(p, 'change-decides: "' + L.changeKeys.decides + '" gives no path#symbol: name the function, route or check that applies the rule');
    if (dk && !tk) warn(p, 'change-touches: "' + L.changeKeys.decides + '" without "' + L.changeKeys.touches + '": list the callers and tests (check-set.mjs --uses ' + (p.decides ? p.decides.symbol : "<symbol>") + ' --repo), or write "none"');
    p.touches = tk ? [...new Set(codeAddrsIn(tk).map((c) => c.path))] : [];
    if (p.touches.length > 5) warn(p, 'change-touches: "' + L.changeKeys.touches + '" gives ' + p.touches.length + " files (limit 5): keep the callers that break first");
    // touches-entry: Also touches names the entries that pass through the Decision point, not only files
    if (tk && p.touches.length) {
      const tt = decode(authoredText(tk)).replace(L.changeKeys.touches, "").replace(/^[\s:：]+/, "");
      const ents = all(tk, (n) => (n.tag === "code" || n.tag === "kbd") && !n.gen).map((n) => ({ tag: n.tag, t: norm(textOf(n)) }))
        .filter(({ tag, t }) => t && !codeAddr(t) && !t.startsWith("#") && (tag === "kbd" || /\s/.test(t) || t.startsWith("/") || /^[A-Z]/.test(t) || /^--?[a-z]/i.test(t)));
      if (!/^(none|aucun)/i.test(tt.trim()) && !ents.length && !/["“«][^"”»]{2,40}["”»]/.test(tt)) err(p, 'touches-entry: "' + L.changeKeys.touches + '" lists files only: also name each entry that passes through the Decision point (a command, a button, a route, in <code> or <kbd>), or write none');
    }
    // touches-doc: Also touches names each doc that describes the behaviour today, when the page has owners
    if (tk && p.touches.length && ((p.deps || []).length || /\.mdx?\b/.test(decode(authoredText(seen.get("lives-in") || { children: [] })))) && !/\.(mdx?|txt|rst|adoc)#[\w-]/i.test(decode(authoredText(tk))) && !all(tk, (n) => n.tag === "a" && /^cr:\/\//i.test(n.attrs.href || "")).length)
      err(p, 'touches-doc: "' + L.changeKeys.touches + '" names no doc of the project (path#anchor) that describes this behaviour today: name each one, so the change updates it');
    if (ak && !seen.has("plain")) warn(p, 'change-plain: no "' + L.changeKeys.plain + '" row before "' + L.changeKeys.ask + '": say the example change in one sentence without code');
    // the Decision point says what it checks today, so the example request is not read as the current state
    if (dk && p.decides && decode(authoredText(dk)).replace(L.changeKeys.decides, "").replace(/^[\s:：]+/, "").split(/\s+/).filter((w) => w && !codeAddr(w.replace(/[.,;]+$/, "")) && !/^#/.test(w)).length < 3) warn(p, 'change-today: "' + L.changeKeys.decides + '" gives ' + p.decides.symbol + " only: say what it checks there today (each check, blocking or advisory)");
    if (ak && p.decides && !decode(authoredText(ak)).includes(p.decides.symbol)) warn(p, 'ask-decides: "' + L.changeKeys.ask + '" does not name ' + p.decides.symbol + ", the symbol of the Decision point");
  }
  if (NOTION.includes(type)) {
    if (!seen.has("lives-in") || !seen.has("ask")) err(p, 'notion page without "' + L.changeThis + '" (' + L.livesIn + ", " + L.askAgent + ")");
    if (type !== "concept" && !seen.has("if-change")) err(p, "change-impact: " + type + ' page without "' + L.changeKeys["if-change"] + '" in "' + L.changeThis + '": name the other uses of the symbol and the tests');
    const cardCode = all(root, (n) => hasClass(n, "set-rule") && !n.gen).some((card) => card.children.filter(isEl).some((el) => keyOf(el, L.ruleKeys) === "source" && codeAddrsIn(el).length));
    if ((((type === "mechanism" || type === "component") && setHasCode) || ((type === "concept" || type === "decision") && cardCode)) && !["lives-in", "ask"].some((k) => { const li = seen.get(k); return li && (codeAddrsIn(li).length || codeInText(authoredText(li))); }))
      err(p, 'change-code: "' + L.changeThis + '" names no code address (repo:path#symbol) while the set cites code');
    if (type !== "concept" && type !== "decision" && setHasCode && !seen.has("decides")) err(p, 'change-decides: "' + L.changeThis + '" has no "' + L.changeKeys.decides + '" row: the path#symbol of the function, route or check that applies the rule');
  }
  // Answers column: each kind of question of the page type has an anchor or n/a
  if (ANSWER_KINDS[row.type]) {
    const kinds = ANSWER_KINDS[row.type], given = new Set(row.answers.map((a) => a.kind));
    const unknown = row.answers.filter((a) => !kinds.includes(a.kind)).map((a) => a.kind);
    if (unknown.length) err(p, "answer-kinds: unknown kind " + unknown.join(", ") + " for a " + row.type + " (kinds: " + kinds.join(", ") + ")");
    const slots = row.type === "mechanism" ? ["screen", "edge-cases"].filter((k) => !given.has(k)) : [];
    if (slots.length) err(p, "mechanism-slots: the Answers column of outline.md answers no " + slots.join(", ") + ": screen = the decision screen of each human decision (what it shows, what it folds, each button, each reading aid and what it does not decide), or screen n/a: no human decision; edge-cases = the refusal table (message · cause · action), one row per refusal, empty, double, cut or odd input, visible, 4 rows at most (more go to a When it stops page)");
    const miss = kinds.filter((k) => !given.has(k) && !slots.includes(k));
    if (miss.length) warn(p, "answer-kinds: the Answers column of outline.md answers no " + miss.join(", ") + ': give "kind #anchor" or "kind n/a: reason"');
    for (const a of row.answers) {
      if (!a.anchor) continue;
      const el = all(root, (n) => n.attrs.id === a.anchor && !n.gen)[0];
      if (!el) err(p, "answer-anchor: #" + a.anchor + " (" + a.kind + ") is not on this page");
      if (el && a.kind === "edge-cases") {
        const d = el.tag === "details" ? el : ancestor(el, (n) => n.tag === "details"), s = d && d.children.find((c) => isEl(c) && c.tag === "summary");
        const box = d || el, c = all(box, (x) => x.tag === "li").length || all(box, (x) => x.tag === "tr" && !all(x, (y) => y.tag === "th").length).length;
        if (d && s) warn(p, "edge-fold: #" + a.anchor + " (edge-cases) is in a closed block: a case that makes a gesture fail is visible text; a closed block holds repetitions only");
        if (c > 4) { p.edgeMany = true; warn(p, "edge-many: #" + a.anchor + " holds " + c + " cases (4 at most): move the others to a When it stops page (troubleshooting template) on the path; never drop one"); }
      }
      if (el && (el.tag === "p" || el.tag === "div" && !el.children.some((c) => isEl(c) && c.tag !== "p"))) warn(p, "answer-form: #" + a.anchor + " (" + a.kind + ") is a paragraph: answer in a short form (table row, list item, card)");
    }
  }
  // screen-parts: a decision screen reads in the order of the eye: what to skip (and why it is safe), what to read (and each button), the aids (and what they do not decide)
  const SCREEN_PART = { skip: "skip", folds: "skip", read: "read", shows: "read", buttons: "read", aids: "aids" }, SCREEN_ORDER = ["skip", "read", "aids"];
  for (const sc of all(root, (n) => hasClass(n, "set-screen") && !n.gen)) {
    const seq = all(sc, (n) => n.attrs["data-key"] !== undefined).map((n) => SCREEN_PART[n.attrs["data-key"]]).filter(Boolean);
    const miss = SCREEN_ORDER.filter((k) => k !== "aids" && !seq.includes(k)), at = "the decision screen" + (sc.attrs.id ? " #" + sc.attrs.id : "");
    if (miss.length) err(p, "screen-parts: " + at + " has no " + miss.join(", ") + ' part: skip (what can be skipped, folded, and why that is safe), read (what is really read, and each button), each a data-key; then aids (each aid and what it does not decide) when the screen has one');
    else { const firsts = SCREEN_ORDER.map((k) => seq.indexOf(k)); if (!(firsts[0] < firsts[1] && (firsts[2] < 0 || firsts[1] < firsts[2]))) err(p, "screen-parts: " + at + " is not in reading order: skip, then read, then aids"); }
  }
  // edge-notice: a refusal that does not block names the function that computes the notice, and whether it runs before or after the write
  const edgeLi = (n) => n.tag === "li" && ancestor(n, (d) => { if (d.tag !== "details") return false; const s = all(d, (x) => x.tag === "summary")[0]; return !!s && /^(edge cases|cas limites)/i.test(norm(textOf(s))); });
  for (const el of all(root, (n) => !n.gen && (n.tag === "tr" || edgeLi(n)))) {
    const t = norm(el.tag === "tr" ? el.children.map(textOf).filter((x) => x.trim()).join(" · ") : textOf(el));
    if (!/does not block|doesn't block|does not stop|ne bloque pas/i.test(t)) continue;
    const hasCode = all(el, (n) => n.tag === "code" && !n.gen).length > 0, when = /\b(before|after|avant|après)\b/i.test(t);
    if (!hasCode || !when) warn(p, 'edge-notice: "' + t.slice(0, 70) + '" does not block, and gives no ' + [!hasCode && "function in <code> that computes the notice", !when && "before or after the write (or the freeze)"].filter(Boolean).join(" and ") + ": name both");
  }
  // vague-if: "when present", "if any", "may be" hide who creates the item and what is kept
  const btText = (n) => n.gen || ["script", "style", "nav"].includes(n.tag) ? "" : n.tag === "code" || n.tag === "kbd" ? "`" + textOf(n) + "`" : n.text !== undefined ? n.text : n.children.map(btText).join(n.tag === "tr" ? " " : "");
  const VAGUE = /\b(when present|if present|where present|if any|when available|if available|may (?:be|exist|remain|contain|hold|include|have|appear|stay|already))\b|le cas échéant|si présente?s?\b|s['’]il y en a|s['’]il existe|éventuel|peuvent? (?:exister|rester)/i;
  let vagueN = 0;
  for (const el of all(root, (n) => ["p", "li", "td", "dd"].includes(n.tag) && !n.gen && !all(n, (d) => ["p", "li", "ul", "ol", "table", "div", "dl"].includes(d.tag)).length)) {
    for (const s of decode(btText(el)).replace(/\s+/g, " ").split(/(?<=[.!?;])\s+/)) {
      if (!VAGUE.test(s) || s.includes("`") || /\b(created|written|made|added|opened|filled|set) by\b|\b(créée?s?|écrite?s?|ajoutée?s?|ouverte?s?)\b.{0,40}\bpar\b/i.test(s)) continue;
      if (++vagueN <= 3) warn(p, 'vague-if: "' + s.trim().slice(0, 90) + '": name the entry that creates the item, in <code>, or say for each part what is kept, cut (to how much) or removed');
    }
  }
  if (vagueN > 3) warn(p, "vague-if: " + (vagueN - 3) + " more sentence(s) like these on the page");
  // code-wbr: a short name stays on one line
  for (const el of all(root, (n) => n.tag === "code" && !n.gen && all(n, (d) => d.tag === "wbr").length && decode(textOf(n)).length < 30)) warn(p, "code-wbr: <code>" + decode(textOf(el)) + "</code> is under 30 characters and holds <wbr>: keep a short name on one line (set.css does)");
  // nobr-name: a hyphenated term of ## Terms or an item ID never breaks at its hyphen (set.css keeps <code> whole)
  const HY = O.terms.flatMap((t) => t.forms).filter((f) => /\w-\w/.test(f)), HY_RE = new RegExp("(?<![\\w-])(" + [...HY.map(reEsc), "[A-Z]{3}-[RSDF]\\d\\d"].join("|") + ")(?![\\w-])", "g");
  const loose = new Set(); let looseN = 0;
  walk(root, (n) => { for (const c of n.children) if (c.text !== undefined && !n.gen && !["code", "kbd", "pre", "script", "style", "title", "nav", "summary"].includes(n.tag) && !/^h\d$/.test(n.tag) && !ancestor(c, (x) => x.gen || hasClass(x, "set-nobr") || ["code", "kbd", "pre", "nav", "h1", "h2", "h3", "h4"].includes(x.tag)))
    for (const m of decode(c.text).matchAll(HY_RE)) { if (!m.index && n.children[0] === c && ["p", "li", "td", "th", "dd", "summary"].includes(n.tag)) continue; looseN++; loose.add(m[1]); } }); // a name that opens its block cannot wrap
  if (looseN) warn(p, "nobr-name: " + looseN + " hyphenated name(s) outside <code> may break at the hyphen (" + [...loose].slice(0, 4).join(", ") + '): wrap each in <span class="set-nobr">');
  // cell-fragments: a cell or a bullet with 3 colons or more is a list of fragments
  let fragN = 0;
  for (const el of all(root, (n) => (n.tag === "td" || n.tag === "li") && !n.gen && !all(n, (d) => ["ul", "ol", "table", "li"].includes(d.tag)).length)) {
    const t = decode(btText(el)).replace(/`[^`]*`/g, " "), k = (t.match(/:(?=\s|$)/g) || []).length - all(el, (d) => hasClass(d, "set-key")).length; // a card key is a label
    if (k >= 3 && ++fragN <= 3) warn(p, 'cell-fragments: "' + norm(t).slice(0, 70) + '" has ' + k + ' colons: write each outcome as a sentence, "If X, Y."');
  }
  if (fragN > 3) warn(p, "cell-fragments: " + (fragN - 3) + " more cell(s) like these on the page");
  // exclusion-dest: what is excluded says where it goes
  const EXCL = /\b(excluded|dropped|skipped|not kept|left out)\b|\b(exclue?s?|écartée?s?|ignorée?s?|pas gardée?s?)\b/i, DEST = /\b(goes?|go|stays?|moves?|kept|lands?|ends? up|sent|written|remains?)\s+(to|in|into|on|back)\b|\binto\b|→|->|\b(va|vont|reste|restent|part|partent|passe|passent)\s+(dans|en|vers|à)\b/i;
  let exclN = 0;
  for (const el of all(root, (n) => ["p", "li", "td", "dd"].includes(n.tag) && !n.gen && !all(n, (d) => ["p", "li", "ul", "ol", "table", "div", "dl"].includes(d.tag)).length)) {
    for (const s of decode(btText(el)).replace(/\s+/g, " ").split(/(?<=[.!?;])\s+/)) {
      if (!EXCL.test(s) || DEST.test(s)) continue;
      if (++exclN <= 3) warn(p, 'exclusion-dest: "' + s.trim().slice(0, 90) + '": say where the item goes (goes to, stays in, moves to, →)');
    }
  }
  if (exclN > 3) warn(p, "exclusion-dest: " + (exclN - 3) + " more sentence(s) like these on the page");
  // case-rule: a troubleshooting Cause names the rule behind it
  for (const el of all(root, (n) => n.tag === "article" && hasClass(n, "set-case"))) {
    const cause = all(el, (n) => n.tag === "p" && (n.children.find((c) => c.tag === "b") || {}).children && /^(cause)\b/i.test(norm(textOf(n.children.find((c) => c.tag === "b")))))[0];
    if (cause && !/\b[A-Z]{3}-[RSD]\d\d\b|\bno rule\b|aucune règle/i.test(textOf(cause))) warn(p, 'case-rule: Cause "' + norm(textOf(cause)).slice(0, 70) + '" names no rule: cite the rule or decision ID (REL-R01), or say "no rule"');
  }
  for (const el of all(root, (n) => (n.tag === "li" || n.tag === "p") && !n.gen && norm(textOf(n)).startsWith(L.askAgent))) {
    const req = norm(textOf(el)).slice(L.askAgent.length).replace(/^\s*:\s*/, "");
    if (!L.ask.test(req)) warn(p, 'request outside the grammar: "' + req.slice(0, 90) + '". Write: ' + L.grammar);
  }
  const prose = (n) => n.gen || ["code", "pre", "kbd", "nav", "script", "style"].includes(n.tag) ? "" : n.text !== undefined ? n.text : n.children.map(prose).join(" ");
  if (p.main && L.should.test(decode(prose(p.main)))) warn(p, "main content uses " + L.shouldWord + ": write must, must not or can");
  // IDs: each has its own heading (text "ID name", id = lower-case ID), no other heading holds its text
  const idHeads = all(root, (n) => /^h[1-4]$/.test(n.tag) && !n.gen && ID_HEAD(n));
  for (const id of row.ids) {
    const own = idHeads.find((h) => ID_HEAD(h) === id);
    if (!own) err(p, "ID " + id + ' has no heading of its own (h3 or h4 "' + id + ' <name>" with id="' + id.toLowerCase() + '")');
    else if (own.attrs.id !== id.toLowerCase()) err(p, "ID heading " + id + ' needs id="' + id.toLowerCase() + '"');
    for (const h of all(root, (n) => /^h[1-6]$/.test(n.tag) && !n.gen && n !== own)) if (norm(textOf(h)).includes(id)) err(p, 'heading "' + norm(textOf(h)).slice(0, 50) + '" contains ' + id + ": only its own heading may (docs read would find two sections)");
  }
  for (const h of idHeads) if (!row.ids.includes(ID_HEAD(h))) err(p, "ID heading " + ID_HEAD(h) + " is not listed for this page in outline.md (IDs column)");
  // rules: one card per own R-ID, a cap of own IDs per page type, a fork links a rule it details, Steer or Impact on a mechanism
  const ownR = row.ids.filter((x) => x[4] === "R");
  for (const id of ownR) {
    const own = idHeads.find((h) => ID_HEAD(h) === id);
    if (own && !ancestor(own, (n) => n.tag === "article" && hasClass(n, "set-rule"))) err(p, "rule-no-card: " + id + ' is not in a rule card: write <article class="set-rule"> with If, Then, Otherwise, Why, Source');
  }
  if (RULE_CAP[row.type]) {
    const [kind, cap] = RULE_CAP[row.type], n = row.ids.filter((x) => x[4] === kind).length;
    if (n > cap) err(p, "rule-cap: a " + row.type + " page owns " + n + " " + kind + " IDs (limit " + cap + "): split the page by meaning");
    if (row.type === "decision" && ownR.length) err(p, "rule-cap: a decision page owns no rule ID (" + ownR.join(", ") + "): give the rule to a concept or mechanism page and link it");
  }
  if (ownR.length) for (const fk of all(root, (n) => hasClass(n, "set-fork") && !n.gen)) {
    const linked = all(fk, (n) => n.tag === "a").some((a) => { const fr = safeDecode((a.attrs.href || "").split("#")[1] || "").toLowerCase(); return ownR.some((id) => id.toLowerCase() === fr || norm(textOf(a)).includes(id)); });
    if (!linked) warn(p, "fork-id: a fork links none of the rules of this page (" + ownR.join(", ") + "): end the branch that a rule details with its ID as a link");
  }
  if (row.type === "mechanism") {
    const ck = h2(L.check);
    if (!(ck && all(ck.parent, (n) => n.tag === "details" && /^(steer|impact)$/i.test(n.attrs["data-check"] || "")).length)) warn(p, 'steer-missing: "' + L.check + '" has no Steer or Impact question (<details data-check="steer"> or data-check="impact")');
  }
  for (const br of all(root, (n) => hasClass(n, "set-branches") && !n.gen)) { const n = br.children.filter(isEl).length; if (n > 3) warn(p, "fork-branches: a fork with " + n + " branches (limit 3): put the end states in a state table, one row per state, none left out; or draw a branching-decision (references/diagram.md)"); }
  const v0 = p.visualsList[0];
  if (row.type === "hub" && v0 && ["set-flow", "set-steps", "set-track"].some((k) => hasClass(v0, k))) warn(p, "hub-first-visual: the first visual of a hub is a " + classes(v0).find((k) => /^set-(flow|steps|track)$/.test(k)) + ": open with a structure map (set-facts or a diagram of the parts)");
  if (row.type === "home" && v0) { const bad = all(v0, (n) => hasClass(n, "set-node")).filter((n) => codeAddrsIn(n).length || L.notWritten && norm(textOf(n)).toLowerCase().includes(L.notWritten.toLowerCase())).map((n) => norm(textOf(all(n, (x) => x.tag === "strong")[0] || n)).slice(0, 30)); if (bad.length) warn(p, "map-code: " + bad.length + " node(s) of the home map hold a code path or a not-written line (" + bad.slice(0, 3).join(", ") + "): keep the map for meaning; list code under it with outline.md ## Code and <!-- nav code -->"); }
  // home-code: the home page names the parts; their pages give the addresses (generated regions, the map and Change this aside)
  if (row.type === "home") { const TXT = ["p", "li", "td", "dd", "figcaption", "summary"], skip = (n) => n.gen || n.tag === "footer" || hasClass(n, "set-change") || hasClass(n, "set-node");
    const hits = all(p.main || root, (n) => TXT.includes(n.tag) && !n.gen && !skip(n) && !ancestor(n, (x) => skip(x) || TXT.includes(x.tag))).flatMap((n) => codeAddrsIn(n));
    if (hits.length) warn(p, "home-code: the home page holds " + hits.length + " code path(s) in its own text (" + [...new Set(hits.map((h) => typeof h === "string" ? h : h.path || h.addr || String(h)))].slice(0, 3).join(", ") + "): name the part and link its page; code addresses go in outline.md ## Code"); }
  // summary-words: a summary says what its block holds, in plain words, with no code path
  for (const s of all(p.main || root, (n) => n.tag === "summary" && !n.gen)) {
    const glued = s.children.findIndex((c, i) => c.text !== undefined && /\S$/.test(decode(c.text)) && isEl(s.children[i + 1] || {}) && !BLOCK.has(s.children[i + 1].tag) && !/^h[1-6]$/.test(s.children[i + 1].tag) && /^[\p{L}\p{N}]/u.test(norm(textOf(s.children[i + 1]))));
    if (glued >= 0) warn(p, 'summary-space: <summary> "' + norm(textOf(s)).slice(0, 40) + '" glues its title to the phrase after it: put a space before the <' + s.children[glued + 1].tag + ">");
    if (codeAddrsIn(s).length) warn(p, "summary-words: a <summary> holds a code path (" + norm(textOf(s)).slice(0, 40) + "): say in plain words what the block holds; the path goes inside");
    else {
      const t = norm(s.children.map(textOf).join(" ")), ph = norm(s.children.filter((c) => !(isEl(c) && c.tag === "h2")).map(textOf).join(" ")), head = all(s, (n) => n.tag === "h2").length > 0;
      if (head) { const n = +(ph.match(/^(\d+)\b/) || [])[1], d = s.parent, c = d ? all(d, (x) => x.tag === "li" && !x.attrs["data-cr-item"]).length : 0; if (n && c && n !== c) warn(p, "summary-words: <summary> " + t + " says " + n + " items but the block holds " + c); }
      else if (!/[?:\d]/.test(t) && t.split(" ").length <= 5) warn(p, "summary-words: <summary> " + t + " says only its title: add what it holds (the count and the subjects)");
    }
  }
  // number-space: a thousands group written with a plain space can split across two lines
  { const txt = p.raw.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|pre|code)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, "\u0001"), m = txt.match(/(?<![\w.,-])\d{1,3}(?: \d{3})+(?![\w]|[.,]\d)/g);
    p.numSpace = m;
    if (m) warn(p, "number-space: " + m.slice(0, 3).join(", ") + " has a plain space between its thousands: write &nbsp; (or U+202F) so the number never splits across two lines"); }
  // table-class: the narrow-screen rules (labels in each cell, header hidden) belong to class cr-table
  // label-value: the reader lays a cr-list item and a case line out as a grid: one label, one value, no loose text
  { const lv = (n) => { const k = n.children.filter((c) => isEl(c) || norm(c.text || "")); return k.length === 2 && k.every(isEl); };
    const bad = all(p.main || root, (n) => !n.gen && (n.tag === "li" && hasClass(n.parent || {}, "cr-list") && !ancestor(n, (x) => hasClass(x, "set-change")) || n.tag === "p" && !!ancestor(n, (x) => hasClass(x, "set-case"))) && !lv(n));
    if (bad.length) err(p, "label-value: " + bad.length + " item(s) of a cr-list or a case (" + norm(textOf(bad[0])).slice(0, 40) + ") do not hold one label and one value: write <b>Label</b> <span>value</span>; a list of sentences is a bare <ul>"); }
  // slot-repeat: In short, Check yourself and Remember hold a fact the steps lack
  { const steps = all(p.main || root, (n) => hasClass(n, "set-steps") && !n.gen);
    const toks = (n) => new Set([...all(n, (x) => x.tag === "code").map((x) => norm(decode(textOf(x))).toLowerCase()), ...(decode(flowText(n, () => false)).match(/\d+(?:[.,\u00a0\u202f ]\d+)*/g) || []).map((x) => x.replace(/[\u00a0\u202f ]/g, ""))]);
    const have = new Set(steps.flatMap((s) => [...toks(s)]));
    if (steps.length) for (const lab of [p.L.inShort, p.L.check, p.L.remember]) { const s = (h2(lab) || {}).parent, ts = s && s.tag === "section" ? [...toks(s)] : [];
      if (ts.length >= 2 && ts.every((t) => have.has(t))) warn(p, 'slot-repeat: "' + lab + '" only repeats numbers and code names of the steps (' + ts.slice(0, 3).join(", ") + "): remove it, or give the fact the steps lack"); } }
  // defect-fix: a proved defect and a troubleshooting case end with a Fix line
  { const fx = (n) => /\b(fix|correctif)\b/i.test(textOf(n)), miss = [];
    for (const h of all(p.main || root, (n) => /^h[23]$/.test(n.tag) && !n.gen && /can fail when|peut échouer quand/i.test(textOf(n)))) if (h.parent && !fx(h.parent)) miss.push(norm(textOf(h)));
    for (const a of all(p.main || root, (n) => n.tag === "article" && hasClass(n, "set-case"))) if (!fx(a)) miss.push(norm(textOf(all(a, (n) => /^h\d$/.test(n.tag))[0] || a)).slice(0, 40));
    if (miss.length) warn(p, "defect-fix: " + miss.slice(0, 3).join("; ") + " end(s) with no Fix line: the function to change, the change in one sentence, the guard modes kept, 2 or 3 test cases"); }
  for (const t of all(p.main || root, (n) => n.tag === "table" && !n.gen && !hasClass(n, "cr-table"))) warn(p, 'table-class: a <table> without class="cr-table" keeps its header and its in-cell labels on a narrow screen (labels twice): use <table class="cr-table"> inside <div class="cr-table-wrap">');
  { const seenHref = new Map(); for (const a of all(p.main || root, (n) => n.tag === "a" && !n.gen && n.attrs.href)) { const h = a.attrs.href.trim(); if (!/#[a-z]{2,6}-[a-z]{0,2}\d{2,}$/i.test(h) || ancestor(a, (x) => hasClass(x, "set-change"))) continue; seenHref.set(h, (seenHref.get(h) || 0) + 1); }
    const twice = [...seenHref].filter(([, n]) => n > 1).map(([h]) => h); if (twice.length) warn(p, "link-twice: " + twice.slice(0, 3).join(", ") + " linked more than once: link each target once"); }
  // terms of outline.md: the first use on a page links to its glossary entry
  if (O.terms.length && !["glossary", "find"].includes(row.type)) {
    const gl = O.rows.find((x) => x.type === "glossary");
    for (const t of O.terms) {
      const u = firstUse(p, new RegExp("(?<![\\p{L}\\p{N}_-])(?:" + t.forms.map(reEsc).join("|") + ")(?![\\p{L}\\p{N}_-])", "iu"));
      if (!u) continue;
      const [path, fr] = u.a ? (u.a.attrs.href || "").split("#") : [];
      const linked = gl && path && basename(path) === gl.file && safeDecode(fr || "") === t.id;
      // In short: a term the reader may not know links to its entry or comes with its plain words (inshort-term)
      if (!u.a && u.inAnswer && !/^\s*\(/.test(u.after)) warn(p, 'inshort-term: "' + u.match + '" in "' + p.L.inShort + '" is a term of outline.md with no link and no plain words: link it to ' + (gl ? gl.file : "the glossary") + "#" + t.id + ", or add its plain words in parentheses");
      else if (!linked) warn(p, 'term-link: first use of "' + u.match + '" has no link to ' + (gl ? gl.file : "the glossary") + "#" + t.id);
    }
  }
  for (const m of new Set(decode(authoredText(root)).match(ID_ANY) || [])) {
    if (retired.has(m)) { const e = retired.get(m); err(p, "retired ID " + m + " in use (retired " + e.retired + (isEmpty(e.replacedBy) ? "" : ", replaced by " + e.replacedBy) + ")"); }
    else if (!registryIds.has(m)) {
      if (setCodes.has(m.slice(0, 3))) err(p, "ID " + m + " is not in the ID registry of outline.md (a typo, or an ID never born: add it)");
      else warn(p, "ID " + m + " is not in the ID registry of outline.md (if it belongs to another set, leave it)");
    }
  }
  const slugs = new Set();
  for (const h of all(root, (n) => /^h[1-6]$/.test(n.tag) && !n.gen)) { const s = slug(textOf(h)); if (!s) continue; if (slugs.has(s)) warn(p, 'duplicate heading slug "' + s + '": docs read names the second one ' + s + "-2"); slugs.add(s); }
  if (h2(L.sources) && !CHECKED.test(decode(textOf(root)))) warn(p, '"' + L.sources + '" has no line "' + (p.lang === "fr" ? "Vérifié le <date> à <commit sha>" : "Checked <date> at <commit sha>") + '": --stale recorded cannot read it');
  // owners: every Source or owner link is in depends_on, and depends_on matches outline.md
  if (row.type !== "find") {
    if (!p.deps.length) { if (row.deps.length) err(p, "depends_on missing in the metadata: list its owner document IDs (outline.md has " + row.deps.join(", ") + "; code only: depends_on: [] on both sides)"); }
    else if (p.deps.length > 4) warn(p, "depends_on lists " + p.deps.length + " owners (1-4)");
  }
  const a1 = [...new Set(p.deps)].sort(), a2 = [...new Set(row.deps)].sort();
  if (a1.join("\n") !== a2.join("\n")) err(p, "depends_on differs from outline.md (page: " + (a1.join(", ") || "none") + "; outline: " + (a2.join(", ") || "none") + ")");
  const owners = new Set();
  for (const a of all(root, (n) => n.tag === "a" && !n.gen)) { const h = (a.attrs.href || "").trim(); const id = /^cr:\/\//i.test(h) ? h.slice(5).split("#")[0] : a.attrs["data-cr-document"]; if (id) owners.add(id); }
  for (const id of owners) if (!setMetaIds.has(id) && !p.deps.includes(id)) err(p, "Source or owner link cr://" + id + " is missing from depends_on");
  // hub: lists every page of its area, ends in a check
  if (row.type === "hub") {
    const targets = new Set(all(root, (n) => n.tag === "a" && n.attrs.href).map((a) => a.attrs.href.split("#")[0]));
    const miss = O.rows.filter((x) => O.W(x) && x.code === row.code && x !== row && !targets.has(x.file)).map((x) => x.file);
    if (miss.length) err(p, "hub misses pages of its area: " + miss.join(", "));
    const ca = h2(L.checkArea);
    if (!ca) err(p, 'hub without "' + L.checkArea + '" (every area path ends in a check)');
    else { const q = all(ca.parent, (n) => n.tag === "summary").length; if (q < 3) warn(p, '"' + L.checkArea + '" has ' + q + " questions (3 to 6)"); }
  }
  if (REPO) for (const c of codeAddrs(p)) { if (!existsSync(join(resolve(REPO), c.path))) err(p, "cited code path missing in " + REPO + ": " + c.text); else if (c.symbol) repoSymbols.push({ p, c });
    if (c.repo && !repoNames().includes(c.repo)) err(p, "repo-prefix: " + c.text + ' names the repo "' + c.repo + '", but --repo is ' + repoNames().join(" or ") + ": write " + repoNames()[0] + ":" + c.path); }
}
const repoSymbols = [];

// ---- per-page checks
// the role and state values the stylesheets of a page style; the fallback lists when it links none
const cssCache = new Map();
function styled(p) {
  const roles = new Set(), states = new Set(), from = [];
  for (const s of all(p.root, (n) => n.tag === "link" && /stylesheet/i.test(n.attrs.rel || ""))) {
    const h = (s.attrs.href || "").trim();
    if (!h || /^[a-z][a-z0-9+.-]*:|^\/\//i.test(h)) continue;
    const f = resolve(dir, h);
    if (!cssCache.has(f)) cssCache.set(f, existsSync(f) ? readFileSync(f, "utf8") : null);
    const css = cssCache.get(f);
    if (css === null) continue;
    from.push(h);
    for (const m of css.matchAll(/\[data-(role|state)\s*=\s*["']?([\w-]+)["']?(?:\s+[is])?\s*\]/g)) (m[1] === "role" ? roles : states).add(m[2]);
  }
  return from.length ? { roles, states, from: from.join(", ") } : { roles: new Set(ROLES), states: new Set(STATES), from: "the default list" };
}
// a bar of 3 px or more on the left edge of a block (calm rule 1); an arrow drawn by ::before or ::after is not one
const isBar = (body) => { const m = /border-(?:left|inline-start)(?:-width)?\s*:[^;}]*?([\d.]+)px/i.exec(body), s = /box-shadow\s*:[^;}]*inset\s+([\d.]+)px\s+0(?:px)?\s/i.exec(body); return (m && m[1] >= 3 && !/transparent/.test(m[0])) || (s && s[1] >= 3); };
const barsOf = (css) => [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => !/::?(before|after)\b/.test(m[1]) && isBar(m[2])).map((m) => m[1].trim().split("\n").pop());
const barsSaid = new Set();
const err = (p, m) => p.errors.push(m);
const warn = (p, m) => p.warnings.push(m);
const hasPh = (s) => s.includes("{{");
const seenMeta = new Map(), seenQuestion = new Map();
const homeAreas = new Set();
if (V3 && pages.get("index.view.html")) all(pages.get("index.view.html").root, (n) => n.attrs["data-area"] !== undefined && n.tag !== "main").forEach((n) => homeAreas.add(n.attrs["data-area"]));
const retired = new Map(V3 ? O.registry.filter((e) => e.status === "retired").map((e) => [e.id, e]) : []);
const registryIds = new Set(V3 ? O.registry.map((e) => e.id) : []);
// codes of this set: areas, moves and the prefixes of registered IDs (a small set has a project code in its IDs only)
const setCodes = new Set(V3 ? O.areas.map((a) => a.code).concat(O.moves.map((m) => m.born), O.registry.map((e) => e.id.slice(0, 3))) : []);
const setMetaIds = new Set([...pages.values()].map((p) => p.metaId).filter(Boolean));
// the set cites code: then the Change this of a mechanism or a component names code too
const setHasCode = [...pages.values()].some((p) => codeAddrs(p).length > 0);

for (const p of pages.values()) {
  const { raw, root, L, lang } = p;
  const row = V3 ? O.rowOf.get(p.f) : null;
  const bytes = Buffer.byteLength(raw);
  p.bytes = bytes;
  if (bytes > 750000) err(p, "file over 750 000 bytes (the reader refuses it)");
  if (Buffer.byteLength(raw.replace(MODEL, "")) > 40000 && !(V3 && row && row.type === "find")) warn(p, "page over 40 000 bytes");
  if (!ALLOW_PH && raw.includes("{{")) err(p, "placeholder {{ left in the page");
  // double-escape: an entity escaped twice shows as "&amp;" or "&#39;" to the reader (in code, only &#…; is wrong)
  {
    const bad = new Set();
    const walk = (n, inCode) => { for (const c of n.children || []) {
      if (c.text !== undefined) for (const m of c.text.matchAll(inCode ? /&amp;#(?:\d+|x[0-9a-f]+);/gi : /&amp;(?:amp|lt|gt|quot|apos|nbsp|#\d+|#x[0-9a-f]+);/gi)) bad.add(m[0]);
      else if (isEl(c) && !["script", "style"].includes(c.tag)) walk(c, inCode || ["code", "pre", "kbd"].includes(c.tag));
    } };
    walk(root, false);
    if (bad.size) err(p, "double-escape: the text shows " + [...bad].join(", ") + " to the reader: write the character, or one entity (&amp; not &amp;amp;)");
  }
  // cr-link: a cr:// link leads nowhere outside the Hub
  { const crs = all(root, (n) => n.tag === "a" && !n.gen && /^cr:\/\//i.test(n.attrs.href || ""));
    if (crs.length) warn(p, "cr-link: " + crs.length + " cr:// link(s) (" + crs.slice(0, 3).map((a) => '"' + norm(textOf(a)).slice(0, 30) + '"').join(", ") + "): link a page of the set by its relative href; an owner outside the set is plain text with its path in <code> (docs/x.md#section)"); }
  // code-count: Where the code is (N), N = the addresses in the block
  for (const d of all(root, (n) => n.tag === "details" && !hasClass(n, "set-changes") && (hasClass(n, "set-code") || (n.children.find((c) => isEl(c) && c.tag === "summary") && norm(textOf(n.children.find((c) => isEl(c) && c.tag === "summary"))).startsWith(L.whereCode))))) {
    const s = d.children.find((c) => isEl(c) && c.tag === "summary"), m = s && norm(textOf(s)).match(/\((\d+)\)/), n = all(d, (x) => x.tag === "code").length;
    if (!d.gen) warn(p, "code-count: " + L.whereCode + " is written by hand: put <!-- nav code --> <!-- /nav --> and run --write-nav");
    if (m && +m[1] !== n) err(p, "code-count: " + L.whereCode + " says (" + m[1] + ") but the block holds " + n + " addresses: run --write-nav");
  }

  // metadata
  const meta = p.meta;
  if (!p.metaId) err(p, "metadata comment with context_room.id missing after the doctype");
  else if (seenMeta.has(p.metaId)) err(p, "duplicate context_room.id " + p.metaId + " (also in " + seenMeta.get(p.metaId) + ")");
  else seenMeta.set(p.metaId, p.f);
  if (!p.hasLang) warn(p, "<html lang> missing: English labels assumed");

  if (p.h1s.length !== 1) err(p, "expected exactly one h1, found " + p.h1s.length);
  const main = p.main;
  let type = null;
  if (!main) err(p, "main.cr-page missing");
  else if (!main.attrs["data-page-type"]) err(p, "data-page-type missing on main");
  else if (!TYPES.includes(main.attrs["data-page-type"])) err(p, "unknown data-page-type " + main.attrs["data-page-type"]);
  else type = main.attrs["data-page-type"];
  p.type = type || "?";
  if (!V3 && meta && !/depends_on:\s*(\n\s*-\s*\S|\[\s*\S)/.test(meta[1])) warn(p, "no depends_on owner in the metadata");

  // headings
  const heads = all(root, (n) => /^h[1-3]$/.test(n.tag));
  const idsSeen = new Set();
  for (const h of heads) {
    const t = norm(textOf(h));
    if (BANNED_TITLES.includes(t.toLowerCase())) warn(p, "banned title: " + t);
    if (h.tag === "h1") continue;
    const id = h.attrs.id;
    if (!id) { if (h.tag === "h2") err(p, 'h2 "' + t + '" has no id'); continue; }
    if (idsSeen.has(id)) err(p, "duplicate id " + id); idsSeen.add(id);
    const idHead = V3 && ID_HEAD(h) && id === ID_HEAD(h).toLowerCase();
    if (!idHead && !(hasPh(t) || hasPh(id)) && id !== slug(t)) (/^h[234]$/.test(h.tag) && !h.gen ? err : warn)(p, (/^h[234]$/.test(h.tag) ? "heading-id: " : "") + "id " + id + " differs from the slug of its text (" + slug(t) + "): docs read finds a section by that slug");
  }
  const dupOther = new Map();
  all(root, (n) => n.attrs.id).forEach((n) => { if (/^h[1-3]$/.test(n.tag)) return; if (dupOther.has(n.attrs.id) || idsSeen.has(n.attrs.id)) err(p, "duplicate id " + n.attrs.id); dupOther.set(n.attrs.id, 1); });

  // blocks
  const h2 = (label) => all(root, (n) => n.tag === "h2" && norm(textOf(n)) === label)[0];
  const need = (block, ok, what) => { if (type && REQ[block].includes(type) && !ok) err(p, "required block missing: " + what); };
  const crumb = all(root, (n) => n.tag === "nav" && hasClass(n, "set-crumb"))[0];
  const current = (n) => n && all(n, (x) => x.attrs["aria-current"] === "page").length;
  const pathNav = all(root, (n) => n.tag === "nav" && hasClass(n, "set-path"))[0];
  need("crumb", crumb && (current(crumb) || (V3 && current(pathNav))), "breadcrumb (nav.set-crumb with aria-current)");
  if (crumb && p.f !== "index.view.html" && !all(crumb, (n) => n.tag === "a" && /^index\.view\.html/.test(n.attrs.href || "")).length) err(p, "breadcrumb has no link to index.view.html");
  if (!p.questionEl) err(p, "no question (p) right under the h1");
  if (!V3) need("guide", all(root, (n) => hasClass(n, "set-guide")).length, "guide line (.set-guide)");
  need("inShort", h2(L.inShort), '"' + L.inShort + '"');
  const checkH = h2(L.check);
  need("check", checkH, '"' + L.check + '"');
  need("remember", h2(L.remember), '"' + L.remember + '"');
  const srcH = h2(L.sources);
  need("sources", srcH && ancestor(srcH, (n) => n.tag === "footer"), '"' + L.sources + '" in the page footer (footer.set-foot)');
  for (const f of all(root, (n) => n.tag === "footer" && hasClass(n, "cr-footer"))) if (all(f, (n) => /^(h[1-6]|ul|ol|nav|details)$/.test(n.tag)).length) warn(p, "footer.cr-footer is one flex row in the reader: use footer.set-foot for a footer that holds blocks");
  for (const lab of [L.inShort, L.check, L.remember]) { const h = h2(lab); if (h && ancestor(h, (n) => n.tag === "details")) warn(p, "fixed block inside <details>: " + lab); }
  if (checkH) { const sec = checkH.parent; const q = all(sec, (n) => n.tag === "summary").length; if (!q) warn(p, "no question in " + L.check + ": remove the block"); }
  const pager = all(root, (n) => n.tag === "nav" && hasClass(n, "set-pager"))[0];
  p.pager = pager; p.guide = all(root, (n) => hasClass(n, "set-guide"))[0];
  if (type) {
    const rels = pager ? all(pager, (n) => n.tag === "a").map((a) => a.attrs.rel) : [];
    // a home alone on its Start path has no Next (a small set before its pages are written)
    const wantRels = type === "home" ? (O && O.rows && !O.rows.some((x) => x.path && x.path.name === "Start" && x.file !== "index.view.html" && O.W(x)) ? [] : ["next"]) : type === "hub" ? (V3 ? ["up", "next"] : ["next"]) : type === "glossary" || type === "find" ? ["up"] : ["up", "next"];
    const hrefOf = (r) => { const a = pager && all(pager, (n) => n.tag === "a" && n.attrs.rel === r)[0]; return a ? (a.attrs.href || "").split("#")[0] : null; };
    if (!pager) err(p, "pager (nav.set-pager) missing");
    else for (const r of wantRels) if (!rels.includes(r) && !(r === "up" && hrefOf("next") && V3 && ["hub", "home"].includes((O.rows.find((x) => x.file === hrefOf("next")) || {}).type))) err(p, "pager link rel=" + r + " missing");
    if (hrefOf("prev") && hrefOf("prev") === hrefOf("up")) warn(p, "Previous and Up go to the same page (" + hrefOf("prev") + "): keep Up only");
    if (V3 && !rels.includes("next") && !all(root, (n) => n.attrs["data-primary"] !== undefined).length) err(p, "dead end: no Next in the pager and no primary card (data-primary)");
  }

  // classes
  const unknown = new Set();
  all(root, (n) => classes(n).length).forEach((n) => classes(n).forEach((c) => { if (c.startsWith("cr-") && !KNOWN_CR.has(c)) unknown.add(c); }));
  if (unknown.size) warn(p, "unknown cr- class (not in the guide): " + [...unknown].join(", "));

  // images
  for (const im of all(root, (n) => n.tag === "img")) if (!/^data:/i.test(im.attrs.src || "")) err(p, "<img> src is not a data: URI");

  // stylesheet: the reader puts a relative one inline
  const sheets = all(root, (n) => n.tag === "link" && /stylesheet/i.test(n.attrs.rel || ""));
  if (!sheets.length) warn(p, 'no <link rel="stylesheet" href="set.css">');
  for (const s of sheets) { const h = (s.attrs.href || "").trim(); if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(h)) err(p, "stylesheet " + h + " is not a relative file"); else if (!h || !existsSync(resolve(dir, h))) err(p, "stylesheet not found: " + h); }

  // links (an address must work for the Hub, getElementById, and in v3 for docs read, findSection)
  const checkedAddr = new Set();
  const checkAddress = (target, frag, shown) => {
    if (!frag || !target) return;
    if (checkedAddr.has(target.f + "#" + frag)) return;
    checkedAddr.add(target.f + "#" + frag);
    let id;
    try { id = decodeURIComponent(frag); } catch { err(p, "address " + shown + ": malformed %-escape in the fragment"); return; }
    if (!target.ids.has(id)) { err(p, "anchor not found: " + shown); return; }
    if (V3) { const why = docsRead(target, id); if (why) err(p, "address " + shown + ": docs read cannot resolve it (" + why + "); docs read finds headings only: put the id on the heading above a list item, row or card, or link that heading"); }
  };
  for (const a of all(root, (n) => n.tag === "a" && n.attrs.href !== undefined)) {
    const href = a.attrs.href.trim();
    const t = norm(textOf(a)).toLowerCase();
    if (BANNED_LINKS.includes(t)) warn(p, 'link text "' + t + '"');
    p.links.push(href);
    p.linkInfo.push({ href, text: norm(textOf(a)), a });
    if (ALLOW_PH && hasPh(href)) continue;
    if (/^(https?:|mailto:)/i.test(href)) { err(p, "external link " + href + " (name the source in text)"); continue; }
    if (/^cr:\/\//i.test(href) || /^[a-z][a-z0-9+.-]*:/i.test(href)) continue;
    const [path, frag] = href.split("#");
    let target = p;
    if (path) {
      const abs = resolve(dir, path);
      if (!existsSync(abs) || !statSync(abs).isFile()) {
        if (abs.startsWith(dir + sep)) err(p, "link to a missing file: " + href);
        else warn(p, "link to a file outside the set is absent here: " + href + " (check the set in its place in the project)");
        continue;
      }
      target = pages.get(basename(abs)) && dirname(abs) === dir ? pages.get(basename(abs)) : null;
    }
    checkAddress(target, frag, href);
  }
  // addresses written as text (Ask your agent, Lives in, Source cells, any sentence): the same two readers must resolve them
  if (V3) {
    const spaced = (n) => n.gen ? " " : n.text !== undefined ? n.text : n.tag === "wbr" ? "" : RAW.has(n.tag) ? " " : " " + n.children.map(spaced).join("") + " ";
    const t = decode(spaced(main || root));
    for (const m of t.matchAll(PAGE_ADDR)) {
      const target = pages.get(m[1]);
      if (!target) { if (!O.rowOf.has(m[1])) err(p, "address " + m[0] + ": no such page in the set"); continue; }
      checkAddress(target, m[2], m[0]);
    }
    // owner addresses (docs/billing.md#invoices): with --repo, docs read must find the section in that file
    if (REPO) for (const m of new Set([...t.matchAll(MD_ADDR)].map((x) => x[0]))) {
      const [path, frag] = m.split("#"), abs = join(resolve(REPO), path);
      if (!existsSync(abs)) { err(p, "owner address " + m + ": no file " + path + " in " + REPO); continue; }
      try { if (!RES.findSection({ path, sections: RES.sectionRecords(readFileSync(abs, "utf8"), path, "markdown") }, frag)) err(p, "owner address " + m + ": docs read cannot resolve it (no section)"); }
      catch (e) { err(p, "owner address " + m + ": docs read cannot resolve it (" + String(e.message).split("\n")[0] + ")"); }
    }
  }
  for (const para of all(root, (n) => n.tag === "p")) if (all(para, (n) => n.tag === "a").length > 3) { warn(p, "more than 3 links in one paragraph"); break; }

  // visuals
  const visuals = p.visualsList;
  if (visuals.length > 3) warn(p, visuals.length + " visuals (limit 3)");
  for (const v of visuals) {
    const nodes = all(v, (n) => classes(n).includes("cr-diagram-node")).length;
    if (nodes > 12) warn(p, "diagram with " + nodes + " nodes (limit 12)");
    if (!classes(v).some((k) => VISUAL_RE.test(k))) continue;
    const sib = v.parent.children.filter((c) => isEl(c));
    const i = sib.indexOf(v);
    if (!(sib[i - 1] && sib[i - 1].tag === "p") || !(sib[i + 1] && sib[i + 1].tag === "p")) warn(p, "visual without a <p> before and after");
  }

  // visual language: roles, states, flow verbs, status rows, followed value
  const label = (n) => norm(textOf(all(n, (x) => x.tag === "strong")[0] || n)).slice(0, 30);
  // a role or a state is a hue or a mark only when the stylesheet of the page styles that value
  const sty = styled(p);
  const badRole = new Set(), badState = new Set();
  all(root, (n) => n.attrs["data-role"] !== undefined && !sty.roles.has(n.attrs["data-role"])).forEach((n) => badRole.add(n.attrs["data-role"]));
  all(root, (n) => n.attrs["data-state"] !== undefined && !sty.states.has(n.attrs["data-state"])).forEach((n) => badState.add(n.attrs["data-state"]));
  for (const v of badRole) err(p, 'unstyled-role: data-role "' + v + '" has no [data-role=' + v + "] rule in " + sty.from + " (use you, agent, system)");
  for (const v of badState) err(p, 'unstyled-state: data-state "' + v + '" has no [data-state=' + v + "] rule in " + sty.from + " (use ok, waiting, stopped)");
  if (all(root, (n) => n.tag === "details" && !n.gen && "open" in n.attrs).length) err(p, "details-open: a <details> is open by default: remove open, the page answers without opening it (G2)");
  // the calm screen (SKILL.md): bars, nested closed blocks, a mark on every row, pictures without a size
  for (const [f, css] of cssCache) { const b = css && !barsSaid.has(f) ? barsOf(css) : []; if (b.length) { barsSaid.add(f); warn(p, "side-bar: " + relative(dir, f) + " draws a bar on the left edge of " + b.slice(0, 3).join(", ") + (b.length > 3 ? " +" + (b.length - 3) : "") + ": use a tint, a dot or nothing (copy the set.css of the skill)"); } }
  const own = [...all(root, (n) => n.tag === "style").flatMap((n) => barsOf(n.raw || "")), ...all(root, (n) => isBar(n.attrs.style || "")).map((n) => "<" + n.tag + ">")];
  if (own.length) warn(p, "side-bar: a bar on the left edge of " + own.slice(0, 3).join(", ") + ": use a tint, a dot or nothing");
  if (all(root, (n) => n.tag === "dialog" || (n.tag === "details" && ancestor(n, (d) => d.tag === "details"))).length) warn(p, "details-nested: a closed block or a dialog opens over another one: one level only, the rest is a page");
  for (const list of all(root, (n) => /^(ul|ol|tbody)$/.test(n.tag) && !n.gen)) {
    const rows = list.children.filter((n) => n.tag === "li" || n.tag === "tr").map((r) => all(r, (n) => hasClass(n, "set-state")).map((n) => n.attrs["data-state"]));
    if (rows.length > 2 && rows[0].length === 1 && rows.every((r) => r.length === 1 && r[0] === rows[0][0])) warn(p, 'mark-repeat: ' + rows.length + ' rows all carry the mark "' + rows[0][0] + '": say it once above, and mark only the exception');
  }
  for (const im of all(root, (n) => n.tag === "img")) if (!(im.attrs.width && im.attrs.height) && !/aspect-ratio|height/.test(im.attrs.style || "")) warn(p, "img-size: an <img> has no width and height: the page moves while it opens");
  if (all(root, (n) => hasClass(n, "set-legend") && !n.gen).length) warn(p, "legend-authored: a legend written by hand: remove it, each tag and each mark says its own word");
  // In short: 35 words at most (42 in French)
  for (const a of all(root, (n) => hasClass(n, "set-answer") && !n.gen)) {
    const w = wordCount(a.children.filter((c) => !(isEl(c) && /^h[1-6]$/.test(c.tag))).map(textOf).join(" "));
    const nl = all(a, (n) => n.tag === "a").length;
    if (nl > 3) warn(p, 'answer-links: "' + L.inShort + '" has ' + nl + " links (limit 3)");
    // a code name in In short is a term the reader may not know: a link, or its plain words in parentheses
    const bare = [];
    const walk = (n, inA) => n.children.forEach((c, i) => {
      if (!isEl(c) || c.gen || /^h[1-6]$/.test(c.tag)) return;
      if (c.tag === "code" && !inA) { const nx = n.children[i + 1]; if (!/^\s*\(/.test(nx && nx.text !== undefined ? decode(nx.text) : "")) bare.push(norm(textOf(c))); }
      else walk(c, inA || c.tag === "a");
    });
    walk(a, false);
    if (bare.length) warn(p, 'inshort-term: "' + L.inShort + '" names ' + bare.map((x) => "<code>" + x + "</code>").join(", ") + " with no link and no plain words: link it to the page or entry that defines it, or add its plain words in parentheses");
    if (w > capOf("answer", lang)) err(p, 'answer-long: "' + L.inShort + '" has ' + w + " words (limit " + capOf("answer", lang) + "): keep the answer, move the detail into the page");
  }
  // rule cards: a heading "ID Name", five keyed rows, a state mark on Then and Otherwise, words per cell
  // a fork branch that links a rule's ID already says If / Then / Otherwise: that card keeps Why and Source
  const forkIds = new Set(all(root, (n) => hasClass(n, "set-fork") && !n.gen).flatMap((fk) => all(fk, (n) => n.tag === "a")).map((a) => safeDecode((a.attrs.href || "").split("#")[1] || "").toUpperCase()).filter(Boolean));
  for (const card of all(root, (n) => hasClass(n, "set-rule") && !n.gen)) {
    const head = all(card, (n) => /^h[3-4]$/.test(n.tag) && ID_HEAD(n))[0], name = head ? ID_HEAD(head) : "a rule card";
    if (!head) err(p, 'rule-card: a rule card has no heading "ID Name" (h3 or h4)');
    const rows = new Map();
    for (const el of card.children.filter(isEl)) { const k = keyOf(el, L.ruleKeys); if (RULE_KEYS.includes(k) && !rows.has(k)) rows.set(k, el); }
    const lives = all(root, (n) => n.attrs["data-key"] === "lives-in" && !n.gen && ancestor(n, (x) => hasClass(x, "set-change")));
    const housed = lives.length === 1 || lives.some((n) => textOf(n).includes(name)); // Lives in already gives the address: say it once
    const miss = (forkIds.has(name) ? ["why", "source"] : RULE_KEYS).filter((k) => !rows.has(k) && !(k === "source" && housed));
    if (miss.length) err(p, "rule-card: " + name + " has no " + miss.map((k) => L.ruleKeys[k]).join(", ") + ' row (<p data-key="' + miss[0] + '">)');
    for (const k of ["then", "otherwise"]) if (rows.has(k) && !all(rows.get(k), (n) => hasClass(n, "set-state") && n.attrs["data-state"]).length) err(p, "rule-mark: " + name + " " + L.ruleKeys[k] + ' has no state mark (<span class="set-state" data-state="…">)');
    for (const k of ["if", "then", "otherwise", "why"]) {
      if (!rows.has(k)) continue;
      const w = rowWords(rows.get(k)), cap = capOf(k === "why" ? "why" : "cell", lang);
      if (w > cap) (k === "why" ? warn : err)(p, (k === "why" ? "rule-why: " : "rule-cell: ") + name + " " + L.ruleKeys[k] + " has " + w + " words (limit " + cap + "): " + (k === "why" ? "name the reason; never drop a fact, split the rule" : "cut words or split the rule"));
    }
  }
  // closed words in a rule card or a Rule note: enumerate from the code, or say "Simplified:"
  for (const n of all(root, (x) => !x.gen && (hasClass(x, "set-rule") || (hasClass(x, "set-note") && x.attrs["data-kind"] === "rule")))) {
    const noCode = (x) => x.text !== undefined ? x.text : x.tag === "code" ? " " : x.children.map(noCode).join(BLOCK.has(x.tag) ? " " : "") + (BLOCK.has(x.tag) ? " " : "");
    const t = decode(noCode(n).replace(/\s+/g, " ")), m = t.match(CLOSED[lang] || CLOSED.en);
    // an exception written in the card's visible text closes the word; one hidden in <details> does not
    const vis = (x) => x.text !== undefined ? x.text : x.tag === "code" || x.tag === "details" ? " " : x.children.map(vis).join(" ");
    const ex = EXCEPT[lang] || EXCEPT.en, hiddenEx = !ex.test(decode(vis(n))) && ex.test(t);
    if (m && !SIMPLIFIED.test(t) && !ex.test(decode(vis(n)))) { const h = hasClass(n, "set-rule") && all(n, (x) => /^h[3-4]$/.test(x.tag))[0]; warn(p, 'closed-word: "' + m[1] + '" in ' + (h ? "rule card " + (ID_HEAD(h) || norm(textOf(h))) : 'the Rule note "' + norm(t).slice(0, 40) + '"') + (hiddenEx ? ": the exception sits in <details>: keep it visible in the card" : ': enumerate the cases, write the exception visibly in the card, or start with "' + (lang === "fr" ? "Simplifié :" : "Simplified:") + '"')); }
  }
  for (const fl of all(root, (n) => hasClass(n, "set-flow"))) {
    const kids = fl.children.filter(isEl);
    kids.forEach((k, i) => {
      if (hasClass(k, "set-node") && kids[i + 1] && hasClass(kids[i + 1], "set-node")) err(p, 'flow: no verb (.set-verb) between "' + label(k) + '" and "' + label(kids[i + 1]) + '"');
      if (hasClass(k, "set-verb") && !norm(textOf(k))) err(p, "flow: an arrow (.set-verb) has no verb");
    });
  }
  for (const li of all(root, (n) => n.tag === "li" && n.parent && hasClass(n.parent, "set-status"))) {
    const head = li.children.filter(isEl)[0];
    const name = head && head.tag === "b" ? norm(textOf(head)) : "";
    const rest = norm(textOf(li)).slice(name.length).trim();
    if (!rest || EMPTY_ROW.test(rest)) warn(p, "empty status row (" + (name || "no word") + "): remove the row");
  }
  for (const ol of all(root, (n) => hasClass(n, "set-steps"))) {
    let last = null, run = 0, told = false;
    for (const li of ol.children.filter((c) => isEl(c) && c.tag === "li")) {
      const v = all(li, (n) => hasClass(n, "set-val"))[0];
      const t = v ? norm(textOf(v)) : null;
      run = t && t === last ? run + 1 : t ? 1 : 0; last = t;
      if (run > 2 && !told) { warn(p, 'value "' + t + '" repeated on more than 2 steps in a row: show a value only where it changes'); told = true; }
    }
  }

  // tables: each cell starts with its key (span.set-key), so an agent reading cells joined by spaces keeps the meaning
  if (V3 || textOut) for (const tb of all(main || root, (n) => n.tag === "table")) {
    const trs = all(tb, (n) => n.tag === "tr");
    const cellsOf = (tr) => tr.children.filter((c) => isEl(c) && (c.tag === "td" || c.tag === "th"));
    const width = (tr) => cellsOf(tr).reduce((s, c) => s + (Math.max(1, +c.attrs.colspan || 1)), 0);
    const headRow = trs.find((tr) => cellsOf(tr).length && cellsOf(tr).every((c) => c.tag === "th"));
    if (!headRow) {
      if (trs.length && Math.max(0, ...trs.map(width)) > 1) warn(p, "table without a header row of th cells (" + norm(textOf(trs[0])).slice(0, 40) + "): --text loses the column names");
      continue;
    }
    const cols = cellsOf(headRow).map((c) => norm(textOf(c)));
    const body = trs.filter((tr) => tr !== headRow).length;
    if (cols.some((c) => /^(if|si)$/i.test(c))) err(p, "rule-table: table " + cols.join(" · ") + ' writes a rule as a table: use a rule card (<article class="set-rule">)');
    else if (cols.length < 2 || cols.length > 4 || body < 3) warn(p, "table-shape: table " + cols.join(" · ") + " has " + body + " rows and " + cols.length + " columns: a table compares 3 items or more on 2 to 4 columns; else use a list or cards");
    trs.filter((tr) => tr !== headRow).forEach((tr, ri) => {
      const w = width(tr);
      if (w !== cols.length) err(p, "table " + cols.join(" · ") + ", row " + (ri + 1) + ": " + w + " cells for " + cols.length + " columns (a cell without its column loses its key)");
      cellsOf(tr).forEach((td, ci) => {
        if (td.tag !== "td" || !cols[ci]) return;
        const first = td.children.find((c) => isEl(c) || norm(c.text || ""));
        const k = first && isEl(first) && hasClass(first, "set-key") ? norm(textOf(first)).replace(/\s*:$/, "") : null;
        if (!k || k.toLowerCase() !== cols[ci].toLowerCase()) err(p, "table " + cols.join(" · ") + ", row " + (ri + 1) + ": cell " + (ci + 1) + ' does not start with its key <span class="set-key">' + cols[ci] + (lang === "fr" ? " :" : ":") + "</span> (--text joins cells with spaces)");
      });
    });
  }

  // words
  // answers of the Answers column are counted apart: a short form that answers a question is not prose to cut
  const ans = new Set(row ? row.answers.map((a) => a.anchor).filter(Boolean) : []);
  p.content = contentWords(main || root) - (ans.size ? all(main || root, (n) => ans.has(n.attrs.id) && !/^(h[1-6]|section)$/.test(n.tag)).reduce((s, n) => s + contentWords(n), 0) : 0);
  const budget = type && BUDGET[type] ? Math.round((BUDGET[type] + (V3 && type === "hub" ? 30 * all(root, (n) => n.tag === "summary").length : 0)) * (V3 && lang === "fr" ? 1.2 : 1)) : 0;
  p.budget = budget;
  // v3.10 D8: one counter (visible words, below); p.content and p.budget stay in --json as a guide
  if (type && ENTRY_BUDGET[type]) for (const it of all(root, (n) => n.attrs["data-cr-item"] !== undefined && !n.gen)) {
    const w = Math.min(contentWords(it), openWords(it)); // a closed block in a case (where to change it, the fix, its tests) is not on the screen
    if (w > ENTRY_BUDGET[type]) warn(p, 'entry "' + norm(textOf(all(it, (n) => /^h[2-4]$/.test(n.tag))[0] || it)).slice(0, 40) + '" has ' + w + " words (budget per " + type + " entry: " + ENTRY_BUDGET[type] + ")");
  }
  // lookup pages are not read from top to bottom: entries are limited, not words
  if (type === "glossary" || type === "troubleshooting") { const items = all(root, (n) => n.attrs["data-cr-item"] !== undefined).length || all(root, (n) => n.tag === "h3").length; if (items > 40) warn(p, items + " entries (limit 40): split by area"); }
  else if (type === "find") { if (bytes > 600000) err(p, "Find is " + bytes + " bytes (error above 600 000)"); else if (bytes > 300000) warn(p, "Find is " + bytes + " bytes (keep it under 300 000)"); }
  else if (p.words > 1200) err(p, "words: visible words " + p.words + " (error above 1 200): split the page in two (a new row in outline.md, linked from this page); never cut a fact or an edge case");
  else if (p.words > 900) warn(p, "words: visible words " + p.words + " (warning above 900): split the page in two (a new row in outline.md, linked from this page); never cut a fact or an edge case");

  if (V3 && OPEN_AIM[type]) { const aim = p.openAim = Math.round(OPEN_AIM[type] * (lang === "fr" ? 1.2 : 1));
    if (p.open > aim) warn(p, "open-words: " + p.open + " words open on the screen (aim " + aim + " for a " + type + "): cut what the page says twice, then close exact tables behind the reader's question (writing.md, Open and closed); never cut a fact"); }
  // said-twice: a Rule note, an "In fact" or a Remember line whose words are those of In short
  if (V3) { const STOP = new Set("this that with from your what when then they them have must only into until after before cette avec dans pour votre vous sont mais plus quand tant".split(" "));
    const stems = (n) => new Set((decode(flowText(n, () => false)).toLowerCase().match(/[\p{L}]{4,}/gu) || []).filter((w) => !STOP.has(w)).map((w) => w.slice(0, 5)));
    const ans = all(root, (n) => hasClass(n, "set-answer") && !n.gen)[0], have = ans ? stems(ans) : null;
    if (have) for (const n of all(root, (x) => !x.gen && ((hasClass(x, "set-note") && x.attrs["data-kind"] === "rule") || (x.tag === "li" && ancestor(x, (y) => hasClass(y, "set-remember")))))) {
      const w = [...stems(n)].filter((x) => !["rule", "règle"].includes(x)), k = w.filter((x) => have.has(x)).length;
      if (w.length >= 3 && k / w.length >= 0.75) warn(p, 'said-twice: "' + norm(textOf(n)).slice(0, 60) + '" says In short again: remove it, or give a fact In short lacks'); } }

  if (V3) checkV3(p, row, type, h2);
  checkModels(p, type);
}
// ---- set-level checks: reading time, main path, announced time and type, pager symmetry, diagrams, glossary
const setPage = (p, href) => {
  const path = href.split("#")[0];
  if (!path || hasPh(path) || /^[a-z][a-z0-9+.-]*:/i.test(path)) return null;
  const abs = resolve(dir, path);
  return dirname(abs) === dir ? pages.get(basename(abs)) || null : null;
};
const relLink = (p, rel) => p.pager ? all(p.pager, (n) => n.tag === "a" && n.attrs.rel === rel)[0] : undefined;
// main path: the chain of rel=next from the home page (the glossary is not counted)
const chain = [];
{
  let cur = pages.get("index.view.html");
  const seen = new Set();
  while (cur && !seen.has(cur.f)) { seen.add(cur.f); chain.push(cur); const nx = relLink(cur, "next"); cur = nx ? setPage(cur, nx.attrs.href || "") : null; }
}
const counted = chain.filter((c) => c.type !== "glossary");
if (!V3) counted.forEach((c, i) => { c.path = (i + 1) + "/" + counted.length; });
if (V3) for (const p of pages.values()) { const r = O.rowOf.get(p.f); const pr = r && pathRows(r); if (pr) p.path = r.path.name + " " + (pr.indexOf(r) + 1) + "/" + pr.length; }
for (const p of pages.values()) {
  const g = p.guide;
  if (V3 || !g || p.type === "glossary") continue;
  const own = norm(textNoLinks(g));
  if (ALLOW_PH && hasPh(own)) continue;
  const m = own.match(/(\d+)\s*min\b/i);
  if (m && +m[1] !== p.min) warn(p, "guide line says " + m[1] + " min, computed " + p.min + " min");
  const label = /Main path|Parcours principal/i.test(own);
  const nums = own.match(/(?:Main path|Parcours principal)\s*:\s*(?:page|step|étape|etape)\s+(\d+)\s+(?:of|sur)\s+(\d+)/i);
  if (/(?:Main path|Parcours principal)\s*:\s*(?:step|étape|etape)\b/i.test(own)) warn(p, 'guide line says "step" for the main path: say "page" (steps belong to the tour)');
  if (p.path) {
    if (!label) warn(p, "page " + p.path.replace("/", " of ") + " of the main path: guide line has no Main path label");
    else if (nums && (nums[1] + "/" + nums[2]) !== p.path) warn(p, "guide line says page " + nums[1] + " of " + nums[2] + ", computed page " + p.path.replace("/", " of "));
  } else if (label) warn(p, "guide line has a Main path label, but the page is not on the chain of Next links from index.view.html");
}
for (const p of pages.values()) {
  for (const { href, text, a } of p.linkInfo) {
    const t = setPage(p, href);
    if (!t || (ALLOW_PH && hasPh(text))) continue;
    // three forms: "Name (type, N min)", a link card (.set-type badge, then "N min"), a pager line ("Next · Type · N min")
    let saidType = null, saidMin = null;
    const m = text.match(/\(([a-zà-ÿ ]+?),\s*(\d+)\s*min\)\s*$/i);
    const badge = all(a, (n) => hasClass(n, "set-type"))[0], small = all(a, (n) => n.tag === "small")[0];
    if (m) { saidType = m[1]; saidMin = m[2]; }
    else if (hasClass(a, "set-link") && badge) { saidType = norm(textOf(badge)); const mm = norm(textOf(badge.parent)).match(/(\d+)\s*min\b/i); saidMin = mm && mm[1]; }
    else if (small) { const parts = norm(textOf(small)).split("·").map((s) => s.trim()); saidType = parts.find((s) => TYPE_WORDS[s.toLowerCase()]) || null; const mm = parts.find((s) => /^\d+\s*min$/i.test(s)); saidMin = mm ? mm.match(/\d+/)[0] : null; }
    else if (hasClass(a, "set-link")) { const mm = norm(textOf(a)).match(/(\d+)\s*min$/i); saidMin = mm && mm[1]; }
    const ty = saidType && TYPE_WORDS[saidType.toLowerCase()];
    if (!ty && !(saidMin && hasClass(a, "set-link"))) continue;
    if (ty && ty !== t.type) warn(p, "link to " + t.f + " says type " + ty + ", the page is " + t.type);
    if (saidMin && +saidMin !== t.min) warn(p, "link to " + t.f + " says " + saidMin + " min, computed " + t.min + " min");
  }
  // Previous: needed when the page before on the main path is not the Up target
  if (p.pager && p.path && !relLink(p, "prev")) {
    const before = chain[chain.indexOf(p) - 1], upL = relLink(p, "up");
    const upT = upL && setPage(p, upL.attrs.href || "");
    const nxT = relLink(p, "next") && setPage(p, relLink(p, "next").attrs.href || "");
    if (before && before !== upT && before !== nxT) warn(p, "pager has no rel=prev (the page before on the main path is " + before.f + ")");
  }
  const nx = relLink(p, "next");
  const b = nx && setPage(p, nx.attrs.href || "");
  if (b && b.f !== "index.view.html" && b.type !== "home" && b.type !== "glossary" && !(V3 && b.type === "hub")) {
    const pv = relLink(b, "prev"), upB = relLink(b, "up");
    if (!(pv && hasPh(pv.attrs.href || ""))) {
      // a page with no Previous goes back through Up (Previous = Up gives one link only)
      // Up = Next on B: its Next is its link back
      const nxB = relLink(b, "next"), back = pv ? setPage(b, pv.attrs.href || "") : upB ? setPage(b, upB.attrs.href || "") : nxB ? setPage(b, nxB.attrs.href || "") : null;
      if (!back || back.f !== p.f) warn(p, "Next goes to " + b.f + ", whose " + (pv ? "Previous" : upB ? "only link back (Up)" : "only link back (Next)") + " goes to " + (back ? back.f : "nothing") + " (expected " + p.f + ")");
    }
  }
  if (p.type === "glossary") {
    for (const h of all(p.root, (n) => n.tag === "h3" && n.attrs.id)) {
      const id = h.attrs.id;
      if (ALLOW_PH && hasPh(id)) continue;
      const linked = [...pages.values()].some((q) => q !== p && q.linkInfo.some((l) => setPage(q, l.href) === p && l.href.includes("#") && safeDecode(l.href.split("#")[1]) === id));
      if (!linked) warn(p, "glossary entry " + id + " has no link from another page");
    }
  }
  // diagrams: 12 columns, no overlap
  const num = (style, k) => { const mm = style.match(new RegExp("--" + k + "\\s*:\\s*(\\d+)")); return mm ? +mm[1] : null; };
  const CELL = /^cr-diagram-(node|edge|lane|group|boundary)$/;
  for (const d of all(p.root, (n) => hasClass(n, "cr-diagram"))) {
    const cells = [];
    for (const c of all(d, (n) => classes(n).some((k) => CELL.test(k)))) {
      const style = c.attrs.style || "";
      if (ALLOW_PH && hasPh(style)) continue;
      const kind = classes(c).map((k) => k.match(CELL)).find(Boolean)[1];
      const bg = kind !== "node" && kind !== "edge";
      const col = num(style, "col") ?? (bg ? 1 : null), row = num(style, "row") ?? (bg ? 1 : null);
      const span = num(style, "span") ?? (kind === "node" ? 3 : kind === "edge" ? 1 : 12), rows = num(style, "rows") ?? 1;
      const label = norm(textOf(c));
      const title = kind === "node" ? all(c, (n) => n.tag === "strong")[0] : null;
      const name = kind + ' "' + (title ? norm(textOf(title)) : label).slice(0, 30) + '"';
      if (kind === "node" && (col === null || row === null)) { warn(p, "diagram " + name + " has no --col or no --row: it is left out of the overlap check"); continue; }
      if (col === null || row === null) continue;
      cells.push({ kind, name, label, col, row, span, rows, dir: c.attrs["data-dir"] });
    }
    const hit = (a, c) => a.col <= c.col + c.span - 1 && c.col <= a.col + a.span - 1 && a.row <= c.row + c.rows - 1 && c.row <= a.row + a.rows - 1;
    const place = (c) => "col " + c.col + ", row " + c.row;
    for (const c of cells) {
      if (c.col + c.span - 1 > 12) warn(p, "diagram " + c.name + " ends at column " + (c.col + c.span - 1) + " (" + place(c) + ", span " + c.span + "): columns after 12 have no width");
      if (c.kind === "node" && c.span < 2) warn(p, "diagram " + c.name + " has span " + c.span + " (" + place(c) + "): use 3, or 2 for short words");
      if (c.kind === "edge" && c.dir === "h" && c.label.length > 8 * c.span && !(ALLOW_PH && hasPh(c.label))) warn(p, "diagram edge label " + c.label.length + " characters (" + place(c) + ", span " + c.span + "): fits " + 8 * c.span);
    }
    const nodes = cells.filter((c) => c.kind === "node");
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) if (hit(nodes[i], nodes[j])) err(p, "diagram nodes overlap: " + nodes[i].name + " (" + place(nodes[i]) + ") and " + nodes[j].name + " (" + place(nodes[j]) + ")");
    for (const e of cells.filter((c) => c.kind === "edge")) for (const n of nodes) if (hit(e, n)) warn(p, "diagram edge (" + place(e) + ") touches " + n.name + " (" + place(n) + ")");
  }
}


// ---- v3 set checks: paths, areas, questions, IDs
if (V3) {
  setErrors.push(...O.errors);
  for (const [name, list] of O.paths) {
    const label = name === "Start" ? "Start path" : name + " path";
    const ks = list.map((r) => r.path.k);
    if (ks.join(",") !== ks.map((_, i) => i + 1).join(",")) setErrors.push("outline.md: broken path chain: " + label + " has positions " + ks.join(", ") + " (want 1 to " + ks.length + ")");
    if (name === "Start") {
      if (list[0].file !== "index.view.html") setErrors.push("outline.md: Start 1 must be index.view.html");
      if (O.areas.length && list.at(-1).type !== "review") setWarn.push("Start path ends at " + list.at(-1).file + ": end it with the Project review");
    } else {
      const a = O.areas.find((x) => x.code === name);
      if (!a) { setErrors.push("outline.md: path " + name + " has no area with that code"); continue; }
      if (list[0].type !== "hub" || list[0].code !== name) setErrors.push("outline.md: " + name + " 1 must be the hub of area " + name);
      for (const r of list) if (r.code !== name) setErrors.push("outline.md line " + r.line + ": " + r.file + " is on the " + label + " but in area " + (r.code || "none"));
      if (list.length > 7) setWarn.push(label + " has " + list.length + " pages (the hub and 6 more at most)");
    }
  }
  if (O.hasPages && !O.paths.has("Start")) setErrors.push("outline.md: no Start path (index.view.html is Start 1)");
  const unwritten = O.rows.filter((r) => !O.W(r)).map((r) => r.file);
  if (unwritten.length) setWarn.push("outline.md lists " + unwritten.length + " page(s) not written yet: " + unwritten.join(", ") + " (the frame skips them)");
  for (const a of O.areas) {
    if (!a.hub) setErrors.push("outline.md: area " + a.code + " has no hub");
    else if (!O.W(a.hub) && a.rows.some(O.W)) setErrors.push("area " + a.code + ": its hub " + a.hub.file + " is not written, so its pages have no Up and no end of path: write the hub first");
    if (a.rows.length > 15) setWarn.push("area " + a.code + " has " + a.rows.length + " pages (limit 15): split the area");
  }
  const qs = new Map();
  for (const r of O.rows) { const k = r.question.toLowerCase(); if (k && qs.has(k)) setErrors.push("outline.md line " + r.line + ": duplicate page question (also line " + qs.get(k) + ")"); else if (k) qs.set(k, r.line); }
  const idRow = new Map(), reg = new Map();
  for (const r of O.rows) for (const id of r.ids) { if (idRow.has(id)) setErrors.push("outline.md line " + r.line + ": duplicate ID " + id + " (also line " + idRow.get(id).line + ")"); else idRow.set(id, r); }
  for (const e of O.registry) { if (reg.has(e.id)) setErrors.push("outline.md line " + e.line + ": duplicate ID " + e.id + " in the ID registry"); else reg.set(e.id, e); }
  if (idRow.size && !O.registry.length) setErrors.push("outline.md: pages list IDs but there is no ID registry (ID | Name | Status | Retired | Replaced by)");
  else for (const [id, r] of idRow) { const e = reg.get(id); if (!e) setErrors.push("outline.md line " + r.line + ": ID " + id + " is not in the ID registry"); else if (e.status === "retired") setErrors.push("outline.md line " + r.line + ": retired ID " + id + " in use"); }
  // reader questions (## Questions): each has a kind and a target that resolves, or says Not covered
  if (!O.hasQuestions) setErrors.push("questions: outline.md has no ## Questions table (Question | Kind | Target): list each reader question, with its target, before writing pages");
  for (const q of O.questions) {
    const at = "outline.md line " + q.line + ": ", name = '"' + q.question.slice(0, 60) + '"';
    if (!q.question) setErrors.push(at + "questions: a row has no question");
    if (!Q_KINDS[q.kind]) setErrors.push(at + "questions: kind " + (q.kind || "(empty)") + " of " + name + " (use learn, find or change)");
    if (isEmpty(q.target)) { setErrors.push(at + "question-target: " + name + " has no target (write page.view.html#id or Not covered)"); continue; }
    if (NOT_COVERED.test(q.target)) continue;
    const m = q.target.match(/^([\w.-]+\.view\.html)(?:#(.+))?$/);
    if (!m) { setErrors.push(at + "question-target: target " + q.target + " of " + name + " is not page.view.html#id or Not covered"); continue; }
    const t = pages.get(m[1]);
    if (!t) { if (!O.rowOf.has(m[1])) setErrors.push(at + "question-target: target " + q.target + " of " + name + ": no such page in outline.md"); continue; }
    if (!m[2]) continue;
    const id = safeDecode(m[2]);
    if (!t.ids.has(id)) setErrors.push(at + "question-target: target " + q.target + " of " + name + ": anchor not found");
    else { const why = docsRead(t, id); if (why) setErrors.push(at + "question-target: target " + q.target + " of " + name + ": docs read cannot resolve it (" + why + ")"); }
  }
  // coverage (## Coverage): each actor entry (in the order of the procedure), human decision, mode and cause of a named problem is covered at an anchor, or Not covered with a reason
  if (!O.hasCoverage) setErrors.push("coverage: outline.md has no ## Coverage table (Kind | Item | Covered in): one row per actor entry, human decision, mode and cause of a problem named in the request, covered in page.view.html#anchor or Not covered: reason");
  else if (!O.coverage.length) setErrors.push("coverage: the ## Coverage table of outline.md has no row: list each actor entry, decision, mode and each problem named in the request");
  const covNames = (s) => [...(s || "").matchAll(/`([^`]+)`/g)].map((x) => x[1].trim()).filter(Boolean);
  const covOpts = (s) => [...new Set([...(s || "").matchAll(/(?:^|[\s`(\[])(--?[A-Za-z][\w-]*)/g)].map((x) => x[1]))];
  const hasOpt = (s, o) => new RegExp("(^|[\\s`(\\[=])" + o.replace(/[.*+?^$\x7b}()|[\]\\]/g, "\\$&") + "(?![\\w-])").test(s || "");
  const covered = []; let modeNone = O.modesNone || null, stateNone = O.statesNone || null;
  for (const c of O.coverage) {
    const at = "outline.md line " + c.line + ": coverage: ", name = '"' + (c.item || "").slice(0, 60) + '"';
    if (!c.item) setErrors.push(at + "a row has no item");
    if (!c.kind) setErrors.push(at + "kind " + (c.rawKind || "(empty)") + " of " + name + " (use entry, decision, mode, problem, input, state, object, branch or refusal)");
    if (c.kind === "mode" && /^(none|aucun)\b/i.test(c.item || "")) { modeNone = { line: c.line, reason: (c.item || "").replace(/^(none|aucun)\w*/i, "").trim() }; continue; }
    if (c.kind === "state" && /^(none|aucun)\b/i.test(c.item || "")) { stateNone = { line: c.line, reason: (c.item || "").replace(/^(none|aucun)\w*/i, "").trim() }; continue; }
    if (c.notCovered === null) { setErrors.push(at + name + " is Not covered with no reason: write Not covered: reason, in plain words, and where the reader would look"); continue; }
    if (c.notCovered) continue;
    const m = c.where.match(/^([\w.-]+\.view\.html)#(.+)$/);
    if (!m) { setErrors.push(at + name + ": " + (c.where || "(empty)") + " is not page.view.html#anchor or Not covered: reason"); continue; }
    const t = pages.get(m[1]);
    if (!t) { if (!O.rowOf.has(m[1])) setErrors.push(at + name + ": " + c.where + ": no such page in outline.md"); continue; }
    if (!t.ids.has(safeDecode(m[2]))) { setErrors.push(at + name + ": " + c.where + ": anchor not found"); continue; }
    if (c.kind === "decision" && !all(t.root, (n) => hasClass(n, "set-screen") && !n.gen).length) setErrors.push(at + "decision-screen: " + name + " is a human decision, and " + m[1] + " has no decision screen: add a set-screen block (skip, read, aids) for it");
    const el = all(t.root, (n) => n.attrs.id === safeDecode(m[2]))[0];
    const scope = el && /^h[1-6]$/.test(el.tag) ? ancestor(el, (n) => ["section", "article", "li", "details"].includes(n.tag)) || el.parent : el;
    const txt = scope ? norm(textOf(scope)) : "";
    if (c.kind === "problem" && !/\bso\b|→|->|\bnever\b|\bdonc\b|\bjamais\b/i.test(c.item || "")) setWarn.push(at + "coverage-cause: " + name + " gives no cause and effect: write one row per cause, \"<cause>, so <fallback> is never reached\", or what the person sees");
    // coverage-object: under an h2 that asks the reader's question; coverage-branch: the sentence "If X, Y." with the exact name
    if (c.kind === "object") { const els = all(t.root, () => true), h = els.slice(0, els.indexOf(el) + 1).reverse().find((n) => /^h[23]$/.test(n.tag)); if (!h || !/\?\s*$/.test(norm(textOf(h)))) setErrors.push(at + "coverage-object: " + name + " sits under " + (h ? 'the heading "' + norm(textOf(h)).slice(0, 40) + '"' : "no heading") + ": an object row needs an h2 or h3 that asks the reader's question (it ends with ?), then one sentence: what goes in, what stays out, where it lives"); }
    if (c.kind === "branch" && (!covNames(c.item).some((x) => txt.includes(norm(x))) || !/(^|[^\p{L}])(if|when|si|quand)(?![\p{L}])/iu.test(txt))) setWarn.push(at + "coverage-branch: " + name + " is not, at " + c.where + ', a sentence "If X, Y." with the exact name in backticks');
    // coverage-state, coverage-table: a state row reads "stop right after X → …" at the resume table; an input row sits in its Input → result table (6 rows at most)
    if (c.kind === "state" && !/→|->/.test(c.item || "")) setWarn.push(at + "coverage-state: " + name + ' gives no "stop right after <X> → what comes back, the ID reused, the object awaited"');
    if (c.kind === "state" || c.kind === "input") {
      const tb = el && (el.tag === "table" ? el : ancestor(el, (n) => n.tag === "table") || all(scope || el, (n) => n.tag === "table")[0]);
      if (!tb) setWarn.push(at + "coverage-table: " + name + " (" + c.kind + ") is not at a table: " + (c.kind === "state" ? "one resume table, one row per persisted state" : "one Input → result table per decision function, 4 rows at most"));
      else if (all(tb, (n) => n.tag === "tr" && !all(n, (x) => x.tag === "th").length).length > 4) setWarn.push(at + "coverage-table: the " + (c.kind === "state" ? "resume" : "Input → result") + " table at " + c.where + " has more than 4 rows: " + (c.kind === "state" ? "real saved states only" : "keep the hard forms: double, split, empty right after a transition, concurrent during a wait, invalid, exact threshold"));
    }
    if (c.kind === "entry" || c.kind === "decision" || c.kind === "mode") {
      const names = covNames(c.item);
      covered.push({ c, names, txt });
      if (!names.length) { setWarn.push(at + "coverage-name: " + name + " gives no exact name: write the command, button, route or mode as the person sees it, in backticks"); continue; }
      for (const nm of names) if (!txt.toLowerCase().includes(norm(nm).toLowerCase())) setErrors.push(at + "coverage-name: `" + nm + "` of " + name + " is not in the text at " + c.where + ": write the exact visible name there");
    }
  }
  if (O.coverage.length) {
    // coverage-mode: each switch read on the requested path has its mode rows; else "Modes: none — why"
    if (!modeNone && !O.coverage.some((c) => c.kind === "mode")) setErrors.push("coverage-mode: ## Coverage has no row of Kind mode: add one row per value of each switch read on the requested path (an option, an environment variable, a settings file, a cache or session type, the origin of a message), each at its anchor; with no switch, one line \"Modes: none — <why>\"");
    else if (modeNone && !/[\p{L}\d]{2}/u.test(modeNone.reason || "")) setErrors.push("outline.md line " + modeNone.line + ": coverage-mode: \"Modes: none\" gives no reason: say why the requested path reads no switch");
    if (!stateNone && !O.coverage.some((c) => c.kind === "state")) setErrors.push("coverage-state: ## Coverage has no row of Kind state: for multi-step work, one row per persisted state, \"stop right after <X> → what comes back, the ID reused, the object awaited\", at the resume table, each checked in the code or Not verified; with no saved state, one line \"States: none — <why>\"");
    else if (stateNone && !/[\p{L}\d]{2}/u.test(stateNone.reason || "")) setErrors.push("outline.md line " + stateNone.line + ": coverage-state: \"States: none\" gives no reason: say why no step saves a state");
    // coverage-option: a Not covered row never names an option or a value of a covered entry
    const entries = covered.filter((x) => x.c.kind === "entry");
    for (const c of O.coverage) if (c.notCovered) {
      const at = "outline.md line " + c.line + ": coverage-option: ";
      for (const nm of covNames(c.item)) { const e = entries.find((x) => x.names.some((en) => nm.toLowerCase().startsWith(en.toLowerCase() + " "))); if (e) setErrors.push(at + "`" + nm + "` is a form of the covered entry \"" + e.names[0] + "\": give it a row of Kind mode and an anchor, never Not covered"); }
      for (const o of covOpts(c.item)) { const e = covered.find((x) => hasOpt(x.c.item, o) || hasOpt(x.txt, o)); if (e) setErrors.push(at + o + " is an option of the covered \"" + (e.names[0] || e.c.item) + "\" (" + e.c.where + "): give it a row of Kind mode and an anchor, never Not covered"); }
    }
    // tour-start: the first entry of the procedure is in the first step of the tour
    const first = entries[0], tr = O.rows.find((r) => r.type === "tour" && O.W(r) && pages.get(r.file));
    if (first && first.names.length && tr) {
      const ol = all(pages.get(tr.file).root, (n) => n.tag === "ol" && hasClass(n, "set-steps") && !n.gen)[0];
      const li = ol && all(ol, (n) => n.tag === "li" && n.parent === ol)[0];
      if (li) { const lt = norm(textOf(li)).toLowerCase(); if (!first.names.some((nm) => lt.includes(norm(nm).toLowerCase()))) setErrors.push("outline.md line " + first.c.line + ": tour-start: the first entry of ## Coverage (`" + first.names[0] + "`) is not in the first step of " + tr.file + ": start the tour with the first command of the documented procedure (a reading included), and list the Coverage entries in that order"); }
    }
  }
  // coverage-start: the first entry cites the documented procedure it starts from (path:line)
  { const e = O.coverage.find((c) => c.kind === "entry"); if (e && !/[\w./-]+\.(md|mdx|markdown|txt|rst|adoc)(:|#L)\d+/i.test(e.item || "")) setErrors.push("outline.md line " + e.line + ": coverage-start: the first entry of ## Coverage cites no doc as path:line: give the doc of the documented procedure it starts from (README.md:42)"); }
  // mode-final: two modes or more are compared in a table that ends on the final gesture
  if (O.coverage.filter((c) => c.kind === "mode").length >= 2 && ![...pages.values()].some((p) => all(p.root, (n) => n.tag === "tr").some((tr) => { const c = tr.children.find((x) => isEl(x) && /^t[dh]$/.test(x.tag)); return c && /^(final gesture|geste final)/i.test(norm(textOf(c))); })))
    setErrors.push("mode-final: ## Coverage has 2 modes or more and no table row \"final gesture\" (geste final): compare the modes in one table, one row per decision, the last row the final gesture; a step a mode lacks says none");
  // coverage-inventory, entry-run: questions.md and fact-audit.md sit next to the set (or in it)
  const side = (f) => { for (const d of [join(dir, ".."), dir]) { try { return readFileSync(join(d, f), "utf8"); } catch { /* none */ } } return null; };
  const qsm = O.hasCoverage && side("questions.md"), inv = qsm && qsm.split(/^#{1,4}\s*(?:inventory|inventaire)\b.*$/im)[1];
  if (inv) { const ci = O.coverage.map((c) => norm(c.item || "").toLowerCase()).concat(O.notCovered.map((s) => norm(s).toLowerCase())), lost = [];
    for (const l of inv.split(/^#{1,4}\s/m)[0].split("\n")) { const m = l.match(/^\s*[-*]\s+(.+)/); if (!m) continue;
      const ks = covNames(m[1]).length ? covNames(m[1]) : [norm(m[1].replace(/[—:(].*$/, ""))];
      if (!ks.some((k) => k && ci.some((t) => t.includes(norm(k).toLowerCase())))) lost.push(m[1].trim().slice(0, 50)); }
    if (lost.length) setErrors.push("coverage-inventory: " + lost.length + " item(s) of ## Inventory in questions.md have no Coverage row (" + lost.slice(0, 4).map((x) => '"' + x + '"').join(", ") + "): add a row at its anchor, or Not covered: reason"); }
  const fam = O.hasCoverage && side("fact-audit.md"), ents = covered.filter((x) => x.c.kind === "entry" && x.names.length);
  if (fam === null && ents.length && !ALLOW_PH) setErrors.push("entry-run: no fact-audit.md next to the set: run each entry with its real command and write \"Run: <command> → <seen>\"");
  else if (fam) { const runs = fam.split("\n").filter((l) => /^\s*(?:[-*+]|\d+[.)])?\s*[*_`]*run[*_`]*\s*:/i.test(l)).map((l) => l.toLowerCase()), miss = ents.filter((x) => !x.names.some((nm) => runs.some((l) => l.includes(nm.toLowerCase()))));
    if (miss.length) setErrors.push("entry-run: " + miss.map((x) => "`" + x.names[0] + "`").join(", ") + ' has no "Run:" line in fact-audit.md: run it in a copy, then explain each output field (blocking or indicative, its function, its moment)'); }
  // refusal-cited: each refusal seen on the path is visible in the set, its message word for word
  { const low = (s) => norm(s).toLowerCase(), setTxt = low([...pages.values()].map((p) => textOf(p.root)).join(" "));
    const refs = (fam || "").split("\n").filter((l) => /^\s*(?:[-*+]|\d+[.)])?\s*[*_]*refusal[*_]*\s*:/i.test(l)).map((l) => ({ at: "fact-audit.md", l })).concat(O.coverage.filter((c) => c.kind === "refusal").map((c) => ({ at: "outline.md line " + c.line, l: c.item || "", where: c.where })));
    for (const x of refs) { const code = (x.l.match(/`([^`]+)`/) || [])[1], msg = (x.l.match(/["“]([^"”]{8,})["”]/) || [])[1], m = (x.where || "").match(/^([\w.-]+\.view\.html)#(.+)$/), tp = m && pages.get(m[1]);
      const where = tp ? low(textOf(tp.root)) : setTxt, on = tp ? " on " + m[1] : " in the set";
      if (code && !where.includes(code.toLowerCase())) setWarn.push(x.at + ": refusal-cited: `" + code + "` is not" + on + ": give each refusal seen on the path a visible row on the page of its gesture (Message · Cause · Action), its cause quoting the message word for word");
      else if (msg && !where.includes(low(msg))) setWarn.push(x.at + ": refusal-cited: the message of `" + (code || "?") + "` is not quoted word for word" + on + ' ("' + msg.slice(0, 50) + '")'); } }
  // coverage-branch: each function a step or a Change this cites has its branch rows in ## Coverage
  if (O.hasCoverage) { const fns = new Set(), br = O.coverage.filter((c) => c.kind === "branch").map((c) => c.item || "").join(" ");
    for (const p of pages.values()) for (const box of all(p.root, (n) => !n.gen && (n.tag === "li" && n.parent && hasClass(n.parent, "set-steps") || hasClass(n, "set-change")))) for (const cd of all(box, (n) => n.tag === "code")) {
      const t = norm(textOf(cd)), a = codeAddr(t), f = a && a.symbol ? a.symbol : (t.match(/^([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\(\)$/) || [])[1]; if (f) fns.add(f.split(".").pop()); }
    const miss = [...fns].filter((f) => !br.includes(f));
    if (miss.length) setWarn.push("coverage-branch: " + miss.length + " function(s) cited in a step or a Change this have no branch row in ## Coverage (" + miss.slice(0, 5).map((f) => "`" + f + "`").join(", ") + '): for each function the gesture calls (2 levels), one row per branch (if, return, except, merge loop), "| branch | `f`: If X, Y | page#anchor |", or Not covered: reason'); }
  // tour-steps: a page of the path carries 2 actor steps of the tour at most
  for (const tr of O.rows.filter((r) => r.type === "tour" && r.path && O.W(r))) { const tp = pages.get(tr.file), per = new Map(); if (!tp) continue;
    for (const ol of all(tp.root, (n) => n.tag === "ol" && hasClass(n, "set-steps") && !n.gen)) for (const li of ol.children.filter((x) => isEl(x) && x.tag === "li" && /^(you|person|agent)$/.test(x.attrs["data-role"] || ""))) {
      const to = all(li, (n) => n.tag === "a").map((a) => (a.attrs.href || "").split("#")[0]).find((f) => f && f !== tr.file && (O.rowOf.get(f) || {}).path) || tr.file;
      per.set(to, (per.get(to) || 0) + 1); }
    for (const [f, n] of per) if (n > 2) setWarn.push("tour-steps: " + f + " carries " + n + " actor steps of the tour " + tr.file + " (2 at most): give each step that creates an object or passes a gate its own page on the path, linked from its step (target 700 words, 1 200 at most)"); }  // off-path: in a small set every fact page is on the Start path
  if (!O.rows.some((r) => r.type === "hub")) for (const r of O.rows) if (!r.path && O.W(r) && ["tour", "concept", "mechanism", "component", "decision"].includes(r.type)) setErrors.push("outline.md line " + r.line + ": off-path: " + r.file + " (" + r.type + ") is off the Start path of a small set: put it on the path, merge it, or reduce it to a link");
  // heading-repeat: two pages never share an h2 (fixed headings excepted)
  const heads = new Map();
  for (const p of pages.values()) { const fx = new Set([...fixedHeads(p.L), p.L.checkArea, p.L.exactCases].map((s) => norm(s).toLowerCase()));
    for (const h of all(p.root, (n) => n.tag === "h2" && !n.gen)) { const t = norm(textOf(h)).toLowerCase(); if (t && !fx.has(t)) heads.set(t, [...new Set([...(heads.get(t) || []), p.f])]); } }
  for (const [t, fs] of heads) if (fs.length > 1) setErrors.push('heading-repeat: "' + t + '" heads ' + fs.join(", ") + ": each h2 says the fact of its page or asks the reader's question; remove a slot that repeats the steps");
  // edge-lost (## Edge cases): a case listed in the outline stays on its page; at the cap the page splits
  const canon = (s) => norm(s).toLowerCase().replace(/[`"“”«»'’]/g, "").replace(/\s+/g, " ").trim();
  for (const e of O.edges) {
    if (e.cases.length > 4 && !["troubleshooting", "glossary"].includes((O.rowOf.get(e.file) || {}).type) && !(pages.get(e.file) || {}).edgeMany) setWarn.push("outline.md line " + e.line + ": edge-many: " + e.file + " lists " + e.cases.length + " edge cases (4 at most): move the others to a When it stops page (troubleshooting template) on the path; never drop one");
    const t = pages.get(e.file);
    if (!t) { if (!O.rowOf.has(e.file)) setErrors.push("outline.md line " + e.line + ": edge-lost: " + e.file + " is no page of outline.md"); continue; }
    const txt = canon(textOf(t.root));
    for (const k of e.cases) if (!txt.includes(canon(k))) setErrors.push("outline.md line " + e.line + ': edge-lost: "' + k + '" is listed for ' + e.file + " in ## Edge cases but is not on the page: at the word cap, split the page in two; never drop a case");
  }
  // tour-missing: a mechanism is read after one real case, step by step
  if (O.rows.some((r) => r.type === "mechanism" && O.W(r)) && !O.rows.some((r) => r.type === "tour" && O.W(r))) setErrors.push("tour-missing: the set has a mechanism page and no tour page: write one tour that follows one real case, step by step, before the mechanism");
  // selftest.md: the independent question test (references/question-test.md), one ## Round N per question set
  if (O.hasPages) {
    let st = null; try { st = readFileSync(join(dir, "selftest.md"), "utf8"); } catch { /* none */ }
    if (st === null) setErrors.push("selftest: no selftest.md: run the question test of references/question-test.md (10 questions, a fresh reader, fixes on the pages), then write its table and Score line");
    else {
      const parts = []; let cur = { n: 1, head: false, lines: [] };
      for (const l of st.split("\n")) { const h = l.match(/^\s*#{1,4}\s*(?:round|tour)\s*(\d+)/i); if (h) { parts.push(cur); cur = { n: +h[1], head: true, lines: [] }; } else cur.lines.push(l); }
      parts.push(cur);
      const rounds = parts.filter((p) => p.head || p.lines.some((l) => l.trim().startsWith("|")));
      if (!rounds.length) rounds.push(cur);
      const multi = rounds.length > 1;
      if (rounds.length > 4) setErrors.push("selftest: selftest.md has " + rounds.length + " rounds (4 at most): deliver after round 4 with the gaps still open in the report");
      const asked = new Map(), right = new Map(), tested = new Map(), scored = [], qn = (s) => norm(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      const covItems = O.coverage.map((c) => norm(c.item || "").toLowerCase()), modes = O.coverage.filter((c) => c.kind === "mode").length;
      rounds.forEach((r, ri) => {
        const pre = "selftest: " + (multi ? "round " + r.n + ": " : ""), last = ri === rounds.length - 1, txt = r.lines.join("\n");
        const rows = r.lines.map((l) => l.trim()).filter((l) => l.startsWith("|")).map((l) => l.replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
        const head = rows[0] || [], data = rows.slice(1).filter((c) => !c.every((x) => /^:?-{2,}:?$/.test(x) || !x));
        let fx = head.findIndex((h) => /fix|correct|corrig/i.test(h)); if (fx < 0) fx = head.length - 1;
        const col = (re) => head.findIndex((h) => re.test(h)), ax = col(/anchor|ancre/i), kx = col(/^(keys?|clés?)\b|key points|points/i), vx = col(/verdict/i), qx = col(/^questions?$/i), tx = col(/^(kind|sorte|type)s?$/i), cx = col(/^(coverage|couverture)$/i);
        // a recheck repeats a missed question to check its fix: it never counts in the score nor in the quotas
        const kindOf = (c) => tx >= 0 ? (c[tx] || "").trim().toLowerCase() : "", fresh = data.filter((c) => kindOf(c) !== "recheck");
        if (fresh.length < 10) setErrors.push(pre + "selftest.md has " + fresh.length + " new question row(s) (10 at least): one row per question of the test; a recheck row comes on top");
        for (const [x, what] of [[fx, "fixes"], [ax, "answers at"]]) if (x >= 0) for (const c of data) for (const m of (c[x] || "").matchAll(/([\w.-]+\.view\.html)(?:#([\w-]+))?/g)) { const t = pages.get(m[1]); if (!t || (m[2] && !t.ids.has(m[2]))) setErrors.push(pre + "selftest.md " + what + " " + m[0] + ", which does not exist: give a page#anchor of the set"); }
        const tag = (code) => code + ": " + (multi ? "round " + r.n + ": " : "");
        // selftest-pages: one answer, one anchor (two pages at most)
        if (ax >= 0) for (const c of data) { const ps = new Set([...(c[ax] || "").matchAll(/([\w.-]+\.view\.html)/g)].map((m) => m[1])); if (ps.size > 2) setWarn.push(tag("selftest-pages") + "question " + c[0] + " is answered on " + ps.size + " pages: one anchor carries the whole short answer, with links to the detail; split pages by actor or mode, never by code phase"); }
        // selftest-repeat: a new round asks new questions; a missed one comes back as recheck
        if (qx >= 0) for (const c of data) { const q = qn(c[qx] || ""); if (!q) continue; const was = asked.get(q);
          if (kindOf(c) === "recheck") { if (!was || was === r.n) setErrors.push(tag("selftest-repeat") + "question " + c[0] + " is a recheck of no earlier question: a recheck repeats, word for word, a question an earlier round missed"); else if (right.get(q)) setErrors.push(tag("selftest-repeat") + "question " + c[0] + " rechecks a question round " + was + " got right: recheck only a missed question"); }
          else if (was && was !== r.n) setErrors.push(tag("selftest-repeat") + "question " + c[0] + " was already asked in round " + was + ": a fresh author writes new questions from Coverage; a question that round missed comes back only as Kind recheck");
          else if (!was) asked.set(q, r.n); }
        // selftest-coverage: each question cites the Coverage row it tests, by number (C12); "outside Coverage" is a gap
        const rowOf = (c) => { const cell = c[cx] || "", id = (cell.match(/\bC(\d+)\b/i) || [])[1]; if (id) return O.coverage.find((x) => x.id === "C" + id) || null;
          const ns = covNames(cell).length ? covNames(cell) : [cell]; return O.coverage.find((x, i) => ns.some((n) => { const t = norm(n).toLowerCase(); return t && covItems[i].includes(t); })) || null; };
        if (O.coverage.length) { if (cx < 0) setErrors.push(tag("selftest-coverage") + "no Coverage column: each question cites the ## Coverage row it tests, by its number (C12)");
          else { const gap = data.filter((c) => /outside|hors/i.test(c[cx] || "")).map((c) => c[0]), off = data.filter((c) => !/outside|hors/i.test(c[cx] || "") && !rowOf(c)).map((c) => c[0]);
            if (gap.length) setWarn.push(tag("selftest-coverage") + "question(s) " + gap.join(", ") + " test a fact outside Coverage: a gap; add its row at its anchor, or Not covered: reason");
            if (off.length) setErrors.push(tag("selftest-coverage") + "question(s) " + off.join(", ") + " cite no ## Coverage row: give its number (C12), after the question is written, or \"outside Coverage\""); }
          const iso = fresh.filter((c) => cx >= 0 && ["input", "state", "problem"].includes((rowOf(c) || {}).kind)).length;
          if (iso > 2) setErrors.push(tag("selftest-profile") + iso + " questions test rows of Kind input, state or problem (2 at most): ask the others on the path"); }
        // the score is the sum of the verdicts of the new questions: right 1, partial 0.5, wrong or not covered 0; right needs every key
        let sum = 0, known = vx >= 0, badKeys = 0;
        if (known) for (const c of data) { const v = (c[vx] || "").trim().toLowerCase(), k = (c[kx] || "").match(/(\d+)\s*\/\s*(\d+)/);
          if (k && +k[2] !== 3) badKeys++;
          const pts = /^(partial|partiel)$/.test(v) ? 0.5 : /^(right|juste|correct)$/.test(v) ? 1 : /^(wrong|faux|not covered|non couvert|not found|pas trouvé)$/.test(v) ? 0 : null;
          if (pts === null) { setErrors.push(pre + 'verdict "' + c[vx] + '" of question ' + c[0] + " is not right, partial, wrong or not covered"); known = false; continue; }
          if (pts === 1 && k && +k[1] < +k[2]) setErrors.push(pre + "question " + c[0] + " is right with " + k[0] + " keys: right needs every key point, else partial");
          if (kindOf(c) === "recheck") continue;
          sum += pts; if (qx >= 0) { const q = qn(c[qx] || ""); if (q && !right.has(q)) right.set(q, pts === 1); } }
        if (badKeys) setWarn.push(tag("selftest-keys") + badKeys + " question(s) have no key of 3 points: 3 points, one on what is excluded, refused or kept; an exact name is worth 1 point at most");
        // selftest-profile: 10 new questions on one profile (references/question-test.md §1); defect counts as change
        if (tx < 0) setErrors.push(tag("selftest-profile") + "no Kind column: label each question " + Object.keys(PROFILE).join(", ") + " or recheck");
        else { const cnt = { demand: 0, branch: 0, resume: 0, change: 0 }, bad = [];
          for (const c of fresh) { const k = kindOf(c) === "defect" ? "change" : kindOf(c); if (k in cnt) cnt[k]++; else bad.push(c[0]); }
          const want = { ...PROFILE }; if (/^\s*(?:[-*]\s*)?n\/a\s*:\s*resume\s*[—–:-]+\s*\S/im.test(st)) { want.branch += want.resume; want.resume = 0; }
          const sc = fresh.length / 10, miss = Object.keys(want).filter((k) => cnt[k] !== Math.round(want[k] * sc)).map((k) => cnt[k] + " " + k + " (want " + Math.round(want[k] * sc) + ")");
          if (bad.length || miss.length) setErrors.push(tag("selftest-profile") + (bad.length ? "question(s) " + bad.join(", ") + " have no kind of the profile; " : "") + miss.join(", ") + ': the author writes the questions again on the profile; no saved state: a line "n/a: resume — <why>"'); }
        // selftest-topic: a new round tests new subjects
        if (ax >= 0) { const again = new Set();
          for (const c of fresh) for (const m of (c[ax] || "").matchAll(/[\w.-]+\.view\.html#[\w-]+/g)) { if (tested.has(m[0]) && tested.get(m[0]) !== r.n) again.add(m[0]); else tested.set(m[0], r.n); }
          if (again.size) setWarn.push(tag("selftest-topic") + [...again].slice(0, 4).join(", ") + " was already tested in an earlier round: give the author the anchors already tested"); }
        const sc = txt.match(/^\s*(?:\*\*)?Score\s*:?(?:\*\*)?\s*(\d+(?:[.,]\d+)?)\s*\/\s*10\s*\(([^)]*)\)/im);
        if (!sc) setErrors.push(pre + 'selftest.md has no line "Score: x/10 (independent)" or "Score: x/10 (not independent: reason)"');
        else { const n = parseFloat(sc[1].replace(",", ".")), notInd = /not|non|pas/i.test(sc[2]);
          const RF = /^.*\b(?:roles?|rôles?)\b\s*:.*$/im; scored.push({ n, k: fresh.length, same: /same family|même famille/i.test((txt.match(RF) || st.match(RF) || [""])[0]) });
          if (known && fresh.length && Math.abs(sum * 10 / fresh.length - n) > 0.05) setErrors.push(pre + "Score " + n + "/10 is not the sum of the verdicts (" + (Math.round(sum * 100 / fresh.length) / 10) + "/10): score the first full reader pass of the new questions, right 1, partial 0.5, wrong or not covered 0; rechecks left out");
          // selftest-roles: three fresh agents; the grader never wrote the pages nor the questions
          if (!notInd) { const RL = /^\s*(?:[-*]\s*)?\**(?:roles?|rôles?)\**\s*:(.*)$/im, rl = (txt.match(RL) || st.match(RL) || [])[1] || "", who = {};
            for (const m of rl.matchAll(/\b(author|auteur|reader|lecteur|grader|correcteur|builder)\b\s*:?\s*([^·;,|(]+)/gi)) who[({ auteur: "author", lecteur: "reader", correcteur: "grader" })[m[1].toLowerCase()] || m[1].toLowerCase()] = m[2].trim().toLowerCase();
            const gone = ["author", "reader", "grader", "builder"].filter((x) => !who[x]);
            if (gone.length) setErrors.push(tag("selftest-roles") + "name " + gone.join(", ") + ': a line "Roles: author <a> · reader <r> · grader <g> · builder <b>"');
            else { const same = [["grader", "builder"], ["grader", "author"], ["reader", "builder"], ["author", "builder"], ["reader", "author"], ["reader", "grader"]].filter(([a, b]) => who[a] === who[b]);
              if (same.length) setErrors.push(tag("selftest-roles") + same.map(([a, b]) => a + " = " + b).join(", ") + ": author, reader and grader are three fresh agents; the grader gets the keys and the answers only, from another model family when one is free"); } }
          if (last && notInd) setWarn.push("selftest-score: the question test was not independent (" + sc[2].trim() + "): when an agent is free, give the pages alone to a fresh reader");
          if (last && !notInd && scored.slice(-2).every((x) => x.same)) setErrors.push("selftest-family: the last rounds were graded by the builder's model family only: a round graded by another family is needed; when none is free, mark the round not independent"); }
      });
      // selftest-score: the indicative score is PREDICTION.of the round scores (first passes of the new questions; rechecks left out), a note only
      if (scored.length) notes.push("selftest: indicative score " + Math.round(PREDICTION.of(scored.map((x) => x.n)) * 100) / 100 + "/10 (" + PREDICTION.name + "; it ranks sets, it does not predict the blind score)");
    }
  }
  // terms (## Terms): each has its entry in the glossary
  if (O.terms.length) {
    const gl = O.rows.find((x) => x.type === "glossary"), gp = gl && pages.get(gl.file);
    for (const t of O.terms) {
      if (!gl) setErrors.push("outline.md line " + t.line + ": term-entry: outline.md lists terms but no glossary page");
      else if (!gp) setErrors.push("outline.md line " + t.line + ": term-entry: " + t.forms[0] + ": the glossary " + gl.file + " is not written (it belongs to the root slice)");
      else if (!gp.ids.has(t.id)) setErrors.push("outline.md line " + t.line + ": term-entry: " + t.forms[0] + " has no entry " + gl.file + "#" + t.id);
    }
  }
  // --repo: owner IDs (depends_on, cr:// links) must exist; IDs and symbols must occur in the code
  // (exact match, so a rename hides them: warning only, one line per owner or per page)
  let repoFound = null;
  if (REPO) {
    const root = realpathSync(resolve(REPO)), rel = relative(root, realpathSync(dir)), inside = rel && !rel.startsWith("..");
    const rr = repoReader(root), isGit = rr.isGit;
    notes.push("--repo reads " + REPO + " in " + rr.mode);
    const run = (gitArgs, grepArgs) => { try { return isGit ? git(root, gitArgs) : execFileSync("grep", grepArgs, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }); } catch (x) { return x.stdout ? String(x.stdout) : ""; } };
    const found = (words) => {
      if (!words.length) return new Set();
      const e = words.flatMap((w) => ["-e", w]);
      const out = run(["grep", "--untracked", "-h", "-o", "-w", "-F", ...e, "--", ".", ...(inside ? [":(exclude)" + rel.split(sep).join("/")] : [])], ["-r", "-h", "-o", "-w", "-F", ...(inside ? ["--exclude-dir=" + basename(dir)] : []), ...e, root]);
      return new Set(out.split("\n").map((s) => s.trim()).filter(Boolean));
    };
    repoFound = found;
    const ID_LINE = "^[[:space:]]*id:[[:space:]]*[\"']?[^\"'[:space:]#]+";
    const docIds = new Set(run(["grep", "--untracked", "-h", "-E", "-e", ID_LINE, "--", "."], ["-r", "-h", "-E", "-e", ID_LINE, root]).split("\n").map((l) => (l.match(/id:\s*["']?([^"'\s#]+)/) || [])[1]).filter(Boolean));
    for (const p of pages.values()) {
      const owners = new Set(p.deps.concat(all(p.root, (n) => n.tag === "a" && !n.gen).map((a) => { const h = (a.attrs.href || "").trim(); return /^cr:\/\//i.test(h) ? h.slice(5).split("#")[0] : a.attrs["data-cr-document"]; }).filter(Boolean)));
      for (const id of owners) if (!hasPh(id) && !setMetaIds.has(id) && !docIds.has(id)) err(p, "unknown-owner: owner ID " + id + " (depends_on or cr:// link) has no document with \"id: " + id + "\" in " + REPO);
    }
    const ids = [...new Set([...idRow.keys(), ...O.registry.filter((e) => e.status === "active").map((e) => e.id)])];
    const hitIds = found(ids), byOwner = new Map();
    for (const id of ids.filter((x) => !hitIds.has(x))) { const r = idRow.get(id), o = r ? r.deps[0] || r.file : "the ID registry"; if (!byOwner.has(o)) byOwner.set(o, []); byOwner.get(o).push(id); }
    const first3 = (l) => l.slice(0, 3).join(", ") + (l.length > 3 ? ", …" : "");
    for (const [o, l] of byOwner) notes.push("repo-ids: " + l.length + " ID(s) of " + o + " born in this set, not yet in " + REPO + ": " + first3(l));
    // an ID that already heads something else in the repo ("# ID other name"): a clash, not a new ID
    const hitList = [...hitIds];
    if (hitList.length) {
      const nameOf = new Map(O.registry.map((e) => [e.id, e.name]));
      for (const p of pages.values()) for (const h of all(p.root, (n) => /^h[1-4]$/.test(n.tag) && !n.gen && ID_HEAD(n))) if (!nameOf.get(ID_HEAD(h))) nameOf.set(ID_HEAD(h), norm(authoredText(h)).slice(ID_HEAD(h).length).trim());
      const simple = (s) => slug(s || "");
      const heads = run(["grep", "--untracked", "-h", "-E", "-e", "(^#+[[:space:]]+|<h[1-6][^>]*>)(" + hitList.join("|") + ")[[:space:]]", "--", ".", ...(inside ? [":(exclude)" + rel.split(sep).join("/")] : [])], ["-r", "-h", "-E", ...(inside ? ["--exclude-dir=" + basename(dir)] : []), "-e", "(^#+[[:space:]]+|<h[1-6][^>]*>)(" + hitList.join("|") + ")[[:space:]]", root]);
      for (const line of heads.split("\n")) {
        const m = line.match(/(?:^#+\s+|<h[1-6][^>]*>)([A-Z]{3}-[RSDF]\d{2})\s+([^<]+)/);
        if (!m || !nameOf.get(m[1])) continue;
        const theirs = simple(m[2]), ours = simple(nameOf.get(m[1]));
        if (theirs && ours && !theirs.startsWith(ours) && !ours.startsWith(theirs)) setWarn.push("repo-ids: " + m[1] + ' heads "' + norm(m[2]).slice(0, 50) + '" in ' + REPO + ', not "' + nameOf.get(m[1]) + '": pick another ID');
      }
    }
    const hitSym = found([...new Set(repoSymbols.map((s) => s.c.symbol))]), byPage = new Map();
    for (const { p, c } of repoSymbols) if (!hitSym.has(c.symbol)) { if (!byPage.has(p)) byPage.set(p, []); if (!byPage.get(p).includes(c.text)) byPage.get(p).push(c.text); }
    for (const [p, l] of byPage) warn(p, "repo-symbols: " + l.length + " symbol(s) have no occurrence in " + REPO + ": " + first3(l));
    // Change this, read against the code: a cited test runs a symbol of Lives in; Ask changes an ID of this page
    for (const p of pages.values()) {
      for (const f of p.testCites || []) {
        const abs = join(root, f);
        if (!p.livesSyms || !p.livesSyms.length || !existsSync(abs)) continue;
        const txt = readFileSync(abs, "utf8");
        if (!p.livesSyms.some((s) => new RegExp("(?<![\\w$])" + reEsc(s) + "(?![\\w$])").test(txt))) err(p, "change-test: test " + f + " contains none of the symbols of Lives in (" + first3(p.livesSyms) + "): cite the test that runs this code (check-set.mjs --uses <symbol>)");
      }
      for (const f of new Set([...(p.testCites || []), ...(p.askTests || [])])) if (!existsSync(join(root, f))) err(p, "change-newtest: test " + f + " is not in " + REPO + ": cite a test that exists, or write new test: " + f + " when the change must create it; never a command that cannot run");
      for (const f of p.newTests || []) if (existsSync(join(root, f))) warn(p, "change-newtest: new test " + f + " already exists in " + REPO + ": cite it as a test");
      for (const id of p.askIds || []) if (!p.ids.has(id.toLowerCase())) err(p, "ask-id: Ask changes " + id + ", which has no heading on this page: ask about an ID of this page");
      if (p.decides) {
        const has = (f) => { const abs = join(root, f); return existsSync(abs) && new RegExp("(?<![\\w$])" + reEsc(p.decides.symbol) + "(?![\\w$])").test(readFileSync(abs, "utf8")); };
        if (existsSync(join(root, p.decides.path)) && !has(p.decides.path)) err(p, "change-decides: " + p.decides.symbol + " is not in " + p.decides.path);
        for (const f of p.touches || []) if (existsSync(join(root, f)) && !has(f)) warn(p, "touches-uses: " + f + " (Also touches) does not contain " + p.decides.symbol + ": right for a guard on another path; else list the files of check-set.mjs --uses " + p.decides.symbol);
      }
    }
  }
  // id-undefined: an ID cited on a page or in outline.md is defined somewhere a reader can reach
  {
    const headed = new Set([...pages.values()].flatMap((p) => all(p.root, (n) => /^h[1-4]$/.test(n.tag) && !n.gen && ID_HEAD(n)).map((h) => ID_HEAD(h))));
    const later = new Set(O.rows.filter((r) => !pages.has(r.file)).flatMap((r) => r.ids));
    const cited = new Map();
    const add = (id, at) => { if (!setCodes.has(id.slice(0, 3)) || retired.has(id) || headed.has(id) || later.has(id)) return; if (!cited.has(id)) cited.set(id, []); if (!cited.get(id).includes(at)) cited.get(id).push(at); };
    for (const p of pages.values()) for (const m of decode(authoredText(p.main || p.root)).match(ID_ANY) || []) add(m, p.f);
    for (const c of O.cited) add(c.id, "outline.md line " + c.line);
    const inRepo = repoFound && cited.size ? repoFound([...cited.keys()]) : new Set();
    for (const [id, at] of cited) if (!inRepo.has(id)) setErrors.push("id-undefined: " + id + " is cited (" + at.slice(0, 3).join(", ") + ") but no written page has its heading and no page row of outline.md lists it: add it to the row of the page that will own it, or remove the citation");
  }
}
// ---- the Checked line names the subject's commit: --commit for a copy, a commit of --repo, never the enclosing repository's HEAD
if (V3 && (COMMIT || REPO)) {
  const same = (a, b) => a.startsWith(b) || b.startsWith(a);
  const rroot = REPO ? realpathSync(resolve(REPO)) : null, rr = rroot ? repoReader(rroot) : null;
  const parentHead = rr && !rr.isGit ? (gitTry(rroot, ["rev-parse", "HEAD"]) || "").trim().toLowerCase() : "";
  for (const p of pages.values()) {
    const m = decode(textOf(p.root)).match(CHECKED);
    if (!m) continue;
    const sha = m[2].toLowerCase();
    if (COMMIT) { if (!same(sha, COMMIT.toLowerCase())) err(p, "checked-sha: Checked names " + m[2] + ", the subject is at " + COMMIT + " (--commit)"); }
    else if (rr.isGit) { if (gitTry(rroot, ["rev-parse", "--verify", "--quiet", sha + "^{commit}"]) === null) err(p, "checked-sha: " + m[2] + " is not a commit of " + REPO); }
    else if (parentHead && same(sha, parentHead)) err(p, "checked-sha: " + m[2] + " is the HEAD of the enclosing repository, not the subject's commit: write the subject's sha and pass --commit <sha>");
  }
  if (rr && !rr.isGit && !COMMIT) notes.push("the subject has no .git of its own: pass --commit <sha> so the Checked line can be checked");
}
// ---- --render <images folder>: every page has its images in render.json
if (RENDER) {
  let rj = null;
  try { rj = JSON.parse(readFileSync(join(resolve(RENDER), "render.json"), "utf8")); } catch { /* none */ }
  if (!rj) setWarn.push("render-missing: no render.json in " + RENDER + ": run render-set.mjs");
  else if (pages.size && Math.max(...[...pages.values()].map((p) => { try { return statSync(join(dir, p.f)).mtimeMs; } catch { return 0; } })) > statSync(join(resolve(RENDER), "render.json")).mtimeMs + 1000) setErrors.push("render-stale: a page is newer than render.json in " + RENDER + ": run render-set.mjs again, then --render (the images show the old pages)");
  else for (const p of pages.values()) { const v = rj[p.f.replace(/\.view\.html$/, "")]; if (!v || Object.values(v).some((x) => !x || x.error)) warn(p, "render-missing: no image of this page in " + RENDER + " (15 pages or less: render all; --sample: the longest page of each type)");
    const over = Object.entries(v || {}).filter(([, x]) => x && x.overflowX);
    if (over.length) err(p, "render-overflow: the page scrolls sideways at " + over.map(([k]) => k).join(", ") + ((over[0][1].wide || []).length ? " (wide: " + over[0][1].wide.slice(0, 3).map((w) => typeof w === "string" ? w : w.sel || w.tag || JSON.stringify(w)).join(", ") + ")" : "") + ": wrap the code or shorten the label, then render again");
    const p480 = v && v["480"] && v["480"].pathRows; if (p480 > 2) err(p, "render-path: the path bar takes " + p480 + " rows at 480 (2 at most): shorten the short names in outline.md or use the set.css of the skill, then render again");
    else if (v && v["480"] && v["480"].pathLabel === false) err(p, "render-path: the path bar shows no readable name for the current step at 480: shorten the short names in outline.md or use the set.css of the skill, then render again");
    const cut = Object.entries(v || {}).filter(([, x]) => x && (x.clipped || []).length);
    const words = Object.entries(v || {}).filter(([, x]) => x && (x.cuts || []).length);
    if (words.length) err(p, "render-word: a word is cut inside at " + words.map(([k]) => k).join(", ") + " (" + words[0][1].cuts.slice(0, 3).join(", ") + "): use the set.css of the skill (a code stays whole, a long one breaks after / _ . -); shorten the label or the short name, then render again");
    if (p.numSpace) err(p, "render-word: the number " + p.numSpace[0].trim() + " can split between its digit groups: join them with a no-break space (&nbsp;) or write them together");
    for (const [id, x] of Object.entries((v && v.models) || {})) if ((x.problems || []).length) err(p, "model-cut: " + id + ": " + x.problems.slice(0, 3).join("; ") + ": move or shorten the text, then render again");
    if (cut.length) err(p, "render-cut: text is cut inside a block at " + cut.map(([k]) => k).join(", ") + " (" + cut[0][1].clipped.slice(0, 3).map((w) => typeof w === "string" ? w : w.sel || w.tag || w.text || JSON.stringify(w)).join(", ") + "): let the text wrap, shorten it or split the block, then render again"); }
}
// ---- --against <git ref>: renamed or removed files, headings and IDs break addresses
if (AGAINST) {
  const root = (gitTry(dir, ["rev-parse", "--show-toplevel"]) || "").trim();
  if (!root) { console.error("--against needs the set inside a git repository"); process.exit(2); }
  if (gitTry(root, ["rev-parse", "--verify", "--quiet", AGAINST + "^{commit}"]) === null) { console.error("--against: unknown git ref " + AGAINST); process.exit(2); }
  const rel = relative(realpathSync(root), realpathSync(dir)).split(sep).join("/"), prefix = rel ? rel + "/" : "";
  const old = (gitTry(root, ["ls-tree", "--name-only", AGAINST, "--", prefix || "."]) || "").split("\n").filter(Boolean).map((f) => f.slice(prefix.length));
  for (const f of old.filter((f) => f.endsWith(".view.html"))) {
    if (!pages.has(f)) { setWarn.push(f + " existed at " + AGAINST + ": renamed or removed (address break)"); continue; }
    const raw = gitTry(root, ["show", AGAINST + ":" + prefix + f]);
    if (raw === null) continue;
    const now = pages.get(f);
    for (const h of all(parse(raw), (n) => /^h[1-4]$/.test(n.tag) && n.attrs.id && !n.gen)) if (!now.ids.has(h.attrs.id)) warn(now, "heading #" + h.attrs.id + " existed at " + AGAINST + " and is gone (address break)");
  }
  if (V3) {
    const oo = gitTry(root, ["show", AGAINST + ":" + prefix + "outline.md"]);
    if (oo) { const nowIds = new Set(O.rows.flatMap((r) => r.ids)); for (const id of new Set(readOutline(oo).rows.flatMap((r) => r.ids))) if (!nowIds.has(id) && !retired.has(id)) setWarn.push("ID " + id + " existed at " + AGAINST + " and is gone: retire it in the ID registry (address break)"); }
  }
}

// ---- reachability and clicks from the home page
const home = pages.get("index.view.html");
const dist = new Map();
if (!home) { for (const p of pages.values()) p.errors.push("no index.view.html in the folder"); }
else {
  dist.set(home.f, 0);
  const q = [home.f];
  while (q.length) {
    const f = q.shift();
    for (const href of pages.get(f).links) {
      const path = href.split("#")[0];
      if (!path || hasPh(path)) continue;
      const t = basename(path);
      if (pages.has(t) && dirname(resolve(dir, path)) === dir && !dist.has(t)) { dist.set(t, dist.get(f) + 1); q.push(t); }
    }
  }
  for (const p of pages.values()) {
    p.clicks = dist.has(p.f) ? dist.get(p.f) : null;
    if (p.clicks === null) err(p, "page not reachable from index.view.html");
    else if (p.clicks > 2) warn(p, p.clicks + " clicks from home (limit 2)");
  }
  // a page off every path needs a link from home (or from its area hub), not only from Find
  if (V3) for (const p of pages.values()) {
    const r = O.rowOf.get(p.f);
    if (!r || r.path || p === home || ["home", "hub", "find", "glossary", "review"].includes(r.type)) continue;
    let hub = null; try { hub = O.hubOf(r.code); } catch { /* no hub */ }
    const from = [home, hub && O.W(hub) ? pages.get(hub.file) : null].filter(Boolean);
    if (!from.some((q) => q.links.some((h) => basename(h.split("#")[0]) === p.f))) err(p, "orphan-page: the page is on no path and neither home nor its hub links to it: add it to a path in outline.md or link it from home");
  }
}

// ---- --text
if (textOut) {
  mkdirSync(textOut, { recursive: true });
  for (const p of pages.values()) writeFileSync(join(textOut, p.f.replace(/\.html$/, "") + ".txt"), extractText(p.root));
}

// ---- term candidates: CamelCase words, and rule names in unlinked prose, on 2 pages or more, not yet in ## Terms
const termCandidates = [];
if (V3) {
  const known = new Set(O.terms.flatMap((t) => t.forms.map((f) => f.toLowerCase())));
  const prose = (n, skip = []) => n.gen || ["code", "pre", "kbd", "nav", "script", "style", ...skip].includes(n.tag) ? " " : n.text !== undefined ? n.text : n.children.map((c) => prose(c, skip)).join(" ");
  const ruleNames = [...new Set([...pages.values()].flatMap((p) => all(p.root, (n) => /^h[3-4]$/.test(n.tag) && !n.gen && ID_HEAD(n)).map((h) => norm(authoredText(h)).slice(ID_HEAD(h).length).trim())).filter((s) => s.length > 3))];
  const count = new Map();
  for (const p of pages.values()) {
    if (["glossary", "find"].includes(p.type)) continue;
    const t = decode(prose(p.main || p.root)), low = decode(prose(p.main || p.root, ["a", "h3", "h4"])).toLowerCase();
    // a word an author marked as special: a single-token <kbd> word (a <code> name is code, not a term), a quoted label of 3 words or less
    const marked = all(p.main || p.root, (n) => n.tag === "kbd" && !n.gen && !ancestor(n, (x) => x.tag === "pre" || hasClass(x, "set-change") || x.attrs["data-key"] === "source")).map((n) => norm(textOf(n))).filter((w) => /^[\p{L}][\p{L}\p{N}_-]{2,}$/u.test(w));
    const quoted = [...t.matchAll(/["“«]\s*([\p{L}][\p{L}\p{N}' -]{2,30}?)\s*["”»]/gu)].map((m) => m[1]).filter((w) => w.split(/\s+/).length <= 3);
    const here = new Set((t.match(/(?<![\p{L}\p{N}])\p{L}*\p{Ll}\p{Lu}\p{L}*/gu) || []).concat(ruleNames.filter((n) => low.includes(n.toLowerCase())), marked, quoted));
    for (const w of here) count.set(w, (count.get(w) || 0) + 1);
  }
  for (const [w, n] of [...count].sort((a, b) => b[1] - a[1])) if (n >= 2 && !known.has(w.toLowerCase())) termCandidates.push(w);
  if (termCandidates.length) setWarn.push("term-candidates: " + termCandidates.length + " word(s) on 2 pages or more, not in ## Terms: " + termCandidates.slice(0, 10).map((w) => w + " (" + count.get(w) + ")").join(", ") + ": add each to ## Terms and the glossary, or say it in plain words");
}
for (const [id, m] of Object.entries(MODELS)) if (!modelsUsed.has(id)) setWarn.push("model-unused: " + m.file + " is on no page: show it or delete it");
// ---- report
const totalBytes = [...pages.values()].reduce((s, p) => s + p.bytes, 0);
if (!V3 && totalBytes > 500000) setWarn.push("set is " + totalBytes + " bytes (limit 500 000)");
const errorCount = [...pages.values()].reduce((s, p) => s + p.errors.length, 0) + setErrors.length;
if (JSON_OUT) {
  console.log(JSON.stringify({ folder: dir, pages: [...pages.values()].map((p) => ({ file: p.f, type: p.type, words: p.words, open: p.open, openAim: p.openAim || null, content: p.content, budget: p.budget || null, min: p.min, path: p.path ?? null, visuals: p.visuals, clicks: p.clicks ?? null, frameWords: p.frameWords ?? null, bytes: p.bytes, errors: p.errors, warnings: p.warnings })), setErrors, setWarnings: setWarn, notes, termCandidates, outline: V3, navWritten, errors: errorCount }, null, 2));
} else {
  const pad = (s, n) => String(s).padEnd(n);
  if (WRITE_NAV) console.log("nav written: " + (navWritten.length ? navWritten.join(", ") : "no change") + "\n");
  console.log(pad("page", 30) + pad("type", 16) + pad("words", 7) + pad("open", 10) + pad("min", 5) + pad("visuals", 9) + pad("clicks", 8) + pad("path", V3 ? 11 : 7) + pad("errors", 8) + "warnings");
  for (const p of pages.values()) console.log(pad(p.f, 30) + pad(p.type, 16) + pad(p.words, 7) + pad(p.openAim ? p.open + "/" + p.openAim : p.open ?? "-", 10) + pad(p.min, 5) + pad(p.visuals, 9) + pad(p.clicks ?? "-", 8) + pad(p.path ?? "-", V3 ? 11 : 7) + pad(p.errors.length, 8) + p.warnings.length);
  for (const p of pages.values()) { for (const e of p.errors) console.log("ERROR   " + p.f + ": " + e); for (const w of p.warnings) console.log("warning " + p.f + ": " + w); }
  for (const e of setErrors) console.log("ERROR   set: " + e);
  for (const w of setWarn) console.log("warning set: " + w);
  for (const n of notes) console.log("note    " + n);
  const allWarn = [...[...pages.values()].flatMap((p) => p.warnings), ...setWarn], codes = new Set(RULES.map((r) => r[0])), byCode = new Map();
  for (const w of allWarn) { const c = (String(w).match(/[a-z][a-z0-9-]*(?=:)/g) || []).find((x) => codes.has(x)) || "other"; byCode.set(c, (byCode.get(c) || 0) + 1); }
  console.log("\nSet: " + pages.size + " pages, " + totalBytes + " bytes, " + [...pages.values()].reduce((s, p) => s + (p.words || 0), 0) + " words, " + errorCount + " errors, " + allWarn.length + " warnings");
  if (byCode.size) console.log("Warnings by code: " + [...byCode].sort((a, b) => b[1] - a[1]).map(([c, n]) => c + " " + n).join(", "));
}
process.exit(errorCount ? 1 : 0);

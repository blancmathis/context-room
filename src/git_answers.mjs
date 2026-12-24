import fs from "node:fs";
import path from "node:path";
import { gitConfigSignature } from "./git_config_signature.mjs";

// One page of a Shared project asks Git the same questions many times, on the Hub's request loop, and each run costs
// 10 to 20 ms. Two kinds of answers are kept here. Everything else is asked again each time: what a branch points at,
// whether an object is there, the state of a folder, and the attestation of a project root.
//
// 1. An answer about full commit ids: these name their content, so the answer cannot change. Only for a complete
//    repository that is not a linked worktree; a new repository at the same path starts again; a failure is not kept.
const ID = "[0-9a-f]{40}(?:[0-9a-f]{24})?";
const FULL = new RegExp(`^${ID}$`);
const RANGE = new RegExp(`^${ID}\\.\\.\\.?${ID}$`);
const FILE = new RegExp(`^${ID}:[^]+$`);
const MAX_ENTRIES = 4_000;
const MAX_ANSWER_BYTES = 512 * 1024;
const MAX_BYTES = 32 * 1024 * 1024;
const answers = new Map();
let answerBytes = 0;

const SAFE_FLAG = /^(?:-1|-s|--count|--first-parent|--parents|--reverse|--format=[^]*)$/;
const FIXED_FIELDS = /%(?:H|cI|an|ae|s|B|x00|\(trailers[^)]*\))/g;
// No option that reads other branches, notes, names or the clock of today.
const plainHistory = (rest) => rest.filter((item) => item.startsWith("-"))
  .every((item) => SAFE_FLAG.test(item) && !(item.startsWith("--format=") && item.replace(FIXED_FIELDS, "").includes("%")));

/** True when the answer depends on full commit ids only: never for a branch, a short id or a working folder. */
export function isStableGitQuestion(args) {
  const [command, ...rest] = args;
  const end = rest.indexOf("--");
  const named = (end < 0 ? rest : rest.slice(0, end)).filter((item) => !item.startsWith("-"));
  if (command === "cat-file") return rest.length === 2 && rest[0] === "blob" && FULL.test(rest[1]);
  if (command === "merge-tree" || command === "merge-base") return named.length === 2 && named.every((item) => FULL.test(item));
  if (named.length !== 1) return false;
  if (command === "ls-tree") return FULL.test(named[0]);
  if (command === "show") return rest.length === 1 ? FILE.test(named[0]) : end < 0 && FULL.test(named[0]) && plainHistory(rest);
  if (command === "diff") return end >= 0 && RANGE.test(named[0]);
  if (command === "log" || command === "rev-list") return end < 0 && (FULL.test(named[0]) || RANGE.test(named[0])) && plainHistory(rest);
  return false;
}

function repositoryKey(cwd) {
  try {
    const dotGit = path.join(cwd, ".git");
    const stats = fs.lstatSync(dotGit, { bigint: true });
    if (!stats.isDirectory() || fs.existsSync(path.join(dotGit, "shallow"))) return "";
    return `${path.resolve(cwd)}\0${stats.dev}:${stats.ino}:${stats.birthtimeNs}`;
  } catch {
    return "";
  }
}

const copyOf = (value) => (Buffer.isBuffer(value) ? Buffer.from(value) : value);

/** The kept answer, or the one `run()` gives now. `form`: what else changes the answer (its encoding, its largest size). */
export function stableGitAnswer(cwd, args, form, run) {
  const repository = isStableGitQuestion(args) ? repositoryKey(cwd) : "";
  if (!repository) return run();
  const key = `${repository}\0${form}\0${args.join("\0")}`;
  if (answers.has(key)) return copyOf(answers.get(key));
  const value = run();
  const size = key.length + (typeof value === "string" ? Buffer.byteLength(value) : Buffer.isBuffer(value) ? value.length : 8);
  if (value == null || size > MAX_ANSWER_BYTES) return value;
  if (answers.size >= MAX_ENTRIES || answerBytes + size > MAX_BYTES) { answers.clear(); answerBytes = 0; }
  answers.set(key, copyOf(value));
  answerBytes += size;
  return value;
}

// 2. An answer about the Git config of a checkout, while the fingerprint of its config files holds. A checkout whose own
//    config names other files is asked each time: the fingerprint does not cover them.
const configs = new Map();

/** `git config --get-all <name>`, trimmed: "" when nothing is set. `read(cwd, args)` runs Git and answers "" on a failure. */
export function gitConfigAnswer(cwd, name, read) {
  const root = path.resolve(cwd);
  const ask = () => read(root, ["config", "--get-all", name]);
  const signature = gitConfigSignature(root);
  if (!signature) return ask();
  let own = configs.get(root);
  if (own?.signature !== signature) {
    own = { signature, includes: Boolean(read(root, ["config", "--local", "--get-regexp", "^include"])), values: new Map() };
    if (configs.size >= 500) configs.clear();
    configs.set(root, own);
  }
  if (own.includes) return ask();
  if (own.values.has(name)) return own.values.get(name);
  const value = ask();
  if (value) own.values.set(name, value);
  return value;
}

// Which git commands can lose work that is not committed, or commits that only one place holds.

/** The letters of a group such as `-xfd`; the text after `m` is a message, as in `-amfixed`. @param {string} arg */
const letters = (arg) => (arg.startsWith("-") && !arg.startsWith("--") ? arg.slice(1).split("m")[0] : "");

/** Is one of these options given, before a `--`? @param {string[]} args @param {string[]} options */
const has = (args, ...options) => {
  const own = args.includes("--") ? args.slice(0, args.indexOf("--")) : args;
  return own.some((arg) => options.some((o) => (o.startsWith("--") ? arg === o || arg.startsWith(`${o}=`) : letters(arg).includes(o[1]))));
};

/** @param {string[]} args */
const first = (args) => args.find((a) => !a.startsWith("-")) ?? "";

const UNFINISHED = "it throws away the changes made while the operation was open";

/** @type {Readonly<Record<string, (args: string[]) => string | null>>} */
const RULES = {
  stash: (a) => (["list", "show"].includes(first(a)) ? null : "a stash takes everybody's uncommitted work out of the folder; commit your own files by name instead"),
  clean: (a) => (has(a, "-n", "--dry-run") ? null : "it deletes files that git does not hold, which may be somebody's new work"),
  reset: (a) => (has(a, "--hard", "--merge", "--keep") ? "it throws away uncommitted changes" : null),
  checkout: (a) => (has(a, "-b") ? null : "it can overwrite uncommitted files; use `git switch <branch>` for a branch, or `git show <commit>:<file>` to read an old version"),
  switch: (a) => (has(a, "-f", "-C", "--force", "--force-create", "--discard-changes") ? "it throws away uncommitted changes, or moves a branch that exists" : null),
  restore: (a) => (has(a, "-S", "--staged") && !has(a, "-W", "--worktree") ? null : "it throws away uncommitted changes; `git restore --staged <file>` only takes a file out of the next commit"),
  rm: (a) => (has(a, "-f", "--force") && !has(a, "--cached") ? "it deletes files with uncommitted changes" : null),
  rebase: () => "it rewrites commits that others may have built on",
  commit: (a) => (has(a, "--amend") ? "it replaces the last commit, which may be somebody else's; make a new commit" : null),
  push: (a) =>
    has(a, "-f", "-d", "--force", "--force-with-lease", "--mirror", "--delete", "--prune") || a.some((x) => x.startsWith("+") || x.startsWith(":"))
      ? "it overwrites or deletes commits on the server"
      : null,
  branch: (a) => (has(a, "-D", "-f", "-M", "-C", "--force") ? "it drops or moves a branch whose commits may be nowhere else" : null),
  tag: (a) => (has(a, "-d", "-f", "--delete", "--force") ? "it drops or moves a tag" : null),
  worktree: (a) => (first(a) === "remove" && has(a, "-f", "--force") ? "it deletes a folder with uncommitted changes" : null),
  merge: (a) => (has(a, "--abort") ? UNFINISHED : null),
  "cherry-pick": (a) => (has(a, "--abort") ? UNFINISHED : null),
  revert: (a) => (has(a, "--abort") ? UNFINISHED : null),
  am: (a) => (has(a, "--abort") ? UNFINISHED : null),
  reflog: (a) => (["expire", "delete"].includes(first(a)) ? "the reflog is the last way back to a lost commit" : null),
  gc: (a) => (has(a, "--prune") ? "it deletes commits that could still be recovered" : null),
  prune: () => "it deletes commits that could still be recovered",
  "filter-branch": () => "it rewrites the whole history",
  "filter-repo": () => "it rewrites the whole history",
  "update-ref": () => "it moves or deletes a branch by hand",
};

/** Why this git command can lose work, or null. @param {{ sub: string, args: string[] }} command */
export const losesWork = ({ sub, args }) => (Object.hasOwn(RULES, sub) ? RULES[sub](args) : null);

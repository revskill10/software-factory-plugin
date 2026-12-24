// What was done, on which exact state of the files: a list that only grows, in .factory/, which git ignores.
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** @typedef {{ id: string, at: string, type: "lock" | "done" | "verify" | "review", feature: string, snapshot: string, data: any }} Event */

/** @param {string} root */
export const factoryFolder = (root) => {
  const folder = join(root, ".factory");
  mkdirSync(folder, { recursive: true });
  // It ignores itself, so that the project's own .gitignore stays as it is.
  if (!existsSync(join(folder, ".gitignore"))) writeFileSync(join(folder, ".gitignore"), "*\n");
  return folder;
};

/** @param {string} root @returns {Event[]} */
export const readJournal = (root) => {
  const file = join(root, ".factory", "journal.jsonl");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").flatMap((line) => {
    try {
      return [JSON.parse(line)];
    } catch {
      return []; // The last line of a run that was killed while it wrote.
    }
  });
};

/** @param {string} root @param {Omit<Event, "id" | "at">} event @returns {Event} */
export const record = (root, event) => {
  const whole = { id: randomUUID(), at: new Date().toISOString(), ...event };
  // The newline comes first too, so that a half-written last line spoils only itself.
  appendFileSync(join(factoryFolder(root), "journal.jsonl"), `\n${JSON.stringify(whole)}\n`);
  return whole;
};

/** @param {string} root @param {readonly string[]} args @param {Record<string, string>} [env] */
export const git = (root, args, env = {}) => {
  const said = spawnSync("git", ["-c", "core.safecrlf=false", ...args], { cwd: root, input: "", encoding: "utf8", windowsHide: true, maxBuffer: 1 << 28, env: { ...process.env, ...env } });
  if (said.status !== 0) throw new Error(`git ${args[0]} failed: ${(said.stderr || said.error?.message || "").trim()}`);
  return said.stdout;
};

/** One name for all files as they are now, committed or not. The person's own index is not touched. @param {string} root */
export const snapshotOf = (root) => {
  const folder = mkdtempSync(join(tmpdir(), "factory-index-"));
  try {
    const index = join(folder, "index");
    const own = resolve(root, git(root, ["rev-parse", "--git-path", "index"]).trim());
    if (existsSync(own)) copyFileSync(own, index);
    git(root, ["add", "-A", "--", ":/"], { GIT_INDEX_FILE: index });
    return git(root, ["write-tree"], { GIT_INDEX_FILE: index }).trim();
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

/** The files of the last commit, or none in a repository without a commit. @param {string} root */
export const lastCommit = (root) => {
  try {
    return git(root, ["rev-parse", "--verify", "--quiet", "HEAD^{tree}"]).trim();
  } catch {
    return git(root, ["hash-object", "-w", "-t", "tree", "--stdin"]).trim();
  }
};

/** The content of a file as one short text; null when there is no such file. @param {string} root @param {string} path */
export const hashOf = (root, path) => (existsSync(join(root, path)) ? createHash("sha256").update(readFileSync(join(root, path))).digest("hex") : null);

/** The content each test was locked with: the last lock of a file counts. @param {readonly Event[]} events @returns {Map<string, string>} */
export const locksOf = (events) => new Map(events.filter((e) => e.type === "lock").map((e) => [e.data.test, e.data.hash]));

/** The last result of this kind for exactly these files, or null. @param {readonly Event[]} events @param {"verify" | "review"} type @param {string} snapshot @param {string} [feature] @returns {boolean | null} */
export const resultFor = (events, type, snapshot, feature) =>
  events.filter((e) => e.type === type && e.snapshot === snapshot && (feature === undefined || e.feature === feature)).at(-1)?.data.ok ?? null;

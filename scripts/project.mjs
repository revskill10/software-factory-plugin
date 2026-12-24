// The project's file, factory.json, and the approvals of its commands on this machine.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const FILE = "factory.json";
/** Under the 600 s of hooks.json: a hook that runs into its own limit lets the command through. */
const MOST_SECONDS = 570;

/** The nearest folder with the file, from `start` up to the top of the repository. @param {string} start @returns {string | null} */
const rootFrom = (start) => {
  if (existsSync(join(start, FILE))) return realpathSync.native(start);
  const up = dirname(start);
  return up === start || existsSync(join(start, ".git")) ? null : rootFrom(up);
};

/** What is wrong with the file's content, or null. @param {any} file */
const fault = (file) => {
  if (typeof file !== "object" || file === null || Array.isArray(file)) return "it must hold one object";
  const { checks = [], guard = "off", review = "off", seconds = MOST_SECONDS, ...rest } = file;
  if (Object.keys(rest).length > 0) return `it does not know ${Object.keys(rest).join(", ")}`;
  if (!Array.isArray(checks) || checks.some((c) => typeof c !== "string" || c.trim() === "")) return '"checks" must be a list of commands';
  if (guard !== "off" && guard !== "shared") return '"guard" must be "shared" or "off"';
  if (review !== "off" && review !== "required") return '"review" must be "required" or "off"';
  if (typeof seconds !== "number" || !(seconds > 0 && seconds <= MOST_SECONDS)) return `"seconds" must be a number above 0, at most ${MOST_SECONDS}`;
  return null;
};

/**
 * @typedef {{ root: string, checks: string[], guard: "shared" | "off", review: "required" | "off", seconds: number, id: string }} Project
 * @param {string} start
 * @returns {{ kind: "none" } | { kind: "broken", root: string, why: string } | { kind: "ready", project: Project }}
 */
export const projectAt = (start) => {
  const root = rootFrom(start);
  if (root === null) return { kind: "none" };
  let file;
  try {
    file = JSON.parse(readFileSync(join(root, FILE), "utf8"));
  } catch (error) {
    return { kind: "broken", root, why: error instanceof Error ? error.message : String(error) };
  }
  const why = fault(file);
  if (why !== null) return { kind: "broken", root, why };
  const { checks = [], guard = "off", review = "off", seconds = MOST_SECONDS } = file;
  // The approval is for these commands in this folder: one changed letter gives another id.
  const id = createHash("sha256").update(JSON.stringify([root, checks])).digest("hex").slice(0, 32);
  return { kind: "ready", project: { root, checks, guard, review, seconds, id } };
};

/** @param {string} data @param {string} id */
const approvalOf = (data, id) => join(data, "approved", `${id}.json`);

/** @param {string} data @param {Project} project */
export const isApproved = (data, { checks, id }) => checks.length === 0 || existsSync(approvalOf(data, id));

/** @param {string} data @param {Project} project */
export const approve = (data, { root, checks, id }) => {
  mkdirSync(join(data, "approved"), { recursive: true });
  writeFileSync(approvalOf(data, id), `${JSON.stringify({ root, checks }, null, 2)}\n`);
};

/** @param {string} path */
const slashes = (path) => path.replaceAll("\\", "/");

/** The line a person types to approve. @param {string} scripts @param {string} data @param {Project} project */
export const approvalLine = (scripts, data, { id }) => `! node "${slashes(scripts)}/approve.mjs" "${slashes(data)}" ${id}`;

/** @param {Project} project */
export const listed = ({ checks }) => checks.map((c) => `  ${c}`).join("\n");

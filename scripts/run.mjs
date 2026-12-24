// Runs one check with its output in a file, and stops it with everything it started when its time is over.
import { spawn, spawnSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const TAIL_LINES = 40;
const TAIL_LENGTH = 4000;
const windows = process.platform === "win32";

/** @param {number} pid */
const stopTree = (pid) => {
  if (windows) {
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // It ended by itself in the meantime.
  }
};

/** How the command ended when it did not succeed, or null. @param {string} command @param {string} cwd @param {number} ms @param {number} out @returns {Promise<string | null>} */
const ending = (command, cwd, ms, out) =>
  new Promise((done) => {
    const child = spawn(command, { cwd, shell: true, windowsHide: true, detached: !windows, stdio: ["ignore", out, out] });
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      if (child.pid !== undefined) stopTree(child.pid);
    }, ms);
    const end = (/** @type {string | null} */ why) => {
      clearTimeout(timer);
      done(late ? "did not finish in time" : why);
    };
    child.on("error", (error) => end(`could not start: ${error.message}`));
    child.on("exit", (code, signal) => end(code === 0 ? null : `ended with ${code ?? signal}`));
  });

/**
 * @param {string} command @param {string} cwd @param {number} ms
 * @returns {Promise<{ ok: true } | { ok: false, how: string, tail: string, log: string }>}
 */
export const runCheck = async (command, cwd, ms) => {
  const folder = mkdtempSync(join(tmpdir(), "factory-"));
  const log = join(folder, "output.txt");
  const out = openSync(log, "w");
  const how = await ending(command, cwd, ms, out);
  closeSync(out);
  if (how === null) {
    rmSync(folder, { recursive: true, force: true });
    return { ok: true };
  }
  const tail = readFileSync(log, "utf8").trimEnd().split("\n").slice(-TAIL_LINES).join("\n").slice(-TAIL_LENGTH);
  return { ok: false, how, tail, log };
};

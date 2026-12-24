// Before every shell command of Claude: refuses git commands that lose work, and a commit until the project's checks pass.
// Without a factory.json it says nothing and refuses nothing. It runs the project's approved checks, and starts no agent.
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { losesWork } from "./guard.mjs";
import { readJournal, resultFor, snapshotOf } from "./journal.mjs";
import { approvalLine, FILE, isApproved, listed, projectAt } from "./project.mjs";
import { runCheck } from "./run.mjs";
import { gitCommands } from "./shell.mjs";

/** Why the command is refused, or null. @returns {Promise<string | null>} */
const refusal = async (/** @type {any} */ input, /** @type {ReturnType<typeof projectAt>} */ found) => {
  if (found.kind === "none") return null;
  const command = String(input.tool_input?.command ?? "");
  if (command.includes("approve.mjs")) return "only a person approves the commands of a project. Give them the line to type; do not run it, and do not write the approval yourself.";

  const git = gitCommands(command, input.tool_name === "PowerShell" ? "PowerShell" : "Bash");
  const commits = git.some(({ sub, args }) => sub === "commit" && !args.includes("--dry-run"));
  if (found.kind === "broken") return commits ? `${FILE} in ${found.root} cannot be read, so its checks cannot run: ${found.why}. Correct the file, then commit.` : null;

  const { project } = found;
  const lost = project.guard === "off" ? [] : git.filter((g) => losesWork(g) !== null).map((g) => `  git ${[g.sub, ...g.args].join(" ")}: ${losesWork(g)}`);
  if (lost.length > 0) return `refused, because others may be working in this folder:\n${lost.join("\n")}\nIf it is really needed, ask the person to run it. Do not reach the same result another way.`;
  if (!commits) return null;
  if (project.review === "required" && resultFor(readJournal(project.root), "review", snapshotOf(project.root)) !== true)
    return `no commit: ${FILE} asks for a review of exactly these files, and there is none that passed. See the next step with: af status`;
  if (project.checks.length === 0) return null;

  const data = process.env.CLAUDE_PLUGIN_DATA ?? "";
  if (data === "") return "Claude Code gave no data folder, so the approvals cannot be read. Update Claude Code.";
  if (!isApproved(data, project)) {
    const line = approvalLine(dirname(fileURLToPath(import.meta.url)), data, project);
    return `no commit yet. ${FILE} wants to run these commands on this machine, and nobody has approved them here:\n${listed(project)}\nShow them to the person, and ask them to type this line if they agree:\n${line}`;
  }

  const end = Date.now() + project.seconds * 1000;
  for (const check of project.checks) {
    const result = await runCheck(check, project.root, Math.max(1, end - Date.now()));
    if (!result.ok)
      return `no commit: \`${check}\` ${result.how} (all checks together have ${project.seconds} s).\nThe end of its output (all of it: ${result.log}):\n${result.tail}\nThe checks read the whole folder, so the fault may be in a file you did not change.`;
  }
  return null;
};

const input = JSON.parse(readFileSync(0, "utf8"));
const found = projectAt(process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd());
// A fault of the plugin must not let an unchecked commit through in silence.
const why = await refusal(input, found).catch((error) => `the plugin itself failed: ${error?.stack ?? error}`);
if (why !== null) {
  process.stderr.write(`factory: ${why}\n`);
  process.exitCode = 2;
}

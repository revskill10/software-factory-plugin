// Says what the plugin does in this project, and the line a person types to approve. It changes nothing: status.mjs <data folder>
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { approvalLine, FILE, isApproved, listed, projectAt } from "./project.mjs";

const data = process.argv[2] ?? "";
const found = projectAt(process.cwd());

if (found.kind === "none") console.log(`Off: no ${FILE} in this project.`);
else if (found.kind === "broken") console.log(`${FILE} in ${found.root} cannot be read, so commits are refused: ${found.why}`);
else {
  const { project } = found;
  const line = approvalLine(dirname(fileURLToPath(import.meta.url)), data, project);
  console.log(`Project: ${project.root}\nGuard: ${project.guard}\nReview before a commit: ${project.review}\nChecks before a commit, at most ${project.seconds} s together:\n${listed(project) || "  none"}`);
  if (project.checks.length > 0) console.log(isApproved(data, project) ? "Approved on this machine." : `Not approved on this machine. A person who agrees types:\n${line}`);
}

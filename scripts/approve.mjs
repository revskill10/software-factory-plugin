// A person types this line to let the checks of a project run on this machine: approve.mjs <data folder> <id>
import { approve, FILE, listed, projectAt } from "./project.mjs";

const [data, id] = process.argv.slice(2);
const found = projectAt(process.cwd());

/** @param {string} text */
const refuse = (text) => {
  console.error(text);
  process.exitCode = 1;
};

if (data === undefined || id === undefined) refuse("Nothing approved: use the whole line that the plugin gave.");
else if (found.kind === "none") refuse(`Nothing approved: no ${FILE} here. Run this in the project's folder.`);
else if (found.kind === "broken") refuse(`Nothing approved: ${FILE} in ${found.root} cannot be read: ${found.why}`);
else if (found.project.id !== id) refuse(`Nothing approved: these are not the commands you were shown. ${FILE} now has:\n${listed(found.project)}\nAsk for a new line if you agree with these.`);
else {
  approve(data, found.project);
  console.log(`Approved for ${found.project.root}:\n${listed(found.project)}`);
}

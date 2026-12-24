// af: the factory's one command. Every answer goes to stdout, every refusal to stderr.
// It ends with 0 when the answer is yes, 1 when it is no, and 2 when the command itself is wrong. It starts no agent.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { audit } from "./audit.mjs";
import { isName, markDone, nextStep, readPlan, readSpec, readyTasks } from "./feature.mjs";
import { factoryFolder, git, hashOf, lastCommit, locksOf, readJournal, record, resultFor, snapshotOf } from "./journal.mjs";
import { approvalLine, FILE, isApproved, listed, projectAt } from "./project.mjs";
import { runCheck } from "./run.mjs";

const HELP = `af: from an idea to a checked and reviewed change

  af audit                         which parts of a software factory this project has
  af tools                         which command line tools are on this machine
  af status                        every feature and its next step
  af next <feature>                the one step that comes next

  af spec new <feature>            start the specification (tasks/features/<feature>.md)
  af plan new <feature>            start the plan (tasks/plan/<feature>.md)
  af trace <feature>               each law and scenario, the task that proves it, and its test
  af tasks <feature> [--ready]     the tasks, or only those that can start now

  af lock <feature> <task>         keep the task's failing test as it is while the code is written
      [--why <reason>]             needed to lock it again after a change
  af done <feature> <task>         mark the task as done
  af verify <feature>              run the project's approved checks and keep the result
  af review <feature>              write the change into one file for the reviewer
  af review <feature> --verdict pass|changes --by <who> [--note <text>]
  af journal [<feature>]           what was done, and on which state of the files

  --json   the answer as JSON      --data <folder>   where the approvals are`;

/** The answer is no. */
class No extends Error {}
/** The command is wrong. */
class Usage extends Error {}

const FLAGS = { "--json": false, "--ready": false, "--data": true, "--why": true, "--verdict": true, "--by": true, "--note": true };
/** @param {readonly string[]} argv @param {string[]} words @param {Record<string, string>} flags @returns {{ words: string[], flags: Record<string, string> }} */
const parse = ([first, ...rest], words = [], flags = {}) => {
  if (first === undefined) return { words, flags };
  if (!first.startsWith("--") || first === "--help") return parse(rest, [...words, first], flags);
  if (!(first in FLAGS)) throw new Usage(`af has no ${first}`);
  if (!FLAGS[/** @type {keyof typeof FLAGS} */ (first)]) return parse(rest, words, { ...flags, [first]: "yes" });
  const [value, ...after] = rest;
  if (value === undefined || value.trim() === "") throw new Usage(`${first} needs a value`);
  return parse(after, words, { ...flags, [first]: value });
};

const scripts = dirname(fileURLToPath(import.meta.url));
/** Claude Code keeps the plugin in plugins/cache/<market>/<plugin>/<version> and its data in plugins/data/<plugin>-<market>. A wrong guess only finds no approval. */
const guessedData = () => {
  const plugin = resolve(scripts, "../..");
  const market = dirname(plugin);
  const name = (/** @type {string} */ path) => path.split(/[\\/]/).at(-1) ?? "";
  return join(market, "../../data", `${name(plugin)}-${name(market)}`);
};

const SPEC = (/** @type {string} */ name) => `# ${name.replaceAll("-", " ")}

## Why

TODO: who needs this, and what they cannot do today

## Laws

What always holds, whatever happens. Leave the list empty if there is none.

- L1: TODO

## Scenarios

One line for each case, the failures too.

- S1: given TODO, when TODO, then TODO

## Out of scope

- TODO

## Open questions

What only a person can decide. Write "- none" when all are answered.

- TODO
`;
const PLAN = (/** @type {string} */ name, /** @type {string} */ proves) => `# Plan: ${name.replaceAll("-", " ")}

## Approach

TODO: the shape of the solution, and what of the project is reused

## Tasks

- [ ] T1: TODO
  proves: ${proves}
  test: TODO
`;

const run = async (/** @type {string[]} */ argv) => {
  const { words, flags } = parse(argv);
  const [command = "help", ...args] = words;
  const answer = (/** @type {unknown} */ value, /** @type {string} */ text) => console.log(flags["--json"] ? JSON.stringify(value, null, 2) : text);
  if (command === "help" || command === "--help") return console.log(HELP);

  const found = projectAt(process.cwd());
  const root = found.kind === "ready" ? found.project.root : found.kind === "broken" ? found.root : topOf(process.cwd());

  const specPath = (/** @type {string} */ name) => join(root, "tasks/features", `${name}.md`);
  const planPath = (/** @type {string} */ name) => join(root, "tasks/plan", `${name}.md`);
  const textAt = (/** @type {string} */ path) => (existsSync(path) ? readFileSync(path, "utf8") : null);
  const nameIn = (/** @type {string | undefined} */ name) => {
    if (name === undefined || !isName(name)) throw new Usage("name the feature in small letters and dashes, for example reserve-stock");
    return name;
  };
  const load = (/** @type {string} */ name) => {
    const specText = textAt(specPath(name));
    const planText = textAt(planPath(name));
    const spec = specText === null ? null : readSpec(specText);
    return { spec, planText, plan: spec === null || planText === null ? null : readPlan(planText, spec) };
  };
  const events = readJournal(root);
  const isLocked = (/** @type {string} */ test) => locksOf(events).has(test) && locksOf(events).get(test) === hashOf(root, test);
  const next = (/** @type {string} */ name) => {
    const { spec, plan } = load(name);
    const built = plan !== null && plan.faults.length === 0 && plan.tasks.every((t) => t.done);
    const snapshot = built ? snapshotOf(root) : "";
    const result = (/** @type {"verify" | "review"} */ type) => (built ? resultFor(events, type, snapshot, name) : null);
    const { step, say } = nextStep({ spec, plan, locked: isLocked, verified: result("verify"), reviewed: result("review") });
    return { feature: name, step, say: say.replaceAll("<feature>", name) };
  };
  /** The documents of a feature that can be built, and the task named. */
  const taskIn = (/** @type {string} */ name, /** @type {string | undefined} */ id) => {
    const { spec, plan, planText } = load(name);
    if (spec === null || plan === null || planText === null || spec.faults.length + spec.questions.length + plan.faults.length > 0) throw new No(next(name).say);
    const task = plan.tasks.find((t) => t.id === id);
    if (task === undefined) throw new Usage(`name one of its tasks: ${plan.tasks.map((t) => t.id).join(", ")}`);
    if (!task.done && !readyTasks(plan.tasks).includes(task)) throw new No(`${task.id} waits for ${task.needs.filter((n) => !plan.tasks.some((t) => t.id === n && t.done)).join(", ")}`);
    return { task, planText };
  };
  const start = (/** @type {string} */ path, /** @type {string} */ text) => {
    if (existsSync(path)) throw new No(`${path} is there already`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    answer({ path }, `Written: ${path}\nReplace every TODO.`);
  };
  /** The tests that are no longer as they were locked. */
  const changedTests = () => [...locksOf(events)].filter(([test, hash]) => hashOf(root, test) !== hash).map(([test]) => test);

  switch (command) {
    case "audit": {
      const rows = audit(root, found);
      const lines = rows.map((r) => `${r.found === null ? "missing" : "found  "}  ${r.station.padEnd(5)}  ${r.need}: ${r.found ?? r.hint}`);
      return answer(rows, `${lines.join("\n")}\n\n${rows.filter((r) => r.found !== null).length} of ${rows.length}. "found" means that the file is there, not that it is good. Rules for merging are kept on the server and cannot be seen here.`);
    }
    case "tools": {
      const folders = (process.env.PATH ?? "").split(delimiter);
      const has = (/** @type {string} */ tool) => folders.some((f) => ["", ".exe", ".cmd"].some((end) => f !== "" && existsSync(join(f, tool + end))));
      const rows = Object.entries(TOOLS).map(([tool, use]) => ({ tool, use, here: has(tool) }));
      return answer(rows, rows.map((r) => `${r.here ? "here   " : "missing"}  ${r.tool.padEnd(9)}  ${r.use}`).join("\n"));
    }
    case "status": {
      const folder = join(root, "tasks/features");
      const all = existsSync(folder) ? readdirSync(folder).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)).filter(isName) : [];
      const rows = all.map(next);
      return answer(rows, rows.map((r) => `${r.feature}: ${r.step}`).join("\n") || "No feature yet: af spec new <feature>");
    }
    case "next": {
      const step = next(nameIn(args[0]));
      return answer(step, `${step.step}: ${step.say}`);
    }
    case "spec":
    case "plan": {
      if (args[0] !== "new") throw new Usage(`af ${command} new <feature>`);
      const name = nameIn(args[1]);
      if (command === "spec") return start(specPath(name), SPEC(name));
      const { spec } = load(name);
      if (spec === null || spec.faults.length + spec.questions.length > 0) throw new No(next(name).say);
      return start(planPath(name), PLAN(name, spec.promises.map((p) => p.id).join(", ")));
    }
    case "trace": {
      const { spec, plan } = load(nameIn(args[0]));
      if (spec === null) throw new No("it has no specification");
      const rows = spec.promises.map((p) => ({ ...p, by: (plan?.tasks ?? []).filter((t) => t.proves.includes(p.id)).map((t) => ({ task: t.id, done: t.done, test: t.test, exists: t.test !== null && existsSync(join(root, t.test)) })) }));
      const by = (/** @type {typeof rows[number]["by"][number]} */ b) => `${b.task} ${b.done ? "done" : "open"}, ${b.test ?? "no test"}${b.exists ? "" : " (not there)"}`;
      answer(rows, rows.map((r) => `${r.id}: ${r.text}\n    ${r.by.map(by).join("; ") || "no task proves it"}`).join("\n"));
      if (rows.some((r) => r.by.length === 0 || r.by.some((b) => !b.exists))) process.exitCode = 1;
      return;
    }
    case "tasks": {
      const { plan } = load(nameIn(args[0]));
      if (plan === null) throw new No("it has no plan");
      const rows = flags["--ready"] ? readyTasks(plan.tasks) : plan.tasks;
      return answer(rows, rows.map((t) => `${t.done ? "done" : "open"}  ${t.id}  ${t.title}${t.needs.length > 0 ? `  (needs ${t.needs.join(", ")})` : ""}`).join("\n") || "None.");
    }
    case "lock": {
      const name = nameIn(args[0]);
      const { task } = taskIn(name, args[1]);
      if (task.test === null) throw new No(`${task.id} names no test`);
      const hash = hashOf(root, task.test);
      if (hash === null) throw new No(`${task.test} is not there yet`);
      const before = locksOf(events).get(task.test);
      if (before === hash) return answer({ test: task.test }, `${task.test} is locked already.`);
      if (before !== undefined && flags["--why"] === undefined) throw new No(`${task.test} was locked and has changed. If the test itself must change, lock it again with --why <reason>.`);
      record(root, { type: "lock", feature: name, snapshot: "", data: { task: task.id, test: task.test, hash, why: flags["--why"] ?? null } });
      return answer({ test: task.test }, `${task.test} is locked. Write the code now, and leave the test as it is.`);
    }
    case "done": {
      const name = nameIn(args[0]);
      const { task, planText } = taskIn(name, args[1]);
      if (task.done) return answer({ task: task.id }, `${task.id} is done already.`);
      if (task.test !== null && !isLocked(task.test)) throw new No(locksOf(events).has(task.test) ? `${task.test} has changed since it was locked` : `${task.test} was never locked: af lock ${name} ${task.id}`);
      writeFileSync(planPath(name), markDone(planText, task));
      record(root, { type: "done", feature: name, snapshot: "", data: { task: task.id } });
      return answer({ task: task.id }, `${task.id} is done.`);
    }
    case "verify": {
      const name = nameIn(args[0]);
      if (load(name).spec === null) throw new No("it has no specification");
      if (found.kind !== "ready" || found.project.checks.length === 0) throw new No(found.kind === "broken" ? `${FILE} cannot be read: ${found.why}` : `the project names no checks in ${FILE}`);
      const { project } = found;
      const data = resolve(flags["--data"] ?? guessedData());
      if (!isApproved(data, project)) throw new No(`${FILE} wants to run these commands on this machine, and nobody has approved them here:\n${listed(project)}\nA person who agrees types:\n${approvalLine(scripts, data, project)}`);
      const changed = changedTests();
      if (changed.length > 0) throw new No(`these tests have changed since they were locked: ${changed.join(", ")}`);
      const snapshot = snapshotOf(root);
      const end = Date.now() + project.seconds * 1000;
      /** @type {{ check: string, ok: boolean, how: string }[]} */
      const results = [];
      for (const check of project.checks) {
        const result = await runCheck(check, root, Math.max(1, end - Date.now()));
        results.push({ check, ok: result.ok, how: result.ok ? "passed" : result.how });
        if (!result.ok) console.error(`${check} ${result.how}. The end of its output (all of it: ${result.log}):\n${result.tail}`);
      }
      // A result belongs to the files it was found on. If they changed meanwhile, nobody knows which files were checked.
      if (snapshotOf(root) !== snapshot) throw new No("files changed while the checks ran, so the result is not kept. Run it again when the folder is quiet.");
      const ok = results.every((r) => r.ok);
      record(root, { type: "verify", feature: name, snapshot, data: { ok, results } });
      answer({ ok, snapshot, results }, `${results.map((r) => `${r.ok ? "pass" : "FAIL"}  ${r.check}`).join("\n")}\nFiles: ${snapshot.slice(0, 12)}`);
      if (!ok) process.exitCode = 1;
      return;
    }
    case "review": {
      const name = nameIn(args[0]);
      const step = next(name);
      const snapshot = snapshotOf(root);
      if (resultFor(events, "verify", snapshot, name) !== true) throw new No(step.step === "commit" ? "nothing to review" : step.say);
      const folder = join(factoryFolder(root), "review");
      const change = join(folder, `${snapshot}.diff`);
      const verdict = flags["--verdict"];
      if (verdict === undefined) {
        mkdirSync(folder, { recursive: true });
        writeFileSync(change, git(root, ["diff", "--no-ext-diff", "--no-color", lastCommit(root), snapshot]));
        return answer({ snapshot, change, spec: specPath(name), plan: planPath(name) }, `The change: ${change}\nThe specification: ${specPath(name)}\nThe plan: ${planPath(name)}\nGive these to a reader who did not write the code, then: af review ${name} --verdict pass|changes --by <who> --note <text>`);
      }
      if (verdict !== "pass" && verdict !== "changes") throw new Usage("--verdict is pass or changes");
      if (flags["--by"] === undefined) throw new Usage("--by says who read it");
      if (!existsSync(change)) throw new No(`nobody was given these files to read: af review ${name}`);
      record(root, { type: "review", feature: name, snapshot, data: { ok: verdict === "pass", by: flags["--by"], note: flags["--note"] ?? "" } });
      return answer({ snapshot, verdict }, `Kept: ${verdict}, by ${flags["--by"]}, for the files ${snapshot.slice(0, 12)}`);
    }
    case "journal": {
      const rows = args[0] === undefined ? events : events.filter((e) => e.feature === args[0]);
      const about = (/** @type {typeof rows[number]} */ e) => e.data.task ?? (e.data.ok ? "pass" : "no");
      return answer(rows, rows.map((e) => `${e.at}  ${e.feature}  ${e.type} ${about(e)}${e.data.by ? ` by ${e.data.by}` : ""}${e.snapshot ? `  ${e.snapshot.slice(0, 12)}` : ""}`).join("\n") || "Nothing yet.");
    }
    default:
      throw new Usage(`af has no command ${command}`);
  }
};

const TOOLS = {
  rg: "search text",
  fd: "find files by name",
  "ast-grep": "search and change code by its structure",
  jq: "read JSON",
  yq: "read YAML",
  gh: "GitHub: pull requests, issues, checks",
  semgrep: "find security faults by pattern",
  syft: "list what a build contains",
  grype: "find known faults in dependencies",
  "git-cliff": "write a changelog from the commits",
};

/** The top of the repository, or the folder itself. @param {string} at @param {string} [from] @returns {string} */
function topOf(at, from = at) {
  if (existsSync(join(at, ".git"))) return at;
  return dirname(at) === at ? from : topOf(dirname(at), from);
}

await run(process.argv.slice(2)).catch((error) => {
  console.error(error instanceof Usage ? `${error.message}\nAll commands: af help` : error instanceof Error ? error.message : String(error));
  process.exitCode = error instanceof Usage ? 2 : 1;
});

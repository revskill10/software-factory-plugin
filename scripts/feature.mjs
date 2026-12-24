// A feature as two documents, its specification and its plan, and the one step that comes next. Pure: text in, values out.

/** @typedef {{ line: number, why: string }} Fault */
/** @typedef {{ id: string, text: string }} Promised A law (L1) or a scenario (S1) that the feature must keep. */
/** @typedef {{ title: string, promises: Promised[], questions: string[], faults: Fault[] }} Spec */
/** @typedef {{ id: string, title: string, done: boolean, proves: string[], test: string | null, needs: string[], line: number }} Task */
/** @typedef {{ tasks: Task[], faults: Fault[] }} Plan */

/** @param {string} name */
export const isName = (name) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name);

/** The lines outside code blocks, each with its number and the heading it stands under. @param {string} text */
const linesOf = (text) => {
  let heading = "";
  let fenced = false;
  return text.split(/\r?\n/).flatMap((raw, i) => {
    if (raw.trimStart().startsWith("```")) fenced = !fenced;
    else if (!fenced && raw.startsWith("## ")) heading = raw.slice(3).trim().toLowerCase();
    else if (!fenced && raw.trim() !== "") return [{ raw, line: i + 1, heading }];
    return [];
  });
};

/** @param {readonly { raw: string, line: number }[]} lines @returns {Fault[]} */
const unfilled = (lines) => lines.filter((l) => l.raw.includes("TODO")).map((l) => ({ line: l.line, why: "it still says TODO" }));

/** @param {readonly { id: string, line: number }[]} items @returns {Fault[]} */
const repeated = (items) => items.filter((x, i) => items.findIndex((y) => y.id === x.id) !== i).map((x) => ({ line: x.line, why: `${x.id} is there twice` }));

/** @param {string} text @returns {Spec} */
export const readSpec = (text) => {
  const lines = linesOf(text);
  const listed = lines.filter((l) => (l.heading === "laws" || l.heading === "scenarios") && l.raw.startsWith("- "));
  const read = listed.map((l) => {
    const found = /^- ([LS]\d+): (.+)$/.exec(l.raw);
    const right = found !== null && found[1]?.startsWith(l.heading === "laws" ? "L" : "S");
    return { line: l.line, id: right ? (found[1] ?? "") : "", text: found?.[2] ?? "", heading: l.heading };
  });
  const promises = read.filter((p) => p.id !== "");
  return {
    title: lines.find((l) => l.raw.startsWith("# "))?.raw.slice(2).trim() ?? "",
    promises: promises.map(({ id, text: said }) => ({ id, text: said })),
    questions: lines.filter((l) => l.heading === "open questions" && l.raw.startsWith("- ")).map((l) => l.raw.slice(2).trim()).filter((q) => q.toLowerCase() !== "none"),
    faults: [
      ...unfilled(lines),
      ...read.filter((p) => p.id === "").map((p) => ({ line: p.line, why: p.heading === "laws" ? 'a law is written "- L1: what always holds"' : 'a scenario is written "- S1: given, when, then"' })),
      ...repeated(promises),
      ...(promises.some((p) => p.id.startsWith("S")) ? [] : [{ line: 1, why: 'it has no scenario under "## Scenarios"' }]),
    ],
  };
};

const FIELDS = ["proves", "test", "needs"];
/** @param {string | undefined} value */
const names = (value) => (value ?? "").split(",").map((v) => v.trim()).filter((v) => v !== "");
/** A path of the project, not one that leads out of it. @param {string} path */
const inside = (path) => !/^([a-z]:|[\\/])/i.test(path) && !path.split(/[\\/]/).includes("..");

/** The tasks that wait for themselves: what is left when every task whose needs are met is taken away. @param {readonly Task[]} tasks @returns {readonly Task[]} */
const circular = (tasks) => {
  const left = tasks.filter((t) => t.needs.some((n) => tasks.some((o) => o.id === n)));
  return left.length === tasks.length ? left : circular(left);
};

/** @param {string} text @param {Spec} spec @returns {Plan} */
export const readPlan = (text, spec) => {
  const lines = linesOf(text);
  /** @type {{ task: Task, faults: Fault[] }[]} */
  const read = [];
  /** @type {Fault[]} */
  const stray = [];
  for (const { raw, line, heading } of lines.filter((l) => l.heading === "tasks")) {
    const head = /^- \[([ x])\] (T\d+): (.+)$/.exec(raw);
    const field = /^\s+([a-z]+): *(.*)$/.exec(raw);
    const last = read.at(-1);
    if (head !== null) read.push({ task: { id: head[2] ?? "", title: head[3] ?? "", done: head[1] === "x", proves: [], test: null, needs: [], line }, faults: [] });
    else if (field === null || last === undefined) stray.push({ line, why: `under "## ${heading}" stand only tasks, "- [ ] T1: title", and their fields` });
    else if (!FIELDS.includes(field[1] ?? "")) stray.push({ line, why: `a task has no field "${field[1]}"; it has ${FIELDS.join(", ")}` });
    else if (field[1] === "test") last.task.test = field[2]?.trim() || null;
    else if (field[1] === "proves") last.task.proves = names(field[2]);
    else last.task.needs = names(field[2]);
  }
  const tasks = read.map((r) => r.task);
  const known = new Set(spec.promises.map((p) => p.id));
  const proven = new Set(tasks.flatMap((t) => t.proves));
  const of = (/** @type {Task} */ t, /** @type {string} */ why) => ({ line: t.line, why: `${t.id} ${why}` });
  return {
    tasks,
    faults: [
      ...unfilled(lines),
      ...stray,
      ...repeated(tasks),
      ...tasks.flatMap((t) => t.proves.filter((p) => !known.has(p)).map((p) => of(t, `proves ${p}, which the specification does not have`))),
      ...tasks.flatMap((t) => t.needs.filter((n) => !tasks.some((o) => o.id === n)).map((n) => of(t, `needs ${n}, which is not in the plan`))),
      ...tasks.filter((t) => t.proves.length > 0 && t.test === null).map((t) => of(t, "proves something but names no test")),
      ...tasks.filter((t) => t.test !== null && !inside(t.test)).map((t) => of(t, "names a test outside the project")),
      ...circular(tasks).map((t) => of(t, "waits for itself through its needs")),
      ...spec.promises.filter((p) => !proven.has(p.id)).map((p) => ({ line: 1, why: `no task proves ${p.id}: ${p.text}` })),
      ...(tasks.length === 0 ? [{ line: 1, why: 'it has no task under "## Tasks"' }] : []),
    ],
  };
};

/** The tasks that can start now. @param {readonly Task[]} tasks */
export const readyTasks = (tasks) => tasks.filter((t) => !t.done && t.needs.every((n) => tasks.some((o) => o.id === n && o.done)));

/** The plan's text with one task marked as done. @param {string} text @param {Task} task */
export const markDone = (text, task) => text.split("\n").map((l, i) => (i + 1 === task.line ? l.replace("- [ ]", "- [x]") : l)).join("\n");

/**
 * The one step that comes next. `locked` says whether a test is locked and unchanged; `verified` and `reviewed` are the last
 * results for exactly the present state of the files, or null.
 * @typedef {{ step: "spec" | "question" | "plan" | "test" | "code" | "verify" | "review" | "fix" | "commit", say: string }} Next
 * @param {{ spec: Spec | null, plan: Plan | null, locked: (test: string) => boolean, verified: boolean | null, reviewed: boolean | null }} state
 * @returns {Next}
 */
export const nextStep = ({ spec, plan, locked, verified, reviewed }) => {
  const list = (/** @type {readonly Fault[]} */ faults) => faults.map((f) => `\n  line ${f.line}: ${f.why}`).join("");
  if (spec === null) return { step: "spec", say: "Write the specification: af spec new <feature>" };
  if (spec.faults.length > 0) return { step: "spec", say: `Correct the specification:${list(spec.faults)}` };
  if (spec.questions.length > 0) return { step: "question", say: `Ask the person, then write the answer into the specification:${spec.questions.map((q) => `\n  ${q}`).join("")}` };
  if (plan === null) return { step: "plan", say: "Write the plan: af plan new <feature>" };
  if (plan.faults.length > 0) return { step: "plan", say: `Correct the plan:${list(plan.faults)}` };
  const ready = readyTasks(plan.tasks);
  const task = ready[0];
  if (task !== undefined) {
    const others = ready.length > 1 ? `\nAlso ready: ${ready.slice(1).map((t) => t.id).join(", ")}` : "";
    return task.test !== null && !locked(task.test)
      ? { step: "test", say: `${task.id}, ${task.title}: write its test in ${task.test}, see it fail for the right reason, then: af lock <feature> ${task.id}${others}` }
      : { step: "code", say: `${task.id}, ${task.title}: write the code until the test passes, then: af done <feature> ${task.id}${others}` };
  }
  if (verified === null) return { step: "verify", say: "Run the project's checks on these files: af verify <feature>" };
  if (!verified) return { step: "fix", say: "The checks failed on these files. Correct the code, then: af verify <feature>" };
  if (reviewed === null) return { step: "review", say: "Have the change read by somebody who did not write it: af review <feature>" };
  if (!reviewed) return { step: "fix", say: "The review asks for changes. Make them, then: af verify <feature>" };
  return { step: "commit", say: "Checked and reviewed as it stands. Commit it." };
};

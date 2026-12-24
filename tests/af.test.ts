import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { isName, nextStep, readPlan, readSpec, readyTasks } from "../scripts/feature.mjs";

/** The command af: the two documents of a feature, the step that comes next, and results that belong to exact files. */
const PLUGIN = join(import.meta.dir, "..");
const made = mkdtempSync(join(tmpdir(), "factory-af-"));
afterAll(() => rmSync(made, { recursive: true, force: true }));

const start = async (command: readonly string[], cwd: string, input = "", env: Readonly<Record<string, string>> = {}) => {
  const child = Bun.spawn([...command], { cwd, stdin: new Blob([input]), stdout: "pipe", stderr: "pipe", env: { ...Bun.env, ...env } });
  const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  return { code: await child.exited, out, err };
};

const SPEC = `# Reserve stock

## Why

The shop sells what it does not have.

## Laws

- L1: what is on hand is what is free and what is reserved

## Scenarios

- S1: given 3 free, when 4 are reserved, then it is refused

\`\`\`
- S9: an example in a code block is no scenario, and neither is TODO
\`\`\`

## Open questions

- none
`;
const PLAN = `# Plan: reserve stock

## Approach

One function.

## Tasks

- [ ] T1: Refuse more than is free
  proves: S1
  test: tests/refuse.txt
- [ ] T2: Keep the sum
  proves: L1
  test: tests/sum.txt
  needs: T1
`;
const spec = readSpec(SPEC);
const whys = (faults: readonly { readonly why: string }[]): string => faults.map((f) => f.why).join("\n");

describe("the specification", () => {
  test("its laws and scenarios are read, and code blocks are not", () => {
    expect(spec.faults).toEqual([]);
    expect(spec.title).toBe("Reserve stock");
    expect(spec.promises.map((p) => p.id)).toEqual(["L1", "S1"]);
    expect(spec.questions).toEqual([]);
  });
  test("what is missing or wrong is named with its line", () => {
    expect(readSpec(SPEC.replace("3 free", "TODO")).faults).toEqual([{ line: 13, why: "it still says TODO" }]);
    expect(whys(readSpec(SPEC.replace("- S1: ", "- ")).faults)).toContain('a scenario is written "- S1');
    expect(whys(readSpec(SPEC.replace("- L1: ", "- S1: ")).faults)).toContain('a law is written "- L1');
    expect(whys(readSpec(`${SPEC}\n## Scenarios\n\n- S1: again`).faults)).toContain("S1 is there twice");
    expect(whys(readSpec(SPEC.replace(/- S1.*/, "")).faults)).toContain("no scenario");
  });
});

describe("the plan", () => {
  const faults = (from: string, to: string) => whys(readPlan(PLAN.replace(from, to), spec).faults);
  test("a sound plan has no fault, and only tasks whose needs are done are ready", () => {
    const { tasks, faults: none } = readPlan(PLAN, spec);
    expect(none).toEqual([]);
    expect(readyTasks(tasks).map((t) => t.id)).toEqual(["T1"]);
    expect(readyTasks(readPlan(PLAN.replace("[ ] T1", "[x] T1"), spec).tasks).map((t) => t.id)).toEqual(["T2"]);
  });
  test("each promise needs a task, and each task what it names", () => {
    expect(faults("proves: L1", "proves: S1")).toContain("no task proves L1");
    expect(faults("proves: L1", "proves: L1, L7")).toContain("T2 proves L7");
    expect(faults("needs: T1", "needs: T8")).toContain("T2 needs T8");
    expect(faults("  test: tests/sum.txt\n", "")).toContain("T2 proves something but names no test");
    expect(faults("tests/sum.txt", "../sum.txt")).toContain("outside the project");
    expect(faults("tests/sum.txt", "C:/sum.txt")).toContain("outside the project");
    expect(faults("needs: T1", "after: T1")).toContain('no field "after"');
    expect(faults("T2: Keep", "T1: Keep")).toContain("T1 is there twice");
    expect(faults("- [ ] T1", "* T1")).toContain("stand only tasks");
  });
  test("tasks that wait for each other are named, and the others are not", () => {
    const why = faults("  test: tests/refuse.txt\n", "  test: tests/refuse.txt\n  needs: T2\n- [ ] T3: Write it down\n");
    expect(why).toContain("T1 waits for itself");
    expect(why).toContain("T2 waits for itself");
    expect(why).not.toContain("T3");
  });
});

describe("the next step", () => {
  const plan = readPlan(PLAN, spec);
  const done = readPlan(PLAN.replaceAll("[ ]", "[x]"), spec);
  const step = (over: Partial<Parameters<typeof nextStep>[0]>) => nextStep({ spec, plan: done, locked: () => true, verified: true, reviewed: true, ...over }).step;
  test("it follows one order, and never passes over a failure", () => {
    expect(step({ spec: null })).toBe("spec");
    expect(step({ spec: readSpec(SPEC.replace("3 free", "TODO")) })).toBe("spec");
    expect(step({ spec: readSpec(SPEC.replace("- none", "- May it be sold twice?")) })).toBe("question");
    expect(step({ plan: null })).toBe("plan");
    expect(step({ plan: readPlan(PLAN.replace("proves: L1", "proves: S1"), spec) })).toBe("plan");
    expect(step({ plan, locked: () => false })).toBe("test");
    expect(step({ plan })).toBe("code");
    expect(step({ verified: null })).toBe("verify");
    expect(step({ verified: false })).toBe("fix");
    expect(step({ reviewed: null })).toBe("review");
    expect(step({ reviewed: false })).toBe("fix");
    expect(step({})).toBe("commit");
  });
  test("a feature's name is a plain file name", () => {
    expect(["reserve-stock", "a1"].every(isName)).toBe(true);
    expect(["../x", "A", "a b", "-a", "", "a/b"].some(isName)).toBe(false);
  });
});

/** A real repository with one check, which passes while the file "broken" is missing. */
const project = async (name: string, more: object = {}) => {
  const root = join(made, name);
  const data = join(made, `${name}-data`);
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  write("check.mjs", 'import { existsSync, writeFileSync } from "node:fs";\nif (existsSync("restless")) writeFileSync("restless", String(process.pid));\nprocess.exit(existsSync("broken") ? 1 : 0);\n');
  write("factory.json", JSON.stringify({ checks: ["node check.mjs"], ...more }));
  const git = (...args: readonly string[]) => start(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], root);
  await git("init", "-q");
  const af = (...args: readonly string[]) => start(["node", join(PLUGIN, "scripts/af.mjs"), "--data", data, ...args], root);
  return {
    root,
    write,
    git,
    af,
    step: async () => (await af("next", "reserve-stock")).out.split(":")[0],
    approve: async () => {
      const id = (await af("verify", "reserve-stock")).err.trim().split(" ").at(-1) ?? "";
      return start(["node", join(PLUGIN, "scripts/approve.mjs"), data, id], root);
    },
    commit: () => start(["node", join(PLUGIN, "scripts/hook.mjs")], root, JSON.stringify({ tool_name: "Bash", tool_input: { command: "git commit -m x" } }), { CLAUDE_PROJECT_DIR: root, CLAUDE_PLUGIN_DATA: data }),
  };
};
type Project = Awaited<ReturnType<typeof project>>;
/** Everything built and marked as done, the checks approved. */
const built = async (p: Project) => {
  p.write("tasks/features/reserve-stock.md", SPEC);
  p.write("tasks/plan/reserve-stock.md", PLAN);
  for (const [task, path] of [["T1", "tests/refuse.txt"], ["T2", "tests/sum.txt"]] as const) {
    p.write(path, "expects");
    expect((await p.af("lock", "reserve-stock", task)).code).toBe(0);
    expect((await p.af("done", "reserve-stock", task)).code).toBe(0);
  }
  expect((await p.approve()).code).toBe(0);
};

describe.concurrent("af", () => {
  test("the documents it starts are not finished, and a plan waits for the specification", async () => {
    const p = await project("documents");
    expect(await p.step()).toBe("spec");
    expect((await p.af("spec", "new", "reserve-stock")).code).toBe(0);
    expect(readFileSync(join(p.root, "tasks/features/reserve-stock.md"), "utf8")).toContain("# reserve stock");
    expect((await p.af("next", "reserve-stock")).out).toContain("it still says TODO");
    expect((await p.af("plan", "new", "reserve-stock")).code).toBe(1);
    expect((await p.af("spec", "new", "reserve-stock")).err).toContain("is there already");
    p.write("tasks/features/reserve-stock.md", SPEC);
    expect((await p.af("plan", "new", "reserve-stock")).code).toBe(0);
    expect(readFileSync(join(p.root, "tasks/plan/reserve-stock.md"), "utf8")).toContain("proves: L1, S1");
    expect((await p.af("status")).out.trim()).toBe("reserve-stock: plan");
  }, 20_000); // about ten starts of node

  test("a wrong command ends with 2 and changes nothing", async () => {
    const p = await project("wrong");
    expect((await p.af("next", "../x")).code).toBe(2);
    expect((await p.af("fly")).code).toBe(2);
    expect((await p.af("status", "--fast")).code).toBe(2);
    expect((await p.af("review", "x", "--by")).code).toBe(2);
    expect(existsSync(join(p.root, ".factory"))).toBe(false);
  });

  test("a locked test stays as it is until somebody gives a reason", async () => {
    const p = await project("locked");
    p.write("tasks/features/reserve-stock.md", SPEC);
    p.write("tasks/plan/reserve-stock.md", PLAN);
    expect((await p.af("lock", "reserve-stock", "T1")).err).toContain("not there yet");
    expect((await p.af("lock", "reserve-stock", "T2")).err).toContain("T2 waits for T1");
    p.write("tests/refuse.txt", "expects a refusal");
    expect((await p.af("done", "reserve-stock", "T1")).err).toContain("never locked");
    expect(await p.step()).toBe("test");
    expect((await p.af("lock", "reserve-stock", "T1")).code).toBe(0);
    expect(await p.step()).toBe("code");

    p.write("tests/refuse.txt", "expects nothing");
    expect((await p.af("done", "reserve-stock", "T1")).err).toContain("has changed since it was locked");
    expect((await p.af("lock", "reserve-stock", "T1")).err).toContain("--why");
    expect((await p.af("lock", "reserve-stock", "T1", "--why", "the rule was read wrongly")).code).toBe(0);
    expect((await p.af("done", "reserve-stock", "T1")).code).toBe(0);
    expect((await p.af("tasks", "reserve-stock", "--ready", "--json")).out).toContain('"T2"');
    const trace = await p.af("trace", "reserve-stock");
    expect(trace.out).toContain("T1 done, tests/refuse.txt");
    expect(trace.code).toBe(1);
  }, 20_000); // about fifteen starts of node

  test("from the checks to the commit, each result only for the files it was found on", async () => {
    const p = await project("flow", { review: "required" });
    await built(p);
    expect(await p.step()).toBe("verify");
    expect((await p.af("review", "reserve-stock")).code).toBe(1);

    p.write("broken", "");
    expect((await p.af("verify", "reserve-stock")).code).toBe(1);
    expect(await p.step()).toBe("fix");
    rmSync(join(p.root, "broken"));
    expect((await p.af("verify", "reserve-stock")).out).toContain("pass  node check.mjs");
    expect(await p.step()).toBe("review");
    expect((await p.commit()).err).toContain("asks for a review");
    expect((await p.af("review", "reserve-stock", "--verdict", "pass", "--by", "me")).err).toContain("nobody was given");

    const given = JSON.parse((await p.af("review", "reserve-stock", "--json")).out);
    expect(readFileSync(given.change, "utf8")).toContain("+expects");
    expect((await p.af("review", "reserve-stock", "--verdict", "changes", "--by", "reviewer", "--note", "say why")).code).toBe(0);
    expect(await p.step()).toBe("fix");
    expect((await p.commit()).code).toBe(2);
    expect((await p.af("review", "reserve-stock", "--verdict", "pass", "--by", "reviewer")).code).toBe(0);
    expect(await p.step()).toBe("commit");
    expect((await p.commit()).code).toBe(0);
    // Nothing was put into the person's own index on the way.
    expect((await p.git("diff", "--cached", "--name-only")).out).toBe("");
    expect((await p.git("status", "--short")).out).not.toContain(".factory");

    p.write("late.txt", "one more line");
    expect(await p.step()).toBe("verify");
    expect((await p.commit()).code).toBe(2);
    expect((await p.af("journal", "reserve-stock")).out).toContain("review pass by reviewer");
  }, 20_000); // about thirty starts of node and git

  test("checks that nobody approved do not run, and a changed test or a restless folder gives no result", async () => {
    const p = await project("honest");
    p.write("tasks/features/reserve-stock.md", SPEC);
    expect((await p.af("verify", "reserve-stock")).err).toContain("nobody has approved");
    await built(p);
    p.write("tests/sum.txt", "expects less");
    expect((await p.af("verify", "reserve-stock")).err).toContain("tests/sum.txt");
    p.write("tests/sum.txt", "expects");
    p.write("restless", "");
    expect((await p.af("verify", "reserve-stock")).err).toContain("files changed while the checks ran");
    expect(await p.step()).toBe("verify");
  }, 20_000); // about twenty starts of node and git

  test("the audit names what is there and what is missing, and writes nothing", async () => {
    const p = await project("audit", { guard: "shared" });
    p.write("AGENTS.md", "x");
    const rows: readonly { readonly need: string; readonly found: string | null }[] = JSON.parse((await p.af("audit", "--json")).out);
    expect(rows).toHaveLength(9);
    expect(rows.filter((r) => r.found !== null).map((r) => r.need)).toEqual(["Instructions for agents", "Limits on what an agent may do", "The project proves its own work"]);
    expect(existsSync(join(p.root, ".factory"))).toBe(false);
  });
});

test("af starts by its short name from any folder", async () => {
  const run = process.platform === "win32" ? ["cmd", "/c", join(PLUGIN, "bin", "af.cmd"), "help"] : [join(PLUGIN, "bin", "af"), "help"];
  expect((await start(run, made)).out).toContain("af next <feature>");
});

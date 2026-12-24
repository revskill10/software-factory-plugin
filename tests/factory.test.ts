import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The factory plugin: its five laws, on the scripts as Claude Code starts them. */
const PLUGIN = join(import.meta.dir, "..");
const made = mkdtempSync(join(tmpdir(), "factory-plugin-"));
afterAll(() => rmSync(made, { recursive: true, force: true }));

interface Said {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}
const node = async (args: readonly string[], cwd: string, input: string, env: Readonly<Record<string, string>>): Promise<Said> => {
  const child = Bun.spawn(["node", ...args], { cwd, stdin: new Blob([input]), stdout: "pipe", stderr: "pipe", env: { ...Bun.env, ...env } });
  const out = await new Response(child.stdout).text();
  const err = await new Response(child.stderr).text();
  return { code: await child.exited, out, err };
};

/** A folder with a repository's mark, three checks to choose from, and the given text as its factory.json. */
const project = (name: string, file: string) => {
  const root = join(made, name);
  const data = join(made, `${name}-data`);
  mkdirSync(join(root, ".git"), { recursive: true });
  writeFileSync(join(root, "passes.mjs"), `import { appendFileSync } from "node:fs";\nappendFileSync("ran.txt", "x");\n`);
  writeFileSync(join(root, "fails.mjs"), `console.log("first line");\nconsole.error("the total is 3, not 4");\nprocess.exit(7);\n`);
  writeFileSync(join(root, "hangs.mjs"), "Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);\n");
  const write = (content: string) => writeFileSync(join(root, "factory.json"), content);
  if (file !== "") write(file);
  return {
    write,
    ran: () => existsSync(join(root, "ran.txt")),
    claude: (command: string) => node([join(PLUGIN, "scripts/hook.mjs")], root, JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd: root }), { CLAUDE_PROJECT_DIR: root, CLAUDE_PLUGIN_DATA: data }),
    person: (id: string) => node([join(PLUGIN, "scripts/approve.mjs"), data, id], root, "", {}),
  };
};
const checks = (...list: readonly string[]) => JSON.stringify({ checks: list });
/** The id in the line a refusal asks the person to type: its last word. */
const idIn = (said: Said): string => said.err.trim().split(" ").at(-1) ?? "";

const PASSES = { code: 0, out: "", err: "" };
const COMMIT = "git add a.txt && git commit -m x";

describe("factory.silent-without-config", () => {
  test("in a project without the file nothing is refused or printed", async () => {
    const p = project("silent", "");
    expect(await p.claude(COMMIT)).toEqual(PASSES);
    expect(await p.claude("git push --force; git stash")).toEqual(PASSES);
  });
});

describe.concurrent("factory.approved-commands-only", () => {
  test("a check runs only after a person approved exactly its text", async () => {
    const p = project("approval", checks("node passes.mjs"));
    const first = await p.claude(COMMIT);
    expect(first.code).toBe(2);
    expect(first.err).toContain("node passes.mjs");
    expect(p.ran()).toBe(false);

    expect((await p.person(idIn(first))).code).toBe(0);
    expect(await p.claude(COMMIT)).toEqual(PASSES);
    expect(p.ran()).toBe(true);

    p.write(checks("node passes.mjs again"));
    expect((await p.claude(COMMIT)).err).toContain("nobody has approved");
  });

  test("an approval of commands that changed since they were shown approves nothing", async () => {
    const p = project("stale", checks("node passes.mjs"));
    const shown = await p.claude(COMMIT);
    p.write(checks("node passes.mjs", "node fails.mjs"));
    const said = await p.person(idIn(shown));
    expect(said.code).toBe(1);
    expect(said.err).toContain("node fails.mjs");
    expect((await p.claude(COMMIT)).err).toContain("nobody has approved");
  });

  test("Claude cannot type the line for the person", async () => {
    const said = await project("self", checks("node passes.mjs")).claude('node "x/scripts/approve.mjs" "y" z');
    expect(said.code).toBe(2);
    expect(said.err).toContain("only a person");
  });
});

describe.concurrent("factory.says-what-failed", () => {
  test("a refusal names the check, how it ended and the end of its output; the checks after it do not run", async () => {
    const p = project("failing", checks("node fails.mjs", "node passes.mjs"));
    await p.person(idIn(await p.claude(COMMIT)));
    const said = await p.claude(COMMIT);
    expect(said.code).toBe(2);
    expect(said.err).toContain("`node fails.mjs` ended with 7");
    expect(said.err).toContain("the total is 3, not 4");
    expect(p.ran()).toBe(false);
  });

  test("a check that hangs is stopped in time and refuses the commit", async () => {
    const p = project("hanging", JSON.stringify({ checks: ["node hangs.mjs"], seconds: 0.5 }));
    await p.person(idIn(await p.claude(COMMIT)));
    expect((await p.claude(COMMIT)).err).toContain("`node hangs.mjs` did not finish in time");
  });

  test("a file that cannot be read, or has an unknown key, refuses commits and nothing else", async () => {
    const p = project("broken", "{ checks: ");
    expect((await p.claude(COMMIT)).err).toContain("cannot be read");
    expect(await p.claude("git status")).toEqual(PASSES);
    p.write(JSON.stringify({ check: ["node passes.mjs"] }));
    expect((await p.claude(COMMIT)).err).toContain("it does not know check");
  });
});

/** The lines that hold a git command the guard refuses, all read in one process. */
const refusedIn = async (lines: readonly string[], shell: string): Promise<readonly string[]> => {
  const from = (name: string) => JSON.stringify(Bun.pathToFileURL(join(PLUGIN, "scripts", name)).href);
  const program = `
    import { readFileSync } from "node:fs";
    import { gitCommands } from ${from("shell.mjs")};
    import { losesWork } from ${from("guard.mjs")};
    const lines = readFileSync(0, "utf8").split("\\0");
    process.stdout.write(lines.filter((l) => gitCommands(l, "${shell}").some((g) => losesWork(g) !== null)).join("\\0"));`;
  const said = await node(["--input-type=module", "-e", program], made, lines.join("\0"), {});
  expect(said.err).toBe("");
  return said.out.split("\0").filter((l) => l !== "");
};

describe("the guard", () => {
  test("a command that loses work is refused only where the folder is shared", async () => {
    const shared = project("shared", JSON.stringify({ guard: "shared" }));
    const said = await shared.claude("cd sub && git reset --hard HEAD~1");
    expect(said.code).toBe(2);
    expect(said.err).toContain("git reset --hard HEAD~1: it throws away uncommitted changes");
    expect(await shared.claude(COMMIT)).toEqual(PASSES);
    expect(await project("alone", JSON.stringify({ guard: "off" })).claude("git reset --hard")).toEqual(PASSES);
  });

  test("every form that loses work is found", async () => {
    const lines = [
      "git stash", "git stash pop", "git clean -xfd", "git reset --hard", "git checkout .", "git checkout main -- a.txt", "git switch -f main",
      "git restore a.txt", "git restore --staged --worktree a.txt", "git rm -rf src", "git rebase main", "git commit --amend --no-edit",
      "git push -f", "git push origin +main", "git push --force-with-lease=main", "git push origin :old", "git branch -D old", "git tag -d v1",
      "git worktree remove --force ../x", "git merge --abort", "git reflog expire --all", "git gc --prune=now", "git update-ref -d refs/heads/x",
      "ls && git -C ../x -c a=b stash", "FOO=1 sudo git stash", 'bash -lc "cd x; git stash"', "(git stash)", "echo $(git stash)", 'echo "$(git stash)"',
      "if true; then git stash; fi", "git push 2>&1 --force", "/usr/bin/git stash", "git log\ngit stash", "cat <<EOF\ntext\nEOF\ngit stash",
    ];
    expect(await refusedIn(lines, "Bash")).toEqual(lines);
    const windows = ["git stash", "& git.exe stash", "if ($x) {git stash}", 'pwsh -Command "git stash"', '& "C:\\Program Files\\Git\\bin\\git.exe" stash'];
    expect(await refusedIn(windows, "PowerShell")).toEqual(windows);
  });

  test("safe commands pass, and text is never taken for a command", async () => {
    const safe = [
      "git status", "git stash list", "git clean -n", "git reset HEAD a.txt", "git checkout -b new", "git switch main", "git restore --staged a.txt",
      "git rm --cached -f a.txt", "git push", "git push -u origin main", "git branch -d merged", "git tag -a v1 -mfixed", "git rm -- -f",
      'git commit -m "never git stash; git push --force"', "echo 'git stash'", "echo a # git stash", 'grep -r "git stash" .',
      "git commit -F - <<'EOF'\ngit stash\nIt's \"done\"\nEOF", "git commit -m \"$(cat <<'EOF'\ngit push --force\nsay \"hi\"; git stash\nEOF\n)\"",
    ];
    expect(await refusedIn(safe, "Bash")).toEqual([]);
    expect(await refusedIn(["git commit -m @'\ndon't\ngit stash\n'@", "git log `\n  --oneline"], "PowerShell")).toEqual([]);
  });
});

describe("the plugin's files", () => {
  const read = (path: string) => readFileSync(join(PLUGIN, path), "utf8");
  const scripts = ["hook", "guard", "shell", "project", "run", "approve", "status"].map((name) => `scripts/${name}.mjs`);

  test("factory.no-names: what it does and says names no project and no language's tool", () => {
    const names = ["npm", "bun ", "cargo", "pytest", "tsc", "gradle", "make test"];
    expect([...scripts, "hooks/hooks.json", "skills/setup/SKILL.md"].flatMap((path) => names.filter((name) => read(path).includes(name)).map((name) => `${path}: ${name}`))).toEqual([]);
  });

  test("factory.never-starts-agents: its one hook is a node script, before shell commands only", async () => {
    expect(await Bun.file(join(PLUGIN, "hooks/hooks.json")).json()).toMatchObject({
      hooks: { PreToolUse: [{ matcher: "Bash|PowerShell", hooks: [{ type: "command", command: "node", args: ["${CLAUDE_PLUGIN_ROOT}/scripts/hook.mjs"], timeout: 600 }] }] },
    });
    expect(scripts.filter((path) => read(path).includes("spawn"))).toEqual(["scripts/run.mjs"]);
  });

  test("the marketplace, the manifest and the skill agree on their names", async () => {
    expect(await Bun.file(join(PLUGIN, ".claude-plugin/marketplace.json")).json()).toMatchObject({ name: "software-factory-plugin", plugins: [{ name: "factory", source: "./" }] });
    expect(await Bun.file(join(PLUGIN, ".claude-plugin/plugin.json")).json()).toMatchObject({ name: "factory" });
    expect(read("skills/setup/SKILL.md").startsWith("---\nname: setup\ndescription: ")).toBe(true);
  });
});

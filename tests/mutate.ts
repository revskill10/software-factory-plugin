// Shows that the tests guard each rule: plants one fault at a time in a copy of the plugin, and expects the tests to fail.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { files } from "./mutations.json";

const copy = mkdtempSync(join(tmpdir(), "factory-mutate-"));
cpSync(join(import.meta.dir, ".."), copy, { recursive: true, filter: (path) => basename(path) !== ".git" });
const passes = (): boolean => Bun.spawnSync([process.execPath, "test", "tests/factory.test.ts"], { cwd: copy, stdout: "ignore", stderr: "ignore" }).exitCode === 0;

try {
  if (!passes()) throw new Error("the tests fail without a planted fault");
  for (const { path, mutations } of files) {
    const file = join(copy, path);
    const text = readFileSync(file, "utf8");
    for (const { name, from, to } of mutations) {
      if (text.split(from).length !== 2) throw new Error(`"${name}": its text is not exactly once in ${path}`);
      writeFileSync(file, text.replace(from, () => to));
      const survived = passes();
      console.log(`${survived ? "SURVIVED" : "killed  "} ${name}`);
      if (survived) process.exitCode = 1;
    }
    writeFileSync(file, text);
  }
} finally {
  rmSync(copy, { recursive: true, force: true });
}

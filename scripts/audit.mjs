// Which parts of a software factory a project has, read from the names of its files. It runs nothing, opens nothing and changes nothing.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** The stations are the nine requirements of the OpenFactory standard, in our words. */
const STATIONS = [
  { station: "Find", need: "Upkeep on a schedule", files: [".github/dependabot.yml", ".github/dependabot.yaml", "renovate.json", ".github/renovate.json", ".renovaterc"] },
  { station: "Find", need: "Tools for agents", files: [".mcp.json", ".claude/skills", ".agents/skills"] },
  { station: "Build", need: "Written principles", files: ["docs/adr", "docs/decisions", "ARCHITECTURE.md", "docs/architecture", "SECURITY.md", "CONTRIBUTING.md"] },
  { station: "Build", need: "Instructions for agents", files: ["AGENTS.md", "CLAUDE.md", ".claude/CLAUDE.md"] },
  { station: "Build", need: "A fresh checkout can be rebuilt", files: ["package-lock.json", "bun.lock", "pnpm-lock.yaml", "yarn.lock", "Cargo.lock", "go.sum", "uv.lock", "poetry.lock", "Gemfile.lock", "composer.lock", "gradle.lockfile", "packages.lock.json", "flake.lock", "mise.toml", ".devcontainer"] },
  { station: "Ship", need: "Checks on the server before a merge", files: [".github/workflows", ".gitlab-ci.yml", ".circleci", "Jenkinsfile", "azure-pipelines.yml", ".buildkite"] },
];

/** @typedef {{ station: string, need: string, found: string | null, hint: string }} Row */

/** @param {string} root @param {ReturnType<typeof import("./project.mjs").projectAt>} found @returns {Row[]} */
export const audit = (root, found) => {
  const project = found.kind === "ready" ? found.project : null;
  const there = (/** @type {string} */ path) => existsSync(join(root, path)) && !(path.endsWith("workflows") && readdirSync(join(root, path)).length === 0);
  const rows = STATIONS.map(({ station, need, files }) => ({ station, need, found: files.find(there) ?? null, hint: `for example ${files.slice(0, 2).join(" or ")}` }));
  const own = [
    { station: "Build", need: "Limits on what an agent may do", found: project?.guard === "shared" ? 'factory.json, "guard"' : null, hint: '"guard": "shared" in factory.json' },
    { station: "Check", need: "The project proves its own work", found: (project?.checks.length ?? 0) > 0 ? 'factory.json, "checks"' : null, hint: '"checks" in factory.json' },
    { station: "Check", need: "A second reader", found: project?.review === "required" ? 'factory.json, "review"' : ([".github/CODEOWNERS", "CODEOWNERS", "docs/CODEOWNERS"].find(there) ?? null), hint: '"review": "required" in factory.json' },
  ];
  const order = ["Find", "Build", "Check", "Ship"];
  return [...rows, ...own].sort((a, b) => order.indexOf(a.station) - order.indexOf(b.station));
};

# factory

A Claude Code plugin for any project, in any language.

- **A commit waits for the project's own checks.** When Claude is about to commit, the commands in `factory.json` run first. If one fails, the commit is refused, and Claude sees which command failed and the end of its output.
- **Git commands that lose work are refused**, if the project asks for it: a stash, a hard reset, a forced push, and others like them.

Without a `factory.json` the plugin does nothing.

## Install

It needs Node.js.

```
claude plugin marketplace add revskill10/software-factory-plugin
claude plugin install factory@software-factory-plugin
```

Then ask Claude: "set up factory in this project". It proposes the file, and gives you one line to type that approves the commands on your machine. Until you type it, none of them runs, and Claude cannot commit.

## The file

| Project | `factory.json` |
|---|---|
| Rust, one person | `{ "checks": ["cargo check", "cargo test"] }` |
| Python, several agents in one folder | `{ "checks": ["ruff check .", "pytest -q"], "guard": "shared" }` |
| Only the guard | `{ "guard": "shared" }` |

## What it promises

1. In a project without the file it refuses nothing and prints nothing.
2. A command of the file runs only after a person approved exactly that text, for that folder, on that machine.
3. A refusal names the command and shows the end of its output.
4. It prefers no language and no tool.
5. It never starts an agent.

## What it cannot do

- It sees only what Claude does. A commit you type yourself is not checked.
- It reads the shell line, not what the line leads to: a git alias, or a script that commits, passes. It protects against mistakes, not against somebody who wants to get past it.
- If Node.js is missing, nothing is checked, and Claude Code shows only an error line.
- The checks have 570 seconds together; then they are stopped and the commit is refused.

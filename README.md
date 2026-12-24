# factory

A Claude Code plugin that adds a software factory's quality gate to any project, in any language.

- **A commit waits for the project's own checks.** When Claude is about to commit, the commands in `factory.json` run first. If one fails, the commit is refused, and Claude sees which command failed and the end of its output.
- **Git commands that lose work are refused**, if the project asks for it: a stash, a hard reset, a forced push, and others like them.

Without a `factory.json` the plugin does nothing.

## What a software factory is

> A **software factory** is a repeatable way of making software: work passes through fixed steps, each step has a written standard, and nothing moves on until a check has accepted it.

What makes it a factory is not how much is automated. It is that the standard belongs to the process, not to the memory or goodwill of whoever does the work. That matters most when the worker is an AI agent: it works fast, may say "done" too early, and starts each session without remembering the last one.

| Part of a factory | Here | Who provides it |
|---|---|---|
| The order | What you ask for | You |
| The worker | Claude, writing the code | Claude Code |
| The written standard | `checks` in `factory.json`, kept in git with the code | Your project |
| The gate | The checks run, and a failure stops the commit | This plugin |
| Feedback to the worker | Claude gets the failed command and its output, and can correct the work | This plugin |
| Safety on the floor | The guard refuses commands that destroy unsaved or shared work | This plugin |
| Control by a person | No check runs on your machine until you have approved its exact text | You, through this plugin |

**This version is the gate, not the whole factory.** It does not plan work, write specifications, review code or start agents. The gate comes first because the other steps are only worth as much as the check at the end of them.

## How it works

```mermaid
flowchart TD
    A[Claude is about to run a shell command] --> B{factory.json in the project?}
    B -- no --> R[The command runs]
    B -- yes --> C{Guard on, and a git command that loses work?}
    C -- yes --> X[Refused, with the reason]
    C -- no --> D{Is it a commit, with checks set?}
    D -- no --> R
    D -- yes --> E{Has a person approved these checks here?}
    E -- no --> Y[Refused, with the line for the person to type]
    E -- yes --> F{Do all checks pass?}
    F -- no --> Z[Refused, with the output of the failed check]
    F -- yes --> R
    Z --> G[Claude corrects the code] --> A
```

1. **The hook.** Claude Code calls the plugin before every shell command that Claude runs. The plugin reads the line and finds the git commands in it. Words inside a message or a quoted text do not count as commands.
2. **The guard.** With `"guard": "shared"`, a git command that can lose work is refused with the reason. For example, `git stash` takes everybody's uncommitted work out of a folder that several agents share.
3. **The approval.** The checks are commands from a file in the project, and a downloaded project could put anything there. So they run only after a person has typed the approval line. Change a check in the file, and it needs a new approval.
4. **The checks.** They run in order, in the project's folder. The first failure stops the commit.
5. **The correction.** Claude reads the output, corrects the code and tries again, for example:

```
factory: no commit: `cargo test` ended with 101 (all checks together have 570 s).
The end of its output (all of it: /tmp/factory-x1y2z3/output.txt):
...
```

Approvals are kept in the plugin's data folder on your machine, never in the project. The plugin sends nothing over the network; your own checks may.

## Install

It needs Node.js.

```
claude plugin marketplace add revskill10/software-factory-plugin
claude plugin install factory@software-factory-plugin
```

Then ask Claude: "set up factory in this project". It proposes the file, and gives you one line to type that approves the commands on your machine. Until you type it, none of them runs, and Claude cannot commit.

To switch it off in a project, delete `factory.json`.

## The file

| Project | `factory.json` |
|---|---|
| Rust, one person | `{ "checks": ["cargo check", "cargo test"] }` |
| Python, several agents in one folder | `{ "checks": ["ruff check .", "pytest -q"], "guard": "shared" }` |
| Only the guard | `{ "guard": "shared" }` |

| Key | Meaning | When missing |
|---|---|---|
| `checks` | The commands that must pass before a commit, in order | No checks |
| `guard` | `"shared"` refuses git commands that lose work; `"off"` leaves git alone | `"off"` |
| `seconds` | How long all checks together may take, at most 570 | 570 |

## What it promises

1. In a project without the file it refuses nothing and prints nothing.
2. A command of the file runs only after a person approved exactly that text, for that folder, on that machine.
3. A refusal names the command and shows the end of its output.
4. It prefers no language and no tool.
5. It never starts an agent.

## What it cannot do

- It sees only what Claude does. A commit you type yourself is not checked, so a team still needs the same checks on its server.
- It reads the shell line, not what the line leads to: a git alias, or a script that commits, passes. It protects against mistakes, not against somebody who wants to get past it.
- An approval covers the text of a command, not what it does. If a script that it names changes later, no new approval is asked for.
- The checks read the whole folder, not only what is committed, so somebody's unfinished file can stop a commit.
- If Node.js is missing, nothing is checked, and Claude Code shows only an error line.
- When the time for the checks is over, they are stopped and the commit is refused.
- It has been tried on Windows only, not yet on macOS or Linux.

## Work on the plugin

The tests need [Bun](https://bun.sh); the plugin itself does not.

```
bun test
bun tests/mutate.ts
```

The second command plants one fault at a time in a copy of the plugin and expects the tests to fail each time.

## Licence

[MIT](LICENSE)

# factory

A Claude Code plugin that takes a feature from an idea to a checked and reviewed change, in any project and any language.

- **One command knows the next step.** `af next` reads the feature's specification, plan and results, and names what comes next.
- **A test is locked before the code is written**, so the code has to meet the test and not the other way round.
- **A result counts only for the exact files it was found on.** One changed letter, and the checks and the review are due again.
- **A commit waits for the project's own checks.** The commands in `factory.json` run first; a failure stops the commit.
- **Git commands that lose work are refused**, if the project asks for it.

Without a `factory.json` the plugin refuses nothing.

## What a software factory is

> A **software factory** is a repeatable way of making software: work passes through fixed steps, each step has a written standard, and nothing moves on until a check has accepted it.

What makes it a factory is not how much is automated. It is that the standard belongs to the process, not to the memory or goodwill of whoever does the work. That matters most when the worker is an AI agent: it works fast, may say "done" too early, and starts each session without remembering the last one.

| Part of a factory | Here | Who provides it |
|---|---|---|
| The order | `tasks/features/<feature>.md`: why, laws, scenarios, open questions | You and Claude |
| The route | `tasks/plan/<feature>.md`: small tasks, what each proves, and what it waits for | Claude |
| The worker | Claude, writing tests and code | Claude Code |
| The written standard | `checks` in `factory.json`, kept in git with the code | Your project |
| The gate | The checks run, and a failure stops the commit | This plugin |
| The second reader | An agent that can only read, and is told nothing by the writer | This plugin |
| The record | `.factory/journal.jsonl`: what was locked, checked and reviewed, on which files | This plugin |
| Control by a person | No check runs on your machine until you have approved its exact text | You, through this plugin |

## Build a feature

Ask Claude: "build reserve-stock with the factory". It follows this order, and `af next` decides when a step is done:

```mermaid
flowchart LR
    S[Specification] --> Q{Open questions?}
    Q -- yes --> P1[You answer] --> S
    Q -- no --> P[Plan] --> T[Failing test, locked] --> C[Code]
    C -- next task --> T
    C -- all done --> V{Checks}
    V -- fail --> F[Correct] --> V
    V -- pass --> R{Review}
    R -- changes --> F
    R -- pass --> D[Commit]
```

Claude's shell finds the command `af` by itself. Each answer can also be had as JSON with `--json`; it ends with 0 for yes, 1 for no, 2 for a wrong command.

| Command | What it does |
|---|---|
| `af audit` | Which of nine parts of a software factory the project has, by the names of its files |
| `af tools` | Which useful tools are on this machine: `rg`, `ast-grep`, `jq`, `gh` and others. It installs nothing |
| `af status`, `af next <feature>` | Every feature and its next step; one feature's next step and why |
| `af spec new`, `af plan new` | Start the two documents |
| `af tasks <feature> --ready` | The tasks that can start now |
| `af trace <feature>` | Each law and scenario, the task that proves it, and its test |
| `af lock`, `af done` | Keep a failing test as it is; mark a task as done, if its test was not changed |
| `af verify <feature>` | Run the approved checks and keep the result for exactly these files |
| `af review <feature>` | Write the change into one file for the reader, and keep the verdict |
| `af journal` | What was done, when, and on which files |

A task in the plan looks like this. A law that no task proves, or tasks that wait for each other, are faults in the plan:

```markdown
- [ ] T2: Refuse more than is free
  proves: L1, S1
  test: tests/reserve.test.ts
  needs: T1
```

## How the gate works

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
| `review` | `"required"` refuses a commit until exactly these files have passed a review | `"off"` |
| `guard` | `"shared"` refuses git commands that lose work; `"off"` leaves git alone | `"off"` |
| `seconds` | How long all checks together may take, at most 570 | 570 |

## What it promises

1. In a project without the file it refuses nothing and prints nothing.
2. A command of the file runs only after a person approved exactly that text, for that folder, on that machine.
3. A refusal names the command and shows the end of its output.
4. It prefers no language and no tool.
5. No hook starts an agent. Claude starts the reviewer only when you asked it to build a feature.
6. A result of the checks or a review counts only for the exact files it was found on.

## What it cannot do

- It sees only what Claude does. A commit you type yourself is not checked, so a team still needs the same checks on its server.
- It reads the shell line, not what the line leads to: a git alias, or a script that commits, passes. It protects against mistakes, not against somebody who wants to get past it.
- An approval covers the text of a command, not what it does. If a script that it names changes later, no new approval is asked for.
- The checks read the whole folder, not only what is committed, so somebody's unfinished file can stop a commit.
- If Node.js is missing, nothing is checked, and Claude Code shows only an error line.
- The journal lies in the project's folder on one machine. It shows an honest worker what is still to do; it is no proof against somebody who edits it.
- The plugin sees that a test was locked before a task was done, not that it failed first, or that it is a good test. That is the reviewer's work.
- The step names say what Claude should do. Only the commit is held back by force.
- When the time for the checks is over, they are stopped and the commit is refused.
- claude.ai and Cowork do not install a plugin with commands of its own, so it is for Claude Code.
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

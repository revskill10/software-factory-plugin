---
name: feature
description: >-
  Build one feature from an idea to a checked and reviewed change: specification, plan, failing tests, code, the project's
  checks, a review by a reader who did not write it. Use when the user asks to build a feature step by step with the factory, to go
  on with one, or names af. Skip for a small fix, a question, or work the user wants done directly.
argument-hint: <feature>
---

# Build a feature

One command always knows the next step. In the project, ask it:

```
node "${CLAUDE_PLUGIN_ROOT}/scripts/af.mjs" --data "${CLAUDE_PLUGIN_DATA}" next <feature>
```

Below, `af` stands for this command up to `next`. The feature's name is in small letters and dashes, for example `reserve-stock`.
Do the step it names, ask again, and go on until it says `commit`. Do not decide the order yourself, and do not skip a step.

| Step | What to do |
|---|---|
| `spec` | `af spec new <feature>`, then fill it in from what the person asked and what the project already has. Read the code first. Use the skill `design` for the laws. Write what you had to assume under "Open questions" |
| `question` | Ask the person all open questions at once, each with the answer you recommend. Write the answers into the specification |
| `plan` | `af plan new <feature>`. Small tasks, each with one test file, the laws and scenarios it proves, and the tasks it needs. Look for what the project can already do before you plan something new |
| `test` | Write the task's test only. Run it and see it fail because the behaviour is missing, not because of a typing mistake. Then `af lock` |
| `code` | Write the least code that makes the test pass. Leave the test as it is. Then `af done` |
| `verify` | `af verify <feature>`. Give the call ten minutes: it runs all checks of the project |
| `review` | `af review <feature>` prints three paths. Start the agent `factory:reviewer` with them and nothing about what you think of the change. Then keep its verdict with `af review <feature> --verdict pass` or `changes`, `--by reviewer` and `--note` |
| `fix` | Correct what failed or what the review asks for, then verify again: a result counts only for the files it was found on |
| `commit` | Show the person `af trace <feature>` and what the review said, and commit if they asked for commits |

## Rules

- **The specification leads.** If you learn while building that it is wrong, correct it first; `af next` then shows what follows from that.
- **A locked test changes only for a reason** that you can write after `--why`. "It did not pass" is no reason. Tell the person.
- **Keep the reviewer's verdict as it was given.** If you disagree, tell the person; never write a pass that nobody gave.
- **The line that approves the checks is for the person to type.** Never run it.
- When `af verify` says that the project names no checks, use the skill `setup`.
- Stop and tell the person when the same step has failed three times: say what you tried and what you think is wrong.

Everything `af` can do: `af help`. `af status` shows every feature and its next step.

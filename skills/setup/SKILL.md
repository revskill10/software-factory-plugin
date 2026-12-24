---
name: setup
description: >-
  Set up the factory plugin in a project: find the commands that prove its work, write them to factory.json, and hand the
  person the line that approves them. Use when the user asks to set up, change or switch off factory, its checks before a
  commit or its git guard, or when a commit was refused because factory.json is wrong. Skip for any other question about tests or git.
---

# Set up factory

`factory.json`, at the top of the project, switches the plugin on:

```json
{ "checks": ["<command>", "<command>"], "guard": "shared" }
```

| Key | Meaning |
|---|---|
| `checks` | Commands that run in this order before a commit of yours. The first that fails stops the commit |
| `guard` | `"shared"`: git commands that lose work are refused, for a folder where several people or agents work at once. `"off"` (also when the key is missing): git is left alone |
| `review` | `"required"`: a commit is refused until somebody has reviewed exactly these files with `af review` (skill `feature`). `"off"` when the key is missing |
| `seconds` | How long all checks together may take, at most 570. Leave it out unless a check can hang |

## Steps

1. **See what is there.** Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/status.mjs" "${CLAUDE_PLUGIN_DATA}"` in the project. If node is missing, say that the plugin cannot work without it, and stop.
2. **Find how the project proves its work.** Read what its own people run: the steps of its server checks, the scripts its build file names, its contributing guide. Take those commands as they are written. Do not add a tool that the project does not use.
3. **Try each command once** and note how long it takes. Leave out one that already fails, and say so: with it, no commit would pass. Together they should stay under a few minutes, because they run before every commit; prefer the type check and the fast tests to the whole suite.
4. **Choose the guard.** `"shared"` when several people or agents work in this same folder, otherwise `"off"`. If you cannot tell, ask.
5. **Leave `review` out** unless the person wants every commit reviewed. It stops small commits too.
6. **Show the file and write it** once the person agrees.
7. **Hand over the approval.** Run the status command again and give the person the line it prints. Only a person types it. Never run it, and never write an approval yourself: it is what stops a downloaded project from running its own commands here.

## Tell the person

- Only commits made by Claude are checked. One made by a person or another program passes, so a team still needs the same checks on its server.
- The checks read the whole folder, not only what is committed. Somebody's unfinished file can stop a commit.
- They run before the whole shell line. In a line that edits a file and then commits, they see the file before the edit.
- An approval covers the text of the commands in this folder on this machine. What a command does can still change, for example when a script it names is edited.
- To switch the plugin off, delete `factory.json`.

// Splits a shell line into its commands, each a list of words, well enough to see which programs it starts.
// Text that is only data (a heredoc, a here-string, a quoted message) never counts as a command.
// It is a reader, not a shell: aliases, variables and scripts on disk are not followed.

const ASSIGNMENT = /^[A-Za-z_]\w*=/;
/** Words that stand before the program they start. */
const PREFIXES = new Set(["sudo", "env", "time", "command", "nohup", "xargs", "exec", "builtin", "if", "then", "else", "elif", "while", "until", "do", "!", "{"]);
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "pwsh", "powershell", "cmd"]);

/** @param {string} source @param {"Bash" | "PowerShell"} shell @returns {string[][]} */
export const commandsOf = (source, shell) => {
  const text = source.replaceAll("\r\n", "\n");
  const escape = shell === "PowerShell" ? "`" : "\\";
  const separators = shell === "PowerShell" ? ";|&{}" : ";|&`";
  /** @type {string[][]} */
  const found = [];
  /** @type {{ end: string, tabs: boolean }[]} */
  const heredocs = [];
  let at = 0;

  const skipHeredocs = () => {
    for (const { end, tabs } of heredocs.splice(0)) {
      while (at < text.length) {
        const stop = text.indexOf("\n", at);
        const line = text.slice(at, stop < 0 ? text.length : stop);
        at = stop < 0 ? text.length : stop + 1;
        if ((tabs ? line.replace(/^\t+/, "") : line) === end) break;
      }
    }
  };

  /** The text of a double-quoted string that starts at `at`; a substitution in it is read as commands. */
  const doubleQuoted = () => {
    let out = "";
    while (at < text.length && text[at] !== '"') {
      if (text[at] === escape && at + 1 < text.length) {
        const next = text[at + 1];
        out += shell === "PowerShell" || '"\\$`\n'.includes(next) ? next : escape + next;
        at += 2;
      } else if (text.startsWith("$(", at)) {
        at += 2;
        scan(")");
      } else out += text[at++];
    }
    at += 1;
    return out;
  };

  const hereDocument = () => {
    at += 2;
    const tabs = text[at] === "-";
    if (tabs) at += 1;
    while (text[at] === " ") at += 1;
    let end = "";
    while (at < text.length && !" \t\n;|&()<>".includes(text[at])) end += text[at++];
    heredocs.push({ end: end.replace(/['"\\]/g, ""), tabs });
  };

  /** Reads commands up to `closer`, or to the end of the text. @param {string | null} closer */
  const scan = (closer) => {
    /** @type {string[]} */
    let words = [];
    /** @type {string | null} */
    let word = null;
    const endWord = () => {
      if (word !== null) words.push(word);
      word = null;
    };
    const endCommand = () => {
      endWord();
      if (words.length > 0) found.push(words);
      words = [];
    };
    while (at < text.length) {
      const c = text[at];
      const next = text[at + 1];
      if (c === escape && next !== undefined) {
        if (next !== "\n") word = (word ?? "") + next;
        at += 2;
      } else if ((c === "'" || c === '"') && word === "@" && next === "\n" && shell === "PowerShell") {
        const stop = text.indexOf(`\n${c}@`, at + 1);
        word = text.slice(at + 2, stop < 0 ? text.length : stop);
        at = stop < 0 ? text.length : stop + 3;
      } else if (c === "'") {
        const stop = text.indexOf("'", at + 1);
        word = (word ?? "") + text.slice(at + 1, stop < 0 ? text.length : stop);
        at = stop < 0 ? text.length : stop + 1;
      } else if (c === '"') {
        at += 1;
        word = (word ?? "") + doubleQuoted();
      } else if (c === "#" && word === null) {
        const stop = text.indexOf("\n", at);
        at = stop < 0 ? text.length : stop;
      } else if (text.startsWith("<<<", at)) {
        endWord();
        at += 3;
      } else if (text.startsWith("<<", at) && shell === "Bash") {
        endWord();
        hereDocument();
      } else if (c === " " || c === "\t") {
        endWord();
        at += 1;
      } else if (c === "\n") {
        endCommand();
        at += 1;
        skipHeredocs();
      } else if (c === "(") {
        endCommand();
        at += 1;
        scan(")");
      } else if (c === ")") {
        endCommand();
        at += 1;
        if (closer === ")") return;
      } else if (c === "&" && (text[at - 1] === ">" || next === ">")) {
        word = (word ?? "") + c;
        at += 1;
      } else if (separators.includes(c)) {
        endCommand();
        at += 1;
      } else {
        word = (word ?? "") + c;
        at += 1;
      }
    }
    endCommand();
  };

  scan(null);
  return found;
};

/** @param {string} word */
const programOf = (word) =>
  word
    .slice(Math.max(word.lastIndexOf("/"), word.lastIndexOf("\\")) + 1)
    .toLowerCase()
    .replace(/\.(exe|cmd)$/, "");

/** The command without the words before its program. @param {string[]} words @returns {string[]} */
const withoutPrefixes = (words) => {
  let i = 0;
  while (i < words.length && (PREFIXES.has(words[i]) || ASSIGNMENT.test(words[i]) || (i > 0 && words[i].startsWith("-")))) i += 1;
  return words.slice(i);
};

const GIT_OPTIONS_WITH_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace"]);

/**
 * Every git command a shell line runs, also inside `bash -c "…"` and `eval`.
 * @param {string} source @param {"Bash" | "PowerShell"} shell @returns {{ sub: string, args: string[] }[]}
 */
export const gitCommands = (source, shell) =>
  commandsOf(source, shell).flatMap((all) => {
    const words = withoutPrefixes(all);
    const program = programOf(words[0] ?? "");
    if (program === "eval") return gitCommands(words.slice(1).join(" "), shell);
    if (SHELLS.has(program)) {
      const flag = words.findIndex((w, i) => i > 0 && (/^-[a-z]*c$/i.test(w) || /^-command$/i.test(w) || /^\/c$/i.test(w)));
      if (flag < 0) return [];
      const rest = words.slice(flag + 1);
      if (program === "pwsh" || program === "powershell") return gitCommands(rest.join(" "), "PowerShell");
      return gitCommands(program === "cmd" ? rest.join(" ") : (rest[0] ?? ""), "Bash");
    }
    if (program !== "git") return [];
    let i = 1;
    while (i < words.length && words[i].startsWith("-")) i += GIT_OPTIONS_WITH_VALUE.has(words[i]) ? 2 : 1;
    return i < words.length ? [{ sub: words[i], args: words.slice(i + 1) }] : [];
  });

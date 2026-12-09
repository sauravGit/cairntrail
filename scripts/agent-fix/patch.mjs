// Strict reader for `git diff --binary`-style unified diffs. It exists so size caps and path
// policy are computed from the patch text itself, not from anything the Fixer says about it.
// Anything it does not understand becomes a problem, and a patch with problems is rejected.

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
const MODE = /^(?:old|new|deleted file|new file) mode (\d{6})$/;

function checkPath(path, problems) {
  if (path === "/dev/null") return;
  if (path.startsWith('"')) problems.push(`quoted path is not supported: ${path}`);
  else if (path.startsWith("/") || path.split("/").includes("..") || path.includes("\0"))
    problems.push(`unsafe path: ${path}`);
  else if (path.split("/").some((s) => s.toLowerCase() === ".git"))
    problems.push(`path inside .git: ${path}`);
}

/**
 * @param {string} text unified diff
 * @returns {{files: {oldPath: string, newPath: string, paths: string[], added: number, removed: number, modes: string[], binary: boolean}[], changedFiles: number, changedLines: number, problems: string[]}}
 */
export function analyzePatch(text) {
  const problems = [];
  const files = [];
  if (!text.trim()) return { files, changedFiles: 0, changedLines: 0, problems: ["empty patch"] };
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  let cur = null;
  let oldLeft = 0;
  let newLeft = 0;
  for (const line of lines) {
    if (oldLeft > 0 || newLeft > 0) {
      const c = line[0];
      if (c === "+") {
        cur.added++;
        newLeft--;
      } else if (c === "-") {
        cur.removed++;
        oldLeft--;
      } else if (c === " " || line === "") {
        oldLeft--;
        newLeft--;
      } else if (c === "\\") {
        // "\ No newline at end of file"
      } else {
        problems.push(`unexpected line inside hunk: ${line.slice(0, 60)}`);
        oldLeft = newLeft = 0;
      }
      continue;
    }
    if (line.startsWith("diff --git ")) {
      const m = /^diff --git a\/(.+) b\/(.+)$/.exec(line);
      cur = {
        oldPath: m?.[1] ?? "",
        newPath: m?.[2] ?? "",
        paths: [],
        added: 0,
        removed: 0,
        modes: [],
        binary: false,
      };
      if (!m) problems.push(`unparseable header: ${line.slice(0, 80)}`);
      else {
        checkPath(cur.oldPath, problems);
        checkPath(cur.newPath, problems);
        cur.paths = [...new Set([cur.oldPath, cur.newPath])];
      }
      files.push(cur);
      continue;
    }
    if (!cur) {
      problems.push(`text before the first file header: ${line.slice(0, 60)}`);
      continue;
    }
    const hunk = HUNK.exec(line);
    const mode = MODE.exec(line);
    if (hunk) {
      oldLeft = Number(hunk[2] ?? 1);
      newLeft = Number(hunk[4] ?? 1);
    } else if (mode) {
      cur.modes.push(mode[1]);
      if (mode[1] === "120000") problems.push(`symlink in ${cur.newPath}`);
      if (mode[1] === "160000") problems.push(`submodule in ${cur.newPath}`);
    } else if (/^(rename|copy) (from|to) (.+)$/.test(line)) {
      const p = line.replace(/^(rename|copy) (from|to) /, "");
      checkPath(p, problems);
      if (!cur.paths.includes(p)) cur.paths.push(p);
    } else if (line.startsWith("GIT binary patch") || line.startsWith("Binary files ")) {
      cur.binary = true;
      problems.push(`binary change in ${cur.newPath || cur.oldPath}`);
    } else if (
      /^(index |similarity index |dissimilarity index |--- |\+\+\+ )/.test(line) ||
      (cur.binary && /^[A-Za-z0-9+/=]*$/.test(line))
    ) {
      if (line.startsWith("--- ") || line.startsWith("+++ ")) {
        const p = line.slice(4).replace(/^[ab]\//, "");
        if (p !== "/dev/null") {
          checkPath(p, problems);
          if (!cur.paths.includes(p)) cur.paths.push(p);
        }
      }
    } else {
      problems.push(`unrecognized patch line: ${line.slice(0, 60)}`);
    }
  }
  if (oldLeft > 0 || newLeft > 0) problems.push("truncated hunk");
  return {
    files,
    changedFiles: files.length,
    changedLines: files.reduce((n, f) => n + f.added + f.removed, 0),
    problems,
  };
}

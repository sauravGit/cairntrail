import { readFileSync } from "node:fs";

export interface JsonlRead {
  records: unknown[];
  badLines: number;
  truncatedTail: boolean;
}

/**
 * Reads a JSONL file that another process may be appending to. A final line
 * without a newline that does not parse is treated as an in-progress write
 * (reported, not fatal). Other bad lines are counted and surfaced as warnings.
 */
export function readJsonl(path: string): JsonlRead {
  const text = readFileSync(path, "utf8");
  const endsWithNewline = text.endsWith("\n");
  const lines = text.split("\n");
  if (endsWithNewline) lines.pop();
  const records: unknown[] = [];
  let badLines = 0;
  let truncatedTail = false;
  lines.forEach((line, i) => {
    if (line.trim() === "") return;
    try {
      records.push(JSON.parse(line));
    } catch {
      if (i === lines.length - 1 && !endsWithNewline) truncatedTail = true;
      else badLines++;
    }
  });
  return { records, badLines, truncatedTail };
}

export function warningsFor(r: JsonlRead): string[] {
  const w: string[] = [];
  if (r.badLines > 0) w.push(`${r.badLines} unparseable line(s) skipped`);
  if (r.truncatedTail)
    w.push("final line incomplete (file is being written); it will be read next refresh");
  return w;
}

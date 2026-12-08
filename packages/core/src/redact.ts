/**
 * Defense-in-depth redaction for everything Cairntrail itself stores or shows
 * (ledger items published by agents, monitor, logs, handoffs, exports).
 * Transcript text is already redacted by the engine at index time; this layer
 * covers text that never passes through the engine. Pattern redaction is a
 * floor, not a guarantee; docs/security.md says so.
 */
interface Rule {
  kind: string;
  re: RegExp;
  /** Replace only this capture group (1-based), keeping the surrounding text. */
  group?: number;
}

const RULES: Rule[] = [
  {
    kind: "private-key",
    re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  },
  { kind: "aws-access-key", re: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  {
    kind: "github-token",
    re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{22,255})\b/g,
  },
  { kind: "anthropic-key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { kind: "openai-key", re: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}\b/g },
  { kind: "slack-token", re: /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/g },
  { kind: "google-api-key", re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { kind: "stripe-key", re: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g },
  { kind: "npm-token", re: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { kind: "jwt", re: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  { kind: "bearer", re: /\b(Bearer\s+)([A-Za-z0-9._~+/-]{16,}=*)/gi, group: 2 },
  { kind: "credential-url", re: /\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)([^\s@/]+)(@)/gi, group: 2 },
  {
    kind: "secret-assignment",
    re: /\b((?:api[_-]?key|secret|token|passw(?:or)?d|pwd|access[_-]?key|client[_-]?secret)["']?\s*[:=]\s*["']?)([^\s"',;]{8,})/gi,
    group: 2,
  },
  { kind: "password-flag", re: /(\s--?(?:password|passwd|token|api-key)[= ])(\S{4,})/gi, group: 2 },
];

export interface RedactionResult {
  text: string;
  count: number;
  kinds: string[];
}

export function redact(input: string): RedactionResult {
  let text = input;
  let count = 0;
  const kinds = new Set<string>();
  for (const rule of RULES) {
    text = text.replace(rule.re, (...m: unknown[]) => {
      const groups = m.slice(0, -2) as (string | undefined)[];
      if (groups[0]?.startsWith("[redacted:")) return groups[0];
      count++;
      kinds.add(rule.kind);
      const tag = `[redacted:${rule.kind}]`;
      if (rule.group === undefined) return tag;
      return groups
        .slice(1)
        .map((g, i) => (i + 1 === rule.group ? tag : (g ?? "")))
        .join("");
    });
  }
  return { text, count, kinds: [...kinds] };
}

export function redactText(input: string): string {
  return redact(input).text;
}

/** Recursively redacts every string inside a JSON-like value. */
export function redactDeep<T>(value: T): T {
  if (typeof value === "string") return redactText(value) as T;
  if (Array.isArray(value)) return value.map((v) => redactDeep(v)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactDeep(v);
    return out as T;
  }
  return value;
}

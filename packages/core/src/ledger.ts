import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, statSync, truncateSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import {
  type AgentId,
  type ConsumerState,
  PROFILE_VERSION,
  type ProjectRecord,
  Publication,
  type PublishInput,
  PublishInput as PublishInputSchema,
  type Receipt,
} from "./contracts.js";
import { appendLine, readJson, withLock, writeJsonAtomic } from "./fsutil.js";
import { canonicalPath, isWithin, type ProjectDirs } from "./paths.js";
import { redactText } from "./redact.js";

const GENESIS = "0".repeat(64);

export function sha256(s: string | Buffer): string {
  return createHash("sha256").update(s).digest("hex");
}

export function hashFile(path: string): string | null {
  try {
    return sha256(readFileSync(path));
  } catch {
    return null;
  }
}

/**
 * Makes the ledger safe to append to. A crash can leave a final line without its newline:
 * - complete JSON that only lacks the newline is a real publication and is kept;
 * - a fragment can never be read by any reader, so it is moved to `<ledger>.torn` as evidence
 *   and cut from the ledger, so the next record is not fused into it.
 * Any other unreadable line means the chain after it cannot be trusted, so publishing stops.
 */
function repairTail(ledger: string): void {
  if (!existsSync(ledger)) return;
  const raw = readFileSync(ledger);
  if (raw.length && raw[raw.length - 1] !== 0x0a) {
    const cut = raw.lastIndexOf(0x0a) + 1;
    const tail = raw.subarray(cut).toString("utf8");
    let complete = true;
    try {
      Publication.parse(JSON.parse(tail));
    } catch {
      complete = false;
    }
    if (!complete) {
      appendFileSync(`${ledger}.torn`, `${tail}\n`, { mode: 0o600 });
      truncateSync(ledger, cut);
    }
  }
  const bad = unreadableLedgerLine(ledger);
  if (bad !== null)
    throw new Error(`ledger ${ledger} has an unreadable line ${bad}; refusing to publish`);
}

/**
 * The 1-based physical line of the first newline-terminated row that is not a valid publication,
 * or null. An incomplete final line is not reported here: publish() repairs that on its own.
 * This is a parse fault, distinct from a hash-chain break (verifyLedger).
 */
export function unreadableLedgerLine(ledger: string): number | null {
  if (!existsSync(ledger)) return null;
  const text = readFileSync(ledger, "utf8");
  const lines = text.split("\n");
  // The segment after the last newline is an unterminated tail, not a finished row.
  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i] ?? "";
    if (!line.trim()) continue;
    try {
      Publication.parse(JSON.parse(line));
    } catch {
      return i + 1;
    }
  }
  return null;
}

/** Reads the ledger, ignoring an incomplete final line from a concurrent writer. */
export function readLedger(dirs: ProjectDirs): Publication[] {
  if (!existsSync(dirs.ledger)) return [];
  const lines = readFileSync(dirs.ledger, "utf8").split("\n");
  const out: Publication[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      out.push(Publication.parse(JSON.parse(line)));
    } catch {
      // Torn or foreign line: skipped here. publish() repairs a torn tail and refuses to extend
      // a ledger with any other unreadable line.
    }
  }
  return out;
}

function itemHash(p: Omit<Publication, "hash">): string {
  return sha256(JSON.stringify(p));
}

/** Verifies the hash chain; returns the first broken revision or null. */
export function verifyLedger(pubs: Publication[]): number | null {
  let prev = GENESIS;
  for (const p of pubs) {
    const { hash, ...rest } = p;
    if (p.prevHash !== prev || itemHash(rest) !== hash) return p.rev;
    prev = hash;
  }
  return null;
}

function toProjectRelative(project: ProjectRecord, file: string): string {
  const abs = canonicalPath(isAbsolute(file) ? file : join(project.root, file));
  if (!isWithin(project.root, abs)) {
    throw new Error(`file ${file} is outside project ${project.root}`);
  }
  return relative(project.root, abs).split(sep).join("/");
}

export interface PublishResult {
  publication: Publication;
  receipt: Receipt;
}

export function publish(
  project: ProjectRecord,
  dirs: ProjectDirs,
  agent: AgentId,
  raw: PublishInput,
  now: () => Date = () => new Date(),
): PublishResult {
  const input = PublishInputSchema.parse(raw);
  return withLock(dirs.lock, () => {
    repairTail(dirs.ledger);
    const pubs = readLedger(dirs);
    const last = pubs.at(-1);
    const rev = (last?.rev ?? 0) + 1;
    if (input.supersedes !== undefined && !pubs.some((p) => p.rev === input.supersedes)) {
      throw new Error(`supersedes: no revision ${input.supersedes}`);
    }
    const files = input.files?.map((f) => {
      const rel = toProjectRelative(project, f);
      return { path: rel, sha256: hashFile(join(project.root, rel)) };
    });
    const body: Omit<Publication, "hash"> = {
      profile: PROFILE_VERSION,
      rev,
      at: now().toISOString(),
      agent,
      kind: input.kind,
      text: redactText(input.text),
      ...(input.rationale ? { rationale: redactText(input.rationale) } : {}),
      ...(input.command ? { command: redactText(input.command) } : {}),
      ...(input.exitCode !== undefined ? { exitCode: input.exitCode } : {}),
      ...(files ? { files } : {}),
      ...(input.evidence ? { evidence: input.evidence.map(redactText) } : {}),
      ...(input.supersedes !== undefined ? { supersedes: input.supersedes } : {}),
      prevHash: last?.hash ?? GENESIS,
    };
    const publication = Publication.parse({ ...body, hash: itemHash(body) });
    appendLine(dirs.ledger, JSON.stringify(publication));
    // Acknowledge only what a reader can get back.
    const written = readLedger(dirs).at(-1);
    if (written?.rev !== rev || written.hash !== publication.hash)
      throw new Error(`revision ${rev} was written but cannot be read back from ${dirs.ledger}`);
    const receipt = makeReceipt("publish", agent, project.id, rev - 1, rev, [publication], now);
    appendLine(dirs.receipts, JSON.stringify(receipt));
    return { publication, receipt };
  });
}

function makeReceipt(
  kind: Receipt["kind"],
  consumer: string,
  projectId: string,
  fromRev: number,
  toRev: number,
  items: Publication[],
  now: () => Date,
): Receipt {
  return {
    profile: PROFILE_VERSION,
    kind,
    consumer,
    projectId,
    fromRev,
    toRev,
    itemsHash: sha256(items.map((i) => i.hash).join("")),
    at: now().toISOString(),
    id: randomUUID(),
  };
}

export type ItemState = "active" | "superseded" | "stale";

export interface ResolvedItem {
  item: Publication;
  state: ItemState;
  reasons: string[];
}

/** Marks superseded items and items whose cited files changed since publication. */
export function resolveItems(project: ProjectRecord, pubs: Publication[]): ResolvedItem[] {
  const supersededBy = new Map<number, number>();
  for (const p of pubs) if (p.supersedes !== undefined) supersededBy.set(p.supersedes, p.rev);
  return pubs.map((item) => {
    const reasons: string[] = [];
    const by = supersededBy.get(item.rev);
    if (by !== undefined) reasons.push(`superseded by rev ${by}`);
    for (const f of item.files ?? []) {
      const now = hashFile(join(project.root, f.path));
      if (now !== f.sha256) {
        reasons.push(
          now === null
            ? `${f.path} was deleted since rev ${item.rev}`
            : `${f.path} changed since rev ${item.rev}`,
        );
      }
    }
    const state: ItemState =
      by !== undefined ? "superseded" : reasons.length > 0 ? "stale" : "active";
    return { item, state, reasons };
  });
}

export function readConsumers(dirs: ProjectDirs): Record<string, ConsumerState> {
  return readJson<Record<string, ConsumerState>>(dirs.consumers, {});
}

export interface AcquireResult {
  consumer: string;
  fromRev: number;
  toRev: number;
  newItems: ResolvedItem[];
  allItems: ResolvedItem[];
  receipt: Receipt;
}

/**
 * Acquire: everything published since this consumer's last acquired revision,
 * plus the full resolved state. Recording the new revision and the receipt is
 * atomic under the project lock, so two agents acquiring and publishing at the
 * same time each see a consistent prefix of the ledger (happens-before: a
 * publish whose receipt exists before an acquire starts is always visible to it).
 */
export function acquire(
  project: ProjectRecord,
  dirs: ProjectDirs,
  consumer: string,
  now: () => Date = () => new Date(),
  since?: number,
): AcquireResult {
  return withLock(dirs.lock, () => {
    const pubs = readLedger(dirs);
    const consumers = readConsumers(dirs);
    const toRev = pubs.at(-1)?.rev ?? 0;
    // A caller that knows its own conversation passes `since`; otherwise the consumer's
    // last acquired revision is used. Never beyond the ledger head.
    const fromRev = Math.min(since ?? consumers[consumer]?.acquiredRev ?? 0, toRev);
    const allItems = resolveItems(project, pubs);
    const newItems = allItems.filter((r) => r.item.rev > fromRev);
    const receipt = makeReceipt(
      "acquire",
      consumer,
      project.id,
      fromRev,
      toRev,
      newItems.map((n) => n.item),
      now,
    );
    appendLine(dirs.receipts, JSON.stringify(receipt));
    consumers[consumer] = {
      consumer,
      acquiredRev: toRev,
      acquiredAt: receipt.at,
      receiptId: receipt.id,
    };
    writeJsonAtomic(dirs.consumers, consumers);
    return { consumer, fromRev, toRev, newItems, allItems, receipt };
  });
}

/** Records which exact text was returned for an acquire receipt. Append-only, like the rest. */
export function recordDelivery(
  dirs: ProjectDirs,
  acq: AcquireResult,
  handoffSha256: string,
  now: () => Date = () => new Date(),
): Receipt {
  const receipt: Receipt = {
    ...makeReceipt("deliver", acq.consumer, acq.receipt.projectId, acq.fromRev, acq.toRev, [], now),
    itemsHash: acq.receipt.itemsHash,
    ofReceipt: acq.receipt.id,
    handoffSha256,
  };
  withLock(dirs.lock, () => appendLine(dirs.receipts, JSON.stringify(receipt)));
  return receipt;
}

export function readReceipts(dirs: ProjectDirs, limit = 200): Receipt[] {
  if (!existsSync(dirs.receipts)) return [];
  const lines = readFileSync(dirs.receipts, "utf8").trim().split("\n").filter(Boolean);
  return lines
    .slice(-limit)
    .map((l) => {
      try {
        return JSON.parse(l) as Receipt;
      } catch {
        return null;
      }
    })
    .filter((r): r is Receipt => r !== null);
}

export function ledgerMtime(dirs: ProjectDirs): number | null {
  try {
    return statSync(dirs.ledger).mtimeMs;
  } catch {
    return null;
  }
}

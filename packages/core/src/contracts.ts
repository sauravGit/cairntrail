/**
 * Versioned JSON contracts of the Cairntrail continuity profile.
 * The normative description lives in docs/spec/continuity-profile-v0.1.md.
 * Within a profile version, changes are additive only.
 */
import { z } from "zod";

export const PROFILE_VERSION = "cairntrail.continuity/v0.1" as const;

export const AgentId = z.enum(["claude-code", "copilot-chat"]);
export type AgentId = z.infer<typeof AgentId>;

/** A consumer is one agent surface that acquires context, e.g. "copilot-chat". */
export const ConsumerId = z
  .string()
  .regex(/^[a-z0-9][a-z0-9._-]{0,63}$/, "consumer id: lowercase, digits, . _ -, max 64");
export type ConsumerId = z.infer<typeof ConsumerId>;

export const ItemKind = z.enum([
  "objective",
  "decision",
  "rejected",
  "failed_command",
  "next_step",
  "evidence",
  "note",
]);
export type ItemKind = z.infer<typeof ItemKind>;

/** A file the item depends on, hashed at publish time for stale-claim detection. */
export const FileClaim = z.object({
  path: z.string().min(1).max(1024),
  sha256: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
});
export type FileClaim = z.infer<typeof FileClaim>;

export const PublishInput = z.object({
  kind: ItemKind,
  text: z.string().min(1).max(4000),
  rationale: z.string().max(4000).optional(),
  command: z.string().max(2000).optional(),
  exitCode: z.number().int().optional(),
  files: z.array(z.string().min(1).max(1024)).max(32).optional(),
  evidence: z.array(z.string().max(512)).max(16).optional(),
  supersedes: z.number().int().positive().optional(),
});
export type PublishInput = z.infer<typeof PublishInput>;

export const Publication = z.object({
  profile: z.literal(PROFILE_VERSION),
  rev: z.number().int().positive(),
  at: z.string(),
  agent: AgentId,
  kind: ItemKind,
  text: z.string(),
  rationale: z.string().optional(),
  command: z.string().optional(),
  exitCode: z.number().int().optional(),
  files: z.array(FileClaim).optional(),
  evidence: z.array(z.string()).optional(),
  supersedes: z.number().int().positive().optional(),
  prevHash: z.string(),
  hash: z.string(),
});
export type Publication = z.infer<typeof Publication>;

export const Receipt = z.object({
  profile: z.literal(PROFILE_VERSION),
  kind: z.enum(["publish", "acquire", "deliver"]),
  consumer: z.string(),
  projectId: z.string(),
  fromRev: z.number().int().nonnegative(),
  toRev: z.number().int().nonnegative(),
  itemsHash: z.string(),
  at: z.string(),
  id: z.string(),
  /** deliver only: the acquire receipt this delivery belongs to. */
  ofReceipt: z.string().optional(),
  /** deliver only: SHA-256 of the exact handoff text returned to the consumer. */
  handoffSha256: z.string().optional(),
});
export type Receipt = z.infer<typeof Receipt>;

export const AdmissionStatus = z.enum(["admitted", "rejected", "quarantined"]);
export type AdmissionStatus = z.infer<typeof AdmissionStatus>;

export const AdmissionReason = z.enum([
  "in-scope",
  "other-project",
  "unregistered",
  "no-scope-signal",
  "mixed-scope",
  "multi-root-workspace",
  "unparseable",
]);
export type AdmissionReason = z.infer<typeof AdmissionReason>;

export const ProjectRecord = z.object({
  id: z.string(),
  name: z.string(),
  root: z.string(),
  registeredAt: z.string(),
});
export type ProjectRecord = z.infer<typeof ProjectRecord>;

export const Registry = z.object({
  profile: z.literal(PROFILE_VERSION),
  projects: z.array(ProjectRecord),
  /** Directories that are never a project and never an implicit scope. */
  deniedRoots: z.array(z.string()),
});
export type Registry = z.infer<typeof Registry>;

export const ConsumerState = z.object({
  consumer: z.string(),
  acquiredRev: z.number().int().nonnegative(),
  acquiredAt: z.string(),
  receiptId: z.string(),
});
export type ConsumerState = z.infer<typeof ConsumerState>;

import { claudeCodeAdapter } from "./claude-code.js";
import { copilotChatAdapter } from "./copilot-chat.js";
import type { SourceAdapter } from "./types.js";

/** v0.1 adapters. Future agents (Codex, Cursor, Antigravity) are added here. */
export const ADAPTERS: readonly SourceAdapter[] = [claudeCodeAdapter, copilotChatAdapter];

export type { DiscoveryCache, SourceAdapter, SourceFile } from "./types.js";
export { claudeCodeAdapter, copilotChatAdapter };

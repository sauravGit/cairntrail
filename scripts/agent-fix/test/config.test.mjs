import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ConfigError,
  defaultConfigPath,
  familyOf,
  loadConfig,
  modelProblems,
  parseConfig,
  validateAgainst,
} from "../config.mjs";

const text = readFileSync(defaultConfigPath, "utf8");
const withEdit = (from, to) => {
  expect(text).toContain(from);
  return text.replace(from, to);
};

describe("agent-fix config", () => {
  it("the committed config is valid and uses two different families", () => {
    const c = loadConfig();
    expect(c.trigger_label).toBe("minor");
    expect(c.limits).toEqual({ max_rounds: 3, max_changed_files: 7, max_changed_lines: 300 });
    expect(c.blocking_severities).toEqual(["blocker", "major"]);
    expect(c.models.fixer.id).toBe("claude-opus-5-5");
    expect(c.models.reviewer.id).toBe("gemini-4-carbon");
    expect(c.models.fixer.family).not.toBe(c.models.reviewer.family);
  });

  it("rejects a Fixer and Reviewer from the same family", () => {
    const bad = withEdit("id: gemini-4-carbon", "id: claude-sonnet-5-5").replace(
      "family: google",
      "family: anthropic",
    );
    expect(() => parseConfig(bad)).toThrow(/different model families/);
  });

  it("rejects the same model for both roles", () => {
    expect(
      modelProblems({
        fixer: { family: "anthropic", id: "claude-opus-5-5" },
        reviewer: { family: "anthropic", id: "claude-opus-5-5" },
      }).join(" "),
    ).toMatch(/different models/);
  });

  it("rejects an id that does not match its declared family", () => {
    const bad = withEdit("family: google", "family: anthropic");
    expect(() => parseConfig(bad)).toThrow(/is family google, config says anthropic/);
  });

  it("rejects an unknown model prefix instead of guessing", () => {
    const bad = withEdit("id: gemini-4-carbon", "id: mystery-model-1");
    expect(() => parseConfig(bad)).toThrow(/no known family prefix/);
    expect(familyOf("mystery-model-1")).toBeNull();
  });

  it("rejects unknown keys, missing evidence and out-of-range limits", () => {
    expect(() => parseConfig(`${text}\nextra: true\n`)).toThrow(ConfigError);
    expect(() => parseConfig(withEdit("max_rounds: 3", "max_rounds: 9"))).toThrow(ConfigError);
    expect(() => parseConfig(withEdit("max_changed_files: 7", "max_changed_files: 0"))).toThrow(
      ConfigError,
    );
    expect(() =>
      parseConfig(withEdit("blocking_severities: [blocker, major]", "blocking_severities: []")),
    ).toThrow(ConfigError);
  });

  it("refuses a trigger label that is also rejected", () => {
    expect(() =>
      parseConfig(withEdit("rejected_labels: [security]", "rejected_labels: [minor]")),
    ).toThrow(/rejected label/);
  });

  it("publishes review and ledger schemas that compile", () => {
    expect(
      validateAgainst("review.v1", {
        head_sha: "a".repeat(40),
        round: 1,
        verdict: "approve",
        findings: [],
      }),
    ).toEqual([]);
    expect(validateAgainst("review.v1", { verdict: "approve" })).not.toEqual([]);
    expect(
      validateAgainst("ledger.v1", {
        version: 1,
        issue: 1,
        run: { id: "1", attempt: 1 },
        models: { fixer: { family: "a", id: "b" }, reviewer: { family: "c", id: "d" } },
        actions: {},
        base_sha: "b".repeat(40),
        rounds: [],
        decision: { outcome: "rejected", reason: "x" },
      }),
    ).toEqual([]);
  });
});

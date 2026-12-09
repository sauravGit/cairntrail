// Loads and validates .github/agent-fix.yml. Used by the trusted jobs of the agent-fix
// workflows and by tests. Never imported by the Fixer or Reviewer jobs.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv2020 from "ajv/dist/2020.js";
import { parse } from "yaml";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const schemaDir = join(root, "schemas", "agent-fix");
export const defaultConfigPath = join(root, ".github", "agent-fix.yml");

const ajv = new Ajv2020({ allErrors: true, strict: true });
const schemas = new Map();

export function schema(name) {
  if (!schemas.has(name)) {
    const s = JSON.parse(readFileSync(join(schemaDir, `${name}.schema.json`), "utf8"));
    schemas.set(name, ajv.compile(s));
  }
  return schemas.get(name);
}

/** Validates `value` against a published schema; returns a list of readable errors. */
export function validateAgainst(name, value) {
  const check = schema(name);
  return check(value)
    ? []
    : check.errors.map((e) => `${e.instancePath || "/"} ${e.message}`.trim());
}

/**
 * The model family is derived from the id prefix so a config cannot call a Gemini model
 * "anthropic". Unknown prefixes are rejected rather than guessed.
 */
const PREFIX_FAMILY = [
  [/^claude-/, "anthropic"],
  [/^gemini-/, "google"],
  [/^(gpt-|o[0-9])/, "openai"],
];

export function familyOf(modelId) {
  for (const [re, family] of PREFIX_FAMILY) if (re.test(modelId)) return family;
  return null;
}

/** Returns the reasons a Fixer/Reviewer pairing is not allowed. Empty means acceptable. */
export function modelProblems(models) {
  const problems = [];
  for (const role of ["fixer", "reviewer"]) {
    const m = models[role];
    const actual = familyOf(m.id);
    if (!actual) problems.push(`${role} model "${m.id}" has no known family prefix`);
    else if (actual !== m.family)
      problems.push(`${role} model "${m.id}" is family ${actual}, config says ${m.family}`);
  }
  const fixer = familyOf(models.fixer.id) ?? models.fixer.family;
  const reviewer = familyOf(models.reviewer.id) ?? models.reviewer.family;
  if (fixer === reviewer)
    problems.push(`fixer and reviewer must be different model families, both are ${fixer}`);
  if (models.fixer.id === models.reviewer.id)
    problems.push("fixer and reviewer must be different models");
  return problems;
}

export function parseConfig(text) {
  const config = parse(text);
  const errors = validateAgainst("config", config);
  if (errors.length) throw new ConfigError(errors);
  const problems = modelProblems(config.models);
  if (problems.length) throw new ConfigError(problems);
  if (config.rejected_labels.includes(config.trigger_label))
    throw new ConfigError(["trigger_label cannot also be a rejected label"]);
  return config;
}

export function loadConfig(path = defaultConfigPath) {
  return parseConfig(readFileSync(path, "utf8"));
}

export class ConfigError extends Error {
  constructor(errors) {
    super(`invalid agent-fix config:\n- ${errors.join("\n- ")}`);
    this.errors = errors;
  }
}

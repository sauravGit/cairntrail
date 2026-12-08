#!/usr/bin/env node
// Downloads the pinned deja-vu engine for development and CI into .vendor/.
// Verifies the SHA-256 pinned below (taken from the upstream release's
// checksums.txt) and, when the GitHub CLI is available, the release's SLSA
// build provenance attestation. Usage: node scripts/fetch-deja.mjs [arm64|amd64]
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { arch } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const VERSION = "0.25.4";
const REPO = "vshulcz/deja-vu";
const SHA256 = {
  arm64: "67480272af3be328bbc45c8c84878a65ee617c23e95f16d20772676bfac83d2e",
  amd64: "79a229f2cea56b336d6f80e1cf893d8ff55e1e50862fd408314f7634869e0d6b",
};

const target = process.argv[2] ?? (arch() === "x64" ? "amd64" : arch());
if (!(target in SHA256)) {
  console.error(`unsupported architecture ${target}; v0.1 supports darwin arm64 and amd64`);
  process.exit(2);
}
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dest = join(root, ".vendor", `deja-${VERSION}-darwin-${target}`);
const bin = join(dest, "deja");
if (existsSync(bin)) {
  console.log(`present: ${bin}`);
  process.exit(0);
}
const asset = `deja-vu_${VERSION}_darwin_${target}.tar.gz`;
const url = `https://github.com/${REPO}/releases/download/v${VERSION}/${asset}`;
console.log(`downloading ${url}`);
const res = await fetch(url);
if (!res.ok) throw new Error(`download failed: ${res.status}`);
const buf = Buffer.from(await res.arrayBuffer());
const got = createHash("sha256").update(buf).digest("hex");
if (got !== SHA256[target]) {
  throw new Error(`checksum mismatch for ${asset}: got ${got}, want ${SHA256[target]}`);
}
console.log(`sha256 ok ${got}`);
mkdirSync(dest, { recursive: true });
const tarball = join(dest, asset);
writeFileSync(tarball, buf);
const gh = spawnSync("gh", ["attestation", "verify", tarball, "-R", REPO], { encoding: "utf8" });
if (gh.error) {
  console.warn("gh not available: provenance attestation not verified (checksum verified)");
} else if (gh.status !== 0) {
  rmSync(dest, { recursive: true, force: true });
  throw new Error(`provenance attestation verification failed:\n${gh.stderr}`);
} else {
  console.log("provenance attestation ok (SLSA v1, upstream release workflow)");
}
execFileSync("tar", ["-xzf", tarball, "-C", dest, "deja", "LICENSE"]);
rmSync(tarball);
writeFileSync(join(dest, "VERSION"), `${VERSION}\n${SHA256[target]}\n`);
console.log(`installed ${bin}`);
console.log(readFileSync(join(dest, "LICENSE"), "utf8").split("\n")[0]);

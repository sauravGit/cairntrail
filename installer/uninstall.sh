#!/bin/bash
# Cairntrail uninstaller for macOS. Reverses install.sh using its manifest:
#   - restores every modified file from its backup, after checking the file still
#     has the content install.sh left (otherwise it keeps your edits and says so);
#   - removes files install.sh created, the VS Code extension and the install directory;
#   - with --purge, also deletes all Cairntrail data (index, ledger, registry).
# Original agent transcripts are never touched.
#
#   bash uninstall.sh [--dry-run] [--purge] [--force]
set -euo pipefail
STATE_DIR="${CAIRNTRAIL_INSTALL_STATE:-$HOME/.local/share/cairntrail-install}"
MANIFEST="$STATE_DIR/manifest.json"
DRY_RUN=0 PURGE=0 FORCE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=1 ;;
    --purge) PURGE=1 ;;
    --force) FORCE=1 ;;
    -h|--help) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done
[ -f "$MANIFEST" ] || { echo "nothing to uninstall: $MANIFEST not found"; exit 0; }
command -v node >/dev/null 2>&1 || { echo "Node.js is required to read the install manifest" >&2; exit 1; }

node - "$MANIFEST" "$DRY_RUN" "$PURGE" "$FORCE" <<'NODE'
const fs = require("node:fs"), crypto = require("node:crypto"), cp = require("node:child_process"), path = require("node:path");
const [manifest, dry, purge, force] = process.argv.slice(2);
const doc = JSON.parse(fs.readFileSync(manifest, "utf8"));
const DRY = dry === "1";
const hash = (p) => {
  if (!fs.existsSync(p) && !isLink(p)) return null;
  if (isLink(p)) return `link:${fs.readlinkSync(p)}`;
  if (fs.statSync(p).isDirectory()) return "dir";
  return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
};
function isLink(p) { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } }
const act = (msg, fn) => { console.log(`${DRY ? "would " : ""}${msg}`); if (!DRY) fn(); };
let kept = 0;
const cli = doc.created.map((e) => e.path).find((p) => p.endsWith("/bin/cairntrail"));
if (purge === "1" && cli && fs.existsSync(cli)) act("purge all Cairntrail data (cairntrail purge --all --yes)", () => cp.execFileSync(cli, ["purge", "--all", "--yes"], { stdio: "inherit" }));
for (const id of doc.extensions) {
  const code = ["/usr/local/bin/code", "/opt/homebrew/bin/code", "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"].find((c) => fs.existsSync(c));
  if (code) act(`uninstall VS Code extension ${id}`, () => cp.execFileSync(code, ["--uninstall-extension", id], { stdio: "ignore" }));
  else console.log(`VS Code CLI not found: remove extension ${id} from VS Code yourself`);
}
for (const e of doc.modified) {
  const now = hash(e.path);
  if (now !== e.after && force !== "1") { console.log(`kept ${e.path}: changed since install (backup: ${e.backup}); use --force to restore anyway`); kept++; continue; }
  act(`restore ${e.path} from backup (sha256 ${e.before.slice(0, 12)})`, () => {
    fs.copyFileSync(e.backup, e.path);
    const restored = hash(e.path);
    if (restored !== e.before) throw new Error(`restore mismatch for ${e.path}`);
  });
}
for (const e of [...doc.created].reverse()) {
  const now = hash(e.path);
  if (now === null) continue;
  if (now !== e.after && e.after !== "dir" && force !== "1") { console.log(`kept ${e.path}: changed since install; use --force to remove`); kept++; continue; }
  act(`remove ${e.path}`, () => fs.rmSync(e.path, { recursive: true, force: true }));
  // Remove empty parent directories that install.sh created for skills.
  if (!DRY && e.path.includes(`${path.sep}.claude${path.sep}skills${path.sep}`)) {
    for (let d = path.dirname(e.path); d.endsWith("skills") || d.includes(`${path.sep}skills${path.sep}`) || d.endsWith(".claude"); d = path.dirname(d)) {
      try { fs.rmdirSync(d); } catch { break; }
    }
  }
}
if (!DRY && kept === 0) fs.rmSync(path.dirname(manifest), { recursive: true, force: true });
console.log(DRY ? "dry run: nothing changed" : kept ? `done; ${kept} item(s) kept, manifest left at ${manifest}` : "uninstalled");
NODE

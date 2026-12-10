#!/bin/bash
# Cairntrail installer for macOS (Apple Silicon and Intel).
#
#   bash install.sh --project /path/to/one/project [--dry-run]
#
# What it does, in order, printing every file it will change first:
#   1. checks macOS, architecture (native, not Rosetta) and Node.js >= 26;
#   2. downloads the release tarball for this architecture (or uses --from DIR),
#      verifies its SHA-256 against checksums.txt and its GitHub build provenance
#      attestation (gh attestation verify);
#   3. installs into ~/.local/lib/cairntrail/<version> and links ~/.local/bin/cairntrail;
#   4. registers ONLY the project you name;
#   5. asks before editing Claude Code files in that project (.mcp.json and a skill)
#      and before installing the VS Code extension; shows the exact diff;
#   6. backs up every file it modifies (with SHA-256) so uninstall.sh restores it exactly.
# No daemon, launch agent, telemetry, shell-profile edit or cloud service.
set -euo pipefail

VERSION="0.2.1" # x-release-please-version
REPO="sauravGit/cairntrail"
PREFIX="${CAIRNTRAIL_PREFIX:-$HOME/.local}"
STATE_DIR="${CAIRNTRAIL_INSTALL_STATE:-$HOME/.local/share/cairntrail-install}"
MANIFEST="$STATE_DIR/manifest.json"

PROJECT="" FROM="" DRY_RUN=0 CLAUDE="ask" VSCODE="ask" ALLOW_UNSIGNED=0 ASSUME_YES=0
DENY=()

usage() {
  sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'
  cat <<'EOF'
Options:
  --project DIR       the one project to register (required)
  --deny DIR          mark a folder of projects as never-a-project (repeatable)
  --dry-run           print the plan and diffs, change nothing
  --claude yes|no|ask configure Claude Code in the project (default: ask)
  --vscode yes|no|ask install the VS Code extension (default: ask)
  --yes               answer yes to every question (non-interactive)
  --from DIR          use a local release directory instead of downloading
  --allow-unsigned    accept a checksum-verified artifact without a provenance attestation
                      (local builds and machines without the gh CLI)
  --version V         release to install (default: this script's version)
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --project) PROJECT="${2:?}"; shift 2 ;;
    --deny) DENY+=("${2:?}"); shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    --claude) CLAUDE="${2:?}"; shift 2 ;;
    --vscode) VSCODE="${2:?}"; shift 2 ;;
    --yes) ASSUME_YES=1; shift ;;
    --from) FROM="${2:?}"; shift 2 ;;
    --allow-unsigned) ALLOW_UNSIGNED=1; shift ;;
    --version) VERSION="${2:?}"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
done

say() { printf '%s\n' "$*"; }
die() { printf 'cairntrail install: %s\n' "$*" >&2; exit 1; }
sha() { shasum -a 256 "$1" | awk '{print $1}'; }
ask() { # ask "question" -> 0 yes / 1 no
  local mode="$1" q="$2"
  case "$mode" in yes) return 0 ;; no) return 1 ;; esac
  [ "$ASSUME_YES" = 1 ] && return 0
  [ -t 0 ] || die "$q -- no terminal to ask; pass --claude/--vscode yes|no or --yes"
  local a; read -r -p "$q [y/N] " a; [[ "$a" =~ ^[Yy] ]]
}

# ---- 1. platform checks -------------------------------------------------------
[ "$(uname -s)" = Darwin ] || die "v0.1 supports macOS only"
machine="$(uname -m)"
translated="$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)"
if [ "$machine" = arm64 ] || [ "$translated" = 1 ]; then ARCH=arm64; else ARCH=amd64; fi
[ "$translated" = 1 ] && say "note: this shell runs under Rosetta; installing the native arm64 build"
command -v node >/dev/null 2>&1 || die "Node.js 26 or newer is required (for example: brew install node)"
node_major="$(node -p 'process.versions.node.split(".")[0]')"
[ "$node_major" -ge 26 ] || die "Node.js 26 or newer is required; found $(node -v)"
[ -n "$PROJECT" ] || die "--project DIR is required: Cairntrail only works on projects you register"
[ -d "$PROJECT" ] || die "not a directory: $PROJECT"
PROJECT="$(cd "$PROJECT" && pwd -P)"

NAME="cairntrail-${VERSION}-darwin-${ARCH}"
TARBALL="$NAME.tar.gz"
LIB="$PREFIX/lib/cairntrail/$VERSION"
BIN="$PREFIX/bin/cairntrail"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/cairntrail-install.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

# ---- 2. fetch and verify ----------------------------------------------------------
if [ -n "$FROM" ]; then
  cp "$FROM/$TARBALL" "$FROM/checksums.txt" "$WORK/" || die "missing $TARBALL or checksums.txt in $FROM"
else
  base="https://github.com/$REPO/releases/download/v$VERSION"
  say "downloading $base/$TARBALL"
  curl -fsSL --proto '=https' --tlsv1.2 -o "$WORK/$TARBALL" "$base/$TARBALL"
  curl -fsSL --proto '=https' --tlsv1.2 -o "$WORK/checksums.txt" "$base/checksums.txt"
fi
want="$(awk -v f="$TARBALL" '{ n = $2; sub(/^\*/, "", n); sub(/^\.\//, "", n) } n == f { print $1; exit }' "$WORK/checksums.txt")"
[ -n "$want" ] || die "$TARBALL is not listed in checksums.txt"
got="$(sha "$WORK/$TARBALL")"
[ "$got" = "$want" ] || die "checksum mismatch for $TARBALL: got $got want $want"
say "sha256 ok  $got  $TARBALL"
if command -v gh >/dev/null 2>&1 && gh attestation verify "$WORK/$TARBALL" --repo "$REPO" >/dev/null 2>&1; then
  say "provenance ok (GitHub artifact attestation, $REPO)"
elif [ "$ALLOW_UNSIGNED" = 1 ]; then
  say "WARNING provenance attestation not verified (--allow-unsigned); checksum verified"
else
  die "could not verify the build provenance attestation (needs the gh CLI and a published release). Re-run with --allow-unsigned to accept checksum-only verification."
fi
tar -xzf "$WORK/$TARBALL" -C "$WORK"
STAGE="$WORK/$NAME"
[ "$(sed -n 2p "$STAGE/VERSION")" = "$ARCH" ] || die "tarball architecture does not match $ARCH"

# ---- 3. plan ------------------------------------------------------------------------
CLAUDE_DO=0 VSCODE_DO=0
MCP_FILE="$PROJECT/.mcp.json"
SKILL_FILE="$PROJECT/.claude/skills/cairntrail-refresh/SKILL.md"
NEW_MCP="$WORK/mcp.json.new"
node - "$MCP_FILE" "$STAGE/templates/mcp-entry.json" "$BIN" "$PROJECT" "$NEW_MCP" <<'NODE'
const fs = require("node:fs");
const [file, tmplPath, cli, root, out] = process.argv.slice(2);
const entry = JSON.parse(fs.readFileSync(tmplPath, "utf8").replace("__CLI__", cli).replace("__ROOT__", root));
let doc = { mcpServers: {} };
if (fs.existsSync(file)) doc = JSON.parse(fs.readFileSync(file, "utf8"));
doc.mcpServers = doc.mcpServers || {};
doc.mcpServers.cairntrail = entry;
fs.writeFileSync(out, JSON.stringify(doc, null, 2) + "\n");
NODE
CODE_CLI="$(command -v code || true)"
[ -z "$CODE_CLI" ] && [ -x "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code" ] && CODE_CLI="/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code"

say ""
say "Cairntrail $VERSION ($ARCH) install plan"
say "  create  $LIB/  (bundled CLI, monitor, engine deja-vu 0.25.4, extension)"
say "  link    $BIN -> $LIB/bin/cairntrail"
say "  write   $(node -p 'require("os").homedir()')/Library/Application Support/Cairntrail/registry.json (register $PROJECT only)"
for d in "${DENY[@]+"${DENY[@]}"}"; do say "  deny    $d (never a project)"; done
say "  write   $STATE_DIR/manifest.json and backups (for uninstall.sh)"
say "Claude Code (asks first):"
if [ -f "$MCP_FILE" ]; then say "  modify  $MCP_FILE (backup first)"; else say "  create  $MCP_FILE"; fi
say "  create  $SKILL_FILE"
say "  diff for $MCP_FILE:"
if [ -f "$MCP_FILE" ]; then diff -u "$MCP_FILE" "$NEW_MCP" | sed 's/^/    /' || true
else sed 's/^/    + /' "$NEW_MCP"; fi
say "VS Code (asks first):"
if [ -n "$CODE_CLI" ]; then say "  run     code --install-extension $(basename "$STAGE"/cairntrail-vscode-*.vsix)"; else say "  skip    VS Code 'code' CLI not found"; fi
say "Not touched: shell profiles, launch agents, other projects, original transcripts."
say ""
if [ "$DRY_RUN" = 1 ]; then say "dry run: nothing changed"; exit 0; fi

ask "$CLAUDE" "Configure Claude Code in $PROJECT (.mcp.json + skill)?" && CLAUDE_DO=1 || true
if [ -n "$CODE_CLI" ]; then ask "$VSCODE" "Install the Cairntrail VS Code extension?" && VSCODE_DO=1 || true; fi

# ---- 4. manifest helpers (originals are backed up once, on first install) -------
mkdir -p "$STATE_DIR/backups"
chmod 700 "$STATE_DIR"
[ -f "$MANIFEST" ] || printf '{"version":1,"created":[],"modified":[],"extensions":[]}\n' > "$MANIFEST"
record() { # record created|modified|extension path [backup] [before]
  node - "$MANIFEST" "$@" <<'NODE'
const fs = require("node:fs"), crypto = require("node:crypto");
const [m, kind, path, backup, before] = process.argv.slice(2);
const doc = JSON.parse(fs.readFileSync(m, "utf8"));
const hash = (p) => {
  if (!fs.existsSync(p)) return null;
  if (fs.lstatSync(p).isSymbolicLink()) return `link:${fs.readlinkSync(p)}`;
  if (fs.statSync(p).isDirectory()) return "dir";
  return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
};
if (kind === "extension") { if (!doc.extensions.includes(path)) doc.extensions.push(path); }
else if (kind === "created") {
  if (!doc.modified.some((e) => e.path === path) && !doc.created.some((e) => e.path === path)) doc.created.push({ path, after: hash(path) });
  else for (const e of [...doc.created, ...doc.modified]) if (e.path === path) e.after = hash(path);
} else {
  const prev = doc.modified.find((e) => e.path === path) || doc.created.find((e) => e.path === path);
  if (prev) prev.after = hash(path);
  else doc.modified.push({ path, backup, before, after: hash(path) });
}
fs.writeFileSync(m, JSON.stringify(doc, null, 2) + "\n");
NODE
}
recorded() { # recorded path -> succeeds if the manifest already tracks path
  node -e 'const d=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.exit([...d.created,...d.modified].some((e)=>e.path===process.argv[2])?0:1)' "$MANIFEST" "$1"
}
backup_then() { # backup_then path -> prints "backup sha" if path existed and is not yet tracked
  local p="$1"
  # A re-install must never replace the original backup with an already-modified file.
  if [ -f "$p" ] && ! recorded "$p"; then
    local b
    b="$(mktemp "$STATE_DIR/backups/$(date +%Y%m%dT%H%M%S)-$(printf '%s' "$p" | shasum -a 256 | cut -c1-12)-$(basename "$p").XXXXXX")"
    cp -p "$p" "$b"; chmod 600 "$b"; printf '%s %s' "$b" "$(sha "$p")"
  fi
}

# ---- 5. install -------------------------------------------------------------------
mkdir -p "$PREFIX/lib/cairntrail" "$PREFIX/bin"
rm -rf "$LIB"
cp -R "$STAGE" "$LIB"
record created "$LIB"
ln -sfn "$LIB/bin/cairntrail" "$BIN"
record created "$BIN"
say "installed $LIB"

for d in "${DENY[@]+"${DENY[@]}"}"; do "$BIN" deny "$d"; done
if "$BIN" project which "$PROJECT" >/dev/null 2>&1; then
  say "project already registered: $PROJECT"
else
  "$BIN" project add "$PROJECT"
fi

if [ "$CLAUDE_DO" = 1 ]; then
  if [ -f "$MCP_FILE" ]; then
    read -r b before <<<"$(backup_then "$MCP_FILE")"
    cp "$NEW_MCP" "$MCP_FILE"
    record modified "$MCP_FILE" "$b" "$before"
  else
    cp "$NEW_MCP" "$MCP_FILE"
    record created "$MCP_FILE"
  fi
  mkdir -p "$(dirname "$SKILL_FILE")"
  if [ -f "$SKILL_FILE" ] && ! cmp -s "$SKILL_FILE" "$STAGE/templates/claude-skill/cairntrail-refresh/SKILL.md"; then
    read -r b before <<<"$(backup_then "$SKILL_FILE")"
    cp "$STAGE/templates/claude-skill/cairntrail-refresh/SKILL.md" "$SKILL_FILE"
    record modified "$SKILL_FILE" "$b" "$before"
  else
    cp "$STAGE/templates/claude-skill/cairntrail-refresh/SKILL.md" "$SKILL_FILE"
    record created "$SKILL_FILE"
  fi
  say "Claude Code configured. In the project, start 'claude' and approve the 'cairntrail' MCP server when asked."
else
  say "Claude Code not configured (you can re-run with --claude yes)."
fi

if [ "$VSCODE_DO" = 1 ]; then
  "$CODE_CLI" --install-extension "$(ls "$LIB"/cairntrail-vscode-*.vsix)" --force >/dev/null
  record extension "cairntrail.cairntrail-vscode"
  say "VS Code extension installed. Open $PROJECT as a single folder and trust it."
fi

say ""
say "Done. Next: cd \"$PROJECT\" && cairntrail status"
case ":$PATH:" in *":$PREFIX/bin:"*) ;; *) say "Note: $PREFIX/bin is not on your PATH. Add it yourself, or call $BIN directly.";; esac
say "Uninstall: bash $LIB/uninstall.sh  (restores backed-up files exactly)"

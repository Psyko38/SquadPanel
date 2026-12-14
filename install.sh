#!/usr/bin/env bash
# SquadPanel — Minimal all-in-one native Linux installer & auto-updater (32-bit & 64-bit, zero Docker, zero pip)
# Installs ONLY SquadPanel Core by default (0 plugins preinstalled — add them 1-click from the UI Store).
# Auto-installs system prerequisites (python3, curl, tar, ca-certificates), fetches Psyko38/SquadPanel,
# configures SquadPanel, installs + starts the systemd service, and enables automatic updates (systemd timer).
#
# Usage:
#   bash install.sh [options]
#
# Options:
#   --update                   Check GitHub for a newer commit and update Core automatically (keeps plugins & config)
#   --force-update             Force Core reinstall even if already on latest commit
#   --no-auto-update           Do not install/enable the automatic update systemd timer
#   --update-interval <span >  Auto-update timer interval (default: 6h, e.g. 1h, 6h, 1d)
#   --repo <owner/repo>        GitHub repository (default: Psyko38/SquadPanel)
#   --branch <branch>          Branch to install/track (default: main)
#   --plugins <id1,id2,...>    Preinstall specific plugins (default: none — Core only)
#   --all-plugins              Preinstall all plugins from the repository
#   --github-token <pat>       Optional GitHub PAT (only for private forks/repos)
#   --from <path|git-url>      Install from a local directory or custom Git URL
#   --dir <path>               Install directory (default: /opt/squadpanel or ~/.local/share/squadpanel)
#   --host <ip>                Bind address (default: 0.0.0.0)
#   --port <port>              HTTP port for /ui and /api (default: 8080)
#   --name <node_name>         Server display name (default: hostname)
#   --agent-only               Serve /api only (no /ui, ideal for worker nodes)
#   --user                     Install for current user (systemd --user, no root needed)
#   --no-auth                  Disable Bearer API key authentication
#   --join <master_url>        Master SquadPanel URL for 1-click pairing
#   --token <pair_token>       One-time pairing token from master server
#   --advertise-url <url>      Explicit URL advertised to master during pairing
#   --skip-deps                Skip automatic OS package installation
#   --no-service               Do not create/start systemd services/timers
set -euo pipefail

REPO_SLUG="Psyko38/SquadPanel"
BRANCH="main"
PREINSTALL_PLUGINS=""
ALL_PLUGINS=0
GITHUB_TOKEN="${GITHUB_TOKEN:-${SQUADPANEL_GITHUB_TOKEN:-}}"
SOURCE=""
INSTALL_DIR="/opt/squadpanel"
DIR_EXPLICIT=0
PORT="8080"
HOST="0.0.0.0"
NODE_NAME="$(hostname)"
AGENT_ONLY=0
USER_MODE=0
NO_AUTH=0
JOIN_URL=""
JOIN_TOKEN=""
ADVERTISE_URL=""
SKIP_DEPS=0
NO_SERVICE=0
UPDATE_MODE=0
FORCE_UPDATE=0
AUTO_UPDATE=1
UPDATE_INTERVAL="6h"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --update) UPDATE_MODE=1; shift ;;
    --force-update) UPDATE_MODE=1; FORCE_UPDATE=1; shift ;;
    --no-auto-update) AUTO_UPDATE=0; shift ;;
    --update-interval) UPDATE_INTERVAL="$2"; shift 2 ;;
    --repo) REPO_SLUG="$2"; shift 2 ;;
    --branch) BRANCH="$2"; shift 2 ;;
    --plugins) PREINSTALL_PLUGINS="$2"; shift 2 ;;
    --all-plugins) ALL_PLUGINS=1; shift ;;
    --github-token) GITHUB_TOKEN="$2"; shift 2 ;;
    --from) SOURCE="$2"; shift 2 ;;
    --dir) INSTALL_DIR="$2"; DIR_EXPLICIT=1; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --host) HOST="$2"; shift 2 ;;
    --name) NODE_NAME="$2"; shift 2 ;;
    --agent-only) AGENT_ONLY=1; shift ;;
    --user) USER_MODE=1; shift ;;
    --no-auth) NO_AUTH=1; shift ;;
    --join) JOIN_URL="$2"; shift 2 ;;
    --token) JOIN_TOKEN="$2"; shift 2 ;;
    --advertise-url) ADVERTISE_URL="$2"; shift 2 ;;
    --skip-deps) SKIP_DEPS=1; shift ;;
    --no-service) NO_SERVICE=1; shift ;;
    -h|--help)
      sed -n '2,33p' "$0"
      exit 0
      ;;
    *) echo "[SquadPanel] Option inconnue : $1 (utilisez --help)" >&2; exit 2 ;;
  esac
done

# ---- Privilege & install path detection ----
SUDO=""
if [[ "$(id -u)" -ne 0 ]]; then
  if command -v sudo >/dev/null 2>&1; then
    SUDO="sudo"
  fi
  if [[ "$USER_MODE" -eq 0 && "$DIR_EXPLICIT" -eq 0 ]]; then
    echo "[SquadPanel] Utilisateur non-root détecté : mode --user activé (~/.local/share/squadpanel)."
    USER_MODE=1
  fi
fi

if [[ "$USER_MODE" -eq 1 && "$DIR_EXPLICIT" -eq 0 ]]; then
  INSTALL_DIR="$HOME/.local/share/squadpanel"
fi

# Helper: fetch latest commit SHA from GitHub (returns empty string if offline/local)
fetch_remote_sha() {
  local api_url="https://api.github.com/repos/${REPO_SLUG}/commits/${BRANCH}"
  if [[ -n "$GITHUB_TOKEN" ]]; then
    curl -fsSL --max-time 10 \
      -H "Authorization: Bearer ${GITHUB_TOKEN}" \
      -H "Accept: application/vnd.github.sha" \
      -H "User-Agent: SquadPanel-Updater/1.0" \
      "$api_url" 2>/dev/null || true
  else
    curl -fsSL --max-time 10 \
      -H "Accept: application/vnd.github.sha" \
      -H "User-Agent: SquadPanel-Updater/1.0" \
      "$api_url" 2>/dev/null || true
  fi
}

# ---- Fast-path: --update mode (check remote commit before touching anything) ----
REMOTE_SHA=""
if [[ "$UPDATE_MODE" -eq 1 ]]; then
  if [[ ! -f "$INSTALL_DIR/squadpanel.py" ]]; then
    echo "[SquadPanel] Installation introuvable dans $INSTALL_DIR." >&2
    exit 1
  fi
  # Read repo/branch/token from existing config.json if not overridden
  if [[ -f "$INSTALL_DIR/config.json" ]] && command -v python3 >/dev/null 2>&1; then
    eval "$(python3 - "$INSTALL_DIR/config.json" <<'PY'
import json, shlex, sys
try:
    c = json.load(open(sys.argv[1], encoding="utf-8"))
    if c.get("plugin_store_repo"):
        print("CFG_REPO=" + shlex.quote(str(c["plugin_store_repo"])))
    if c.get("plugin_store_branch"):
        print("CFG_BRANCH=" + shlex.quote(str(c["plugin_store_branch"])))
    if c.get("plugin_store_token"):
        print("CFG_TOKEN=" + shlex.quote(str(c["plugin_store_token"])))
except Exception:
    pass
PY
)"
    [[ -n "${CFG_REPO:-}" ]] && REPO_SLUG="$CFG_REPO"
    [[ -n "${CFG_BRANCH:-}" ]] && BRANCH="$CFG_BRANCH"
    [[ -z "$GITHUB_TOKEN" && -n "${CFG_TOKEN:-}" ]] && GITHUB_TOKEN="$CFG_TOKEN"
  fi

  LOCAL_SHA=""
  [[ -f "$INSTALL_DIR/.version" ]] && LOCAL_SHA="$(tr -d '[:space:]' < "$INSTALL_DIR/.version")"

  if [[ -z "$SOURCE" ]]; then
    REMOTE_SHA="$(fetch_remote_sha | tr -d '[:space:]')"
    if [[ -z "$REMOTE_SHA" ]]; then
      echo "[SquadPanel] Impossible de vérifier les mises à jour sur GitHub (${REPO_SLUG}@${BRANCH})." >&2
      exit 1
    fi
    if [[ "$FORCE_UPDATE" -eq 0 && -n "$LOCAL_SHA" && "$LOCAL_SHA" == "$REMOTE_SHA" ]]; then
      echo "[SquadPanel] Déjà à jour (${LOCAL_SHA:0:8}) sur ${REPO_SLUG}@${BRANCH}."
      exit 0
    fi
    echo "[SquadPanel] Mise à jour disponible : ${LOCAL_SHA:0:8} -> ${REMOTE_SHA:0:8} (${REPO_SLUG}@${BRANCH})"
  fi
fi

# ---- 1. Install minimal OS prerequisites automatically (python3, curl, tar, ca-certificates) ----
install_dependencies() {
  local need_git=0
  [[ -n "$SOURCE" && "$SOURCE" =~ ^(https?://|git@) ]] && need_git=1

  local missing=()
  command -v python3 >/dev/null 2>&1 || missing+=(python3)
  command -v curl >/dev/null 2>&1 || missing+=(curl)
  command -v tar >/dev/null 2>&1 || missing+=(tar)
  [[ "$need_git" -eq 1 ]] && ! command -v git >/dev/null 2>&1 && missing+=(git)

  if command -v python3 >/dev/null 2>&1; then
    if ! python3 -c "import sqlite3, ssl, zipfile" >/dev/null 2>&1; then
      missing+=(python3-sqlite)
    fi
  fi

  if [[ "${#missing[@]}" -eq 0 ]]; then
    return 0
  fi

  echo "[SquadPanel] Installation automatique des dépendances manquantes : ${missing[*]}"
  if [[ "$(id -u)" -ne 0 && -z "$SUDO" ]]; then
    echo "[SquadPanel] Erreur : root ou sudo requis pour installer (${missing[*]})." >&2
    exit 1
  fi

  local extra_git=""
  [[ "$need_git" -eq 1 ]] && extra_git="git"

  if command -v apt-get >/dev/null 2>&1; then
    $SUDO apt-get update -qq
    $SUDO apt-get install -y -qq python3 curl tar ca-certificates $extra_git
  elif command -v dnf >/dev/null 2>&1; then
    $SUDO dnf install -y -q python3 curl tar ca-certificates $extra_git
  elif command -v yum >/dev/null 2>&1; then
    $SUDO yum install -y -q python3 curl tar ca-certificates $extra_git
  elif command -v pacman >/dev/null 2>&1; then
    $SUDO pacman -Sy --noconfirm --needed python curl tar ca-certificates $extra_git
  elif command -v apk >/dev/null 2>&1; then
    $SUDO apk add --no-cache python3 curl tar ca-certificates py3-sqlite3 $extra_git 2>/dev/null || \
      $SUDO apk add --no-cache python3 curl tar ca-certificates $extra_git
  elif command -v zypper >/dev/null 2>&1; then
    $SUDO zypper --non-interactive install python3 curl tar ca-certificates $extra_git
  else
    echo "[SquadPanel] Gestionnaire de paquets non reconnu. Installez manuellement : python3 curl tar" >&2
    exit 1
  fi
}

if [[ "$SKIP_DEPS" -eq 0 ]]; then
  install_dependencies
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo "[SquadPanel] Erreur : python3 introuvable." >&2
  exit 1
fi

PY_VER="$(python3 -c 'import sys, struct; bits = struct.calcsize("P") * 8; print(f"{sys.version_info.major}.{sys.version_info.minor} ({bits}-bit)")')"
ARCH="$(uname -m)"
if [[ "$UPDATE_MODE" -eq 0 ]]; then
  echo "[SquadPanel] Linux $ARCH · Python $PY_VER -> $INSTALL_DIR (installation minimale Core)"
fi

# ---- 2. Fetch SquadPanel source into temp dir and copy ONLY Core (+ optional plugins) ----
TMP_WORK="$(mktemp -d)"
cleanup() {
  if [[ -n "$TMP_WORK" && -d "$TMP_WORK" ]]; then
    rm -rf "$TMP_WORK"
  fi
}
trap cleanup EXIT

SRC_ROOT=""
if [[ -n "$SOURCE" && -d "$SOURCE" && -f "$SOURCE/squadpanel.py" ]]; then
  SRC_ROOT="$(realpath "$SOURCE")"
  echo "[SquadPanel] Source locale : $SRC_ROOT"
  if command -v git >/dev/null 2>&1 && [[ -d "$SRC_ROOT/.git" ]]; then
    REMOTE_SHA="$(git -C "$SRC_ROOT" rev-parse HEAD 2>/dev/null || true)"
  fi
elif [[ -n "$SOURCE" && "$SOURCE" =~ ^(https?://|git@) ]]; then
  echo "[SquadPanel] Clonage depuis $SOURCE ($BRANCH)…"
  git clone --depth 1 --branch "$BRANCH" "$SOURCE" "$TMP_WORK/src"
  SRC_ROOT="$TMP_WORK/src"
  REMOTE_SHA="$(git -C "$SRC_ROOT" rev-parse HEAD 2>/dev/null || true)"
else
  [[ -z "$REMOTE_SHA" ]] && REMOTE_SHA="$(fetch_remote_sha | tr -d '[:space:]')"
  ARCHIVE_FILE="$TMP_WORK/squadpanel.tar.gz"
  if [[ -n "$GITHUB_TOKEN" ]]; then
    DL_URL="https://api.github.com/repos/${REPO_SLUG}/tarball/${BRANCH}"
    echo "[SquadPanel] Téléchargement de ${REPO_SLUG} (${BRANCH})…"
    curl -fsSL -H "Authorization: Bearer ${GITHUB_TOKEN}" -H "Accept: application/vnd.github+json" "$DL_URL" -o "$ARCHIVE_FILE"
  else
    DL_URL="https://github.com/${REPO_SLUG}/archive/refs/heads/${BRANCH}.tar.gz"
    echo "[SquadPanel] Téléchargement de ${REPO_SLUG} (${BRANCH})…"
    curl -fsSL "$DL_URL" -o "$ARCHIVE_FILE"
  fi
  mkdir -p "$TMP_WORK/extracted"
  tar -xzf "$ARCHIVE_FILE" -C "$TMP_WORK/extracted" --strip-components=1
  SRC_ROOT="$TMP_WORK/extracted"
fi

if [[ ! -f "$SRC_ROOT/squadpanel.py" ]]; then
  echo "[SquadPanel] Erreur : archive invalide (squadpanel.py introuvable)." >&2
  exit 1
fi

mkdir -p "$INSTALL_DIR/plugins" "$INSTALL_DIR/data"

# Copy ONLY Core runtime files (never overwrite existing user plugins/ or config.json/data/)
if [[ "$SRC_ROOT" != "$(realpath "$INSTALL_DIR")" ]]; then
  rm -rf "$INSTALL_DIR/core" "$INSTALL_DIR/web" "$INSTALL_DIR/store" "$INSTALL_DIR/deploy"
  cp -a "$SRC_ROOT/squadpanel.py" "$SRC_ROOT/core" "$SRC_ROOT/web" "$INSTALL_DIR/"
  [[ -d "$SRC_ROOT/store" ]] && cp -a "$SRC_ROOT/store" "$INSTALL_DIR/"
  [[ -d "$SRC_ROOT/deploy" ]] && cp -a "$SRC_ROOT/deploy" "$INSTALL_DIR/"
  [[ -f "$SRC_ROOT/install.sh" ]] && cp -a "$SRC_ROOT/install.sh" "$INSTALL_DIR/"
  [[ -f "$SRC_ROOT/uninstall.sh" ]] && cp -a "$SRC_ROOT/uninstall.sh" "$INSTALL_DIR/"
  chmod +x "$INSTALL_DIR/squadpanel.py"
  [[ -f "$INSTALL_DIR/install.sh" ]] && chmod +x "$INSTALL_DIR/install.sh"
  [[ -f "$INSTALL_DIR/uninstall.sh" ]] && chmod +x "$INSTALL_DIR/uninstall.sh"

  # Optional plugin preinstallation (0 plugins by default, never touches plugins in --update mode)
  if [[ "$UPDATE_MODE" -eq 0 ]]; then
    if [[ "$ALL_PLUGINS" -eq 1 && -d "$SRC_ROOT/plugins" ]]; then
      echo "[SquadPanel] Préinstallation de tous les plugins (--all-plugins)…"
      cp -a "$SRC_ROOT/plugins/." "$INSTALL_DIR/plugins/"
    elif [[ -n "$PREINSTALL_PLUGINS" && -d "$SRC_ROOT/plugins" ]]; then
      IFS=',' read -r -a REQ_PLUGINS <<<"$PREINSTALL_PLUGINS"
      for pid in "${REQ_PLUGINS[@]}"; do
        pid="$(echo "$pid" | xargs)"
        [[ -z "$pid" ]] && continue
        if [[ -d "$SRC_ROOT/plugins/$pid" ]]; then
          rm -rf "$INSTALL_DIR/plugins/$pid"
          cp -a "$SRC_ROOT/plugins/$pid" "$INSTALL_DIR/plugins/$pid"
          echo "[SquadPanel] Plugin préinstallé : $pid"
        else
          echo "[SquadPanel] Attention : plugin inconnu ignoré : $pid" >&2
        fi
      done
    fi
  fi
fi

# Persist installed commit SHA for future auto-update checks
if [[ -n "$REMOTE_SHA" ]]; then
  printf '%s\n' "$REMOTE_SHA" > "$INSTALL_DIR/.version"
fi

# ---- If --update mode: restart running systemd service and exit cleanly ----
if [[ "$UPDATE_MODE" -eq 1 ]]; then
  if [[ "$NO_SERVICE" -eq 0 ]] && command -v systemctl >/dev/null 2>&1; then
    if [[ "$USER_MODE" -eq 1 ]]; then
      systemctl --user try-restart squadpanel.service 2>/dev/null || true
    else
      $SUDO systemctl try-restart squadpanel.service 2>/dev/null || true
    fi
  fi
  echo "[SquadPanel] Core mis à jour avec succès (${REMOTE_SHA:0:8}). Plugins et config conservés."
  exit 0
fi

# ---- 3. Generate / update config.json (0600) ----
python3 - "$INSTALL_DIR" "$HOST" "$PORT" "$NODE_NAME" "$AGENT_ONLY" "$NO_AUTH" "$REPO_SLUG" "$BRANCH" "$GITHUB_TOKEN" <<'PY'
import json, os, secrets, sys
from pathlib import Path

install_dir = Path(sys.argv[1])
cfg_path = install_dir / "config.json"
raw = {}
if cfg_path.is_file():
    raw = json.loads(cfg_path.read_text(encoding="utf-8"))

raw["host"] = sys.argv[2]
raw["port"] = int(sys.argv[3])
raw["node_name"] = sys.argv[4]
raw["agent_only"] = sys.argv[5] == "1"
raw["require_auth"] = sys.argv[6] != "1"
raw["plugin_store_repo"] = sys.argv[7]
raw["plugin_store_branch"] = sys.argv[8]
if sys.argv[9]:
    raw["plugin_store_token"] = sys.argv[9]
if not raw.get("api_key"):
    raw["api_key"] = f"sp_{secrets.token_urlsafe(24)}"

cfg_path.write_text(json.dumps(raw, indent=2) + "\n", encoding="utf-8")
os.chmod(cfg_path, 0o600)
(install_dir / "data").mkdir(exist_ok=True)
PY

EXTRA_ARGS=""
[[ "$AGENT_ONLY" -eq 1 ]] && EXTRA_ARGS="$EXTRA_ARGS --agent-only"
[[ "$NO_AUTH" -eq 1 ]] && EXTRA_ARGS="$EXTRA_ARGS --no-auth"

# ---- 4. Optional 1-click pairing with master server ----
if [[ -n "$JOIN_URL" && -n "$JOIN_TOKEN" ]]; then
  python3 - "$INSTALL_DIR/config.json" "$JOIN_URL" "$JOIN_TOKEN" "$ADVERTISE_URL" <<'PY'
import json, socket, sys, urllib.parse, urllib.request
from pathlib import Path

cfg = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
master_url, token, adv = sys.argv[2], sys.argv[3], sys.argv[4]
if not adv:
    parsed = urllib.parse.urlparse(master_url)
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.connect((parsed.hostname or "1.1.1.1", parsed.port or 80))
        ip = s.getsockname()[0]
    adv = f"http://{ip}:{cfg['port']}"
payload = json.dumps({
    "token": token,
    "name": cfg["node_name"],
    "url": adv,
    "api_key": cfg["api_key"] if cfg.get("require_auth", True) else "",
    "api_root": cfg.get("api_root", "/api"),
    "tags": ["agent"] if cfg.get("agent_only") else ["paired"],
}).encode("utf-8")
req = urllib.request.Request(
    master_url.rstrip("/") + "/api/pairing/claim",
    data=payload,
    method="POST",
    headers={"Content-Type": "application/json"},
)
with urllib.request.urlopen(req, timeout=8.0) as resp:
    print("[SquadPanel] Appairage réussi avec le maître :", master_url)
PY
fi

# ---- 5. Install & start systemd service + auto-update timer (system or user) ----
if [[ "$NO_SERVICE" -eq 0 ]] && command -v systemctl >/dev/null 2>&1; then
  PY_BIN="$(command -v python3)"
  BASH_BIN="$(command -v bash)"
  if [[ "$USER_MODE" -eq 1 ]]; then
    UNIT_DIR="$HOME/.config/systemd/user"
    mkdir -p "$UNIT_DIR"
    cat >"$UNIT_DIR/squadpanel.service" <<EOF
[Unit]
Description=SquadPanel Core (User Service)
After=network-online.target

[Service]
Type=simple
WorkingDirectory=$INSTALL_DIR
ExecStart=$PY_BIN $INSTALL_DIR/squadpanel.py$EXTRA_ARGS
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
EOF
    if [[ "$AUTO_UPDATE" -eq 1 ]]; then
      cat >"$UNIT_DIR/squadpanel-update.service" <<EOF
[Unit]
Description=SquadPanel Auto-Update Check
After=network-online.target

[Service]
Type=oneshot
ExecStart=$BASH_BIN $INSTALL_DIR/install.sh --update --user --dir $INSTALL_DIR --skip-deps
EOF
      cat >"$UNIT_DIR/squadpanel-update.timer" <<EOF
[Unit]
Description=SquadPanel Periodic Auto-Update ($UPDATE_INTERVAL)

[Timer]
OnBootSec=5min
OnUnitActiveSec=$UPDATE_INTERVAL
RandomizedDelaySec=10min
Persistent=true

[Install]
WantedBy=timers.target
EOF
    fi
    systemctl --user daemon-reload || true
    systemctl --user enable --now squadpanel.service || true
    if [[ "$AUTO_UPDATE" -eq 1 ]]; then
      systemctl --user enable --now squadpanel-update.timer || true
      echo "[SquadPanel] Auto-update utilisateur activé (toutes les $UPDATE_INTERVAL)."
    fi
    echo "[SquadPanel] Service systemd utilisateur activé : $UNIT_DIR/squadpanel.service"
  else
    $SUDO tee "/etc/systemd/system/squadpanel.service" >/dev/null <<EOF
[Unit]
Description=SquadPanel Core — Linux Multi-Server Dashboard
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$INSTALL_DIR
ExecStart=$PY_BIN $INSTALL_DIR/squadpanel.py$EXTRA_ARGS
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
    if [[ "$AUTO_UPDATE" -eq 1 ]]; then
      $SUDO tee "/etc/systemd/system/squadpanel-update.service" >/dev/null <<EOF
[Unit]
Description=SquadPanel Auto-Update Check
After=network-online.target

[Service]
Type=oneshot
ExecStart=$BASH_BIN $INSTALL_DIR/install.sh --update --dir $INSTALL_DIR --skip-deps
EOF
      $SUDO tee "/etc/systemd/system/squadpanel-update.timer" >/dev/null <<EOF
[Unit]
Description=SquadPanel Periodic Auto-Update ($UPDATE_INTERVAL)

[Timer]
OnBootSec=5min
OnUnitActiveSec=$UPDATE_INTERVAL
RandomizedDelaySec=10min
Persistent=true

[Install]
WantedBy=timers.target
EOF
    fi
    $SUDO systemctl daemon-reload
    $SUDO systemctl enable --now squadpanel.service
    if [[ "$AUTO_UPDATE" -eq 1 ]]; then
      $SUDO systemctl enable --now squadpanel-update.timer
      echo "[SquadPanel] Auto-update systemd activé (toutes les $UPDATE_INTERVAL)."
    fi
    echo "[SquadPanel] Service systemd activé et démarré : /etc/systemd/system/squadpanel.service"
  fi
elif [[ "$NO_SERVICE" -eq 0 ]]; then
  echo "[SquadPanel] systemd absent. Démarrez manuellement avec :"
  echo "  python3 $INSTALL_DIR/squadpanel.py$EXTRA_ARGS"
fi

API_KEY="$(python3 -c "import json, sys; print(json.load(open(sys.argv[1]))['api_key'])" "$INSTALL_DIR/config.json")"
PLUGIN_COUNT="$(find "$INSTALL_DIR/plugins" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | wc -l | xargs)"
LOCAL_IP="$( (hostname -I 2>/dev/null || true) | awk '{print $1}' )"
LOCAL_IP="${LOCAL_IP:-127.0.0.1}"

echo ""
echo "============================================"
echo " SquadPanel Core installé et prêt !"
if [[ "$AGENT_ONLY" -eq 0 ]]; then
  echo " UI          : http://$LOCAL_IP:$PORT/ui/"
fi
echo " API         : http://$LOCAL_IP:$PORT/api/health"
echo " Node        : $NODE_NAME"
echo " Plugins     : $PLUGIN_COUNT installé(s) (Store : Plugins -> Store)"
if [[ "$AUTO_UPDATE" -eq 1 && "$NO_SERVICE" -eq 0 ]]; then
  echo " Auto-update : actif (toutes les $UPDATE_INTERVAL)"
fi
if [[ "$NO_AUTH" -eq 0 ]]; then
  echo " API Key     : $API_KEY"
fi
echo "============================================"

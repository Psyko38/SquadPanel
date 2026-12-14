#!/usr/bin/env bash
# SquadPanel — All-in-one native Linux installer (32-bit & 64-bit, zero Docker, zero pip)
# Auto-installs system prerequisites (python3, git, curl, ca-certificates),
# clones/updates Psyko38/SquadPanel (public or private repo), configures SquadPanel,
# and installs + starts the systemd service.
#
# Usage:
#   bash install.sh [options]
#
# Options:
#   --repo <owner/repo>        GitHub repository to clone (default: Psyko38/SquadPanel)
#   --branch <branch>          Git branch (default: main)
#   --github-token <pat>       GitHub PAT for private repo clone + Plugin Store (or env GITHUB_TOKEN)
#   --ssh                      Clone using SSH (git@github.com:owner/repo.git)
#   --from <path|url>          Install from a local folder or custom Git URL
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
#   --no-service               Do not create/start a systemd service
set -euo pipefail

REPO_SLUG="Psyko38/SquadPanel"
BRANCH="main"
GITHUB_TOKEN="${GITHUB_TOKEN:-${SQUADPANEL_GITHUB_TOKEN:-}}"
USE_SSH=0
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

while [[ $# -gt 0 ]]; do
  case "$1" in
    --repo) REPO_SLUG="$2"; shift 2 ;;
    --branch) BRANCH="$2"; shift 2 ;;
    --github-token) GITHUB_TOKEN="$2"; shift 2 ;;
    --ssh) USE_SSH=1; shift ;;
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
      sed -n '2,28p' "$0"
      exit 0
      ;;
    *) echo "[SquadPanel] Unknown option: $1 (use --help)" >&2; exit 2 ;;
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

# ---- 1. Install OS prerequisites automatically (python3, git, curl, ca-certificates) ----
install_dependencies() {
  local missing=()
  command -v python3 >/dev/null 2>&1 || missing+=(python3)
  command -v git >/dev/null 2>&1 || missing+=(git)
  command -v curl >/dev/null 2>&1 || missing+=(curl)

  # Check python3 stdlib sqlite3 module (Debian/Ubuntu/Alpine sometimes split it)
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

  if command -v apt-get >/dev/null 2>&1; then
    $SUDO apt-get update -qq
    $SUDO apt-get install -y -qq python3 git curl ca-certificates
  elif command -v dnf >/dev/null 2>&1; then
    $SUDO dnf install -y -q python3 git curl ca-certificates
  elif command -v yum >/dev/null 2>&1; then
    $SUDO yum install -y -q python3 git curl ca-certificates
  elif command -v pacman >/dev/null 2>&1; then
    $SUDO pacman -Sy --noconfirm --needed python git curl ca-certificates
  elif command -v apk >/dev/null 2>&1; then
    $SUDO apk add --no-cache python3 git curl ca-certificates py3-sqlite3 2>/dev/null || \
      $SUDO apk add --no-cache python3 git curl ca-certificates
  elif command -v zypper >/dev/null 2>&1; then
    $SUDO zypper --non-interactive install python3 git curl ca-certificates
  else
    echo "[SquadPanel] Gestionnaire de paquets non reconnu. Installez manuellement : python3 git curl" >&2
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
echo "[SquadPanel] Linux $ARCH · Python $PY_VER -> $INSTALL_DIR"

# ---- 2. Clone or update SquadPanel automatically ----
ASKPASS_FILE=""
cleanup() {
  if [[ -n "$ASKPASS_FILE" && -f "$ASKPASS_FILE" ]]; then
    rm -f "$ASKPASS_FILE"
  fi
}
trap cleanup EXIT

run_git_with_token() {
  local tok="$1"
  shift
  if [[ -n "$tok" ]]; then
    ASKPASS_FILE="$(mktemp)"
    chmod 700 "$ASKPASS_FILE"
    cat >"$ASKPASS_FILE" <<'EOF'
#!/usr/bin/env sh
case "$1" in
  *Username*) printf '%s\n' "x-access-token" ;;
  *Password*) printf '%s\n' "$SP_GIT_TOKEN" ;;
esac
EOF
    SP_GIT_TOKEN="$tok" GIT_ASKPASS="$ASKPASS_FILE" GIT_TERMINAL_PROMPT=0 git "$@"
    rm -f "$ASKPASS_FILE"
    ASKPASS_FILE=""
  else
    GIT_TERMINAL_PROMPT=0 git "$@"
  fi
}

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Auto-detect gh CLI token only if user passed a custom non-default repo or SSH isn't used
if [[ -z "$GITHUB_TOKEN" && "$USE_SSH" -eq 0 && "$REPO_SLUG" != "Psyko38/SquadPanel" ]] && command -v gh >/dev/null 2>&1; then
  GH_TOK="$(gh auth token 2>/dev/null || true)"
  [[ -n "$GH_TOK" ]] && GITHUB_TOKEN="$GH_TOK"
fi

if [[ -n "$SOURCE" && -d "$SOURCE" && -f "$SOURCE/squadpanel.py" ]]; then
  echo "[SquadPanel] Copie depuis le dossier local : $SOURCE"
  mkdir -p "$INSTALL_DIR"
  if [[ "$(realpath "$SOURCE")" != "$(realpath "$INSTALL_DIR")" ]]; then
    cp -a "$SOURCE/squadpanel.py" "$SOURCE/core" "$SOURCE/web" "$SOURCE/plugins" "$INSTALL_DIR/"
    [[ -d "$SOURCE/store" ]] && cp -a "$SOURCE/store" "$INSTALL_DIR/"
    [[ -d "$SOURCE/deploy" ]] && cp -a "$SOURCE/deploy" "$INSTALL_DIR/"
    [[ -f "$SOURCE/uninstall.sh" ]] && cp -a "$SOURCE/uninstall.sh" "$INSTALL_DIR/"
  fi
else
  if [[ -n "$SOURCE" ]]; then
    CLONE_URL="$SOURCE"
  elif [[ "$USE_SSH" -eq 1 ]]; then
    CLONE_URL="git@github.com:${REPO_SLUG}.git"
  else
    CLONE_URL="https://github.com/${REPO_SLUG}.git"
  fi

  if [[ -d "$INSTALL_DIR/.git" ]]; then
    echo "[SquadPanel] Mise à jour du dépôt existant ($BRANCH)…"
    run_git_with_token "$GITHUB_TOKEN" -C "$INSTALL_DIR" fetch --depth 1 origin "$BRANCH"
    git -C "$INSTALL_DIR" checkout -q "$BRANCH" 2>/dev/null || true
    git -C "$INSTALL_DIR" pull --ff-only origin "$BRANCH" 2>/dev/null || true
  else
    mkdir -p "$(dirname "$INSTALL_DIR")"
    echo "[SquadPanel] Clonage de $CLONE_URL ($BRANCH)…"
    if ! run_git_with_token "$GITHUB_TOKEN" clone --depth 1 --branch "$BRANCH" "$CLONE_URL" "$INSTALL_DIR"; then
      # If cloning a private repo without token on an interactive terminal, prompt cleanly
      if [[ -z "$GITHUB_TOKEN" && "$USE_SSH" -eq 0 && -t 0 ]]; then
        echo ""
        echo "[SquadPanel] Le dépôt $REPO_SLUG semble privé."
        printf "Entrez un GitHub Personal Access Token (portée 'repo') : "
        read -rs GITHUB_TOKEN
        echo ""
        if [[ -z "$GITHUB_TOKEN" ]]; then
          echo "[SquadPanel] Abandon : aucun token fourni." >&2
          exit 1
        fi
        rm -rf "$INSTALL_DIR"
        run_git_with_token "$GITHUB_TOKEN" clone --depth 1 --branch "$BRANCH" "$CLONE_URL" "$INSTALL_DIR"
      else
        echo "[SquadPanel] Échec du clonage. Pour un dépôt privé, passez --github-token <PAT> ou --ssh." >&2
        exit 1
      fi
    fi
  fi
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

# ---- 5. Install & start systemd service (system or user) ----
if [[ "$NO_SERVICE" -eq 0 ]] && command -v systemctl >/dev/null 2>&1; then
  PY_BIN="$(command -v python3)"
  if [[ "$USER_MODE" -eq 1 ]]; then
    UNIT_DIR="$HOME/.config/systemd/user"
    mkdir -p "$UNIT_DIR"
    UNIT_FILE="$UNIT_DIR/squadpanel.service"
    cat >"$UNIT_FILE" <<EOF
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
    systemctl --user daemon-reload || true
    systemctl --user enable --now squadpanel.service || true
    echo "[SquadPanel] Service systemd utilisateur activé : $UNIT_FILE"
  else
    UNIT_FILE="/etc/systemd/system/squadpanel.service"
    $SUDO tee "$UNIT_FILE" >/dev/null <<EOF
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
    $SUDO systemctl daemon-reload
    $SUDO systemctl enable --now squadpanel.service
    echo "[SquadPanel] Service systemd activé et démarré : $UNIT_FILE"
  fi
elif [[ "$NO_SERVICE" -eq 0 ]]; then
  echo "[SquadPanel] systemd absent. Démarrez manuellement avec :"
  echo "  python3 $INSTALL_DIR/squadpanel.py$EXTRA_ARGS"
fi

API_KEY="$(python3 -c "import json, sys; print(json.load(open(sys.argv[1]))['api_key'])" "$INSTALL_DIR/config.json")"
LOCAL_IP="$( (hostname -I 2>/dev/null || true) | awk '{print $1}' )"
LOCAL_IP="${LOCAL_IP:-127.0.0.1}"

echo ""
echo "============================================"
echo " SquadPanel installé et prêt !"
if [[ "$AGENT_ONLY" -eq 0 ]]; then
  echo " UI      : http://$LOCAL_IP:$PORT/ui/"
fi
echo " API     : http://$LOCAL_IP:$PORT/api/health"
echo " Node    : $NODE_NAME"
echo " Store   : $REPO_SLUG ($BRANCH)"
if [[ "$NO_AUTH" -eq 0 ]]; then
  echo " API Key : $API_KEY"
fi
echo "============================================"

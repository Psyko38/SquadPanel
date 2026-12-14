#!/usr/bin/env bash
# SquadPanel — One-command native Linux installer (32-bit & 64-bit, zero Docker, zero pip)
# Usage:
#   bash install.sh [--dir /opt/squadpanel] [--port 8080] [--name my-srv]
#                   [--agent-only] [--user] [--no-auth]
#                   [--join http://master:8080 --token pair_xxx]
#                   [--from /path/or/git-url]
set -euo pipefail

INSTALL_DIR="/opt/squadpanel"
PORT="8080"
HOST="0.0.0.0"
NODE_NAME="$(hostname)"
AGENT_ONLY=0
USER_MODE=0
NO_AUTH=0
JOIN_URL=""
JOIN_TOKEN=""
ADVERTISE_URL=""
SOURCE=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dir) INSTALL_DIR="$2"; shift 2 ;;
    --port) PORT="$2"; shift 2 ;;
    --host) HOST="$2"; shift 2 ;;
    --name) NODE_NAME="$2"; shift 2 ;;
    --agent-only) AGENT_ONLY=1; shift ;;
    --user) USER_MODE=1; shift ;;
    --no-auth) NO_AUTH=1; shift ;;
    --join) JOIN_URL="$2"; shift 2 ;;
    --token) JOIN_TOKEN="$2"; shift 2 ;;
    --advertise-url) ADVERTISE_URL="$2"; shift 2 ;;
    --from) SOURCE="$2"; shift 2 ;;
    -h|--help)
      sed -n '2,8p' "$0"
      exit 0
      ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

if [[ "$USER_MODE" -eq 1 && "$INSTALL_DIR" == "/opt/squadpanel" ]]; then
  INSTALL_DIR="$HOME/.local/share/squadpanel"
fi

if [[ "$USER_MODE" -eq 0 && "$(id -u)" -ne 0 ]]; then
  echo "[SquadPanel] Non-root detected: switching automatically to --user mode ($HOME/.local/share/squadpanel)."
  USER_MODE=1
  if [[ "$INSTALL_DIR" == "/opt/squadpanel" ]]; then
    INSTALL_DIR="$HOME/.local/share/squadpanel"
  fi
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo "[SquadPanel] Error: python3 is required (Python 3.9+ stdlib only, zero pip needed)." >&2
  exit 1
fi

PY_VER="$(python3 -c 'import sys, struct; print(f"{sys.version_info.major}.{sys.version_info.minor} ({struct.calcsize(\"P\")*8}-bit)")')"
ARCH="$(uname -m)"
echo "[SquadPanel] Installing on Linux $ARCH · Python $PY_VER -> $INSTALL_DIR"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mkdir -p "$INSTALL_DIR"

if [[ -n "$SOURCE" && "$SOURCE" =~ ^https?:// ]]; then
  if command -v git >/dev/null 2>&1; then
    if [[ -d "$INSTALL_DIR/.git" ]]; then
      git -C "$INSTALL_DIR" pull --ff-only
    else
      git clone --depth 1 "$SOURCE" "$INSTALL_DIR"
    fi
  else
    echo "[SquadPanel] Error: git is required when installing from a remote repository URL." >&2
    exit 1
  fi
else
  SRC_DIR="${SOURCE:-$SCRIPT_DIR}"
  if [[ ! -f "$SRC_DIR/squadpanel.py" ]]; then
    echo "[SquadPanel] Error: squadpanel.py not found in $SRC_DIR (pass --from <dir|git-url>)." >&2
    exit 1
  fi
  if [[ "$(realpath "$SRC_DIR")" != "$(realpath "$INSTALL_DIR")" ]]; then
    cp -a "$SRC_DIR/squadpanel.py" "$SRC_DIR/core" "$SRC_DIR/web" "$SRC_DIR/plugins" "$INSTALL_DIR/"
    [[ -d "$SRC_DIR/deploy" ]] && cp -a "$SRC_DIR/deploy" "$INSTALL_DIR/"
    [[ -f "$SRC_DIR/uninstall.sh" ]] && cp -a "$SRC_DIR/uninstall.sh" "$INSTALL_DIR/"
  fi
fi

# Generate or update config.json safely via python3 stdlib
python3 - "$INSTALL_DIR" "$HOST" "$PORT" "$NODE_NAME" "$AGENT_ONLY" "$NO_AUTH" <<'PY'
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
if not raw.get("api_key"):
    raw["api_key"] = f"sp_{secrets.token_urlsafe(24)}"

cfg_path.write_text(json.dumps(raw, indent=2) + "\n", encoding="utf-8")
os.chmod(cfg_path, 0o600)
(install_dir / "data").mkdir(exist_ok=True)
PY

EXTRA_ARGS=""
[[ "$AGENT_ONLY" -eq 1 ]] && EXTRA_ARGS="$EXTRA_ARGS --agent-only"
[[ "$NO_AUTH" -eq 1 ]] && EXTRA_ARGS="$EXTRA_ARGS --no-auth"

# Register with master if --join + --token were supplied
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
    print("[SquadPanel] Paired successfully with master:", master_url)
PY
fi

# Install systemd unit (system or user)
if command -v systemctl >/dev/null 2>&1; then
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
    echo "[SquadPanel] User systemd service installed: $UNIT_FILE"
  else
    UNIT_FILE="/etc/systemd/system/squadpanel.service"
    cat >"$UNIT_FILE" <<EOF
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
    systemctl daemon-reload
    systemctl enable --now squadpanel.service
    echo "[SquadPanel] System service installed & started: $UNIT_FILE"
  fi
else
  echo "[SquadPanel] systemd not detected. Start manually with:"
  echo "  python3 $INSTALL_DIR/squadpanel.py$EXTRA_ARGS"
fi

API_KEY="$(python3 -c "import json; print(json.load(open('$INSTALL_DIR/config.json'))['api_key'])")"
LOCAL_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
LOCAL_IP="${LOCAL_IP:-127.0.0.1}"

echo ""
echo "============================================"
echo " SquadPanel ready!"
if [[ "$AGENT_ONLY" -eq 0 ]]; then
  echo " UI      : http://$LOCAL_IP:$PORT/ui/"
fi
echo " API     : http://$LOCAL_IP:$PORT/api/health"
echo " Node    : $NODE_NAME"
if [[ "$NO_AUTH" -eq 0 ]]; then
  echo " API Key : $API_KEY"
fi
echo "============================================"

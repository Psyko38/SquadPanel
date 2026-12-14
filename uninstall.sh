#!/usr/bin/env bash
# SquadPanel — Clean uninstaller (system or --user mode)
set -euo pipefail

INSTALL_DIR="/opt/squadpanel"
USER_MODE=0
PURGE_DATA=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dir) INSTALL_DIR="$2"; shift 2 ;;
    --user) USER_MODE=1; shift ;;
    --purge-data) PURGE_DATA=1; shift ;;
    -h|--help)
      echo "Usage: bash uninstall.sh [--dir /opt/squadpanel] [--user] [--purge-data]"
      exit 0
      ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

if [[ "$USER_MODE" -eq 0 && "$(id -u)" -ne 0 ]]; then
  USER_MODE=1
fi
if [[ "$USER_MODE" -eq 1 && "$INSTALL_DIR" == "/opt/squadpanel" ]]; then
  INSTALL_DIR="$HOME/.local/share/squadpanel"
fi

if command -v systemctl >/dev/null 2>&1; then
  if [[ "$USER_MODE" -eq 1 ]]; then
    systemctl --user disable --now squadpanel-update.timer 2>/dev/null || true
    systemctl --user disable --now squadpanel.service 2>/dev/null || true
    rm -f "$HOME/.config/systemd/user/squadpanel.service" \
          "$HOME/.config/systemd/user/squadpanel-update.service" \
          "$HOME/.config/systemd/user/squadpanel-update.timer"
    systemctl --user daemon-reload 2>/dev/null || true
  else
    systemctl disable --now squadpanel-update.timer 2>/dev/null || true
    systemctl disable --now squadpanel.service 2>/dev/null || true
    rm -f /etc/systemd/system/squadpanel.service \
          /etc/systemd/system/squadpanel-update.service \
          /etc/systemd/system/squadpanel-update.timer
    systemctl daemon-reload 2>/dev/null || true
  fi
fi

if [[ -d "$INSTALL_DIR" ]]; then
  if [[ "$PURGE_DATA" -eq 1 ]]; then
    rm -rf "$INSTALL_DIR"
    echo "[SquadPanel] Removed $INSTALL_DIR (including config & data)."
  else
    rm -rf "$INSTALL_DIR/core" "$INSTALL_DIR/web" "$INSTALL_DIR/plugins" "$INSTALL_DIR/store" "$INSTALL_DIR/deploy" "$INSTALL_DIR/squadpanel.py" "$INSTALL_DIR/install.sh" "$INSTALL_DIR/.version"
    echo "[SquadPanel] Removed application files in $INSTALL_DIR (kept data/ and config.json; pass --purge-data to delete all)."
  fi
else
  echo "[SquadPanel] Directory not found: $INSTALL_DIR"
fi

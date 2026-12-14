#!/usr/bin/env python3
"""Generate store/catalog.json from all plugins/*/plugin.json manifests."""

from __future__ import annotations

import json
from pathlib import Path


REPO_ROOT = Path(__file__).resolve().parent.parent
PLUGINS_DIR = REPO_ROOT / "plugins"
CATALOG_PATH = REPO_ROOT / "store" / "catalog.json"

DEFAULT_REPO = "Psyko38/SquadPanel"
DEFAULT_BRANCH = "main"

META_BY_ID = {
    "processes": ("Système", "cpu"),
    "systemd-services": ("Système", "activity"),
    "journal-logs": ("Système", "file-text"),
    "sensors-temp": ("Système", "thermometer"),
    "cron-timers": ("Système", "clock"),
    "disks-smart": ("Système", "hard-drive"),
    "packages-updates": ("Système", "package"),
    "metrics-alerts": ("Supervision", "bar-chart-2"),
    "ports-network": ("Réseau", "network"),
    "ssl-domains": ("Réseau", "lock"),
    "firewall-security": ("Sécurité", "flame"),
    "users-ssh": ("Sécurité", "users"),
    "web-shell": ("Outils", "terminal"),
    "file-explorer": ("Outils", "folder"),
    "quick-notes": ("Outils", "sticky-note"),
    "script-runner": ("Outils", "play"),
    "example-starter": ("Développement", "zap"),
}


def build_catalog(repo: str = DEFAULT_REPO, branch: str = DEFAULT_BRANCH) -> dict:
    plugins = []
    for entry in sorted(PLUGINS_DIR.iterdir()):
        manifest_path = entry / "plugin.json"
        if not entry.is_dir() or not manifest_path.is_file():
            continue
        m = json.loads(manifest_path.read_text(encoding="utf-8"))
        pid = str(m.get("id") or entry.name)
        category, icon = META_BY_ID.get(pid, ("Outils", "box"))
        plugins.append(
            {
                "id": pid,
                "name": str(m.get("name") or pid),
                "version": str(m.get("version") or "1.0.0"),
                "description": str(m.get("description") or ""),
                "author": str(m.get("author") or "SquadPanel"),
                "category": category,
                "icon": icon,
                "capabilities": list(m.get("capabilities") or []),
                "path": f"plugins/{pid}",
                "url": f"https://github.com/{repo}/tree/{branch}/plugins/{pid}",
            }
        )
    return {
        "format": "squadpanel-store-v1",
        "repo": repo,
        "branch": branch,
        "plugins": plugins,
    }


def main() -> int:
    CATALOG_PATH.parent.mkdir(parents=True, exist_ok=True)
    catalog = build_catalog()
    CATALOG_PATH.write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Generated {CATALOG_PATH} with {len(catalog['plugins'])} plugin(s).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

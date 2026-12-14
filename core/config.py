"""Configuration management for SquadPanel Core."""

from __future__ import annotations

import json
import os
import secrets
import socket
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any


@dataclass
class CoreConfig:
    host: str = "0.0.0.0"
    port: int = 8080
    node_name: str = field(default_factory=socket.gethostname)
    api_key: str = ""
    require_auth: bool = True
    ui_root: str = "/ui"
    api_root: str = "/api"
    plugins_dir: str = "plugins"
    data_dir: str = "data"
    sample_interval: float = 2.0
    remote_timeout: float = 3.0
    cors_origins: str = "*"
    agent_only: bool = False
    tls_cert: str = ""
    tls_key: str = ""
    plugin_store_repo: str = "Psyko38/SquadPanel"
    plugin_store_branch: str = "main"
    plugin_store_token: str = ""

    # Resolved absolute paths (not serialized)
    base_dir: Path = field(default_factory=lambda: Path.cwd(), repr=False)
    config_file: Path | None = field(default=None, repr=False)

    @property
    def plugins_path(self) -> Path:
        p = Path(self.plugins_dir)
        return p if p.is_absolute() else (self.base_dir / p).resolve()

    @property
    def data_path(self) -> Path:
        p = Path(self.data_dir)
        return p if p.is_absolute() else (self.base_dir / p).resolve()

    @property
    def web_path(self) -> Path:
        return (self.base_dir / "web").resolve()

    def to_dict(self) -> dict[str, Any]:
        return {
            "host": self.host,
            "port": self.port,
            "node_name": self.node_name,
            "api_key": self.api_key,
            "require_auth": self.require_auth,
            "ui_root": self.ui_root,
            "api_root": self.api_root,
            "plugins_dir": self.plugins_dir,
            "data_dir": self.data_dir,
            "sample_interval": self.sample_interval,
            "remote_timeout": self.remote_timeout,
            "cors_origins": self.cors_origins,
            "agent_only": self.agent_only,
            "tls_cert": self.tls_cert,
            "tls_key": self.tls_key,
            "plugin_store_repo": self.plugin_store_repo,
            "plugin_store_branch": self.plugin_store_branch,
            "plugin_store_token": self.plugin_store_token,
        }


def _normalize_root(prefix: str, default: str) -> str:
    val = (prefix or default).strip()
    if not val.startswith("/"):
        val = "/" + val
    val = val.rstrip("/")
    return val or default


def load_config(
    base_dir: Path,
    config_file: Path | None = None,
    cli_overrides: dict[str, Any] | None = None,
) -> CoreConfig:
    """Load config.json (creating it on first run with a generated API key)."""
    cfg_path = config_file or (base_dir / "config.json")
    raw: dict[str, Any] = {}
    created = False

    if cfg_path.exists():
        with cfg_path.open("r", encoding="utf-8") as f:
            raw = json.load(f)
    else:
        created = True

    cfg = CoreConfig(
        host=str(raw.get("host", "0.0.0.0")),
        port=int(raw.get("port", 8080)),
        node_name=str(raw.get("node_name") or socket.gethostname()),
        api_key=str(raw.get("api_key") or ""),
        require_auth=bool(raw.get("require_auth", True)),
        ui_root=_normalize_root(str(raw.get("ui_root", "/ui")), "/ui"),
        api_root=_normalize_root(str(raw.get("api_root", "/api")), "/api"),
        plugins_dir=str(raw.get("plugins_dir", "plugins")),
        data_dir=str(raw.get("data_dir", "data")),
        sample_interval=float(raw.get("sample_interval", 2.0)),
        remote_timeout=float(raw.get("remote_timeout", 3.0)),
        cors_origins=str(raw.get("cors_origins", "*")),
        agent_only=bool(raw.get("agent_only", False)),
        tls_cert=str(raw.get("tls_cert", "")),
        tls_key=str(raw.get("tls_key", "")),
        plugin_store_repo=str(raw.get("plugin_store_repo") or "Psyko38/SquadPanel"),
        plugin_store_branch=str(raw.get("plugin_store_branch") or "main"),
        plugin_store_token=str(raw.get("plugin_store_token") or ""),
        base_dir=base_dir.resolve(),
        config_file=cfg_path.resolve(),
    )

    if not cfg.api_key:
        cfg.api_key = f"sp_{secrets.token_urlsafe(24)}"
        created = True

    if cli_overrides:
        if cli_overrides.get("host"):
            cfg.host = str(cli_overrides["host"])
        if cli_overrides.get("port") is not None:
            cfg.port = int(cli_overrides["port"])
        if cli_overrides.get("node_name"):
            cfg.node_name = str(cli_overrides["node_name"])
        if cli_overrides.get("no_auth"):
            cfg.require_auth = False
        if cli_overrides.get("agent_only"):
            cfg.agent_only = True
        if cli_overrides.get("tls_cert"):
            cfg.tls_cert = str(cli_overrides["tls_cert"])
        if cli_overrides.get("tls_key"):
            cfg.tls_key = str(cli_overrides["tls_key"])

    if cfg.ui_root == cfg.api_root:
        raise ValueError(f"ui_root and api_root must differ (both are '{cfg.ui_root}')")

    cfg.data_path.mkdir(parents=True, exist_ok=True)
    cfg.plugins_path.mkdir(parents=True, exist_ok=True)

    if created and not cfg_path.exists():
        save_config(cfg, cfg_path)

    return cfg


def save_config(cfg: CoreConfig, config_file: Path | None = None) -> None:
    target = config_file or cfg.config_file or (cfg.base_dir / "config.json")
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open("w", encoding="utf-8") as f:
        json.dump(cfg.to_dict(), f, indent=2)
        f.write("\n")
    try:
        os.chmod(target, 0o600)
    except OSError:
        pass

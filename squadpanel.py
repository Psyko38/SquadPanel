#!/usr/bin/env python3
"""SquadPanel Core — Native Linux multi-server dashboard (no Docker, 32-bit & 64-bit)."""

from __future__ import annotations

import argparse
import json
import logging
import signal
import socket
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from core import __version__
from core.config import load_config
from core.nodes import NodeManager
from core.plugins import PluginManager
from core.server import SquadPanelServer
from core.telemetry import TelemetrySampler


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="squadpanel",
        description="SquadPanel Core: lightweight Linux server dashboard with dual /ui & /api roots and plugins.",
    )
    parser.add_argument("--host", help="Bind address (default from config.json or 0.0.0.0)")
    parser.add_argument("--port", type=int, help="Port shared by UI and API roots (default 8080)")
    parser.add_argument("--name", dest="node_name", help="Display name for this server node")
    parser.add_argument("--config", type=Path, help="Path to config.json")
    parser.add_argument("--no-auth", action="store_true", help="Disable API key requirement")
    parser.add_argument("--agent-only", action="store_true", help="Serve /api only (disable /ui for lightweight remote nodes)")
    parser.add_argument("--tls-cert", help="Path to PEM TLS certificate (enables native HTTPS)")
    parser.add_argument("--tls-key", help="Path to PEM TLS private key")
    parser.add_argument("--join", dest="join_url", help="Master SquadPanel URL to pair with automatically")
    parser.add_argument("--token", dest="join_token", help="One-time pairing token from master server")
    parser.add_argument("--advertise-url", help="Explicit URL this node advertises when joining a master")
    parser.add_argument("--verbose", action="store_true", help="Enable debug request logging")
    return parser.parse_args()


def _detect_local_ip(master_url: str) -> str:
    try:
        parsed = urllib.parse.urlparse(master_url)
        host = parsed.hostname or "1.1.1.1"
        port = parsed.port or (443 if parsed.scheme == "https" else 80)
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect((host, port))
            return sock.getsockname()[0]
    except OSError:
        return "127.0.0.1"


def _perform_pairing(master_url: str, token: str, cfg: object, advertise_url: str | None) -> None:
    scheme = "https" if (cfg.tls_cert and cfg.tls_key) else "http"
    if not advertise_url:
        ip = _detect_local_ip(master_url) if cfg.host in ("0.0.0.0", "::", "") else cfg.host
        advertise_url = f"{scheme}://{ip}:{cfg.port}"
    claim_url = master_url.rstrip("/") + "/api/pairing/claim"
    payload = json.dumps(
        {
            "token": token,
            "name": cfg.node_name,
            "url": advertise_url,
            "api_key": cfg.api_key if cfg.require_auth else "",
            "api_root": cfg.api_root,
            "tags": ["agent"] if cfg.agent_only else ["paired"],
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        claim_url,
        data=payload,
        method="POST",
        headers={"Content-Type": "application/json"},
    )
    host = (urllib.parse.urlparse(claim_url).hostname or "").lower()
    opener = (
        urllib.request.build_opener(urllib.request.ProxyHandler({}))
        if host in ("127.0.0.1", "localhost", "::1")
        else urllib.request.build_opener()
    )
    try:
        with opener.open(req, timeout=8.0) as resp:
            data = json.loads(resp.read().decode("utf-8") or "{}")
            print(f"  Paired   : registered on {master_url} as '{data.get('node', {}).get('name', cfg.node_name)}' ({advertise_url})")
    except (urllib.error.URLError, urllib.error.HTTPError, OSError, json.JSONDecodeError) as e:
        print(f"  Pairing  : FAILED ({e})", file=sys.stderr)


def main() -> int:
    args = parse_args()
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )

    base_dir = Path(__file__).resolve().parent
    cfg = load_config(
        base_dir=base_dir,
        config_file=args.config,
        cli_overrides={
            "host": args.host,
            "port": args.port,
            "node_name": args.node_name,
            "no_auth": args.no_auth,
            "agent_only": args.agent_only,
            "tls_cert": args.tls_cert,
            "tls_key": args.tls_key,
        },
    )

    telemetry = TelemetrySampler(interval=cfg.sample_interval)
    telemetry.start()
    nodes = NodeManager(data_dir=cfg.data_path, timeout=cfg.remote_timeout)
    plugins = PluginManager(plugins_dir=cfg.plugins_path, data_dir=cfg.data_path, core_config=cfg)
    loaded = plugins.discover_and_load()

    server = SquadPanelServer(cfg, telemetry, nodes, plugins)

    def _shutdown(signum: int, _frame: object) -> None:
        logging.getLogger("squadpanel").info("Shutting down (signal %d)...", signum)
        telemetry.stop()
        raise SystemExit(0)

    signal.signal(signal.SIGINT, _shutdown)
    signal.signal(signal.SIGTERM, _shutdown)

    scheme = "https" if (cfg.tls_cert and cfg.tls_key) else "http"
    bound_port = server.server_address[1]
    display_host = "127.0.0.1" if cfg.host == "0.0.0.0" else cfg.host
    print(f"SquadPanel Core v{__version__} started on {cfg.host}:{bound_port}")
    if cfg.agent_only:
        print("  UI  root : DISABLED (--agent-only)")
    else:
        print(f"  UI  root : {scheme}://{display_host}:{bound_port}{cfg.ui_root}/")
    print(f"  API root : {scheme}://{display_host}:{bound_port}{cfg.api_root}/")
    print(f"  Node     : {cfg.node_name}")
    print(f"  Plugins  : {len(loaded)} discovered ({sum(1 for p in loaded if p.enabled)} enabled)")
    if cfg.require_auth:
        print(f"  API Key  : {cfg.api_key}")
    else:
        print("  Auth     : DISABLED (--no-auth)")

    if args.join_url and args.join_token:
        _perform_pairing(args.join_url, args.join_token, cfg, args.advertise_url)

    try:
        server.serve_forever()
    except (KeyboardInterrupt, SystemExit):
        pass
    finally:
        telemetry.stop()
        server.server_close()

    return 0


if __name__ == "__main__":
    sys.exit(main())

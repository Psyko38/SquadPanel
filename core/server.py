"""Dual-root HTTP server (UI root + API root on the same port) for SquadPanel Core."""

from __future__ import annotations

import hmac
import json
import logging
import mimetypes
import secrets
import ssl
import threading
import time
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

from core import __version__
from core.config import CoreConfig, save_config
from core.nodes import NodeManager
from core.plugins import PluginManager, PluginRequest
from core.telemetry import TelemetrySampler

logger = logging.getLogger("squadpanel.server")

MAX_BODY_BYTES = 2 * 1024 * 1024  # 2 MiB


class SquadPanelServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True

    def __init__(
        self,
        config: CoreConfig,
        telemetry: TelemetrySampler,
        nodes: NodeManager,
        plugins: PluginManager,
    ) -> None:
        self.config = config
        self.telemetry = telemetry
        self.nodes = nodes
        self.plugins = plugins
        self._pair_lock = threading.Lock()
        self._pairing_tokens: dict[str, float] = {}
        super().__init__((config.host, config.port), SquadPanelRequestHandler)
        if config.tls_cert and config.tls_key:
            ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            ctx.load_cert_chain(certfile=config.tls_cert, keyfile=config.tls_key)
            self.socket = ctx.wrap_socket(self.socket, server_side=True)

    def create_pairing_token(self, ttl_sec: int = 600) -> tuple[str, int]:
        token = f"pair_{secrets.token_urlsafe(18)}"
        now = time.time()
        with self._pair_lock:
            self._pairing_tokens = {k: exp for k, exp in self._pairing_tokens.items() if exp > now}
            self._pairing_tokens[token] = now + ttl_sec
        return token, ttl_sec

    def consume_pairing_token(self, token: str) -> bool:
        now = time.time()
        with self._pair_lock:
            self._pairing_tokens = {k: exp for k, exp in self._pairing_tokens.items() if exp > now}
            exp = self._pairing_tokens.pop(token, None)
        return exp is not None and exp > now

    def handle_error(self, request: Any, client_address: Any) -> None:
        import sys

        exc = sys.exc_info()[1]
        if isinstance(exc, (ConnectionResetError, BrokenPipeError, ConnectionAbortedError, TimeoutError)):
            logger.debug("Client %s disconnected (%s)", client_address, exc)
            return
        super().handle_error(request, client_address)


class SquadPanelRequestHandler(BaseHTTPRequestHandler):
    server: SquadPanelServer  # type: ignore[assignment]
    protocol_version = "HTTP/1.1"
    timeout = 15.0

    def handle_one_request(self) -> None:
        try:
            super().handle_one_request()
        except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError, TimeoutError):
            self.close_connection = True

    def log_message(self, format: str, *args: Any) -> None:
        logger.debug("%s - %s", self.address_string(), format % args)

    # ---- HTTP Verb Entrypoints ----

    def do_OPTIONS(self) -> None:
        self.send_response(HTTPStatus.NO_CONTENT)
        self._send_cors_headers()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:
        self._dispatch("GET")

    def do_POST(self) -> None:
        self._dispatch("POST")

    def do_PUT(self) -> None:
        self._dispatch("PUT")

    def do_DELETE(self) -> None:
        self._dispatch("DELETE")

    def do_PATCH(self) -> None:
        self._dispatch("PATCH")

    # ---- Root Router (/ui vs /api) ----

    def _dispatch(self, method: str) -> None:
        parsed = urlparse(self.path)
        raw_path = unquote(parsed.path)
        query = parse_qs(parsed.query)
        cfg = self.server.config

        # Bare root redirects to UI root (or reports agent-only status)
        if raw_path == "/":
            if cfg.agent_only:
                self._send_json(
                    HTTPStatus.OK,
                    {
                        "name": "SquadPanel Core (agent-only)",
                        "version": __version__,
                        "mode": "agent-only",
                        "api_root": f"{cfg.api_root}/",
                    },
                )
                return
            self.send_response(HTTPStatus.FOUND)
            self.send_header("Location", f"{cfg.ui_root}/")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        # Root 1: API (/api or /api/...)
        if raw_path == cfg.api_root or raw_path.startswith(cfg.api_root + "/"):
            subpath = raw_path[len(cfg.api_root):] or "/"
            self._handle_api(method, subpath, query, parsed.query)
            return

        # Root 2: UI (/ui or /ui/...)
        if not cfg.agent_only and (raw_path == cfg.ui_root or raw_path.startswith(cfg.ui_root + "/")):
            if raw_path == cfg.ui_root:
                self.send_response(HTTPStatus.FOUND)
                self.send_header("Location", f"{cfg.ui_root}/")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            subpath = raw_path[len(cfg.ui_root):]
            self._handle_ui(method, subpath)
            return

        self._send_json(
            HTTPStatus.NOT_FOUND,
            {
                "error": "Not found",
                "roots": {"ui": f"{cfg.ui_root}/", "api": f"{cfg.api_root}/"},
            },
        )

    # ---- UI Root Handler ----

    def _handle_ui(self, method: str, subpath: str) -> None:
        if method != "GET":
            self._send_json(HTTPStatus.METHOD_NOT_ALLOWED, {"error": "UI root accepts GET only"})
            return

        cfg = self.server.config
        rel = subpath.lstrip("/")

        # Plugin static assets: /ui/plugins/<plugin_id>/<asset_path>
        if rel.startswith("plugins/"):
            parts = rel.split("/", 2)
            if len(parts) == 3:
                _, plugin_id, asset_rel = parts
                asset = self.server.plugins.resolve_frontend_asset(plugin_id, asset_rel)
                if asset:
                    self._serve_file(asset)
                    return
            self._send_text(HTTPStatus.NOT_FOUND, "Plugin asset not found")
            return

        # Core UI files
        if not rel or rel == "index.html":
            self._serve_index_html()
            return

        if ".." in Path(rel).parts:
            self._send_text(HTTPStatus.FORBIDDEN, "Forbidden")
            return

        candidate = (cfg.web_path / rel).resolve()
        try:
            candidate.relative_to(cfg.web_path)
        except ValueError:
            self._send_text(HTTPStatus.FORBIDDEN, "Forbidden")
            return

        if candidate.is_file():
            self._serve_file(candidate)
            return

        # SPA fallback to index.html for client-side routes
        self._serve_index_html()

    def _serve_index_html(self) -> None:
        cfg = self.server.config
        index_path = cfg.web_path / "index.html"
        if not index_path.is_file():
            self._send_text(HTTPStatus.INTERNAL_SERVER_ERROR, "UI index.html missing")
            return
        html = index_path.read_text(encoding="utf-8")
        # Inject runtime root config so the UI works even if ui_root/api_root are customized
        boot_json = json.dumps(
            {
                "uiRoot": cfg.ui_root,
                "apiRoot": cfg.api_root,
                "version": __version__,
                "requireAuth": cfg.require_auth,
                "nodeName": cfg.node_name,
            }
        )
        html = html.replace("__SQUADPANEL_BOOT__", boot_json)
        data = html.encode("utf-8")
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _serve_file(self, file_path: Path) -> None:
        mime, _ = mimetypes.guess_type(str(file_path))
        if file_path.suffix == ".js":
            mime = "application/javascript; charset=utf-8"
        elif file_path.suffix == ".css":
            mime = "text/css; charset=utf-8"
        elif mime is None:
            mime = "application/octet-stream"

        data = file_path.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    # ---- API Root Handler ----

    def _is_authorized(self) -> bool:
        cfg = self.server.config
        if not cfg.require_auth:
            return True
        auth = self.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            token = auth[7:].strip()
            if hmac.compare_digest(token, cfg.api_key):
                return True
        x_key = self.headers.get("X-API-Key", "").strip()
        if x_key and hmac.compare_digest(x_key, cfg.api_key):
            return True
        return False

    def _read_body(self) -> bytes:
        raw_len = self.headers.get("Content-Length")
        if not raw_len:
            return b""
        try:
            length = int(raw_len)
        except ValueError:
            return b""
        if length < 0 or length > MAX_BODY_BYTES:
            raise ValueError("Request body too large")
        return self.rfile.read(length) if length > 0 else b""

    def _local_snapshot(self) -> dict[str, Any]:
        cfg = self.server.config
        info = self.server.telemetry.get_info(cfg.node_name, __version__)
        metrics = self.server.telemetry.get_metrics()
        metrics["plugins"] = self.server.plugins.collect_plugin_metrics()
        plugins = self.server.plugins.list_plugins(cfg.ui_root, cfg.api_root)
        return {
            "id": "local",
            "name": cfg.node_name,
            "url": f"http://{self.headers.get('Host', f'localhost:{cfg.port}')}",
            "api_root": cfg.api_root,
            "tags": ["local"],
            "has_api_key": True,
            "local": True,
            "status": "online",
            "latency_ms": 0.0,
            "info": info,
            "metrics": metrics,
            "plugins": plugins,
            "error": None,
        }

    def _handle_api(
        self, method: str, subpath: str, query: dict[str, list[str]], raw_query: str = ""
    ) -> None:
        cfg = self.server.config
        clean = "/" + subpath.strip("/") if subpath.strip("/") else "/"

        # Public health check
        if method == "GET" and clean == "/health":
            self._send_json(
                HTTPStatus.OK,
                {
                    "status": "ok",
                    "name": "SquadPanel Core",
                    "version": __version__,
                    "require_auth": cfg.require_auth,
                    "agent_only": cfg.agent_only,
                },
            )
            return

        # One-time pairing claim (authenticated by short-lived token, no master API key needed)
        if method == "POST" and clean == "/pairing/claim":
            try:
                payload = json.loads(self._read_body().decode("utf-8") or "{}")
            except (ValueError, json.JSONDecodeError) as e:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
                return
            token = str(payload.get("token") or "").strip()
            if not token or not self.server.consume_pairing_token(token):
                self._send_json(HTTPStatus.UNAUTHORIZED, {"error": "Invalid or expired pairing token"})
                return
            try:
                node = self.server.nodes.upsert_node(
                    {
                        "name": payload.get("name"),
                        "url": payload.get("url"),
                        "api_key": payload.get("api_key", ""),
                        "api_root": payload.get("api_root", "/api"),
                        "tags": payload.get("tags") or ["paired"],
                    }
                )
            except ValueError as e:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
                return
            self._send_json(HTTPStatus.CREATED, {"paired": True, "node": node})
            return

        # Auth check
        if not self._is_authorized():
            self._send_json(
                HTTPStatus.UNAUTHORIZED,
                {"error": "Unauthorized. Provide 'Authorization: Bearer <api_key>' header."},
            )
            return

        if method == "POST" and clean == "/pairing/create":
            token, ttl = self.server.create_pairing_token()
            scheme = "https" if (cfg.tls_cert and cfg.tls_key) else "http"
            host_hdr = self.headers.get("Host", f"127.0.0.1:{cfg.port}")
            master_url = f"{scheme}://{host_hdr}"
            repo = (cfg.plugin_store_repo or "Psyko38/SquadPanel").strip("/")
            branch = (cfg.plugin_store_branch or "main").strip()
            raw_install = f"https://raw.githubusercontent.com/{repo}/{branch}/install.sh"
            self._send_json(
                HTTPStatus.OK,
                {
                    "token": token,
                    "expires_in": ttl,
                    "master_url": master_url,
                    "join_cmd": f"python3 squadpanel.py --agent-only --join {master_url} --token {token}",
                    "install_cmd": f"curl -fsSL {raw_install} | sudo bash -s -- --agent-only --join {master_url} --token {token}",
                },
            )
            return

        if method == "GET" and clean == "/auth/check":
            self._send_json(HTTPStatus.OK, {"authenticated": True, "node_name": cfg.node_name})
            return

        # Core server info & metrics
        if method == "GET" and clean == "/info":
            self._send_json(
                HTTPStatus.OK, self.server.telemetry.get_info(cfg.node_name, __version__)
            )
            return

        if method == "GET" and clean == "/metrics":
            metrics = self.server.telemetry.get_metrics()
            metrics["plugins"] = self.server.plugins.collect_plugin_metrics()
            self._send_json(HTTPStatus.OK, metrics)
            return

        if method == "GET" and clean == "/snapshot":
            snap = self._local_snapshot()
            self._send_json(
                HTTPStatus.OK,
                {
                    "info": snap["info"],
                    "metrics": snap["metrics"],
                    "plugins": snap["plugins"],
                },
            )
            return

        # Multi-server cluster overview
        if method == "GET" and clean == "/cluster/overview":
            overview = self.server.nodes.fetch_cluster_overview(self._local_snapshot())
            self._send_json(HTTPStatus.OK, {"nodes": overview})
            return

        # Node registry CRUD: /api/nodes and /api/nodes/<id>
        if clean == "/nodes":
            if method == "GET":
                host_hdr = self.headers.get("Host", f"localhost:{cfg.port}")
                nodes = self.server.nodes.list_nodes(cfg.node_name, f"http://{host_hdr}", cfg.api_root)
                self._send_json(HTTPStatus.OK, {"nodes": nodes})
                return
            if method == "POST":
                try:
                    payload = json.loads(self._read_body().decode("utf-8") or "{}")
                    node = self.server.nodes.upsert_node(payload)
                    self._send_json(HTTPStatus.CREATED, {"node": node})
                except (ValueError, json.JSONDecodeError) as e:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
                return

        if clean.startswith("/nodes/"):
            rest = clean[len("/nodes/"):]
            parts = rest.split("/", 2)
            node_id = parts[0]

            # Proxy to remote node: /api/nodes/<node_id>/proxy/<remote_subpath>
            if len(parts) >= 2 and parts[1] == "proxy":
                proxy_sub = "/" + (parts[2] if len(parts) == 3 else "")
                if node_id == "local":
                    # Re-dispatch locally
                    self._handle_api(method, proxy_sub, query, raw_query)
                    return
                node = self.server.nodes.get_node(node_id)
                if not node:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Unknown node '{node_id}'"})
                    return
                try:
                    body = self._read_body() if method in ("POST", "PUT", "PATCH") else None
                except ValueError as e:
                    self._send_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": str(e)})
                    return
                target_sub = f"{proxy_sub}?{raw_query}" if raw_query else proxy_sub
                status, hdrs, data = self.server.nodes.request_remote(
                    node,
                    target_sub,
                    method=method,
                    body=body,
                    content_type=self.headers.get("Content-Type"),
                )
                self.send_response(status)
                self._send_cors_headers()
                self.send_header("Content-Type", hdrs.get("Content-Type", "application/json"))
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return

            if len(parts) == 1 and method == "DELETE":
                try:
                    deleted = self.server.nodes.delete_node(node_id)
                except ValueError as e:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
                    return
                if not deleted:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Unknown node '{node_id}'"})
                    return
                self._send_json(HTTPStatus.OK, {"deleted": node_id})
                return

        # Plugins registry & lifecycle: /api/plugins
        if clean == "/plugins" and method == "GET":
            self._send_json(
                HTTPStatus.OK,
                {"plugins": self.server.plugins.list_plugins(cfg.ui_root, cfg.api_root)},
            )
            return

        if clean == "/plugins/reload" and method == "POST":
            self.server.plugins.discover_and_load()
            self._send_json(
                HTTPStatus.OK,
                {"plugins": self.server.plugins.list_plugins(cfg.ui_root, cfg.api_root)},
            )
            return

        if clean == "/plugins/install" and method == "POST":
            try:
                payload = json.loads(self._read_body().decode("utf-8") or "{}")
                url = str(payload.get("url") or "").strip()
                if not url:
                    raise ValueError("Missing plugin URL")
                plugin = self.server.plugins.install_from_url(
                    url,
                    force=bool(payload.get("force", True)),
                    token=str(payload.get("token") or ""),
                )
                self._send_json(HTTPStatus.CREATED, {"plugin": plugin})
            except (ValueError, json.JSONDecodeError) as e:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
            return

        # Plugin Store catalog & private GitHub repo settings
        if clean == "/store/catalog" and method == "GET":
            refresh = (query.get("refresh") or ["0"])[0] in ("1", "true")
            catalog = self.server.plugins.fetch_store_catalog(refresh=refresh)
            self._send_json(HTTPStatus.OK, catalog)
            return

        if clean == "/store/settings":
            if method == "GET":
                self._send_json(HTTPStatus.OK, self.server.plugins.get_store_settings())
                return
            if method == "POST":
                try:
                    payload = json.loads(self._read_body().decode("utf-8") or "{}")
                    if not isinstance(payload, dict):
                        raise ValueError("Payload must be a JSON object")
                    if "repo" in payload and str(payload["repo"]).strip():
                        repo_val = str(payload["repo"]).strip().strip("/")
                        if "/" not in repo_val:
                            raise ValueError("Le dépôt doit être au format 'owner/repo'")
                        cfg.plugin_store_repo = repo_val
                    if "branch" in payload and str(payload["branch"]).strip():
                        cfg.plugin_store_branch = str(payload["branch"]).strip()
                    if payload.get("clear_token"):
                        cfg.plugin_store_token = ""
                    elif "token" in payload and str(payload["token"]).strip():
                        cfg.plugin_store_token = str(payload["token"]).strip()
                    save_config(cfg)
                    self.server.plugins.clear_store_cache()
                    self._send_json(HTTPStatus.OK, self.server.plugins.get_store_settings())
                except (ValueError, json.JSONDecodeError) as e:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
                return

        if clean == "/plugins/profile":
            if method == "GET":
                self._send_json(HTTPStatus.OK, self.server.plugins.export_profile())
                return
            if method == "POST":
                try:
                    payload = json.loads(self._read_body().decode("utf-8") or "{}")
                    res = self.server.plugins.import_profile(payload)
                    self._send_json(HTTPStatus.OK, res)
                except (ValueError, json.JSONDecodeError) as e:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
                return

        # Plugin toggle, config, uninstall or custom plugin routes: /api/plugins/<plugin_id>/...
        if clean.startswith("/plugins/"):
            rest = clean[len("/plugins/"):]
            parts = rest.split("/", 1)
            plugin_id = parts[0]
            plugin_sub = "/" + parts[1] if len(parts) == 2 else "/"

            if method == "DELETE" and plugin_sub == "/":
                try:
                    removed = self.server.plugins.uninstall_plugin(plugin_id)
                except ValueError as e:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
                    return
                if not removed:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Unknown plugin '{plugin_id}'"})
                    return
                self._send_json(HTTPStatus.OK, {"uninstalled": plugin_id})
                return

            if plugin_sub == "/config":
                if method == "GET":
                    cfg_data = self.server.plugins.get_plugin_config(plugin_id)
                    if not cfg_data:
                        self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Unknown plugin '{plugin_id}'"})
                        return
                    self._send_json(HTTPStatus.OK, cfg_data)
                    return
                if method == "POST":
                    try:
                        payload = json.loads(self._read_body().decode("utf-8") or "{}")
                        updates = payload.get("config", payload) if isinstance(payload, dict) else {}
                        updated = self.server.plugins.set_plugin_config(plugin_id, updates)
                    except (ValueError, json.JSONDecodeError) as e:
                        self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(e)})
                        return
                    if not updated:
                        self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Unknown plugin '{plugin_id}'"})
                        return
                    self._send_json(HTTPStatus.OK, {"plugin": updated})
                    return

            if method == "POST" and plugin_sub in ("/enable", "/disable"):
                updated = self.server.plugins.set_enabled(plugin_id, plugin_sub == "/enable")
                if not updated:
                    self._send_json(HTTPStatus.NOT_FOUND, {"error": f"Unknown plugin '{plugin_id}'"})
                    return
                self._send_json(HTTPStatus.OK, {"plugin": updated})
                return

            try:
                body = self._read_body() if method in ("POST", "PUT", "PATCH") else b""
            except ValueError as e:
                self._send_json(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, {"error": str(e)})
                return

            req = PluginRequest(
                method=method,
                path=plugin_sub,
                query=query,
                headers={k.lower(): v for k, v in self.headers.items()},
                body=body,
            )
            try:
                found, result = self.server.plugins.dispatch_route(plugin_id, method, plugin_sub, req)
            except Exception as e:
                logger.exception("Plugin route error (%s %s)", plugin_id, plugin_sub)
                self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": f"Plugin error: {e}"})
                return

            if found:
                if isinstance(result, tuple) and len(result) == 3 and isinstance(result[0], int):
                    status_code, ctype, raw_body = result
                    out = raw_body.encode("utf-8") if isinstance(raw_body, str) else bytes(raw_body)
                    self.send_response(status_code)
                    self._send_cors_headers()
                    self.send_header("Content-Type", str(ctype))
                    self.send_header("Content-Length", str(len(out)))
                    self.end_headers()
                    self.wfile.write(out)
                elif isinstance(result, tuple) and len(result) == 2 and isinstance(result[0], int):
                    self._send_json(result[0], result[1])
                else:
                    self._send_json(HTTPStatus.OK, result)
                return

        self._send_json(HTTPStatus.NOT_FOUND, {"error": f"API endpoint not found: {method} {clean}"})

    # ---- Response Helpers ----

    def _send_cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", self.server.config.cors_origins)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type, X-API-Key")

    def _send_json(self, status: int, payload: Any) -> None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._send_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _send_text(self, status: int, text: str) -> None:
        data = text.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

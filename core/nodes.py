"""Multi-server node registry, parallel cluster aggregator, and API proxy."""

from __future__ import annotations

import concurrent.futures
import json
import os
import re
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

NODE_ID_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$")


class NodeManager:
    """Manages remote SquadPanel servers and aggregates their /api endpoints."""

    def __init__(self, data_dir: Path, timeout: float = 3.0) -> None:
        self._file = data_dir / "nodes.json"
        self._timeout = timeout
        self._lock = threading.Lock()
        self._nodes: dict[str, dict[str, Any]] = {}
        self._load()

    def _load(self) -> None:
        if not self._file.exists():
            return
        try:
            raw = json.loads(self._file.read_text(encoding="utf-8"))
            if isinstance(raw, list):
                for item in raw:
                    if isinstance(item, dict) and item.get("id"):
                        self._nodes[item["id"]] = item
        except (OSError, json.JSONDecodeError):
            self._nodes = {}

    def _save(self) -> None:
        self._file.parent.mkdir(parents=True, exist_ok=True)
        tmp = self._file.with_suffix(".tmp")
        tmp.write_text(
            json.dumps(list(self._nodes.values()), indent=2) + "\n",
            encoding="utf-8",
        )
        os.replace(tmp, self._file)
        try:
            os.chmod(self._file, 0o600)
        except OSError:
            pass

    @staticmethod
    def _sanitize_node(node: dict[str, Any]) -> dict[str, Any]:
        """Return node metadata without exposing the raw API key."""
        return {
            "id": node["id"],
            "name": node["name"],
            "url": node["url"],
            "api_root": node.get("api_root", "/api"),
            "tags": node.get("tags", []),
            "has_api_key": bool(node.get("api_key")),
            "local": False,
        }

    def list_nodes(self, local_name: str, local_url: str, local_api_root: str) -> list[dict[str, Any]]:
        local_entry = {
            "id": "local",
            "name": local_name,
            "url": local_url,
            "api_root": local_api_root,
            "tags": ["local"],
            "has_api_key": True,
            "local": True,
        }
        with self._lock:
            remotes = [self._sanitize_node(n) for n in self._nodes.values()]
        return [local_entry, *remotes]

    def get_node(self, node_id: str) -> dict[str, Any] | None:
        with self._lock:
            n = self._nodes.get(node_id)
            return dict(n) if n else None

    def upsert_node(self, payload: dict[str, Any]) -> dict[str, Any]:
        node_id = str(payload.get("id", "")).strip()
        name = str(payload.get("name", "")).strip()
        url = str(payload.get("url", "")).strip().rstrip("/")
        api_root = str(payload.get("api_root", "/api")).strip() or "/api"
        if not api_root.startswith("/"):
            api_root = "/" + api_root
        api_root = api_root.rstrip("/")
        api_key = str(payload.get("api_key", "")).strip()
        tags = payload.get("tags", [])
        if isinstance(tags, str):
            tags = [t.strip() for t in tags.split(",") if t.strip()]
        elif isinstance(tags, list):
            tags = [str(t).strip() for t in tags if str(t).strip()]
        else:
            tags = []

        if not node_id:
            # Auto-generate slug from name
            slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", name.lower()).strip("-")[:32]
            node_id = slug or f"node-{int(time.time())}"

        if node_id == "local" or not NODE_ID_RE.match(node_id):
            raise ValueError("Invalid node id (use letters, digits, '-' or '_'; 'local' is reserved)")
        if not name:
            raise ValueError("Node name is required")
        parsed = urlparse(url)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            raise ValueError("Node URL must be a valid http:// or https:// URL")

        with self._lock:
            existing = self._nodes.get(node_id)
            if existing and not api_key:
                api_key = existing.get("api_key", "")
            record = {
                "id": node_id,
                "name": name,
                "url": url,
                "api_root": api_root,
                "api_key": api_key,
                "tags": tags,
            }
            self._nodes[node_id] = record
            self._save()
            return self._sanitize_node(record)

    def delete_node(self, node_id: str) -> bool:
        if node_id == "local":
            raise ValueError("Cannot delete local node")
        with self._lock:
            if node_id not in self._nodes:
                return False
            del self._nodes[node_id]
            self._save()
            return True

    def request_remote(
        self,
        node: dict[str, Any],
        subpath: str,
        method: str = "GET",
        body: bytes | None = None,
        content_type: str | None = None,
    ) -> tuple[int, dict[str, str], bytes]:
        """Forward an HTTP request to a remote SquadPanel node's API root."""
        clean_sub = "/" + subpath.lstrip("/")
        target_url = f"{node['url']}{node.get('api_root', '/api')}{clean_sub}"
        headers = {"Accept": "application/json", "User-Agent": "SquadPanel-Core/0.1"}
        if node.get("api_key"):
            headers["Authorization"] = f"Bearer {node['api_key']}"
        if content_type:
            headers["Content-Type"] = content_type

        req = urllib.request.Request(target_url, data=body, headers=headers, method=method)
        host = urlparse(target_url).hostname or ""
        if host in ("127.0.0.1", "localhost", "::1"):
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        else:
            opener = urllib.request.build_opener()
        try:
            with opener.open(req, timeout=self._timeout) as resp:
                resp_headers = {"Content-Type": resp.headers.get("Content-Type", "application/json")}
                return resp.status, resp_headers, resp.read()
        except urllib.error.HTTPError as e:
            data = e.read() if e.fp else b""
            return e.code, {"Content-Type": e.headers.get("Content-Type", "application/json")}, data
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            err = json.dumps({"error": f"Remote node unreachable: {e}"}).encode("utf-8")
            return 502, {"Content-Type": "application/json"}, err

    def _fetch_remote_snapshot(self, node: dict[str, Any]) -> dict[str, Any]:
        started = time.monotonic()
        status, _, raw = self.request_remote(node, "/snapshot", method="GET")
        latency_ms = round((time.monotonic() - started) * 1000.0, 1)
        meta = self._sanitize_node(node)

        if status == 200:
            try:
                data = json.loads(raw.decode("utf-8"))
                return {
                    **meta,
                    "status": "online",
                    "latency_ms": latency_ms,
                    "info": data.get("info"),
                    "metrics": data.get("metrics"),
                    "plugins": data.get("plugins", []),
                    "error": None,
                }
            except (UnicodeDecodeError, json.JSONDecodeError) as e:
                return {
                    **meta,
                    "status": "error",
                    "latency_ms": latency_ms,
                    "info": None,
                    "metrics": None,
                    "plugins": [],
                    "error": f"Invalid JSON from node: {e}",
                }

        err_msg = f"HTTP {status}"
        try:
            parsed = json.loads(raw.decode("utf-8"))
            if isinstance(parsed, dict) and parsed.get("error"):
                err_msg = str(parsed["error"])
        except Exception:
            pass

        return {
            **meta,
            "status": "offline" if status == 502 else "error",
            "latency_ms": latency_ms,
            "info": None,
            "metrics": None,
            "plugins": [],
            "error": err_msg,
        }

    def fetch_cluster_overview(self, local_snapshot: dict[str, Any]) -> list[dict[str, Any]]:
        """Return snapshots for local node + all remote nodes in parallel."""
        with self._lock:
            remotes = [dict(n) for n in self._nodes.values()]

        results: list[dict[str, Any]] = [local_snapshot]
        if not remotes:
            return results

        max_workers = min(16, len(remotes))
        with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as pool:
            futures = [pool.submit(self._fetch_remote_snapshot, n) for n in remotes]
            for fut in futures:
                results.append(fut.result())
        return results

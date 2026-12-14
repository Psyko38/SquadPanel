"""End-to-end tests for SquadPanel Core (dual roots, auth, multi-server, full-stack plugins)."""

from __future__ import annotations

import io
import json
import socket
import struct
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from contextlib import redirect_stderr
from pathlib import Path

from core.config import CoreConfig
from core.nodes import NodeManager
from core.plugins import PluginManager
from core.server import SquadPanelServer
from core.telemetry import TelemetrySampler

BASE_DIR = Path(__file__).resolve().parent.parent


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _http_call(
    url: str,
    method: str = "GET",
    token: str | None = None,
    body: dict | None = None,
    follow_redirects: bool = True,
) -> tuple[int, dict[str, str], bytes]:
    headers = {}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"

    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    handlers = [urllib.request.ProxyHandler({})]
    if not follow_redirects:
        handlers.append(_NoRedirect())
    opener = urllib.request.build_opener(*handlers)
    try:
        with opener.open(req, timeout=5) as resp:
            return resp.status, dict(resp.headers), resp.read()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read() if e.fp else b""


class TestSquadPanelCore(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        tmp_path = Path(self._tmp.name)

        self.node_a, self.thread_a, self.port_a = self._spawn_instance(
            name="node-alpha", api_key="key-alpha", data_dir=tmp_path / "data_a"
        )
        self.node_b, self.thread_b, self.port_b = self._spawn_instance(
            name="node-beta", api_key="key-beta", data_dir=tmp_path / "data_b"
        )
        self.base_a = f"http://127.0.0.1:{self.port_a}"
        self.base_b = f"http://127.0.0.1:{self.port_b}"

    def tearDown(self) -> None:
        for srv, thr in ((self.node_a, self.thread_a), (self.node_b, self.thread_b)):
            srv.shutdown()
            srv.telemetry.stop()
            srv.server_close()
            thr.join(timeout=2)
        self._tmp.cleanup()

    def _spawn_instance(
        self, name: str, api_key: str, data_dir: Path
    ) -> tuple[SquadPanelServer, threading.Thread, int]:
        data_dir.mkdir(parents=True, exist_ok=True)
        cfg = CoreConfig(
            host="127.0.0.1",
            port=0,
            node_name=name,
            api_key=api_key,
            require_auth=True,
            ui_root="/ui",
            api_root="/api",
            plugins_dir=str(BASE_DIR / "plugins"),
            data_dir=str(data_dir),
            base_dir=BASE_DIR,
            config_file=data_dir / "config.json",
        )
        telemetry = TelemetrySampler(interval=0.5)
        telemetry.start()
        nodes = NodeManager(data_dir=cfg.data_path, timeout=3.0)
        plugins = PluginManager(plugins_dir=cfg.plugins_path, data_dir=cfg.data_path, core_config=cfg)
        plugins.discover_and_load()
        srv = SquadPanelServer(cfg, telemetry, nodes, plugins)
        port = srv.server_address[1]
        thr = threading.Thread(target=srv.serve_forever, daemon=True)
        thr.start()
        return srv, thr, port

    def test_dual_roots_on_same_port(self) -> None:
        # "/" redirects to "/ui/"
        status, headers, _ = _http_call(f"{self.base_a}/", follow_redirects=False)
        self.assertEqual(status, 302)
        self.assertEqual(headers.get("Location"), "/ui/")

        # UI root serves HTML + static assets + plugin frontend assets
        status, headers, body = _http_call(f"{self.base_a}/ui/")
        self.assertEqual(status, 200)
        self.assertIn("text/html", headers.get("Content-Type", ""))
        self.assertIn("SquadPanel", body.decode("utf-8"))
        self.assertNotIn("__SQUADPANEL_BOOT__", body.decode("utf-8"))

        for asset in ("styles.css", "ui.js", "sdk.js", "app.js", "plugins/example-starter/frontend.js"):
            st, _, _ = _http_call(f"{self.base_a}/ui/{asset}")
            self.assertEqual(st, 200, f"Failed to fetch /ui/{asset}")

        # API root serves JSON on the exact same port
        status, headers, body = _http_call(f"{self.base_a}/api/health")
        self.assertEqual(status, 200)
        self.assertIn("application/json", headers.get("Content-Type", ""))
        self.assertEqual(json.loads(body)["status"], "ok")

    def test_auth_and_telemetry(self) -> None:
        st, _, _ = _http_call(f"{self.base_a}/api/info")
        self.assertEqual(st, 401)

        st, _, body = _http_call(f"{self.base_a}/api/info", token="key-alpha")
        self.assertEqual(st, 200)
        info = json.loads(body)
        self.assertEqual(info["node_name"], "node-alpha")
        self.assertIn(info["bits"], (32, 64))
        self.assertGreaterEqual(info["cpu_cores"], 1)

        st, _, body = _http_call(f"{self.base_a}/api/metrics", token="key-alpha")
        self.assertEqual(st, 200)
        metrics = json.loads(body)
        self.assertIn("cpu", metrics)
        self.assertIn("memory", metrics)
        self.assertIn("disks", metrics)
        self.assertIn("network", metrics)
        # Plugin collector merged into /api/metrics
        self.assertIsInstance(metrics["plugins"]["example-starter"]["process_count"], int)

    def test_multi_server_federation_and_plugin_proxy(self) -> None:
        # Register node-beta inside node-alpha
        st, _, body = _http_call(
            f"{self.base_a}/api/nodes",
            method="POST",
            token="key-alpha",
            body={
                "id": "beta",
                "name": "Serveur Beta",
                "url": self.base_b,
                "api_root": "/api",
                "api_key": "key-beta",
                "tags": ["remote", "test"],
            },
        )
        self.assertEqual(st, 201)
        self.assertEqual(json.loads(body)["node"]["id"], "beta")

        # Cluster overview returns both local and remote online
        st, _, body = _http_call(f"{self.base_a}/api/cluster/overview", token="key-alpha")
        self.assertEqual(st, 200)
        nodes = json.loads(body)["nodes"]
        self.assertEqual(len(nodes), 2)
        by_id = {n["id"]: n for n in nodes}
        self.assertEqual(by_id["local"]["status"], "online")
        self.assertEqual(by_id["beta"]["status"], "online")
        self.assertEqual(by_id["beta"]["info"]["node_name"], "node-beta")

        # Proxy a plugin route call from node-alpha to node-beta
        st, _, body = _http_call(
            f"{self.base_a}/api/nodes/beta/proxy/plugins/example-starter/ping",
            token="key-alpha",
        )
        self.assertEqual(st, 200)
        ping = json.loads(body)
        self.assertTrue(ping["pong"])
        self.assertEqual(ping["plugin"], "example-starter")

        # Delete remote node
        st, _, _ = _http_call(
            f"{self.base_a}/api/nodes/beta", method="DELETE", token="key-alpha"
        )
        self.assertEqual(st, 200)

    def test_plugin_toggle_lifecycle(self) -> None:
        st, _, body = _http_call(
            f"{self.base_a}/api/plugins/example-starter/ping", token="key-alpha"
        )
        self.assertEqual(st, 200)
        self.assertTrue(json.loads(body)["pong"])

        # Disable plugin
        st, _, _ = _http_call(
            f"{self.base_a}/api/plugins/example-starter/disable",
            method="POST",
            token="key-alpha",
        )
        self.assertEqual(st, 200)

        # Route & frontend asset are now 404
        st, _, _ = _http_call(
            f"{self.base_a}/api/plugins/example-starter/ping", token="key-alpha"
        )
        self.assertEqual(st, 404)
        st, _, _ = _http_call(f"{self.base_a}/ui/plugins/example-starter/frontend.js")
        self.assertEqual(st, 404)

        # Re-enable plugin
        st, _, _ = _http_call(
            f"{self.base_a}/api/plugins/example-starter/enable",
            method="POST",
            token="key-alpha",
        )
        self.assertEqual(st, 200)
        st, _, _ = _http_call(
            f"{self.base_a}/api/plugins/example-starter/ping", token="key-alpha"
        )
        self.assertEqual(st, 200)

    def test_abrupt_connection_reset_is_silent(self) -> None:
        buf = io.StringIO()
        with redirect_stderr(buf):
            sock = socket.create_connection(("127.0.0.1", self.port_a), timeout=2)
            # Force immediate TCP RST (SO_LINGER with onoff=1, linger=0)
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("ii", 1, 0))
            sock.close()
            # Follow-up normal request confirms server stays healthy and gave handler time to finish
            st, _, _ = _http_call(f"{self.base_a}/api/health")
            self.assertEqual(st, 200)
        self.assertNotIn("ConnectionResetError", buf.getvalue())
        self.assertNotIn("Traceback", buf.getvalue())

    def test_builtin_plugins_and_remote_query_proxy(self) -> None:
        # Processes plugin (local)
        st, _, body = _http_call(
            f"{self.base_a}/api/plugins/processes/list?sort=mem&limit=10", token="key-alpha"
        )
        self.assertEqual(st, 200)
        procs = json.loads(body)
        self.assertGreater(procs["total"], 0)
        self.assertLessEqual(len(procs["processes"]), 10)

        # Systemd services plugin (local)
        st, _, body = _http_call(
            f"{self.base_a}/api/plugins/systemd-services/units?state=all", token="key-alpha"
        )
        self.assertEqual(st, 200)
        self.assertIn("available", json.loads(body))

        # Journal logs plugin (local + validation)
        st, _, body = _http_call(
            f"{self.base_a}/api/plugins/journal-logs/tail?lines=20", token="key-alpha"
        )
        self.assertEqual(st, 200)
        self.assertIn("source", json.loads(body))

        st, _, _ = _http_call(
            f"{self.base_a}/api/plugins/journal-logs/tail?unit=../bad", token="key-alpha"
        )
        self.assertEqual(st, 400)

        # Verify query string forwarding through multi-server proxy
        st, _, _ = _http_call(
            f"{self.base_a}/api/nodes",
            method="POST",
            token="key-alpha",
            body={
                "id": "beta-q",
                "name": "Beta Query",
                "url": self.base_b,
                "api_key": "key-beta",
            },
        )
        self.assertEqual(st, 201)
        st, _, body = _http_call(
            f"{self.base_a}/api/nodes/beta-q/proxy/plugins/processes/list?sort=pid&limit=5",
            token="key-alpha",
        )
        self.assertEqual(st, 200)
        remote_procs = json.loads(body)
        self.assertEqual(remote_procs["sort"], "pid")
        self.assertLessEqual(len(remote_procs["processes"]), 5)

    def test_extra_plugins_ports_sensors_cron_notes(self) -> None:
        # Ports & Network
        st, _, body = _http_call(
            f"{self.base_a}/api/plugins/ports-network/sockets", token="key-alpha"
        )
        self.assertEqual(st, 200)
        ports_data = json.loads(body)
        self.assertGreaterEqual(ports_data["listening_count"], 1)

        # Sensors & Temp
        st, _, body = _http_call(
            f"{self.base_a}/api/plugins/sensors-temp/readings", token="key-alpha"
        )
        self.assertEqual(st, 200)
        self.assertIn("sensors", json.loads(body))

        # Cron & Timers
        st, _, body = _http_call(
            f"{self.base_a}/api/plugins/cron-timers/list", token="key-alpha"
        )
        self.assertEqual(st, 200)
        cron_data = json.loads(body)
        self.assertIn("crons", cron_data)
        self.assertIn("timers", cron_data)

        # Quick Notes CRUD (POST -> GET -> DELETE)
        st, _, body = _http_call(
            f"{self.base_a}/api/plugins/quick-notes/items",
            method="POST",
            token="key-alpha",
            body={"title": "Runbook", "body": "Restart nginx"},
        )
        self.assertEqual(st, 201)
        note_id = json.loads(body)["note"]["id"]

        st, _, body = _http_call(
            f"{self.base_a}/api/plugins/quick-notes/items", token="key-alpha"
        )
        self.assertEqual(st, 200)
        self.assertEqual(len(json.loads(body)["notes"]), 1)

        st, _, _ = _http_call(
            f"{self.base_a}/api/plugins/quick-notes/items?id={note_id}",
            method="DELETE",
            token="key-alpha",
        )
        self.assertEqual(st, 200)

    def test_file_explorer_plugin_full_lifecycle(self) -> None:
        from urllib.parse import quote

        sandbox = Path(self._tmp.name) / "fs_test"
        sandbox.mkdir()

        # List sandbox directory
        st, _, body = _http_call(
            f"{self.base_a}/api/plugins/file-explorer/list?path={quote(str(sandbox))}",
            token="key-alpha",
        )
        self.assertEqual(st, 200)
        self.assertEqual(json.loads(body)["total"], 0)

        # Create folder
        st, _, _ = _http_call(
            f"{self.base_a}/api/plugins/file-explorer/mkdir",
            method="POST",
            token="key-alpha",
            body={"path": str(sandbox), "name": "configs"},
        )
        self.assertEqual(st, 201)

        # Write & read text file
        file_path = str(sandbox / "configs" / "app.conf")
        st, _, _ = _http_call(
            f"{self.base_a}/api/plugins/file-explorer/write",
            method="POST",
            token="key-alpha",
            body={"path": file_path, "content": "port=8080\n"},
        )
        self.assertEqual(st, 200)

        st, _, body = _http_call(
            f"{self.base_a}/api/plugins/file-explorer/read?path={quote(file_path)}",
            token="key-alpha",
        )
        self.assertEqual(st, 200)
        read_data = json.loads(body)
        self.assertEqual(read_data["content"], "port=8080\n")
        self.assertFalse(read_data["is_binary"])

        # Rename file
        st, _, body = _http_call(
            f"{self.base_a}/api/plugins/file-explorer/rename",
            method="POST",
            token="key-alpha",
            body={"path": file_path, "new_name": "server.conf"},
        )
        self.assertEqual(st, 200)
        renamed_path = json.loads(body)["path"]
        self.assertTrue(renamed_path.endswith("server.conf"))

        # Delete file & folder
        st, _, _ = _http_call(
            f"{self.base_a}/api/plugins/file-explorer/item?path={quote(renamed_path)}",
            method="DELETE",
            token="key-alpha",
        )
        self.assertEqual(st, 200)

        # Deleting root "/" must be forbidden (403)
        st, _, _ = _http_call(
            f"{self.base_a}/api/plugins/file-explorer/item?path=%2F",
            method="DELETE",
            token="key-alpha",
        )
        self.assertEqual(st, 403)

    def test_plugin_framework_assets_and_helpers(self) -> None:
        from core.plugins import PluginContext, PluginRequest

        # Core serves kit.js and includes it in index.html
        st, _, html = _http_call(f"{self.base_a}/ui/")
        self.assertEqual(st, 200)
        self.assertIn('<script src="kit.js"></script>', html.decode("utf-8"))

        st, _, kit_js = _http_call(f"{self.base_a}/ui/kit.js")
        self.assertEqual(st, 200)
        self.assertIn("definePlugin", kit_js.decode("utf-8"))

        st, _, css = _http_call(f"{self.base_a}/ui/styles.css")
        self.assertEqual(st, 200)
        self.assertIn(".spk-toolbar", css.decode("utf-8"))

        # All 17 plugins use the shared framework (zero separate style.css files)
        st, _, body = _http_call(f"{self.base_a}/api/plugins", token="key-alpha")
        self.assertEqual(st, 200)
        plugins = json.loads(body)["plugins"]
        self.assertEqual(len(plugins), 17)
        for p in plugins:
            self.assertIsNone(p["frontend"]["style"])
            script_url = p["frontend"]["script"]
            self.assertTrue(script_url)
            st_js, _, js_body = _http_call(f"{self.base_a}{script_url}")
            self.assertEqual(st_js, 200)
            self.assertIn("definePlugin", js_body.decode("utf-8"))

        # Backend PluginRequest & PluginContext helpers
        req = PluginRequest(
            method="GET",
            path="/test",
            query={"q": ["  nginx  "], "limit": ["999"], "bad": ["abc"]},
            headers={},
            body=b"",
        )
        self.assertEqual(req.param("q"), "nginx")
        self.assertEqual(req.param("missing", "def"), "def")
        self.assertEqual(req.int_param("limit", 10, min_val=1, max_val=100), 100)
        self.assertEqual(req.int_param("bad", 25), 25)

        loaded = self.node_a.plugins._plugins["example-starter"]
        ctx = PluginContext(loaded, Path(self._tmp.name) / "ctx_data", self.node_a.config)
        self.assertEqual(ctx.read_json("store.json", []), [])
        ctx.write_json("store.json", {"ok": True})
        self.assertEqual(ctx.read_json("store.json"), {"ok": True})

    def test_web_shell_real_pty_user_and_resize(self) -> None:
        import base64
        import os
        import pwd

        expected_user = pwd.getpwuid(os.getuid()).pw_name

        # Info endpoint reports logged-in user
        st, _, body = _http_call(f"{self.base_a}/api/plugins/web-shell/info", token="key-alpha")
        self.assertEqual(st, 200)
        info = json.loads(body)
        self.assertEqual(info["user"], expected_user)

        # Spawn real PTY session
        st, _, body = _http_call(
            f"{self.base_a}/api/plugins/web-shell/sessions",
            method="POST",
            token="key-alpha",
            body={"cols": 90, "rows": 28},
        )
        self.assertEqual(st, 201)
        sess = json.loads(body)
        sid = sess["id"]
        self.assertEqual(sess["user"], expected_user)

        def collect_until(needle: str, seq_start: int) -> tuple[int, str]:
            seq = seq_start
            acc = ""
            for _ in range(12):
                st_p, _, b_p = _http_call(
                    f"{self.base_a}/api/plugins/web-shell/sessions/poll?id={sid}&seq={seq}&timeout=0.4",
                    token="key-alpha",
                )
                self.assertEqual(st_p, 200)
                p = json.loads(b_p)
                seq = p["seq"]
                if p["data_b64"]:
                    acc += base64.b64decode(p["data_b64"]).decode("utf-8", errors="replace")
                if needle in acc:
                    break
            return seq, acc

        try:
            # Verify real logged-in user, real /dev/pts TTY, and xterm-256color
            st, _, _ = _http_call(
                f"{self.base_a}/api/plugins/web-shell/sessions/input",
                method="POST",
                token="key-alpha",
                body={"id": sid, "data": "echo SP_OK:$(id -un):$(tty):$TERM\r"},
            )
            self.assertEqual(st, 200)
            seq, out = collect_until("SP_OK:", 0)
            # Poll a moment more if the echo line split across chunks
            if "xterm-256color" not in out:
                seq, more = collect_until("xterm-256color", seq)
                out += more
            self.assertIn(f"SP_OK:{expected_user}:/dev/pts/", out)
            self.assertIn("xterm-256color", out)

            # Verify TIOCSWINSZ / SIGWINCH resize works (essential for TUIs)
            st, _, _ = _http_call(
                f"{self.base_a}/api/plugins/web-shell/sessions/resize",
                method="POST",
                token="key-alpha",
                body={"id": sid, "cols": 120, "rows": 42},
            )
            self.assertEqual(st, 200)
            st, _, _ = _http_call(
                f"{self.base_a}/api/plugins/web-shell/sessions/input",
                method="POST",
                token="key-alpha",
                body={"id": sid, "data": "echo SZ:$(stty size)\r"},
            )
            self.assertEqual(st, 200)
            _, out2 = collect_until("SZ:42 120", seq)
            self.assertIn("SZ:42 120", out2)
        finally:
            st_del, _, _ = _http_call(
                f"{self.base_a}/api/plugins/web-shell/sessions?id={sid}",
                method="DELETE",
                token="key-alpha",
            )
            self.assertEqual(st_del, 200)

    def test_pairing_one_click_and_agent_only_mode(self) -> None:
        # 1. Create one-time pairing token on node_a
        st, _, body = _http_call(f"{self.base_a}/api/pairing/create", method="POST", token="key-alpha")
        self.assertEqual(st, 200)
        pair = json.loads(body)
        token = pair["token"]
        self.assertTrue(token.startswith("pair_"))
        self.assertIn("--join", pair["join_cmd"])

        # 2. Claim pairing token (public endpoint, authenticated by token)
        st, _, body = _http_call(
            f"{self.base_a}/api/pairing/claim",
            method="POST",
            body={
                "token": token,
                "name": "paired-worker",
                "url": self.base_b,
                "api_key": "key-beta",
                "tags": ["agent"],
            },
        )
        self.assertEqual(st, 201)
        paired = json.loads(body)
        self.assertTrue(paired["paired"])
        nid = paired["node"]["id"]

        # Reusing the same token must fail (single-use)
        st_replay, _, _ = _http_call(
            f"{self.base_a}/api/pairing/claim",
            method="POST",
            body={"token": token, "name": "replay", "url": self.base_b},
        )
        self.assertEqual(st_replay, 401)

        # Clean up paired node
        st_del, _, _ = _http_call(f"{self.base_a}/api/nodes/{nid}", method="DELETE", token="key-alpha")
        self.assertEqual(st_del, 200)

        # 3. Verify --agent-only disables /ui/ while keeping /api/ alive
        orig_agent = self.node_b.config.agent_only
        self.node_b.config.agent_only = True
        try:
            st_root, _, root_body = _http_call(f"{self.base_b}/")
            self.assertEqual(st_root, 200)
            self.assertEqual(json.loads(root_body)["mode"], "agent-only")
            st_ui, _, _ = _http_call(f"{self.base_b}/ui/")
            self.assertEqual(st_ui, 404)
            st_api, _, health_body = _http_call(f"{self.base_b}/api/health")
            self.assertEqual(st_api, 200)
            self.assertTrue(json.loads(health_body)["agent_only"])
        finally:
            self.node_b.config.agent_only = orig_agent

    def test_plugin_url_install_config_profile_and_uninstall(self) -> None:
        import io
        import zipfile
        from http.server import BaseHTTPRequestHandler, HTTPServer

        # Build a valid plugin .zip archive in memory
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as zf:
            zf.writestr(
                "demo-remote-plugin/plugin.json",
                json.dumps(
                    {
                        "id": "demo-remote-plugin",
                        "name": "Demo Remote",
                        "version": "1.2.3",
                        "description": "Installed via URL test",
                        "author": "Test",
                        "enabled": True,
                        "backend": "backend.py",
                        "frontend": {"script": "frontend.js"},
                        "capabilities": ["routes"],
                        "config": {"greeting": "hello", "limit": 5, "strict": False},
                    }
                ),
            )
            zf.writestr(
                "demo-remote-plugin/backend.py",
                "def register(ctx):\n"
                "    ctx.add_route('GET', '/hello', lambda req: {'cfg': ctx.get_config()})\n",
            )
            zf.writestr(
                "demo-remote-plugin/frontend.js",
                "window.SquadPanel?.definePlugin('demo-remote-plugin', { pages: [] });\n",
            )
        zip_bytes = buf.getvalue()

        class ZipHandler(BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(200)
                self.send_header("Content-Type", "application/zip")
                self.send_header("Content-Length", str(len(zip_bytes)))
                self.end_headers()
                self.wfile.write(zip_bytes)

            def log_message(self, *args):
                pass

        # Use an isolated plugins_dir on node_b so we never mutate the workspace plugins/
        iso_plugins = Path(self._tmp.name) / "iso_plugins"
        iso_plugins.mkdir()
        orig_dir = self.node_b.plugins.plugins_dir
        self.node_b.plugins.plugins_dir = iso_plugins

        zip_srv = HTTPServer(("127.0.0.1", 0), ZipHandler)
        zip_port = zip_srv.server_address[1]
        t = threading.Thread(target=zip_srv.serve_forever, daemon=True)
        t.start()
        try:
            # Install from URL
            st, _, body = _http_call(
                f"{self.base_b}/api/plugins/install",
                method="POST",
                token="key-beta",
                body={"url": f"http://127.0.0.1:{zip_port}/demo-remote-plugin.zip"},
            )
            self.assertEqual(st, 201)
            installed = json.loads(body)["plugin"]
            self.assertEqual(installed["id"], "demo-remote-plugin")

            # Call installed plugin route
            st, _, body = _http_call(f"{self.base_b}/api/plugins/demo-remote-plugin/hello", token="key-beta")
            self.assertEqual(st, 200)
            self.assertEqual(json.loads(body)["cfg"]["greeting"], "hello")

            # Update plugin config via API & verify persistence
            st, _, body = _http_call(
                f"{self.base_b}/api/plugins/demo-remote-plugin/config",
                method="POST",
                token="key-beta",
                body={"config": {"greeting": "bonjour", "limit": 20, "strict": True}},
            )
            self.assertEqual(st, 200)
            st, _, body = _http_call(f"{self.base_b}/api/plugins/demo-remote-plugin/hello", token="key-beta")
            cfg_now = json.loads(body)["cfg"]
            self.assertEqual(cfg_now, {"greeting": "bonjour", "limit": 20, "strict": True})

            # Export & import profile
            st, _, prof_body = _http_call(f"{self.base_b}/api/plugins/profile", token="key-beta")
            self.assertEqual(st, 200)
            prof = json.loads(prof_body)
            self.assertEqual(prof["configs"]["demo-remote-plugin"]["greeting"], "bonjour")
            st, _, imp_body = _http_call(
                f"{self.base_b}/api/plugins/profile", method="POST", token="key-beta", body=prof
            )
            self.assertEqual(st, 200)
            self.assertGreaterEqual(json.loads(imp_body)["applied_configs"], 1)

            # Uninstall cleanly
            st, _, del_body = _http_call(
                f"{self.base_b}/api/plugins/demo-remote-plugin", method="DELETE", token="key-beta"
            )
            self.assertEqual(st, 200)
            self.assertEqual(json.loads(del_body)["uninstalled"], "demo-remote-plugin")
            self.assertFalse((iso_plugins / "demo-remote-plugin").exists())
        finally:
            zip_srv.shutdown()
            zip_srv.server_close()
            self.node_b.plugins.plugins_dir = orig_dir
            self.node_b.plugins.discover_and_load()

    def test_new_feature_plugins_suite(self) -> None:
        # 1. Metrics & Alerts (SQLite series + rules CRUD)
        st, _, body = _http_call(f"{self.base_a}/api/plugins/metrics-alerts/series?range=1h", token="key-alpha")
        self.assertEqual(st, 200)
        self.assertIn("samples", json.loads(body))

        st, _, body = _http_call(
            f"{self.base_a}/api/plugins/metrics-alerts/rules",
            method="POST",
            token="key-alpha",
            body={"label": "Test CPU", "metric": "cpu_pct", "op": ">", "threshold": 95},
        )
        self.assertEqual(st, 201)
        rid = json.loads(body)["rule"]["id"]
        st, _, _ = _http_call(
            f"{self.base_a}/api/plugins/metrics-alerts/rules?id={rid}", method="DELETE", token="key-alpha"
        )
        self.assertEqual(st, 200)

        # 2. Packages & Updates
        st, _, body = _http_call(f"{self.base_a}/api/plugins/packages-updates/list", token="key-alpha")
        self.assertEqual(st, 200)
        self.assertIn("manager", json.loads(body))

        # 3. Firewall & Fail2ban
        st, _, body = _http_call(f"{self.base_a}/api/plugins/firewall-security/status", token="key-alpha")
        self.assertEqual(st, 200)
        fw = json.loads(body)
        self.assertIn("firewall", fw)
        self.assertIn("fail2ban", fw)

        # 4. Disks & S.M.A.R.T.
        st, _, body = _http_call(f"{self.base_a}/api/plugins/disks-smart/overview", token="key-alpha")
        self.assertEqual(st, 200)
        disks = json.loads(body)
        self.assertIn("mounts", disks)
        self.assertIn("devices", disks)

        # 5. SSL & Domains watchlist CRUD
        st, _, _ = _http_call(
            f"{self.base_a}/api/plugins/ssl-domains/domains",
            method="POST",
            token="key-alpha",
            body={"host": "example.com"},
        )
        self.assertEqual(st, 201)
        st, _, body = _http_call(f"{self.base_a}/api/plugins/ssl-domains/domains?check=0", token="key-alpha")
        self.assertEqual(st, 200)
        self.assertTrue(any(d["host"] == "example.com" for d in json.loads(body)["items"]))
        st, _, _ = _http_call(
            f"{self.base_a}/api/plugins/ssl-domains/domains?host=example.com", method="DELETE", token="key-alpha"
        )
        self.assertEqual(st, 200)

        # 6. Script Runner (CRUD + execute)
        st, _, body = _http_call(
            f"{self.base_a}/api/plugins/script-runner/scripts",
            method="POST",
            token="key-alpha",
            body={"name": "Echo Test", "command": "echo SQUAD_SCRIPT_OK"},
        )
        self.assertEqual(st, 201)
        sid = json.loads(body)["script"]["id"]
        st, _, body = _http_call(
            f"{self.base_a}/api/plugins/script-runner/run",
            method="POST",
            token="key-alpha",
            body={"id": sid},
        )
        self.assertEqual(st, 200)
        res = json.loads(body)
        self.assertTrue(res["ok"])
        self.assertIn("SQUAD_SCRIPT_OK", res["output"])
        st, _, _ = _http_call(
            f"{self.base_a}/api/plugins/script-runner/scripts?id={sid}", method="DELETE", token="key-alpha"
        )
        self.assertEqual(st, 200)

        # 7. Users & SSH overview
        st, _, body = _http_call(f"{self.base_a}/api/plugins/users-ssh/overview", token="key-alpha")
        self.assertEqual(st, 200)
        usr = json.loads(body)
        self.assertIn("sessions", usr)
        self.assertIn("ssh_keys", usr)

    def test_store_catalog_and_settings(self) -> None:
        # Store settings GET & POST (never leaks raw token)
        st, _, body = _http_call(f"{self.base_a}/api/store/settings", token="key-alpha")
        self.assertEqual(st, 200)
        s = json.loads(body)
        self.assertEqual(s["repo"], "Psyko38/SquadPanel")
        self.assertNotIn("token", s)

        st, _, body = _http_call(
            f"{self.base_a}/api/store/settings",
            method="POST",
            token="key-alpha",
            body={"repo": "Psyko38/SquadPanel", "branch": "main", "token": "ghp_test_secret"},
        )
        self.assertEqual(st, 200)
        s2 = json.loads(body)
        self.assertTrue(s2["has_token"])

        # Clear test token so config stays clean
        st, _, body = _http_call(
            f"{self.base_a}/api/store/settings",
            method="POST",
            token="key-alpha",
            body={"clear_token": True},
        )
        self.assertEqual(st, 200)
        self.assertFalse(json.loads(body)["has_token"])

        # Catalog returns all 17 plugins (local fallback when offline in sandbox)
        st, _, body = _http_call(f"{self.base_a}/api/store/catalog", token="key-alpha")
        self.assertEqual(st, 200)
        cat = json.loads(body)
        self.assertEqual(len(cat["plugins"]), 17)
        self.assertTrue(all(p["installed"] for p in cat["plugins"]))


if __name__ == "__main__":
    unittest.main()

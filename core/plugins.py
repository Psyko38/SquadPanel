"""Full-stack plugin loader & runtime registry for SquadPanel Core."""

from __future__ import annotations

import importlib.util
import io
import json
import logging
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

PLUGIN_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,47}$")
MAX_PLUGIN_ARCHIVE_BYTES = 15 * 1024 * 1024  # 15 MiB max download for URL install
GITHUB_HOSTS = {"github.com", "www.github.com", "api.github.com", "raw.githubusercontent.com"}


class _CrossHostAuthRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Strip Authorization header when redirecting across different hosts (e.g. api.github.com -> codeload)."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        new_req = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new_req is None:
            return None
        old_host = (urllib.parse.urlparse(req.full_url).hostname or "").lower()
        new_host = (urllib.parse.urlparse(newurl).hostname or "").lower()
        if old_host != new_host:
            new_req.remove_header("Authorization")
            new_req.remove_header("authorization")
        return new_req

logger = logging.getLogger("squadpanel.plugins")

RouteHandler = Callable[["PluginRequest"], Any]
CollectorFn = Callable[[], Any]


@dataclass
class PluginRequest:
    method: str
    path: str
    query: dict[str, list[str]]
    headers: dict[str, str]
    body: bytes

    def json(self) -> Any:
        if not self.body:
            return None
        return json.loads(self.body.decode("utf-8"))

    def param(self, name: str, default: str = "") -> str:
        vals = self.query.get(name)
        return vals[0].strip() if vals and vals[0] is not None else default

    def int_param(
        self,
        name: str,
        default: int = 0,
        *,
        min_val: int | None = None,
        max_val: int | None = None,
    ) -> int:
        raw = self.param(name, "")
        try:
            val = int(raw) if raw else default
        except ValueError:
            val = default
        if min_val is not None:
            val = max(min_val, val)
        if max_val is not None:
            val = min(max_val, val)
        return val


@dataclass
class LoadedPlugin:
    plugin_id: str
    name: str
    version: str
    description: str
    author: str
    enabled: bool
    directory: Path
    manifest: dict[str, Any]
    frontend_script: str | None = None
    frontend_style: str | None = None
    backend_loaded: bool = False
    error: str | None = None
    routes: dict[tuple[str, str], RouteHandler] = field(default_factory=dict)
    collectors: dict[str, CollectorFn] = field(default_factory=dict)
    config_overrides: dict[str, Any] = field(default_factory=dict)

    def effective_config(self) -> dict[str, Any]:
        base = self.manifest.get("config", {})
        merged = dict(base) if isinstance(base, dict) else {}
        if isinstance(self.config_overrides, dict):
            merged.update(self.config_overrides)
        return merged

    def to_public_dict(self, ui_root: str, api_root: str) -> dict[str, Any]:
        default_cfg = self.manifest.get("config", {})
        if not isinstance(default_cfg, dict):
            default_cfg = {}
        return {
            "id": self.plugin_id,
            "name": self.name,
            "version": self.version,
            "description": self.description,
            "author": self.author,
            "enabled": self.enabled,
            "backend_loaded": self.backend_loaded,
            "error": self.error,
            "capabilities": self.manifest.get("capabilities", []),
            "config": self.effective_config(),
            "default_config": default_cfg,
            "frontend": {
                "script": f"{ui_root}/plugins/{self.plugin_id}/{self.frontend_script}"
                if self.enabled and self.frontend_script
                else None,
                "style": f"{ui_root}/plugins/{self.plugin_id}/{self.frontend_style}"
                if self.enabled and self.frontend_style
                else None,
            },
            "api_base": f"{api_root}/plugins/{self.plugin_id}",
            "routes": [f"{m} {p}" for (m, p) in sorted(self.routes.keys())],
            "collectors": sorted(self.collectors.keys()),
        }


class PluginContext:
    """API object passed to a plugin's backend `register(ctx)` function."""

    def __init__(self, plugin: LoadedPlugin, data_dir: Path, core_config: Any) -> None:
        self._plugin = plugin
        self.plugin_id = plugin.plugin_id
        self.plugin_dir = plugin.directory
        self.data_dir = (data_dir / "plugins" / plugin.plugin_id).resolve()
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.core_config = core_config

    def add_route(self, method: str, path: str, handler: RouteHandler) -> None:
        norm_method = method.upper().strip()
        norm_path = "/" + path.strip().lstrip("/")
        if len(norm_path) > 1:
            norm_path = norm_path.rstrip("/")
        self._plugin.routes[(norm_method, norm_path)] = handler

    def add_collector(self, name: str, fn: CollectorFn) -> None:
        key = str(name).strip()
        if not key:
            raise ValueError("Collector name cannot be empty")
        self._plugin.collectors[key] = fn

    def get_config(self) -> dict[str, Any]:
        return self._plugin.effective_config()

    def log(self, message: str) -> None:
        logger.info("[plugin:%s] %s", self.plugin_id, message)

    def read_json(self, filename: str, default: Any = None) -> Any:
        path = (self.data_dir / filename).resolve()
        if not str(path).startswith(str(self.data_dir)):
            raise ValueError("Invalid data filename")
        if not path.is_file():
            return default
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return default

    def write_json(self, filename: str, data: Any) -> None:
        path = (self.data_dir / filename).resolve()
        if not str(path).startswith(str(self.data_dir)):
            raise ValueError("Invalid data filename")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


class PluginManager:
    """Discovers, validates, loads, and dispatches full-stack plugins."""

    def __init__(self, plugins_dir: Path, data_dir: Path, core_config: Any) -> None:
        self.plugins_dir = plugins_dir
        self.data_dir = data_dir
        self.core_config = core_config
        self._state_file = data_dir / "plugins_state.json"
        self._lock = threading.RLock()
        self._plugins: dict[str, LoadedPlugin] = {}
        self._state_overrides: dict[str, bool] = self._load_state_overrides()
        self._gh_token_cache: tuple[float, str] = (0.0, "")
        self._store_cache: tuple[float, dict[str, Any] | None] = (0.0, None)

    def _load_state_overrides(self) -> dict[str, bool]:
        if not self._state_file.exists():
            return {}
        try:
            raw = json.loads(self._state_file.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                return {str(k): bool(v) for k, v in raw.items()}
        except (OSError, json.JSONDecodeError):
            pass
        return {}

    def _save_state_overrides(self) -> None:
        self._state_file.parent.mkdir(parents=True, exist_ok=True)
        self._state_file.write_text(
            json.dumps(self._state_overrides, indent=2) + "\n",
            encoding="utf-8",
        )

    def discover_and_load(self) -> list[LoadedPlugin]:
        """Scan plugins_dir and load all valid plugin manifests and backends."""
        with self._lock:
            self._plugins.clear()
            if not self.plugins_dir.exists():
                return []

            for entry in sorted(self.plugins_dir.iterdir()):
                if not entry.is_dir() or entry.name.startswith("."):
                    continue
                manifest_path = entry / "plugin.json"
                if not manifest_path.is_file():
                    continue
                self._load_single(entry, manifest_path)

            return list(self._plugins.values())

    def _load_single(self, plugin_dir: Path, manifest_path: Path) -> None:
        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as e:
            logger.warning("Failed to parse %s: %s", manifest_path, e)
            return

        plugin_id = str(manifest.get("id") or plugin_dir.name).strip()
        if not PLUGIN_ID_RE.match(plugin_id):
            logger.warning("Skipping plugin with invalid id '%s'", plugin_id)
            return

        default_enabled = bool(manifest.get("enabled", True))
        enabled = self._state_overrides.get(plugin_id, default_enabled)

        frontend = manifest.get("frontend") or {}
        f_script = frontend.get("script") if isinstance(frontend, dict) else None
        f_style = frontend.get("style") if isinstance(frontend, dict) else None

        plugin = LoadedPlugin(
            plugin_id=plugin_id,
            name=str(manifest.get("name") or plugin_id),
            version=str(manifest.get("version") or "0.1.0"),
            description=str(manifest.get("description") or ""),
            author=str(manifest.get("author") or "unknown"),
            enabled=enabled,
            directory=plugin_dir.resolve(),
            manifest=manifest,
            frontend_script=self._validate_rel_asset(plugin_dir, f_script),
            frontend_style=self._validate_rel_asset(plugin_dir, f_style),
            config_overrides=self._load_config_override(plugin_id),
        )

        if enabled and manifest.get("backend"):
            self._load_backend(plugin, str(manifest["backend"]))

        self._plugins[plugin_id] = plugin

    @staticmethod
    def _validate_rel_asset(plugin_dir: Path, rel_path: str | None) -> str | None:
        if not rel_path:
            return None
        clean = str(rel_path).lstrip("/")
        candidate = (plugin_dir / clean).resolve()
        try:
            candidate.relative_to(plugin_dir.resolve())
        except ValueError:
            return None
        return clean if candidate.is_file() else None

    def _load_backend(self, plugin: LoadedPlugin, rel_entry: str) -> None:
        clean = rel_entry.lstrip("/")
        entry_path = (plugin.directory / clean).resolve()
        try:
            entry_path.relative_to(plugin.directory)
        except ValueError:
            plugin.error = "Backend path escapes plugin directory"
            return

        if not entry_path.is_file():
            plugin.error = f"Backend file not found: {clean}"
            return

        mod_name = f"squadpanel_plugin_{plugin.plugin_id.replace('-', '_')}"
        try:
            spec = importlib.util.spec_from_file_location(mod_name, entry_path)
            if spec is None or spec.loader is None:
                raise RuntimeError("Could not build module spec")
            module = importlib.util.module_from_spec(spec)
            sys.modules[mod_name] = module
            spec.loader.exec_module(module)

            register_fn = getattr(module, "register", None)
            if not callable(register_fn):
                raise RuntimeError("Backend module must define a callable register(ctx)")

            ctx = PluginContext(plugin, self.data_dir, self.core_config)
            register_fn(ctx)
            plugin.backend_loaded = True
            logger.info("Loaded plugin backend: %s (%d routes, %d collectors)",
                        plugin.plugin_id, len(plugin.routes), len(plugin.collectors))
        except Exception as e:
            plugin.error = f"Backend load error: {e}"
            logger.exception("Plugin '%s' failed to load backend", plugin.plugin_id)

    def list_plugins(self, ui_root: str, api_root: str) -> list[dict[str, Any]]:
        with self._lock:
            return [p.to_public_dict(ui_root, api_root) for p in self._plugins.values()]

    def set_enabled(self, plugin_id: str, enabled: bool) -> dict[str, Any] | None:
        with self._lock:
            if plugin_id not in self._plugins:
                return None
            self._state_overrides[plugin_id] = bool(enabled)
            self._save_state_overrides()
            self.discover_and_load()
            p = self._plugins.get(plugin_id)
            return p.to_public_dict(self.core_config.ui_root, self.core_config.api_root) if p else None

    def collect_plugin_metrics(self) -> dict[str, Any]:
        """Run all enabled plugin collectors and return {plugin_id: {collector: value}}."""
        output: dict[str, Any] = {}
        with self._lock:
            plugins = [p for p in self._plugins.values() if p.enabled and p.collectors]

        for p in plugins:
            bucket: dict[str, Any] = {}
            for name, fn in p.collectors.items():
                try:
                    bucket[name] = fn()
                except Exception as e:
                    bucket[name] = {"error": str(e)}
            output[p.plugin_id] = bucket
        return output

    def dispatch_route(
        self, plugin_id: str, method: str, subpath: str, req: PluginRequest
    ) -> tuple[bool, Any]:
        """Dispatch an API call to a plugin route. Returns (found, result)."""
        norm_path = "/" + subpath.strip().lstrip("/")
        if len(norm_path) > 1:
            norm_path = norm_path.rstrip("/")

        with self._lock:
            plugin = self._plugins.get(plugin_id)
            if not plugin or not plugin.enabled:
                return False, None
            handler = plugin.routes.get((method.upper(), norm_path))

        if handler is None:
            return False, None
        return True, handler(req)

    def resolve_frontend_asset(self, plugin_id: str, rel_path: str) -> Path | None:
        with self._lock:
            plugin = self._plugins.get(plugin_id)
            if not plugin or not plugin.enabled:
                return None
            base = plugin.directory

        clean = rel_path.lstrip("/")
        if not clean or ".." in Path(clean).parts:
            return None
        candidate = (base / clean).resolve()
        try:
            candidate.relative_to(base)
        except ValueError:
            return None
        return candidate if candidate.is_file() else None

    # ---- Plugin Config Overrides, Profile Sync, URL Install & Uninstall ----

    def _config_override_path(self, plugin_id: str) -> Path:
        return (self.data_dir / "plugins" / plugin_id / "config_override.json").resolve()

    def _load_config_override(self, plugin_id: str) -> dict[str, Any]:
        p = self._config_override_path(plugin_id)
        if not p.is_file():
            return {}
        try:
            raw = json.loads(p.read_text(encoding="utf-8"))
            return raw if isinstance(raw, dict) else {}
        except (OSError, json.JSONDecodeError):
            return {}

    def get_plugin_config(self, plugin_id: str) -> dict[str, Any] | None:
        with self._lock:
            plugin = self._plugins.get(plugin_id)
            if not plugin:
                return None
            default_cfg = plugin.manifest.get("config", {})
            return {
                "id": plugin_id,
                "config": plugin.effective_config(),
                "default_config": dict(default_cfg) if isinstance(default_cfg, dict) else {},
            }

    def set_plugin_config(self, plugin_id: str, updates: dict[str, Any]) -> dict[str, Any] | None:
        if not isinstance(updates, dict):
            raise ValueError("config must be a JSON object")
        with self._lock:
            plugin = self._plugins.get(plugin_id)
            if not plugin:
                return None
            base_cfg = plugin.manifest.get("config", {})
            if not isinstance(base_cfg, dict):
                base_cfg = {}
            override = dict(plugin.config_overrides)
            for k, v in updates.items():
                key = str(k)
                if key in base_cfg:
                    default_val = base_cfg[key]
                    if isinstance(default_val, bool):
                        v = bool(v)
                    elif isinstance(default_val, int) and not isinstance(default_val, bool):
                        v = int(v)
                    elif isinstance(default_val, float):
                        v = float(v)
                override[key] = v
            path = self._config_override_path(plugin_id)
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(override, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
            plugin.config_overrides = override
            # Reload so backend register(ctx) picks up updated config cleanly
            self.discover_and_load()
            refreshed = self._plugins.get(plugin_id)
            return refreshed.to_public_dict(self.core_config.ui_root, self.core_config.api_root) if refreshed else None

    def export_profile(self) -> dict[str, Any]:
        with self._lock:
            enabled_map: dict[str, bool] = {}
            configs_map: dict[str, dict[str, Any]] = {}
            for pid, p in sorted(self._plugins.items()):
                enabled_map[pid] = p.enabled
                if p.config_overrides:
                    configs_map[pid] = dict(p.config_overrides)
            return {
                "format": "squadpanel-plugin-profile-v1",
                "enabled": enabled_map,
                "configs": configs_map,
            }

    def import_profile(self, profile: dict[str, Any]) -> dict[str, Any]:
        if not isinstance(profile, dict):
            raise ValueError("Profile must be a JSON object")
        applied_states = 0
        applied_configs = 0
        with self._lock:
            enabled_map = profile.get("enabled")
            if isinstance(enabled_map, dict):
                for pid, flag in enabled_map.items():
                    if pid in self._plugins:
                        self._state_overrides[pid] = bool(flag)
                        applied_states += 1
                self._save_state_overrides()

            configs_map = profile.get("configs")
            if isinstance(configs_map, dict):
                for pid, cfg in configs_map.items():
                    if pid in self._plugins and isinstance(cfg, dict):
                        path = self._config_override_path(pid)
                        path.parent.mkdir(parents=True, exist_ok=True)
                        path.write_text(json.dumps(cfg, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
                        applied_configs += 1

            self.discover_and_load()
            return {
                "applied_states": applied_states,
                "applied_configs": applied_configs,
                "plugins": self.list_plugins(self.core_config.ui_root, self.core_config.api_root),
            }

    def _resolve_github_token(self, explicit_token: str = "") -> str:
        tok = (explicit_token or "").strip()
        if tok:
            return tok
        cfg_tok = str(getattr(self.core_config, "plugin_store_token", "") or "").strip()
        if cfg_tok:
            return cfg_tok
        env_tok = (os.environ.get("SQUADPANEL_GITHUB_TOKEN") or os.environ.get("GITHUB_TOKEN") or "").strip()
        if env_tok:
            return env_tok
        # Fallback: local gh CLI token (cached for 120s)
        now = time.time()
        if now - self._gh_token_cache[0] < 120.0:
            return self._gh_token_cache[1]
        gh_tok = ""
        if shutil.which("gh"):
            try:
                p = subprocess.run(["gh", "auth", "token"], capture_output=True, text=True, timeout=2.5)
                if p.returncode == 0:
                    gh_tok = p.stdout.strip()
            except (OSError, subprocess.TimeoutExpired):
                pass
        self._gh_token_cache = (now, gh_tok)
        return gh_tok

    def get_store_settings(self) -> dict[str, Any]:
        cfg_tok = str(getattr(self.core_config, "plugin_store_token", "") or "").strip()
        eff_tok = self._resolve_github_token()
        return {
            "repo": str(getattr(self.core_config, "plugin_store_repo", "Psyko38/SquadPanel") or "Psyko38/SquadPanel"),
            "branch": str(getattr(self.core_config, "plugin_store_branch", "main") or "main"),
            "has_token": bool(cfg_tok),
            "auth_ready": bool(eff_tok),
            "auth_source": "config" if cfg_tok else ("env/gh" if eff_tok else "none"),
        }

    def clear_store_cache(self) -> None:
        self._store_cache = (0.0, None)

    def _build_opener(self, url: str) -> urllib.request.OpenerDirector:
        host = (urllib.parse.urlparse(url).hostname or "").lower()
        handlers: list[Any] = [_CrossHostAuthRedirectHandler()]
        if host in ("127.0.0.1", "localhost", "::1"):
            handlers.append(urllib.request.ProxyHandler({}))
        return urllib.request.build_opener(*handlers)

    @staticmethod
    def _resolve_download_url(raw_url: str, *, has_token: bool = False) -> tuple[str, str, bool]:
        """Resolve GitHub repo/tree URLs to downloadable archives. Returns (archive_url, subdir, is_github)."""
        url = raw_url.strip()
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme not in ("http", "https"):
            raise ValueError("URL must start with http:// or https://")

        host = (parsed.hostname or "").lower()
        is_gh = host in GITHUB_HOSTS
        path_parts = [p for p in parsed.path.split("/") if p]
        if host in ("github.com", "www.github.com") and len(path_parts) >= 2:
            owner, repo = path_parts[0], path_parts[1]
            if repo.endswith(".git"):
                repo = repo[:-4]
            if len(path_parts) >= 3 and path_parts[2] in ("archive", "releases", "raw"):
                return url, "", True
            if len(path_parts) >= 4 and path_parts[2] == "tree":
                branch = path_parts[3]
                subdir = "/".join(path_parts[4:])
                if has_token:
                    return f"https://api.github.com/repos/{owner}/{repo}/zipball/{branch}", subdir, True
                return f"https://github.com/{owner}/{repo}/archive/refs/heads/{branch}.zip", subdir, True
            if has_token:
                return f"https://api.github.com/repos/{owner}/{repo}/zipball", "", True
            return f"https://github.com/{owner}/{repo}/archive/HEAD.zip", "", True

        return url, "", is_gh

    def fetch_store_catalog(self, *, refresh: bool = False, timeout: float = 10.0) -> dict[str, Any]:
        """Fetch plugin catalog from configured GitHub repo (public CDN first, private API fallback, then local)."""
        settings = self.get_store_settings()
        repo = settings["repo"].strip().strip("/")
        branch = settings["branch"].strip() or "main"
        now = time.time()

        raw_catalog: dict[str, Any] | None = None
        source = "github"
        warning = ""

        if not refresh and self._store_cache[1] is not None and (now - self._store_cache[0]) < 60.0:
            raw_catalog = self._store_cache[1]["catalog"]
            source = self._store_cache[1]["source"]
            warning = self._store_cache[1]["warning"]
        else:
            explicit_tok = str(getattr(self.core_config, "plugin_store_token", "") or "").strip()
            if "/" in repo:
                last_err: Exception | None = None
                # 1. Public raw CDN first when no explicit PAT is forced (fast, no 60 req/h API limit)
                if not explicit_tok:
                    raw_url = f"https://raw.githubusercontent.com/{repo}/{urllib.parse.quote(branch)}/store/catalog.json"
                    req = urllib.request.Request(raw_url, headers={"User-Agent": "SquadPanel-Store/1.0"})
                    try:
                        with self._build_opener(raw_url).open(req, timeout=timeout) as resp:
                            raw_catalog = json.loads(resp.read().decode("utf-8"))
                    except Exception as exc:
                        last_err = exc

                # 2. GitHub Contents API with token (supports custom private repos or raw fallback)
                if raw_catalog is None:
                    token = self._resolve_github_token()
                    api_url = f"https://api.github.com/repos/{repo}/contents/store/catalog.json?ref={urllib.parse.quote(branch)}"
                    headers = {
                        "User-Agent": "SquadPanel-Store/1.0",
                        "Accept": "application/vnd.github.raw+json",
                    }
                    if token:
                        headers["Authorization"] = f"Bearer {token}"
                    req = urllib.request.Request(api_url, headers=headers)
                    try:
                        with self._build_opener(api_url).open(req, timeout=timeout) as resp:
                            raw_catalog = json.loads(resp.read().decode("utf-8"))
                    except Exception as exc:
                        last_err = exc

                if raw_catalog is None and last_err is not None:
                    warning = f"GitHub inaccessible ({last_err}); catalogue local utilisé."
            else:
                warning = "Dépôt Store invalide; catalogue local utilisé."

            if raw_catalog is None:
                source = "local"
                local_path = Path(self.core_config.base_dir) / "store" / "catalog.json"
                if local_path.is_file():
                    try:
                        raw_catalog = json.loads(local_path.read_text(encoding="utf-8"))
                    except (OSError, json.JSONDecodeError):
                        raw_catalog = {"plugins": []}
                else:
                    raw_catalog = {"plugins": []}

            self._store_cache = (now, {"catalog": raw_catalog, "source": source, "warning": warning})

        items: list[dict[str, Any]] = []
        with self._lock:
            installed_map = dict(self._plugins)

        for entry in raw_catalog.get("plugins", []):
            if not isinstance(entry, dict) or not entry.get("id"):
                continue
            pid = str(entry["id"])
            local = installed_map.get(pid)
            cat_ver = str(entry.get("version") or "1.0.0")
            inst_ver = local.version if local else None
            rel_path = str(entry.get("path") or f"plugins/{pid}").lstrip("/")
            install_url = str(entry.get("url") or f"https://github.com/{repo}/tree/{branch}/{rel_path}")
            items.append(
                {
                    "id": pid,
                    "name": str(entry.get("name") or pid),
                    "version": cat_ver,
                    "description": str(entry.get("description") or ""),
                    "author": str(entry.get("author") or "SquadPanel"),
                    "category": str(entry.get("category") or "Outils"),
                    "icon": str(entry.get("icon") or "box"),
                    "capabilities": list(entry.get("capabilities") or []),
                    "url": install_url,
                    "installed": local is not None,
                    "enabled": bool(local.enabled) if local else False,
                    "installed_version": inst_ver,
                    "update_available": bool(local and inst_ver != cat_ver),
                }
            )

        return {
            "repo": repo,
            "branch": branch,
            "source": source,
            "warning": warning,
            "auth_ready": settings["auth_ready"],
            "auth_source": settings["auth_source"],
            "plugins": items,
        }

    @staticmethod
    def _safe_extract_zip(data: bytes, dest: Path) -> None:
        dest_res = dest.resolve()
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            total = 0
            for info in zf.infolist():
                if info.is_dir():
                    continue
                total += info.file_size
                if total > MAX_PLUGIN_ARCHIVE_BYTES * 2:
                    raise ValueError("Archive uncompressed size exceeds limit")
                # Reject symlinks in zip external attributes
                if (info.external_attr >> 16) & 0o170000 == 0o120000:
                    raise ValueError("Symlinks are not allowed in plugin archives")
                target = (dest_res / info.filename).resolve()
                try:
                    target.relative_to(dest_res)
                except ValueError as exc:
                    raise ValueError(f"Unsafe path in zip archive: {info.filename}") from exc
                target.parent.mkdir(parents=True, exist_ok=True)
                with zf.open(info) as src, target.open("wb") as out:
                    shutil.copyfileobj(src, out)

    @staticmethod
    def _safe_extract_tar(data: bytes, dest: Path) -> None:
        dest_res = dest.resolve()
        with tarfile.open(fileobj=io.BytesIO(data), mode="r:*") as tf:
            total = 0
            for member in tf.getmembers():
                if member.issym() or member.islnk() or member.isdev():
                    raise ValueError("Symlinks/devices are not allowed in plugin archives")
                if not member.isfile():
                    continue
                total += member.size
                if total > MAX_PLUGIN_ARCHIVE_BYTES * 2:
                    raise ValueError("Archive uncompressed size exceeds limit")
                target = (dest_res / member.name).resolve()
                try:
                    target.relative_to(dest_res)
                except ValueError as exc:
                    raise ValueError(f"Unsafe path in tar archive: {member.name}") from exc
                target.parent.mkdir(parents=True, exist_ok=True)
                extracted = tf.extractfile(member)
                if extracted is not None:
                    with extracted, target.open("wb") as out:
                        shutil.copyfileobj(extracted, out)

    def install_from_url(
        self, raw_url: str, *, force: bool = True, timeout: float = 20.0, token: str = ""
    ) -> dict[str, Any]:
        """Download, validate, and install a SquadPanel plugin from a .zip, .tar.gz, or GitHub URL (public or private)."""
        explicit_tok = (token or str(getattr(self.core_config, "plugin_store_token", "") or "")).strip()

        def _download(use_token: str) -> tuple[bytes, str]:
            archive_url, subdir, is_gh = self._resolve_download_url(raw_url, has_token=bool(use_token))
            headers = {"User-Agent": "SquadPanel-PluginInstaller/1.0"}
            if is_gh and use_token:
                headers["Authorization"] = f"Bearer {use_token}"
                if "api.github.com" in archive_url:
                    headers["Accept"] = "application/vnd.github+json"
            req = urllib.request.Request(archive_url, headers=headers)
            opener = self._build_opener(archive_url)
            with opener.open(req, timeout=timeout) as resp:
                chunks: list[bytes] = []
                total = 0
                while True:
                    chunk = resp.read(65536)
                    if not chunk:
                        break
                    total += len(chunk)
                    if total > MAX_PLUGIN_ARCHIVE_BYTES:
                        raise ValueError("Plugin archive exceeds 15 MiB limit")
                    chunks.append(chunk)
                return b"".join(chunks), subdir

        try:
            raw_bytes, subdir = _download(explicit_tok)
        except urllib.error.HTTPError as e:
            # If public download got 404/401/403 (private repo), retry once with env/gh token
            fallback_tok = "" if explicit_tok else self._resolve_github_token()
            if e.code in (401, 403, 404) and fallback_tok:
                try:
                    raw_bytes, subdir = _download(fallback_tok)
                except (urllib.error.HTTPError, urllib.error.URLError) as e2:
                    raise ValueError(f"Download failed ({e2}): {raw_url}") from e2
            else:
                raise ValueError(f"Download failed (HTTP {e.code}): {raw_url}") from e
        except urllib.error.URLError as e:
            raise ValueError(f"Download failed: {e.reason}") from e

        with tempfile.TemporaryDirectory(prefix="squadpanel-install-") as tmp:
            tmp_path = Path(tmp)
            if zipfile.is_zipfile(io.BytesIO(raw_bytes)):
                self._safe_extract_zip(raw_bytes, tmp_path)
            else:
                try:
                    self._safe_extract_tar(raw_bytes, tmp_path)
                except tarfile.TarError as exc:
                    raise ValueError("URL did not return a valid .zip or .tar.gz plugin archive") from exc

            # Locate plugin root directory containing plugin.json
            search_root = tmp_path
            top_entries = [p for p in tmp_path.iterdir() if not p.name.startswith(".") and p.name != "__MACOSX"]
            if len(top_entries) == 1 and top_entries[0].is_dir() and not (tmp_path / "plugin.json").is_file():
                search_root = top_entries[0]

            if subdir:
                cand = (search_root / subdir).resolve()
                try:
                    cand.relative_to(tmp_path.resolve())
                except ValueError as exc:
                    raise ValueError("Invalid subdirectory in plugin URL") from exc
                search_root = cand

            manifest_path = search_root / "plugin.json"
            if not manifest_path.is_file():
                # Fallback: check single nested plugin.json
                found = [p for p in search_root.rglob("plugin.json") if "__MACOSX" not in p.parts]
                if len(found) == 1:
                    manifest_path = found[0]
                    search_root = manifest_path.parent
                else:
                    raise ValueError("Archive does not contain a valid plugin.json")

            try:
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError) as exc:
                raise ValueError(f"Invalid plugin.json: {exc}") from exc

            plugin_id = str(manifest.get("id") or "").strip()
            if not plugin_id or not PLUGIN_ID_RE.match(plugin_id):
                raise ValueError(f"Invalid or missing plugin id '{plugin_id}' in plugin.json")

            target_dir = (self.plugins_dir / plugin_id).resolve()
            try:
                target_dir.relative_to(self.plugins_dir.resolve())
            except ValueError as exc:
                raise ValueError("Invalid plugin target path") from exc

            with self._lock:
                if target_dir.exists():
                    if not force:
                        raise ValueError(f"Plugin '{plugin_id}' is already installed")
                    shutil.rmtree(target_dir)
                shutil.copytree(search_root, target_dir)
                self._state_overrides[plugin_id] = True
                self._save_state_overrides()
                self.discover_and_load()
                loaded = self._plugins.get(plugin_id)
                if not loaded:
                    raise ValueError(f"Plugin '{plugin_id}' failed to load after installation")
                return loaded.to_public_dict(self.core_config.ui_root, self.core_config.api_root)

    def uninstall_plugin(self, plugin_id: str) -> bool:
        if not PLUGIN_ID_RE.match(plugin_id):
            raise ValueError("Invalid plugin id")
        target_dir = (self.plugins_dir / plugin_id).resolve()
        try:
            target_dir.relative_to(self.plugins_dir.resolve())
        except ValueError as exc:
            raise ValueError("Invalid plugin path") from exc
        with self._lock:
            if not target_dir.is_dir():
                return False
            shutil.rmtree(target_dir)
            self._state_overrides.pop(plugin_id, None)
            self._save_state_overrides()
            self.discover_and_load()
            return True

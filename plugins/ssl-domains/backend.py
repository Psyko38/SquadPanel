"""Reverse proxy sites discovery & TLS/SSL certificate monitor (pure Python stdlib)."""

from __future__ import annotations

import datetime
from pathlib import Path
import re
import socket
import ssl
from typing import Any


DOMAIN_RE = re.compile(r"^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$")


def _discover_proxy_sites() -> list[dict[str, Any]]:
    sites: list[dict[str, Any]] = []
    seen: set[tuple[str, str]] = set()

    # Nginx
    for base in (Path("/etc/nginx/sites-enabled"), Path("/etc/nginx/conf.d")):
        if not base.is_dir():
            continue
        for f in sorted(base.iterdir())[:40]:
            if not f.is_file():
                continue
            try:
                txt = f.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            for m in re.finditer(r"server_name\s+([^;]+);", txt):
                for dom in m.group(1).split():
                    dom = dom.strip()
                    if DOMAIN_RE.match(dom) and ("nginx", dom) not in seen:
                        seen.add(("nginx", dom))
                        sites.append({"host": dom, "port": 443, "source": f"nginx ({f.name})"})

    # Caddy
    caddyfile = Path("/etc/caddy/Caddyfile")
    if caddyfile.is_file():
        try:
            for ln in caddyfile.read_text(encoding="utf-8", errors="ignore").splitlines():
                s = ln.strip()
                if s and not s.startswith("#") and s.endswith("{"):
                    cand = s[:-1].strip().split()[0].replace("https://", "").replace("http://", "")
                    if DOMAIN_RE.match(cand) and ("caddy", cand) not in seen:
                        seen.add(("caddy", cand))
                        sites.append({"host": cand, "port": 443, "source": "caddy"})
        except OSError:
            pass

    # Apache
    apache_dir = Path("/etc/apache2/sites-enabled")
    if apache_dir.is_dir():
        for f in sorted(apache_dir.iterdir())[:40]:
            if not f.is_file():
                continue
            try:
                txt = f.read_text(encoding="utf-8", errors="ignore")
            except OSError:
                continue
            for m in re.finditer(r"^\s*ServerName\s+([^\s#]+)", txt, re.M):
                dom = m.group(1).strip()
                if DOMAIN_RE.match(dom) and ("apache", dom) not in seen:
                    seen.add(("apache", dom))
                    sites.append({"host": dom, "port": 443, "source": f"apache ({f.name})"})

    return sites


def _check_tls(host: str, port: int = 443, timeout: float = 3.0) -> dict[str, Any]:
    ctx = ssl.create_default_context()
    try:
        with socket.create_connection((host, port), timeout=timeout) as sock:
            with ctx.wrap_socket(sock, server_hostname=host) as ssock:
                cert = ssock.getpeercert()
        not_after = cert.get("notAfter") if cert else None
        days_left = None
        expires_str = "—"
        if not_after:
            dt = datetime.datetime.strptime(not_after, "%b %d %H:%M:%S %Y %Z").replace(
                tzinfo=datetime.timezone.utc
            )
            now = datetime.datetime.now(datetime.timezone.utc)
            days_left = int((dt - now).total_seconds() // 86400)
            expires_str = dt.strftime("%Y-%m-%d")
        issuer_parts = dict(x[0] for x in (cert.get("issuer") or ()) if x)
        issuer = issuer_parts.get("organizationName") or issuer_parts.get("commonName") or "—"
        return {
            "status": "valid" if (days_left is not None and days_left > 0) else "expired",
            "days_left": days_left,
            "expires": expires_str,
            "issuer": issuer,
            "error": "",
        }
    except Exception as exc:
        return {
            "status": "error",
            "days_left": None,
            "expires": "—",
            "issuer": "—",
            "error": str(exc)[:100],
        }


def register(ctx):
    def _load_watchlist() -> list[dict[str, Any]]:
        raw = ctx.read_json("domains.json", [])
        return raw if isinstance(raw, list) else []

    def summary_collector():
        sites = _discover_proxy_sites()
        watch = _load_watchlist()
        return {"proxy_sites": len(sites), "watched": len(watch), "total": len(sites) + len(watch)}

    ctx.add_collector("summary", summary_collector)

    def list_domains(req):
        check = req.param("check", "0") in ("1", "true")
        timeout = max(1.0, min(8.0, float(ctx.get_config().get("timeout_sec") or 3)))
        discovered = _discover_proxy_sites()
        watched = [
            {"host": w["host"], "port": int(w.get("port", 443)), "source": "watchlist", "removable": True}
            for w in _load_watchlist()
            if isinstance(w, dict) and w.get("host")
        ]
        all_items = discovered + watched
        results = []
        for item in all_items[:40]:
            info = (
                _check_tls(item["host"], int(item.get("port", 443)), timeout)
                if check
                else {"status": "non vérifié", "days_left": None, "expires": "—", "issuer": "—", "error": ""}
            )
            results.append({**item, **info})
        return {"items": results, "checked": check}

    def add_domain(req):
        body = req.json() or {}
        host = str(body.get("host") or "").strip().lower()
        host = host.replace("https://", "").replace("http://", "").split("/")[0]
        port = 443
        if ":" in host:
            host, p_str = host.rsplit(":", 1)
            try:
                port = max(1, min(65535, int(p_str)))
            except ValueError:
                return (400, {"error": "Port invalide"})
        if not host or not re.fullmatch(r"[a-z0-9.-]+", host):
            return (400, {"error": "Nom d'hôte invalide"})
        watch = _load_watchlist()
        if not any(w.get("host") == host and int(w.get("port", 443)) == port for w in watch):
            watch.append({"host": host, "port": port})
            ctx.write_json("domains.json", watch)
        return (201, {"host": host, "port": port})

    def remove_domain(req):
        host = req.param("host").lower()
        watch = [w for w in _load_watchlist() if str(w.get("host", "")).lower() != host]
        ctx.write_json("domains.json", watch)
        return {"deleted": host}

    ctx.add_route("GET", "/domains", list_domains)
    ctx.add_route("POST", "/domains", add_domain)
    ctx.add_route("DELETE", "/domains", remove_domain)

"""SQLite time-series metrics history & alert rules plugin (pure Python stdlib)."""

from __future__ import annotations

import atexit
import json
import os
import sqlite3
import threading
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Any


DEFAULT_RULES = [
    {"id": "cpu-high", "metric": "cpu_pct", "op": ">", "threshold": 90.0, "label": "CPU élevé", "enabled": True},
    {"id": "ram-high", "metric": "ram_pct", "op": ">", "threshold": 90.0, "label": "RAM élevée", "enabled": True},
    {"id": "disk-high", "metric": "disk_pct", "op": ">", "threshold": 90.0, "label": "Disque / plein", "enabled": True},
]

RANGE_SECONDS = {
    "1h": 3600,
    "6h": 6 * 3600,
    "24h": 24 * 3600,
    "7d": 7 * 24 * 3600,
}

_STOP_EVENTS: list[threading.Event] = []


def _read_cpu_times() -> tuple[int, int]:
    try:
        with open("/proc/stat", "r", encoding="utf-8") as f:
            line = f.readline().split()
        vals = [int(x) for x in line[1:9]]
        idle = vals[3] + (vals[4] if len(vals) > 4 else 0)
        return sum(vals), idle
    except OSError:
        return 0, 0


def _read_ram_pct() -> float:
    total = avail = 0
    try:
        with open("/proc/meminfo", "r", encoding="utf-8") as f:
            for ln in f:
                if ln.startswith("MemTotal:"):
                    total = int(ln.split()[1])
                elif ln.startswith("MemAvailable:"):
                    avail = int(ln.split()[1])
                if total and avail:
                    break
    except OSError:
        return 0.0
    if total <= 0:
        return 0.0
    return round(max(0.0, min(100.0, (total - avail) * 100.0 / total)), 1)


def _read_disk_pct() -> float:
    try:
        st = os.statvfs("/")
        total = st.f_blocks * st.f_frsize
        free = st.f_bavail * st.f_frsize
        if total <= 0:
            return 0.0
        return round(max(0.0, min(100.0, (total - free) * 100.0 / total)), 1)
    except OSError:
        return 0.0


def _read_net_bytes() -> tuple[int, int]:
    rx = tx = 0
    try:
        with open("/proc/net/dev", "r", encoding="utf-8") as f:
            for ln in f.readlines()[2:]:
                if ":" not in ln:
                    continue
                iface, rest = ln.split(":", 1)
                if iface.strip() == "lo":
                    continue
                cols = rest.split()
                if len(cols) >= 9:
                    rx += int(cols[0])
                    tx += int(cols[8])
    except OSError:
        pass
    return rx, tx


def _read_load1() -> float:
    try:
        return round(os.getloadavg()[0], 2)
    except OSError:
        return 0.0


def _send_webhook(url: str, title: str, message: str) -> tuple[bool, str]:
    target = url.strip()
    if not target or not (target.startswith("http://") or target.startswith("https://")):
        return False, "Webhook URL non configurée ou invalide"
    # Compatible with Discord (content), Slack (text), ntfy & generic JSON webhooks
    payload = json.dumps(
        {
            "content": f"**[SquadPanel] {title}** — {message}",
            "text": f"[SquadPanel] {title} — {message}",
            "title": title,
            "message": message,
            "timestamp": int(time.time()),
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        target,
        data=payload,
        method="POST",
        headers={"Content-Type": "application/json", "User-Agent": "SquadPanel-Alerts/1.0"},
    )
    try:
        with urllib.request.urlopen(req, timeout=6.0) as resp:
            return True, f"HTTP {resp.status}"
    except (urllib.error.URLError, urllib.error.HTTPError, OSError) as exc:
        return False, str(exc)


class HistoryStore:
    def __init__(self, db_path: Path, ctx: Any) -> None:
        self.db_path = db_path
        self.ctx = ctx
        self._lock = threading.Lock()
        self._last_alert_at: dict[str, float] = {}
        self._active_alerts: list[dict[str, Any]] = []
        self._init_db()
        if not ctx.read_json("rules.json", None):
            ctx.write_json("rules.json", DEFAULT_RULES)

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=5.0)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS samples (
                    ts INTEGER PRIMARY KEY,
                    cpu_pct REAL NOT NULL,
                    ram_pct REAL NOT NULL,
                    disk_pct REAL NOT NULL,
                    load1 REAL NOT NULL,
                    net_rx_kib REAL NOT NULL,
                    net_tx_kib REAL NOT NULL
                )
                """
            )
            conn.commit()

    def record(self, row: dict[str, float], retention_days: int) -> None:
        now = int(time.time())
        cutoff = now - max(1, retention_days) * 86400
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO samples (ts, cpu_pct, ram_pct, disk_pct, load1, net_rx_kib, net_tx_kib)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    now,
                    row["cpu_pct"],
                    row["ram_pct"],
                    row["disk_pct"],
                    row["load1"],
                    row["net_rx_kib"],
                    row["net_tx_kib"],
                ),
            )
            conn.execute("DELETE FROM samples WHERE ts < ?", (cutoff,))
            conn.commit()
        self._evaluate_rules(row, now)

    def _evaluate_rules(self, sample: dict[str, float], now: int) -> None:
        cfg = self.ctx.get_config()
        webhook_url = str(cfg.get("webhook_url") or "").strip()
        cooldown = max(30, int(cfg.get("cooldown_sec") or 300))
        rules = self.get_rules()
        active: list[dict[str, Any]] = []
        events_added: list[dict[str, Any]] = []

        for rule in rules:
            if not rule.get("enabled", True):
                continue
            metric = str(rule.get("metric") or "")
            if metric not in sample:
                continue
            val = float(sample[metric])
            thr = float(rule.get("threshold") or 0)
            op = str(rule.get("op") or ">")
            fired = (val > thr) if op == ">" else (val < thr)
            if fired:
                item = {
                    "rule_id": rule["id"],
                    "label": rule.get("label") or rule["id"],
                    "metric": metric,
                    "value": val,
                    "threshold": thr,
                    "op": op,
                    "ts": now,
                }
                active.append(item)
                last = self._last_alert_at.get(rule["id"], 0.0)
                if now - last >= cooldown:
                    self._last_alert_at[rule["id"]] = float(now)
                    msg = f"{item['label']} ({metric}={val} {op} {thr})"
                    sent_info = ""
                    if webhook_url:
                        ok, info = _send_webhook(webhook_url, item["label"], msg)
                        sent_info = f"webhook {'ok' if ok else 'err'}: {info}"
                    events_added.append({**item, "message": msg, "webhook": sent_info})

        with self._lock:
            self._active_alerts = active

        if events_added:
            events = self.ctx.read_json("events.json", [])
            if not isinstance(events, list):
                events = []
            events = (events_added + events)[:120]
            self.ctx.write_json("events.json", events)

    def query_series(self, range_key: str, max_points: int = 180) -> list[dict[str, Any]]:
        span = RANGE_SECONDS.get(range_key, 3600)
        since = int(time.time()) - span
        with self._lock, self._connect() as conn:
            rows = [
                dict(r)
                for r in conn.execute(
                    "SELECT ts, cpu_pct, ram_pct, disk_pct, load1, net_rx_kib, net_tx_kib "
                    "FROM samples WHERE ts >= ? ORDER BY ts ASC",
                    (since,),
                ).fetchall()
            ]
        if len(rows) > max_points:
            step = max(1, len(rows) // max_points)
            rows = rows[::step]
        return rows

    def count_samples(self) -> int:
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT COUNT(*) FROM samples").fetchone()
            return int(row[0]) if row else 0

    def get_rules(self) -> list[dict[str, Any]]:
        raw = self.ctx.read_json("rules.json", DEFAULT_RULES)
        return raw if isinstance(raw, list) else list(DEFAULT_RULES)

    def get_summary(self) -> dict[str, Any]:
        with self._lock:
            active_count = len(self._active_alerts)
        return {
            "samples": self.count_samples(),
            "active_alerts": active_count,
            "rules_count": len(self.get_rules()),
        }


def register(ctx):
    # Stop any previous sampler from a hot-reload
    for ev in _STOP_EVENTS:
        ev.set()
    _STOP_EVENTS.clear()

    store = HistoryStore(ctx.data_dir / "history.db", ctx)
    stop_event = threading.Event()
    _STOP_EVENTS.append(stop_event)

    def _sampler_loop() -> None:
        prev_total, prev_idle = _read_cpu_times()
        prev_rx, prev_tx = _read_net_bytes()
        prev_t = time.monotonic()
        # Capture an initial point quickly so charts are never empty right after boot
        stop_event.wait(0.4)
        while not stop_event.is_set():
            cfg = ctx.get_config()
            interval = max(5, min(300, int(cfg.get("sample_interval_sec") or 15)))
            retention = max(1, min(90, int(cfg.get("retention_days") or 7)))
            now_t = time.monotonic()
            dt = max(0.2, now_t - prev_t)
            tot, idle = _read_cpu_times()
            rx, tx = _read_net_bytes()
            d_tot = max(1, tot - prev_total)
            d_idle = max(0, idle - prev_idle)
            cpu_pct = round(max(0.0, min(100.0, (1.0 - d_idle / d_tot) * 100.0)), 1)
            rx_kib = round(max(0.0, (rx - prev_rx) / dt / 1024.0), 1)
            tx_kib = round(max(0.0, (tx - prev_tx) / dt / 1024.0), 1)
            prev_total, prev_idle, prev_rx, prev_tx, prev_t = tot, idle, rx, tx, now_t
            try:
                store.record(
                    {
                        "cpu_pct": cpu_pct,
                        "ram_pct": _read_ram_pct(),
                        "disk_pct": _read_disk_pct(),
                        "load1": _read_load1(),
                        "net_rx_kib": rx_kib,
                        "net_tx_kib": tx_kib,
                    },
                    retention,
                )
            except Exception:
                pass
            stop_event.wait(interval)

    thread = threading.Thread(target=_sampler_loop, name="squadpanel-metrics-history", daemon=True)
    thread.start()
    atexit.register(stop_event.set)

    ctx.add_collector("summary", store.get_summary)

    def get_series(req):
        rk = req.param("range", "1h")
        if rk not in RANGE_SECONDS:
            rk = "1h"
        return {
            "range": rk,
            "samples": store.query_series(rk),
            "active_alerts": list(store._active_alerts),
            "webhook_configured": bool(str(ctx.get_config().get("webhook_url") or "").strip()),
        }

    def get_rules(req):
        return {"rules": store.get_rules()}

    def add_rule(req):
        body = req.json() or {}
        metric = str(body.get("metric") or "").strip()
        if metric not in ("cpu_pct", "ram_pct", "disk_pct", "load1", "net_rx_kib", "net_tx_kib"):
            return (400, {"error": "Métrique invalide"})
        op = ">" if str(body.get("op") or ">") != "<" else "<"
        try:
            thr = float(body.get("threshold"))
        except (TypeError, ValueError):
            return (400, {"error": "Seuil numérique requis"})
        label = str(body.get("label") or f"{metric} {op} {thr}").strip()[:80]
        rules = store.get_rules()
        rec = {
            "id": uuid.uuid4().hex[:8],
            "metric": metric,
            "op": op,
            "threshold": thr,
            "label": label,
            "enabled": True,
        }
        rules.append(rec)
        ctx.write_json("rules.json", rules)
        return (201, {"rule": rec})

    def delete_rule(req):
        rid = req.param("id")
        rules = [r for r in store.get_rules() if r.get("id") != rid]
        ctx.write_json("rules.json", rules)
        return {"deleted": rid}

    def get_events(req):
        events = ctx.read_json("events.json", [])
        return {"events": events if isinstance(events, list) else []}

    def test_webhook(req):
        body = req.json() or {}
        url = str(body.get("webhook_url") or ctx.get_config().get("webhook_url") or "").strip()
        ok, info = _send_webhook(url, "Test SquadPanel", "Notification de test envoyée avec succès.")
        return (200 if ok else 400, {"ok": ok, "detail": info})

    ctx.add_route("GET", "/series", get_series)
    ctx.add_route("GET", "/rules", get_rules)
    ctx.add_route("POST", "/rules", add_rule)
    ctx.add_route("DELETE", "/rules", delete_rule)
    ctx.add_route("GET", "/events", get_events)
    ctx.add_route("POST", "/test-webhook", test_webhook)

"""Pure-Python Linux telemetry collector (32-bit & 64-bit compatible, zero external deps)."""

from __future__ import annotations

import os
import platform
import socket
import struct
import threading
import time
from pathlib import Path
from typing import Any

IGNORED_FS_TYPES = {
    "proc",
    "sysfs",
    "tmpfs",
    "devtmpfs",
    "devpts",
    "cgroup",
    "cgroup2",
    "pstore",
    "debugfs",
    "tracefs",
    "securityfs",
    "configfs",
    "fusectl",
    "mqueue",
    "hugetlbfs",
    "autofs",
    "squashfs",
    "overlay",
    "nsfs",
    "ramfs",
    "rpc_pipefs",
    "bpf",
    "efivarfs",
}


def _read_text(path: str) -> str:
    try:
        return Path(path).read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def get_os_pretty_name() -> str:
    content = _read_text("/etc/os-release")
    for line in content.splitlines():
        if line.startswith("PRETTY_NAME="):
            return line.split("=", 1)[1].strip().strip('"')
    return f"{platform.system()} {platform.release()}"


def get_cpu_model() -> str:
    content = _read_text("/proc/cpuinfo")
    for key in ("model name", "Hardware", "Model", "Processor"):
        for line in content.splitlines():
            if line.lower().startswith(key.lower()) and ":" in line:
                return line.split(":", 1)[1].strip()
    return platform.processor() or platform.machine()


def get_uptime_seconds() -> float:
    raw = _read_text("/proc/uptime").strip()
    if not raw:
        return 0.0
    try:
        return float(raw.split()[0])
    except (ValueError, IndexError):
        return 0.0


def _read_proc_stat_cpu() -> tuple[int, int] | None:
    """Return (total_jiffies, idle_jiffies) from /proc/stat."""
    content = _read_text("/proc/stat")
    for line in content.splitlines():
        if line.startswith("cpu "):
            parts = line.split()[1:]
            vals = [int(p) for p in parts if p.isdigit()]
            if len(vals) >= 4:
                idle = vals[3] + (vals[4] if len(vals) > 4 else 0)
                total = sum(vals)
                return total, idle
    return None


def _read_meminfo() -> dict[str, Any]:
    data: dict[str, int] = {}
    for line in _read_text("/proc/meminfo").splitlines():
        if ":" not in line:
            continue
        k, v = line.split(":", 1)
        tokens = v.strip().split()
        if tokens and tokens[0].isdigit():
            # Values in /proc/meminfo are in KiB
            data[k.strip()] = int(tokens[0]) * 1024

    total = data.get("MemTotal", 0)
    available = data.get("MemAvailable", data.get("MemFree", 0))
    used = max(0, total - available)
    percent = round((used / total) * 100.0, 1) if total > 0 else 0.0

    swap_total = data.get("SwapTotal", 0)
    swap_free = data.get("SwapFree", 0)
    swap_used = max(0, swap_total - swap_free)
    swap_percent = round((swap_used / swap_total) * 100.0, 1) if swap_total > 0 else 0.0

    return {
        "total_bytes": total,
        "used_bytes": used,
        "available_bytes": available,
        "percent": percent,
        "swap_total_bytes": swap_total,
        "swap_used_bytes": swap_used,
        "swap_percent": swap_percent,
    }


def _read_loadavg() -> list[float]:
    raw = _read_text("/proc/loadavg").strip().split()
    if len(raw) >= 3:
        try:
            return [round(float(raw[0]), 2), round(float(raw[1]), 2), round(float(raw[2]), 2)]
        except ValueError:
            pass
    try:
        return [round(x, 2) for x in os.getloadavg()]
    except OSError:
        return [0.0, 0.0, 0.0]


def _read_disks() -> list[dict[str, Any]]:
    disks: list[dict[str, Any]] = []
    seen_mounts: set[str] = set()
    seen_devices: set[str] = set()

    for line in _read_text("/proc/mounts").splitlines():
        parts = line.split()
        if len(parts) < 3:
            continue
        device, mountpoint, fstype = parts[0], parts[1], parts[2]
        if fstype in IGNORED_FS_TYPES:
            continue
        if not device.startswith("/") and fstype not in ("zfs", "btrfs", "nfs", "nfs4", "cifs"):
            continue
        if mountpoint in seen_mounts or device in seen_devices:
            continue
        if mountpoint.startswith(("/snap/", "/run/", "/sys/", "/proc/")):
            continue

        try:
            st = os.statvfs(mountpoint)
        except OSError:
            continue

        total = st.f_blocks * st.f_frsize
        if total <= 0:
            continue
        free = st.f_bavail * st.f_frsize
        used = max(0, total - (st.f_bfree * st.f_frsize))
        percent = round((used / total) * 100.0, 1)

        seen_mounts.add(mountpoint)
        seen_devices.add(device)
        disks.append(
            {
                "device": device,
                "mount": mountpoint,
                "fstype": fstype,
                "total_bytes": total,
                "used_bytes": used,
                "free_bytes": free,
                "percent": percent,
            }
        )

    return disks


def _read_net_dev() -> tuple[int, int, list[dict[str, Any]]]:
    rx_total = 0
    tx_total = 0
    interfaces: list[dict[str, Any]] = []
    lines = _read_text("/proc/net/dev").splitlines()
    for line in lines[2:]:
        if ":" not in line:
            continue
        iface, rest = line.split(":", 1)
        iface = iface.strip()
        if iface == "lo":
            continue
        cols = rest.split()
        if len(cols) < 16:
            continue
        rx = int(cols[0])
        tx = int(cols[8])
        rx_total += rx
        tx_total += tx
        interfaces.append({"name": iface, "rx_bytes": rx, "tx_bytes": tx})
    return rx_total, tx_total, interfaces


class TelemetrySampler:
    """Samples CPU and Network rates in the background for instant API responses."""

    def __init__(self, interval: float = 2.0) -> None:
        self.interval = max(0.5, interval)
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

        self._prev_cpu: tuple[int, int] | None = _read_proc_stat_cpu()
        self._prev_net: tuple[int, int, float] | None = None
        rx, tx, _ = _read_net_dev()
        self._prev_net = (rx, tx, time.monotonic())

        self._cpu_percent: float = 0.0
        self._net_rx_bps: float = 0.0
        self._net_tx_bps: float = 0.0

        self._static_info = self._collect_static_info()

    def _collect_static_info(self) -> dict[str, Any]:
        bits = struct.calcsize("P") * 8
        return {
            "hostname": socket.gethostname(),
            "os": get_os_pretty_name(),
            "kernel": platform.release(),
            "arch": platform.machine(),
            "bits": bits,
            "cpu_model": get_cpu_model(),
            "cpu_cores": os.cpu_count() or 1,
            "python_version": platform.python_version(),
        }

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop.clear()
        self._thread = threading.Thread(
            target=self._loop, name="squadpanel-telemetry", daemon=True
        )
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=2.0)

    def _loop(self) -> None:
        while not self._stop.wait(self.interval):
            self.sample_once()

    def sample_once(self) -> None:
        now = time.monotonic()
        cpu_cur = _read_proc_stat_cpu()
        rx, tx, _ = _read_net_dev()

        with self._lock:
            if cpu_cur and self._prev_cpu:
                dt = cpu_cur[0] - self._prev_cpu[0]
                di = cpu_cur[1] - self._prev_cpu[1]
                if dt > 0:
                    self._cpu_percent = round(max(0.0, min(100.0, (1.0 - di / dt) * 100.0)), 1)
            self._prev_cpu = cpu_cur

            if self._prev_net:
                elapsed = max(0.001, now - self._prev_net[2])
                self._net_rx_bps = round(max(0.0, (rx - self._prev_net[0]) / elapsed), 1)
                self._net_tx_bps = round(max(0.0, (tx - self._prev_net[1]) / elapsed), 1)
            self._prev_net = (rx, tx, now)

    def get_info(self, node_name: str, core_version: str) -> dict[str, Any]:
        return {
            **self._static_info,
            "node_name": node_name,
            "core_version": core_version,
            "uptime_seconds": round(get_uptime_seconds(), 1),
            "timestamp": int(time.time()),
        }

    def get_metrics(self) -> dict[str, Any]:
        rx_total, tx_total, interfaces = _read_net_dev()
        with self._lock:
            cpu_percent = self._cpu_percent
            rx_bps = self._net_rx_bps
            tx_bps = self._net_tx_bps

        return {
            "timestamp": int(time.time()),
            "uptime_seconds": round(get_uptime_seconds(), 1),
            "cpu": {
                "percent": cpu_percent,
                "cores": self._static_info["cpu_cores"],
                "loadavg": _read_loadavg(),
            },
            "memory": _read_meminfo(),
            "disks": _read_disks(),
            "network": {
                "rx_bytes": rx_total,
                "tx_bytes": tx_total,
                "rx_bps": rx_bps,
                "tx_bps": tx_bps,
                "interfaces": interfaces,
            },
        }

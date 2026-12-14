"""Disks, mountpoints, /proc/diskstats I/O, RAID & S.M.A.R.T. plugin (pure stdlib)."""

from __future__ import annotations

import os
import re
import shutil
import subprocess
from typing import Any


IGNORE_FS = {
    "proc", "sysfs", "tmpfs", "devtmpfs", "devpts", "cgroup", "cgroup2", "pstore",
    "securityfs", "debugfs", "tracefs", "fusectl", "configfs", "hugetlbfs", "mqueue",
    "autofs", "squashfs", "overlay", "efivarfs", "binfmt_misc", "rpc_pipefs", "nsfs",
}
BLOCK_DEV_RE = re.compile(r"^(sd[a-z]+|vd[a-z]+|hd[a-z]+|nvme\d+n\d+|mmcblk\d+|md\d+)$")


def _read_mounts() -> list[dict[str, Any]]:
    mounts: list[dict[str, Any]] = []
    seen_devs: set[tuple[str, str]] = set()
    try:
        with open("/proc/mounts", "r", encoding="utf-8") as f:
            lines = f.readlines()
    except OSError:
        return mounts

    for ln in lines:
        parts = ln.split()
        if len(parts) < 3:
            continue
        dev, mnt, fstype = parts[0], parts[1].replace("\\040", " "), parts[2]
        if fstype in IGNORE_FS or dev.startswith("none") or mnt.startswith(("/snap/", "/run/", "/sys/", "/proc/")):
            continue
        key = (dev, mnt)
        if key in seen_devs:
            continue
        seen_devs.add(key)
        try:
            st = os.statvfs(mnt)
            total = st.f_blocks * st.f_frsize
            if total <= 0:
                continue
            free = st.f_bavail * st.f_frsize
            used = max(0, total - st.f_bfree * st.f_frsize)
            pct = round(used * 100.0 / total, 1)
            mounts.append(
                {
                    "device": dev,
                    "mount": mnt,
                    "fstype": fstype,
                    "total_bytes": total,
                    "used_bytes": used,
                    "free_bytes": free,
                    "percent": pct,
                }
            )
        except OSError:
            continue
    return mounts


def _smart_health(dev_name: str, enabled: bool) -> str:
    if not enabled or not shutil.which("smartctl"):
        return "n/a"
    try:
        p = subprocess.run(["smartctl", "-H", f"/dev/{dev_name}"], capture_output=True, text=True, timeout=3)
        out = (p.stdout + "\n" + p.stderr).upper()
        if "PASSED" in out or "OK" in out:
            return "PASSED"
        if "FAILED" in out:
            return "FAILED"
        if "PERMISSION" in out or p.returncode != 0:
            return "droits req."
    except (OSError, subprocess.TimeoutExpired):
        return "n/a"
    return "n/a"


def _read_block_devices(check_smart: bool) -> list[dict[str, Any]]:
    devices: list[dict[str, Any]] = []
    try:
        with open("/proc/diskstats", "r", encoding="utf-8") as f:
            lines = f.readlines()
    except OSError:
        return devices

    for ln in lines:
        cols = ln.split()
        if len(cols) < 14:
            continue
        name = cols[2]
        if not BLOCK_DEV_RE.match(name):
            continue
        read_sectors = int(cols[5])
        write_sectors = int(cols[9])
        size_bytes = 0
        try:
            with open(f"/sys/block/{name}/size", "r", encoding="utf-8") as sf:
                size_bytes = int(sf.read().strip()) * 512
        except OSError:
            pass
        devices.append(
            {
                "name": f"/dev/{name}",
                "size_bytes": size_bytes,
                "read_bytes": read_sectors * 512,
                "written_bytes": write_sectors * 512,
                "smart": _smart_health(name, check_smart),
            }
        )
    return devices


def _read_raid() -> str:
    try:
        with open("/proc/mdstat", "r", encoding="utf-8") as f:
            txt = f.read().strip()
        arrays = [ln for ln in txt.splitlines() if ln.startswith("md")]
        return f"{len(arrays)} array(s)" if arrays else "aucun RAID md"
    except OSError:
        return "n/a"


def register(ctx):
    def summary_collector():
        mounts = _read_mounts()
        return {
            "count": len(mounts),
            "mounts": [
                {"mount": m["mount"], "percent": m["percent"], "used_bytes": m["used_bytes"], "total_bytes": m["total_bytes"]}
                for m in mounts[:6]
            ],
        }

    ctx.add_collector("summary", summary_collector)

    def get_overview(req):
        check_smart = bool(ctx.get_config().get("check_smart", True))
        return {
            "mounts": _read_mounts(),
            "devices": _read_block_devices(check_smart),
            "raid": _read_raid(),
        }

    ctx.add_route("GET", "/overview", get_overview)

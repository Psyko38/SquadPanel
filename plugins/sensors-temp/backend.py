"""Thermal sensors plugin — reads /sys/class/thermal & /sys/class/hwmon (32/64-bit Linux)."""

from __future__ import annotations

from pathlib import Path
from typing import Any


def _read_sensors() -> list[dict[str, Any]]:
    sensors: list[dict[str, Any]] = []
    seen_labels: set[str] = set()

    # 1. /sys/class/hwmon/hwmon*/temp*_input
    hwmon_root = Path("/sys/class/hwmon")
    if hwmon_root.is_dir():
        for hdir in sorted(hwmon_root.iterdir()):
            chip = ""
            try:
                chip = (hdir / "name").read_text(encoding="utf-8").strip()
            except OSError:
                chip = hdir.name
            for temp_file in sorted(hdir.glob("temp*_input")):
                prefix = temp_file.name.replace("_input", "")
                label_file = hdir / f"{prefix}_label"
                try:
                    raw = temp_file.read_text(encoding="utf-8").strip()
                    celsius = round(int(raw) / 1000.0, 1)
                except (OSError, ValueError):
                    continue
                if celsius <= -40 or celsius >= 150:
                    continue
                try:
                    sub_label = label_file.read_text(encoding="utf-8").strip()
                except OSError:
                    sub_label = prefix
                label = f"{chip} · {sub_label}"
                if label in seen_labels:
                    continue
                seen_labels.add(label)
                sensors.append({"label": label, "celsius": celsius, "source": "hwmon"})

    # 2. Fallback /sys/class/thermal/thermal_zone*
    if not sensors:
        thermal_root = Path("/sys/class/thermal")
        if thermal_root.is_dir():
            for zdir in sorted(thermal_root.glob("thermal_zone*")):
                try:
                    raw = (zdir / "temp").read_text(encoding="utf-8").strip()
                    celsius = round(int(raw) / 1000.0, 1)
                except (OSError, ValueError):
                    continue
                if celsius <= -40 or celsius >= 150:
                    continue
                try:
                    ztype = (zdir / "type").read_text(encoding="utf-8").strip()
                except OSError:
                    ztype = zdir.name
                sensors.append({"label": ztype, "celsius": celsius, "source": "thermal"})

    return sensors[:16]


def register(ctx) -> None:
    def collect_temps() -> dict[str, Any]:
        sensors = _read_sensors()
        max_c = max((s["celsius"] for s in sensors), default=None)
        return {"max_celsius": max_c, "sensors": sensors}

    ctx.add_collector("temps", collect_temps)

    def handle_readings(_req):
        return collect_temps()

    ctx.add_route("GET", "/readings", handle_readings)

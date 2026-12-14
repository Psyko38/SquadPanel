"""Example full-stack backend plugin for SquadPanel Core."""

from __future__ import annotations

import os
import time


def register(ctx) -> None:
    ctx.log("Registering example-starter routes and collectors")

    # 1. Custom metric collector (merged into /api/metrics -> plugins.example-starter.process_count)
    def collect_process_count() -> int:
        try:
            return sum(1 for name in os.listdir("/proc") if name.isdigit())
        except OSError:
            return 0

    ctx.add_collector("process_count", collect_process_count)

    # 2. Custom API route: GET /api/plugins/example-starter/ping
    def handle_ping(_req):
        return {
            "plugin": ctx.plugin_id,
            "pong": True,
            "server_time": int(time.time()),
            "process_count": collect_process_count(),
        }

    ctx.add_route("GET", "/ping", handle_ping)

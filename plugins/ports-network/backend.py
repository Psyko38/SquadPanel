"""Ports & Network Connections plugin — pure-Linux /proc/net/* parser (32/64-bit)."""

from __future__ import annotations

import socket
import struct
from pathlib import Path
from typing import Any

TCP_STATES = {
    "01": "ESTABLISHED",
    "02": "SYN_SENT",
    "03": "SYN_RECV",
    "04": "FIN_WAIT1",
    "05": "FIN_WAIT2",
    "06": "TIME_WAIT",
    "07": "CLOSE",
    "08": "CLOSE_WAIT",
    "09": "LAST_ACK",
    "0A": "LISTEN",
    "0B": "CLOSING",
}


def _decode_ipv4(hex_addr: str) -> str:
    try:
        packed = struct.pack("<L", int(hex_addr, 16))
        return socket.inet_ntoa(packed)
    except Exception:
        return hex_addr


def _decode_ipv6(hex_addr: str) -> str:
    try:
        # /proc/net/tcp6 stores 4 little-endian 32-bit words
        words = [int(hex_addr[i : i + 8], 16) for i in range(0, 32, 8)]
        packed = struct.pack("<4I", *words)
        return socket.inet_ntop(socket.AF_INET6, packed)
    except Exception:
        return hex_addr


def _parse_proc_net(path: str, proto: str, ipv6: bool = False) -> list[dict[str, Any]]:
    p = Path(path)
    if not p.is_file():
        return []
    entries: list[dict[str, Any]] = []
    try:
        lines = p.read_text(encoding="utf-8", errors="replace").splitlines()[1:]
    except OSError:
        return []

    for line in lines:
        cols = line.split()
        if len(cols) < 4:
            continue
        local_hex, port_hex = cols[1].split(":", 1)
        state_hex = cols[3].upper()
        port = int(port_hex, 16)
        addr = _decode_ipv6(local_hex) if ipv6 else _decode_ipv4(local_hex)
        state = TCP_STATES.get(state_hex, state_hex) if proto.startswith("tcp") else (
            "LISTEN" if state_hex == "07" else "OPEN"
        )
        entries.append(
            {
                "proto": proto,
                "address": addr,
                "port": port,
                "state": state,
            }
        )
    return entries


def _collect_all() -> dict[str, Any]:
    sockets = (
        _parse_proc_net("/proc/net/tcp", "tcp", False)
        + _parse_proc_net("/proc/net/tcp6", "tcp6", True)
        + _parse_proc_net("/proc/net/udp", "udp", False)
        + _parse_proc_net("/proc/net/udp6", "udp6", True)
    )
    listening = [s for s in sockets if s["state"] == "LISTEN"]
    # Deduplicate (proto, address, port)
    seen: set[tuple[str, str, int]] = set()
    unique_listening: list[dict[str, Any]] = []
    for item in sorted(listening, key=lambda x: (x["port"], x["proto"])):
        key = (item["proto"], item["address"], item["port"])
        if key not in seen:
            seen.add(key)
            unique_listening.append(item)

    established = sum(1 for s in sockets if s["state"] == "ESTABLISHED")
    time_wait = sum(1 for s in sockets if s["state"] == "TIME_WAIT")

    return {
        "listening_count": len(unique_listening),
        "established": established,
        "time_wait": time_wait,
        "listening": unique_listening[:120],
    }


def register(ctx) -> None:
    def collect_summary() -> dict[str, Any]:
        data = _collect_all()
        unique_ports = sorted({item["port"] for item in data["listening"]})
        return {
            "listening_count": data["listening_count"],
            "established": data["established"],
            "time_wait": data["time_wait"],
            "ports": unique_ports[:14],
        }

    ctx.add_collector("summary", collect_summary)

    def handle_sockets(req):
        proto = (req.query.get("proto") or ["all"])[0].lower()
        data = _collect_all()
        items = data["listening"]
        if proto != "all":
            items = [i for i in items if i["proto"] == proto]
        return {
            "listening_count": len(items),
            "established": data["established"],
            "time_wait": data["time_wait"],
            "listening": items,
        }

    ctx.add_route("GET", "/sockets", handle_sockets)

"""Firewall (UFW / nftables / iptables) & Fail2ban plugin (pure Python stdlib)."""

from __future__ import annotations

import re
import shutil
import subprocess
from typing import Any


def _run_cmd(cmd: list[str], timeout: float = 4.0) -> tuple[int, str, str]:
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return p.returncode, p.stdout, p.stderr
    except (OSError, subprocess.TimeoutExpired) as exc:
        return -1, "", str(exc)


def _read_firewall() -> dict[str, Any]:
    rules: list[dict[str, Any]] = []
    backend = "none"
    active = False
    note = ""

    if shutil.which("ufw"):
        backend = "ufw"
        rc, out, err = _run_cmd(["ufw", "status", "numbered"])
        if rc == 0:
            for ln in out.splitlines():
                low = ln.strip().lower()
                if low.startswith("status:"):
                    active = "active" in low and "inactive" not in low
                m = re.match(r"^\[\s*(\d+)\]\s+(.+?)\s{2,}(ALLOW|DENY|REJECT|LIMIT)(?:\s+(IN|OUT|FWD))?\s*(.*)$", ln.strip())
                if m:
                    rules.append(
                        {
                            "num": m.group(1),
                            "target": m.group(2).strip(),
                            "action": f"{m.group(3)} {m.group(4) or ''}".strip(),
                            "source": m.group(5).strip() or "Anywhere",
                        }
                    )
        else:
            note = (err or out or "Droits insuffisants pour lire ufw").strip().splitlines()[0]
    elif shutil.which("nft"):
        backend = "nftables"
        rc, out, err = _run_cmd(["nft", "list", "ruleset"])
        if rc == 0:
            active = bool(out.strip())
            idx = 1
            for ln in out.splitlines():
                s = ln.strip()
                if s and not s.startswith(("table ", "chain ", "}", "{", "type ", "policy ")):
                    rules.append({"num": str(idx), "target": "nft", "action": s[:60], "source": s[60:120] or "—"})
                    idx += 1
                    if idx > 150:
                        break
        else:
            note = (err or "Droits insuffisants pour nft").strip().splitlines()[0]
    elif shutil.which("iptables"):
        backend = "iptables"
        rc, out, err = _run_cmd(["iptables", "-S"])
        if rc == 0:
            active = True
            for i, ln in enumerate(out.splitlines()[:150], 1):
                rules.append({"num": str(i), "target": "iptables", "action": ln[:80], "source": "—"})
        else:
            note = (err or "Droits insuffisants pour iptables").strip().splitlines()[0]

    return {"backend": backend, "active": active, "rules": rules, "note": note}


def _read_fail2ban() -> dict[str, Any]:
    if not shutil.which("fail2ban-client"):
        return {"available": False, "jails": [], "banned_count": 0, "note": "fail2ban non installé"}
    rc, out, err = _run_cmd(["fail2ban-client", "status"])
    if rc != 0:
        return {"available": False, "jails": [], "banned_count": 0, "note": (err or out).strip()[:120]}

    jail_names: list[str] = []
    for ln in out.splitlines():
        if "Jail list:" in ln:
            raw = ln.split("Jail list:", 1)[1].strip()
            jail_names = [j.strip() for j in raw.split(",") if j.strip()]

    jails: list[dict[str, Any]] = []
    total_banned = 0
    for j in jail_names[:20]:
        rc2, out2, _ = _run_cmd(["fail2ban-client", "status", j])
        if rc2 != 0:
            continue
        cur_banned = 0
        ips: list[str] = []
        for ln in out2.splitlines():
            if "Currently banned:" in ln:
                try:
                    cur_banned = int(ln.split(":", 1)[1].strip())
                except ValueError:
                    pass
            elif "Banned IP list:" in ln:
                ips = [ip for ip in ln.split(":", 1)[1].strip().split() if ip]
        total_banned += cur_banned
        jails.append({"jail": j, "banned": cur_banned, "ips": ", ".join(ips[:10]) or "—"})

    return {"available": True, "jails": jails, "banned_count": total_banned, "note": ""}


def register(ctx):
    def summary_collector():
        # Ultra-lightweight summary
        return {
            "ufw": bool(shutil.which("ufw")),
            "nft": bool(shutil.which("nft")),
            "fail2ban": bool(shutil.which("fail2ban-client")),
        }

    ctx.add_collector("summary", summary_collector)

    def get_status(req):
        fw = _read_firewall()
        f2b = _read_fail2ban()
        return {"firewall": fw, "fail2ban": f2b}

    def unban_ip(req):
        if not ctx.get_config().get("allow_write_actions", False):
            return (403, {"error": "Activez 'allow_write_actions' dans Plugins → Configurer pour débannir une IP."})
        body = req.json() or {}
        jail = str(body.get("jail") or "").strip()
        ip = str(body.get("ip") or "").strip()
        if not jail or not ip or not re.fullmatch(r"[a-zA-Z0-9_.-]+", jail) or not re.fullmatch(r"[0-9a-fA-F:.]+", ip):
            return (400, {"error": "Paramètres jail/ip invalides"})
        rc, out, err = _run_cmd(["fail2ban-client", "set", jail, "unbanip", ip])
        return (200 if rc == 0 else 500, {"ok": rc == 0, "output": (out or err).strip()})

    ctx.add_route("GET", "/status", get_status)
    ctx.add_route("POST", "/unban", unban_ip)

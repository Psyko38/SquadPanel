"""True Linux PTY Web Shell backend plugin for SquadPanel Core.

Pure Python standard library (pty, termios, fcntl, subprocess, pwd, select).
Works natively on 32-bit and 64-bit Linux, local and multi-server proxied.
"""

from __future__ import annotations

import atexit
import base64
from collections import deque
import errno
import fcntl
import os
import pty
import pwd
import select
import signal
import socket
import struct
import subprocess
import termios
import threading
import time
import uuid
from typing import Any


INTERACTIVE_FLAG_SHELLS = {"bash", "zsh", "fish", "ksh", "ash", "dash", "sh"}
STRIP_ENV_PREFIXES = (
    "VSCODE_",
    "TERM_PROGRAM",
    "TMUX",
    "KITTY_",
    "WEZTERM_",
    "ALACRITTY_",
    "GNOME_TERMINAL_",
    "KONSOLE_",
    "WT_",
    "ANTIGRAVITY_",
)
STRIP_ENV_KEYS = {"STY", "VTE_VERSION", "PROMPT_COMMAND", "BASH_ENV", "ENV", "CDPATH"}
MAX_BUFFER_BYTES = 2 * 1024 * 1024  # 2 MiB rolling output buffer per session


def _qparam(req: Any, name: str, default: str = "") -> str:
    if hasattr(req, "param"):
        return req.param(name, default)
    vals = req.query.get(name) if isinstance(getattr(req, "query", None), dict) else None
    return vals[0].strip() if vals and vals[0] is not None else default


def _qint(req: Any, name: str, default: int = 0, min_val: int | None = None) -> int:
    raw = _qparam(req, name, "")
    try:
        val = int(raw) if raw else default
    except ValueError:
        val = default
    return max(min_val, val) if min_val is not None else val


def _resolve_user_env(configured_shell: str = "") -> dict[str, Any]:
    uid = os.getuid()
    gid = os.getgid()
    try:
        pw = pwd.getpwuid(uid)
        username = pw.pw_name
        home = pw.pw_dir or os.path.expanduser("~") or "/"
        pw_shell = pw.pw_shell
    except KeyError:
        username = os.environ.get("USER") or f"uid{uid}"
        home = os.environ.get("HOME") or "/"
        pw_shell = os.environ.get("SHELL") or "/bin/sh"

    candidates = [
        configured_shell.strip(),
        pw_shell,
        os.environ.get("SHELL", ""),
        "/bin/bash",
        "/usr/bin/bash",
        "/bin/sh",
    ]
    shell = "/bin/sh"
    for cand in candidates:
        if cand and os.path.isfile(cand) and os.access(cand, os.X_OK):
            shell = cand
            break

    if not os.path.isdir(home):
        home = "/"

    return {
        "user": username,
        "uid": uid,
        "gid": gid,
        "home": home,
        "shell": shell,
        "hostname": socket.gethostname(),
    }


def _set_winsize(fd: int, cols: int, rows: int) -> None:
    winsize = struct.pack("HHHH", rows, cols, 0, 0)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, winsize)


def _attach_ctty() -> None:
    try:
        fcntl.ioctl(0, termios.TIOCSCTTY, 0)
    except OSError:
        pass


class PtySession:
    """Manages a single interactive Linux PTY process with thread-safe chunk buffering."""

    def __init__(self, user_info: dict[str, Any], cols: int, rows: int, cwd: str | None = None) -> None:
        self.id = uuid.uuid4().hex[:12]
        self.user = user_info["user"]
        self.shell = user_info["shell"]
        self.home = user_info["home"]
        self.hostname = user_info["hostname"]
        self.cols = max(20, min(400, int(cols)))
        self.rows = max(5, min(150, int(rows)))
        self.created_at = time.time()
        self.last_activity = self.created_at

        start_dir = cwd if (cwd and os.path.isdir(cwd)) else self.home

        env = {
            k: v
            for k, v in os.environ.items()
            if k not in STRIP_ENV_KEYS and not k.startswith(STRIP_ENV_PREFIXES)
        }
        env["TERM"] = "xterm-256color"
        env["COLORTERM"] = "truecolor"
        env["USER"] = self.user
        env["LOGNAME"] = self.user
        env["HOME"] = self.home
        env["SHELL"] = self.shell
        env["COLUMNS"] = str(self.cols)
        env["LINES"] = str(self.rows)
        if "UTF-8" not in env.get("LANG", "").upper() and "UTF8" not in env.get("LANG", "").upper():
            env["LANG"] = "C.UTF-8"

        master_fd, slave_fd = pty.openpty()
        try:
            _set_winsize(slave_fd, self.cols, self.rows)
            argv = [self.shell]
            if os.path.basename(self.shell) in INTERACTIVE_FLAG_SHELLS:
                argv.append("-i")
            self._proc = subprocess.Popen(
                argv,
                cwd=start_dir,
                env=env,
                stdin=slave_fd,
                stdout=slave_fd,
                stderr=slave_fd,
                start_new_session=True,
                preexec_fn=_attach_ctty,
                close_fds=True,
            )
        except Exception:
            os.close(master_fd)
            os.close(slave_fd)
            raise
        finally:
            try:
                os.close(slave_fd)
            except OSError:
                pass

        self._master_fd: int | None = master_fd
        self._cond = threading.Condition()
        self._chunks: deque[tuple[int, bytes]] = deque()
        self._buffered_bytes = 0
        self._seq = 0
        self._closed = False
        self.alive = True
        self.exit_code: int | None = None

        self._reader = threading.Thread(
            target=self._read_loop,
            name=f"squadpanel-pty-{self.id}",
            daemon=True,
        )
        self._reader.start()

    def _read_loop(self) -> None:
        try:
            while not self._closed:
                fd = self._master_fd
                if fd is None:
                    break
                try:
                    ready, _, _ = select.select([fd], [], [], 0.25)
                except (OSError, ValueError):
                    break

                if ready:
                    try:
                        data = os.read(fd, 65536)
                    except OSError as e:
                        if e.errno in (errno.EIO, errno.EBADF):
                            break
                        if e.errno == errno.EINTR:
                            continue
                        break
                    if not data:
                        break
                    with self._cond:
                        self._seq += 1
                        self._chunks.append((self._seq, data))
                        self._buffered_bytes += len(data)
                        while self._buffered_bytes > MAX_BUFFER_BYTES and len(self._chunks) > 1:
                            _, dropped = self._chunks.popleft()
                            self._buffered_bytes -= len(dropped)
                        self.last_activity = time.time()
                        self._cond.notify_all()
                else:
                    if self._proc.poll() is not None:
                        # Drain any final bytes still waiting on master_fd
                        try:
                            r2, _, _ = select.select([fd], [], [], 0.05)
                            if r2:
                                tail = os.read(fd, 65536)
                                if tail:
                                    with self._cond:
                                        self._seq += 1
                                        self._chunks.append((self._seq, tail))
                                        self._buffered_bytes += len(tail)
                                        self._cond.notify_all()
                        except OSError:
                            pass
                        break
        finally:
            code = self._proc.poll()
            if code is None:
                try:
                    code = self._proc.wait(timeout=0.5)
                except subprocess.TimeoutExpired:
                    code = None
            with self._cond:
                self.alive = False
                self.exit_code = code
                self._cond.notify_all()

    def write(self, data: bytes) -> None:
        if not data:
            return
        with self._cond:
            if self._closed or self._master_fd is None or not self.alive:
                raise RuntimeError("Session shell fermée")
            fd = self._master_fd
            self.last_activity = time.time()

        view = memoryview(data)
        written = 0
        while written < len(view):
            try:
                n = os.write(fd, view[written:])
                if n <= 0:
                    break
                written += n
            except OSError as e:
                if e.errno == errno.EINTR:
                    continue
                raise RuntimeError(f"Écriture PTY échouée: {e}") from e

    def resize(self, cols: int, rows: int) -> None:
        c = max(20, min(400, int(cols)))
        r = max(5, min(150, int(rows)))
        with self._cond:
            self.cols = c
            self.rows = r
            self.last_activity = time.time()
            fd = self._master_fd
        if fd is not None:
            try:
                _set_winsize(fd, c, r)
            except OSError:
                pass
        if self.alive:
            try:
                os.killpg(self._proc.pid, signal.SIGWINCH)
            except OSError:
                pass

    def poll(self, since_seq: int, timeout: float = 1.5) -> dict[str, Any]:
        wait_sec = max(0.0, min(3.0, float(timeout)))
        deadline = time.monotonic() + wait_sec

        with self._cond:
            self.last_activity = time.time()
            while self._seq <= since_seq and self.alive and not self._closed:
                rem = deadline - time.monotonic()
                if rem <= 0:
                    break
                self._cond.wait(timeout=rem)

            out = bytearray()
            for chunk_seq, payload in self._chunks:
                if chunk_seq > since_seq:
                    out.extend(payload)

            return {
                "id": self.id,
                "seq": self._seq,
                "data_b64": base64.b64encode(bytes(out)).decode("ascii") if out else "",
                "alive": self.alive,
                "exit_code": self.exit_code,
                "cols": self.cols,
                "rows": self.rows,
            }

    def close(self) -> None:
        with self._cond:
            if self._closed:
                return
            self._closed = True
            fd = self._master_fd
            self._master_fd = None
            self._cond.notify_all()

        if self._proc.poll() is None:
            for sig in (signal.SIGHUP, signal.SIGTERM, signal.SIGKILL):
                try:
                    os.killpg(self._proc.pid, sig)
                except OSError:
                    try:
                        self._proc.send_signal(sig)
                    except OSError:
                        pass
                try:
                    self._proc.wait(timeout=0.3)
                    break
                except subprocess.TimeoutExpired:
                    continue

        if fd is not None:
            try:
                os.close(fd)
            except OSError:
                pass

        with self._cond:
            self.alive = False
            self.exit_code = self._proc.poll()
            self._cond.notify_all()

    def to_meta(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "user": self.user,
            "hostname": self.hostname,
            "shell": self.shell,
            "home": self.home,
            "cols": self.cols,
            "rows": self.rows,
            "alive": self.alive,
            "exit_code": self.exit_code,
            "created_at": int(self.created_at),
        }


def register(ctx: Any) -> None:
    cfg = ctx.get_config()
    configured_shell = str(cfg.get("shell") or "")
    max_sessions = max(1, min(16, int(cfg.get("max_sessions", 4))))
    idle_timeout = max(60, int(cfg.get("idle_timeout_sec", 1800)))

    user_info = _resolve_user_env(configured_shell)
    sessions: dict[str, PtySession] = {}
    lock = threading.RLock()

    def _reap_stale() -> None:
        now = time.time()
        to_remove: list[PtySession] = []
        with lock:
            for sid, sess in list(sessions.items()):
                idle = now - sess.last_activity
                if idle > idle_timeout or (not sess.alive and idle > 60):
                    to_remove.append(sessions.pop(sid))
        for sess in to_remove:
            sess.close()

    def _cleanup_all() -> None:
        with lock:
            items = list(sessions.values())
            sessions.clear()
        for sess in items:
            sess.close()

    atexit.register(_cleanup_all)

    def get_info(_req: Any) -> dict[str, Any]:
        _reap_stale()
        with lock:
            active = sum(1 for s in sessions.values() if s.alive)
        return {**user_info, "active_sessions": active, "max_sessions": max_sessions}

    def list_sessions(_req: Any) -> dict[str, Any]:
        _reap_stale()
        with lock:
            return {"sessions": [s.to_meta() for s in sessions.values()]}

    def create_session(req: Any) -> tuple[int, dict[str, Any]]:
        _reap_stale()
        body = req.json() or {}
        cols = int(body.get("cols") or 100)
        rows = int(body.get("rows") or 30)
        cwd = str(body.get("cwd") or "").strip() or None

        with lock:
            # Close dead sessions first if at capacity
            for sid, s in list(sessions.items()):
                if not s.alive:
                    sessions.pop(sid).close()
            if len(sessions) >= max_sessions:
                oldest = min(sessions.values(), key=lambda s: s.last_activity)
                sessions.pop(oldest.id, None)
                oldest.close()

            sess = PtySession(user_info, cols=cols, rows=rows, cwd=cwd)
            sessions[sess.id] = sess

        ctx.log(f"Started PTY session {sess.id} ({sess.user}@{sess.hostname} via {sess.shell})")
        return 201, sess.to_meta()

    def poll_session(req: Any) -> tuple[int, dict[str, Any]]:
        sid = _qparam(req, "id")
        seq = _qint(req, "seq", 0, min_val=0)
        try:
            timeout = float(_qparam(req, "timeout", "1.5"))
        except ValueError:
            timeout = 1.5

        with lock:
            sess = sessions.get(sid)
        if not sess:
            return 404, {"error": "Session introuvable"}
        return 200, sess.poll(seq, timeout=timeout)

    def write_input(req: Any) -> tuple[int, dict[str, Any]]:
        body = req.json() or {}
        sid = str(body.get("id") or "").strip()
        with lock:
            sess = sessions.get(sid)
        if not sess:
            return 404, {"error": "Session introuvable"}

        if body.get("data_b64"):
            try:
                raw = base64.b64decode(str(body["data_b64"]))
            except Exception:
                return 400, {"error": "Encodage base64 invalide"}
        else:
            raw = str(body.get("data") or "").encode("utf-8")

        try:
            sess.write(raw)
        except RuntimeError as e:
            return 410, {"error": str(e)}
        return 200, {"ok": True}

    def resize_session(req: Any) -> tuple[int, dict[str, Any]]:
        body = req.json() or {}
        sid = str(body.get("id") or "").strip()
        cols = int(body.get("cols") or 100)
        rows = int(body.get("rows") or 30)
        with lock:
            sess = sessions.get(sid)
        if not sess:
            return 404, {"error": "Session introuvable"}
        sess.resize(cols, rows)
        return 200, {"ok": True, "cols": sess.cols, "rows": sess.rows}

    def close_session(req: Any) -> tuple[int, dict[str, Any]]:
        sid = _qparam(req, "id")
        with lock:
            sess = sessions.pop(sid, None)
        if not sess:
            return 404, {"error": "Session introuvable"}
        sess.close()
        ctx.log(f"Closed PTY session {sid}")
        return 200, {"closed": sid}

    ctx.add_collector(
        "status",
        lambda: {
            "user": user_info["user"],
            "shell": os.path.basename(user_info["shell"]),
            "active_sessions": sum(1 for s in list(sessions.values()) if s.alive),
        },
    )
    ctx.add_route("GET", "/info", get_info)
    ctx.add_route("GET", "/sessions", list_sessions)
    ctx.add_route("POST", "/sessions", create_session)
    ctx.add_route("GET", "/sessions/poll", poll_session)
    ctx.add_route("POST", "/sessions/input", write_input)
    ctx.add_route("POST", "/sessions/resize", resize_session)
    ctx.add_route("DELETE", "/sessions", close_session)

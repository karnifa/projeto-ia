"""Opt-in real server/audio checks in a hidden Windows console, no browser.

Uses a missing engine executable so existing OpenCode data/ports stay untouched.
The engine-shaped descendant tree is covered by audio.test.mjs/console-close.py.
"""
import ctypes as c
from ctypes import wintypes as w
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
from urllib.request import urlopen

root = Path(__file__).resolve().parents[1]
k = c.WinDLL("kernel32", use_last_error=True)
u = c.WinDLL("user32", use_last_error=True)
u.PostMessageW.argtypes = [w.HWND, w.UINT, w.WPARAM, w.LPARAM]
k.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
k.OpenProcess.restype = w.HANDLE
k.WaitForSingleObject.argtypes = [w.HANDLE, w.DWORD]
k.CloseHandle.argtypes = [w.HANDLE]


def alive(pid):
    handle = k.OpenProcess(0x00100000, False, pid)
    if not handle:
        return False
    try:
        return k.WaitForSingleObject(handle, 0) == 258
    finally:
        k.CloseHandle(handle)


for mode in ("close", "ctrl-c"):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    env = {**os.environ, "VISIUM_HOST": "127.0.0.1", "VISIUM_PORT": str(port),
           "VISIUM_NO_BROWSER": "1", "VISIUM_ENGINE_EXE": str(root / "tests/missing-engine.exe")}
    startup = subprocess.STARTUPINFO()
    startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    startup.wShowWindow = 0
    owner = subprocess.Popen(
        [sys.executable, "-u", str(root / "tests/fixtures/console-owner.py"),
         "node", str(root / "app/server/index.ts")], env=env, cwd=root,
        creationflags=subprocess.CREATE_NEW_CONSOLE, startupinfo=startup,
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    pids = [owner.pid]
    try:
        event = json.loads(owner.stdout.readline())
        pids.append(event["server"])
        assert event["console"]
        health = None
        deadline = time.monotonic() + 45
        while time.monotonic() < deadline:
            try:
                with urlopen(f"http://127.0.0.1:{port}/api/health", timeout=1) as response:
                    health = json.load(response)
                if health["audio"]["state"] in ("ready", "error", "disabled"):
                    break
            except OSError:
                pass
            time.sleep(.1)
        assert health and health["audio"]["state"] == "ready", health
        pids.append(health["audio"]["pid"])
        if mode == "close":
            assert u.PostMessageW(event["console"], 0x0010, 0, 0)
        else:
            # Attach only a disposable helper to the isolated test console.
            sender = (
                "import ctypes as c,sys,time; k=c.WinDLL('kernel32'); "
                "k.FreeConsole(); assert k.AttachConsole(int(sys.argv[1])); "
                "k.SetConsoleCtrlHandler(None,True); "
                "assert k.GenerateConsoleCtrlEvent(0,0); time.sleep(.3)"
            )
            subprocess.run([sys.executable, "-c", sender, str(owner.pid)], check=True, timeout=5)
        owner.wait(timeout=12)
        deadline = time.monotonic() + 8
        while any(alive(pid) for pid in pids) and time.monotonic() < deadline:
            time.sleep(.05)
        assert not any(alive(pid) for pid in pids), (mode, pids)
        with socket.socket() as sock:
            assert sock.connect_ex(("127.0.0.1", port)) != 0
        print(f"OK: {mode} encerrou servidor + ditado real e liberou a porta.", flush=True)
    finally:
        for pid in pids:
            if alive(pid):
                subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True)

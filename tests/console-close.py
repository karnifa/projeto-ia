"""Close a hidden Windows console with WM_CLOSE, equivalent to its X button."""
import ctypes as c
from ctypes import wintypes as w
import json
from pathlib import Path
import subprocess
import sys
import time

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


startup = subprocess.STARTUPINFO()
startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
startup.wShowWindow = 0
owner = subprocess.Popen(
    [sys.executable, "-u", str(root / "tests/fixtures/console-owner.py"),
     "node", str(root / "tests/fixtures/guard-tree.mjs")],
    creationflags=subprocess.CREATE_NEW_CONSOLE, startupinfo=startup,
    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
)
pids = []
try:
    for _ in range(2):
        event = json.loads(owner.stdout.readline())
        if "console" in event:
            hwnd = event["console"]
            pids.append(event["server"])
        else:
            pids.extend([event["child"], event["grandchild"]])
    assert hwnd, "A real console window is required"
    assert all(alive(pid) for pid in pids)
    assert u.PostMessageW(hwnd, 0x0010, 0, 0), c.WinError(c.get_last_error())
    owner.wait(timeout=12)
    deadline = time.monotonic() + 8
    while any(alive(pid) for pid in pids) and time.monotonic() < deadline:
        time.sleep(.05)
    assert not any(alive(pid) for pid in pids), "Orphan processes after console close"
    print("OK: fechar o console encerrou servidor, filho e neto.")
finally:
    for pid in [owner.pid, *pids]:
        if alive(pid):
            subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True)

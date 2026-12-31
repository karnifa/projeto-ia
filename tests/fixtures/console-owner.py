"""Test helper: a hidden, real Windows console containing the process tree."""
import ctypes as c
from ctypes import wintypes as w
import json
import subprocess
import sys

k = c.WinDLL("kernel32")
k.GetConsoleWindow.restype = w.HWND
child = subprocess.Popen(sys.argv[1:])
print(json.dumps({"console": k.GetConsoleWindow(), "server": child.pid}), flush=True)
try:
    child.wait()
except KeyboardInterrupt:
    child.wait()

"""Own a Windows job for the Node server and its future descendants.

Spawned BEFORE assigning Node to the job, so this guardian is outside it.
The only job handle stays here. Parent exit, guardian exit or console close
releases that handle and terminates remaining members, including grandchildren.
API reference: https://learn.microsoft.com/windows/win32/procthread/job-objects
"""
import ctypes as c
from ctypes import wintypes as w
import sys

k = c.WinDLL("kernel32", use_last_error=True)


class Basic(c.Structure):
    _fields_ = [("process_time", c.c_longlong), ("job_time", c.c_longlong),
                ("flags", w.DWORD), ("min_ws", c.c_size_t), ("max_ws", c.c_size_t),
                ("active", w.DWORD), ("affinity", c.c_size_t),
                ("priority", w.DWORD), ("scheduling", w.DWORD)]


class IO(c.Structure):
    _fields_ = [(name, c.c_ulonglong) for name in
                ("read_ops", "write_ops", "other_ops", "read_bytes", "write_bytes", "other_bytes")]


class Extended(c.Structure):
    _fields_ = [("basic", Basic), ("io", IO), ("process_memory", c.c_size_t),
                ("job_memory", c.c_size_t), ("peak_process", c.c_size_t),
                ("peak_job", c.c_size_t)]


k.CreateJobObjectW.argtypes = [c.c_void_p, w.LPCWSTR]
k.CreateJobObjectW.restype = w.HANDLE
k.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
k.OpenProcess.restype = w.HANDLE
k.SetInformationJobObject.argtypes = [w.HANDLE, c.c_int, c.c_void_p, w.DWORD]
k.AssignProcessToJobObject.argtypes = [w.HANDLE, w.HANDLE]
k.WaitForSingleObject.argtypes = [w.HANDLE, w.DWORD]
k.WaitForSingleObject.restype = w.DWORD
k.CloseHandle.argtypes = [w.HANDLE]
k.SetConsoleCtrlHandler.argtypes = [c.c_void_p, w.BOOL]


def check(result):
    if not result:
        raise c.WinError(c.get_last_error())
    return result


def main():
    # Ignore Ctrl+C here: Node performs graceful shutdown. Console close still
    # terminates the guardian and the OS closes its non-inheritable job handle.
    k.SetConsoleCtrlHandler(None, True)
    parent = check(k.OpenProcess(0x00100000 | 0x0100 | 0x0001, False, int(sys.argv[1])))
    job = None
    try:
        job = check(k.CreateJobObjectW(None, None))
        limits = Extended()
        limits.basic.flags = 0x00002000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        check(k.SetInformationJobObject(job, 9, c.byref(limits), c.sizeof(limits)))
        check(k.AssignProcessToJobObject(job, parent))
        print("READY", flush=True)
        if k.WaitForSingleObject(parent, 0xFFFFFFFF) != 0:
            raise c.WinError(c.get_last_error())
    finally:
        if job:
            k.CloseHandle(job)
        k.CloseHandle(parent)


if __name__ == "__main__":
    main()

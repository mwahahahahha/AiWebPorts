"""Minimal psutil shim for angr under Pyodide / Emscripten.

angr 9.2.99 imports psutil at import time (angr.exploration_techniques.memory_watcher)
and only needs ``virtual_memory().total`` and ``virtual_memory().available``.
WASM has no OS memory statistics, so fixed, conservative values are reported.
They can be changed with the PSUTIL_TOTAL_MEM / PSUTIL_AVAILABLE_MEM environment
variables (bytes).
"""

import collections
import os
import sys

version_info = (5, 9, 8)
__version__ = "5.9.8+wasm.1"

__all__ = [
    "Error",
    "NoSuchProcess",
    "AccessDenied",
    "ZombieProcess",
    "TimeoutExpired",
    "virtual_memory",
    "swap_memory",
    "Process",
    "pids",
    "pid_exists",
    "cpu_count",
    "boot_time",
]


class Error(Exception):
    """Base exception of this shim."""


class NoSuchProcess(Error):
    """Raised when a process does not exist."""


class AccessDenied(Error):
    """Raised when permission is denied."""


class ZombieProcess(NoSuchProcess):
    """Raised when a process is a zombie."""


class TimeoutExpired(Error):
    """Raised when a timeout expires."""


_MB = 1024 * 1024


def _env_bytes(name, default):
    try:
        return int(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default


svmem = collections.namedtuple(
    "svmem",
    "total available percent used free active inactive buffers cached shared slab",
)


def virtual_memory():
    total = _env_bytes("PSUTIL_TOTAL_MEM", 2048 * _MB)
    available = _env_bytes("PSUTIL_AVAILABLE_MEM", 1024 * _MB)
    if available > total:
        available = total
    used = total - available
    percent = round(used * 100.0 / total, 1) if total else 0.0
    return svmem(total, available, percent, used, available, available, 0, 0, 0, 0, 0)


sswap = collections.namedtuple("sswap", "total used free percent sin sout")


def swap_memory():
    return sswap(0, 0, 0, 0.0, 0, 0)


pmem = collections.namedtuple("pmem", "rss vms shared text lib data dirty")


class Process:
    """Process information stub (only the attributes commonly probed exist)."""

    def __init__(self, pid=None):
        if pid is None:
            pid = os.getpid() if hasattr(os, "getpid") else 1
        self.pid = int(pid)
        self._rss = 256 * _MB

    def memory_info(self):
        return pmem(self._rss, self._rss, 0, 0, 0, 0, 0)

    def memory_info_ex(self):
        return self.memory_info()

    def memory_percent(self, memtype="rss"):
        vm = virtual_memory()
        return (self._rss * 100.0 / vm.total) if vm.total else 0.0

    def memory_full_info(self):
        info = self.memory_info()
        return info._replace(uss=info.rss, pss=info.rss, swap=0)

    def cpu_times(self):
        ct = collections.namedtuple("pcputimes", "user system children_user children_system")
        return ct(0.0, 0.0, 0.0, 0.0)

    def cpu_percent(self, interval=None):
        return 0.0

    def status(self):
        return "running"

    def is_running(self):
        return True

    def kill(self):
        raise AccessDenied("not supported in the browser")

    terminate = kill

    def children(self, recursive=False):
        return []

    def as_dict(self, attrs=None, ad_value=None):
        data = {"pid": self.pid, "status": self.status(), "memory_info": self.memory_info()}
        if attrs:
            return {k: data.get(k, ad_value) for k in attrs}
        return data


def pids():
    return [Process().pid]


def pid_exists(pid):
    return int(pid) == Process().pid


def cpu_count(logical=True):
    return 1


def boot_time():
    return 0.0

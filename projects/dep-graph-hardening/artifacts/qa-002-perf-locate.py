"""性能缺陷定位器（v2，无 tracemalloc）—— 分离 find_cycle / compute_depths。

v1 用 tracemalloc 测量峰值内存，tracemalloc 自身会记录所有分配，
显著放大内存占用并导致误判。本版改用独立子进程 + RSS 采样，
测量真实的工作集增长。

用法：
    python -X utf8 qa-002-perf-locate.py
"""
from __future__ import annotations

import os
import subprocess
import sys
import time
from pathlib import Path

SRC = Path(r"D:\06_personal\agent-team")

WORKER = r'''
import sys, time
sys.path.insert(0, r"{src}")
import agent_team as team

def rss_mb():
    try:
        import ctypes, ctypes.wintypes as wt
        class PMC(ctypes.Structure):
            _fields_ = [("cb", wt.DWORD), ("PageFaultCount", wt.DWORD),
                        ("PeakWorkingSetSize", ctypes.c_size_t),
                        ("WorkingSetSize", ctypes.c_size_t),
                        ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                        ("QuotaPagedPoolUsage", ctypes.c_size_t),
                        ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                        ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                        ("PagefileUsage", ctypes.c_size_t),
                        ("PeakPagefileUsage", ctypes.c_size_t)]
        c = PMC(); c.cb = ctypes.sizeof(PMC)
        ctypes.windll.psapi.GetProcessMemoryInfo(
            ctypes.windll.kernel32.GetCurrentProcess(), ctypes.byref(c), c.cb)
        return c.PeakWorkingSetSize / 1024 / 1024
    except Exception:
        return -1.0

def make_chain(n):
    tasks = []
    for i in range(n):
        deps = ["CH-%06d" % (i-1)] if i > 0 else []
        tasks.append({"id": "CH-%06d" % i, "depends_on": deps})
    tasks[0]["depends_on"] = [tasks[-1]["id"]]
    return tasks

n = int(sys.argv[1])
func = sys.argv[2]
tasks = make_chain(n)
t0 = time.perf_counter()
if func == "cycle":
    r = team.find_cycle(tasks)
else:
    r = team.compute_depths(tasks)
ms = (time.perf_counter() - t0) * 1000
print("%.3f %.1f" % (ms, rss_mb()))
'''


def run_one(n: int, func: str) -> tuple[float, int, str]:
    src = SRC
    script = WORKER.replace("{src}", str(src))
    p = subprocess.run([sys.executable, "-X", "utf8", "-c", script, str(n), func],
                       capture_output=True, encoding="utf-8", errors="replace", timeout=120)
    if p.returncode != 0:
        return -1.0, -1, (p.stderr or "")[-300:]
    parts = p.stdout.split()
    return float(parts[0]), float(parts[1]), ""


def main() -> int:
    sizes = [1000, 2000, 4000, 8000, 16000, 32000, 64000]
    print(f"{'N':>8} | {'find_cycle ms':>14} | {'RSS MB':>8} | {'depths ms':>12} | {'RSS MB':>8}")
    print("-" * 66)
    for n in sizes:
        f_ms, f_rss, f_err = run_one(n, "cycle")
        d_ms, d_rss, d_err = run_one(n, "depth")
        f_mb = f_rss if f_rss > 0 else -1
        d_mb = d_rss if d_rss > 0 else -1
        print(f"{n:>8} | {f_ms:>14.1f} | {f_mb:>8.1f} | {d_ms:>12.1f} | {d_mb:>8.1f}")
        if f_err or d_err:
            print(f"    ERR cycle: {f_err}")
            print(f"    ERR depth: {d_err}")
            break
        if f_mb > 1024 or d_mb > 1024:
            print(f"\n*** 内存爆炸临界点 N={n} ***")
            break
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

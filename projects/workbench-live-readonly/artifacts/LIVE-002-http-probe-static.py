#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""LIVE-002 补充匿名探测：验证 HTTP 鉴权闸门是否也拦截静态/页面路径。

与 LIVE-002-http-probe.py 分开执行，目的仅是覆盖另一个端点集合；
每个端点仍然只 GET 一次、不带凭证、不跟随重定向、不重试。
"""
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True  # 不在交付目录留下 __pycache__

sys.path.insert(0, str(Path(__file__).resolve().parent))

import importlib.util

spec = importlib.util.spec_from_file_location(
    "probe1", str(Path(__file__).resolve().parent / "LIVE-002-http-probe.py")
)
probe1 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe1)  # 不调用 main()，只复用 probe()

OUT = Path(__file__).resolve().parent / "LIVE-002-http-probe-static.json"
PATHS = ["/index.html", "/favicon.ico"]


def main():
    results = []
    for path in PATHS:
        rec = probe1.probe(path)
        results.append(rec)
        print(f"{rec['path']:<14} outcome={rec['outcome']:<18} status={rec['status']} bytes={rec['bodyBytes']} ms={rec['elapsedMs']} at={rec['requestedAt']}")
        if rec.get("bodyPrefix"):
            print(f"    body[:240]={rec['bodyPrefix']!r}")
    doc = {
        "task": "LIVE-002",
        "base": probe1.BASE,
        "probeKind": "anonymous-readonly-single-GET (static paths, separate run)",
        "credentialsSent": False,
        "redirectsFollowed": False,
        "retries": 0,
        "perEndpointMaxAttempts": 1,
        "note": "补充探针：仅用于判断鉴权闸门是否同样覆盖页面/静态路径；与主探针的端点集合不重叠。",
        "startedAt": results[0]["requestedAt"] if results else probe1.now(),
        "finishedAt": probe1.now(),
        "results": results,
    }
    OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"WROTE {OUT} ({OUT.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
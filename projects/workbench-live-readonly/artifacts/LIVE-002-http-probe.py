#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""LIVE-002 匿名只读 HTTP 探测（一次性，每端点最多 1 次 GET）。

约束（与任务指令一致）：
- 只连既有 http://127.0.0.1:43129，不解析/访问任何其它主机；
- 不携带任何凭证、Cookie、Authorization、token；不登录；
- 不跟随重定向（避免隐式访问其它地址、也避免一次探针变成多次请求）；
- 每个端点只 GET 一次，失败不重试；
- 仅记录状态码/字节数/耗时/响应头/截断正文，不落盘正文全文。

输出：artifacts/LIVE-002-http-probe.json（机器写入，供产物生成脚本读取，避免人工转录状态码）。
"""
import json
import socket
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone, timedelta
from pathlib import Path

sys.dont_write_bytecode = True  # 不在交付目录留下 __pycache__

BASE = "http://127.0.0.1:43129"
HERE = Path(__file__).resolve().parent
OUT = HERE / "LIVE-002-http-probe.json"
CST = timezone(timedelta(hours=8))

PATHS = [
    "/",
    "/api",
    "/api/health",
    "/api/version",
    "/api/plugins",
    "/api/workbenches",
    "/api/sessions",
    "/api/status",
]


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # 不跟随：把 3xx 作为普通响应返回


def now():
    return datetime.now(CST).isoformat(timespec="milliseconds")


def probe(path):
    url = BASE + path
    req = urllib.request.Request(url, method="GET")
    # 显式清空可能被环境注入的认证头；urllib 默认不带 Cookie/Authorization，
    # 这里只加一个最小可识别的 UA，不含任何身份信息。
    req.add_header("User-Agent", "LIVE-002-readonly-probe/1.0")
    # 显式固化“无代理”：空 ProxyHandler 覆盖环境变量，确保只能直连本机回环。
    # rev.2 加固；本仓现有的探测结果仍来自 rev.1 的那一次执行（未重发请求）。
    opener = urllib.request.build_opener(NoRedirect, urllib.request.ProxyHandler({}))
    started = now()
    t0 = time.perf_counter()
    rec = {
        "path": path,
        "url": url,
        "method": "GET",
        "credentialsSent": False,
        "followRedirects": False,
        "attemptCount": 1,
        "requestedAt": started,
    }
    try:
        with opener.open(req, timeout=5.0) as resp:
            body = resp.read()
            elapsed = (time.perf_counter() - t0) * 1000
            rec.update(
                outcome="http-response",
                status=resp.status,
                reason=resp.reason,
                bodyBytes=len(body),
                headers={
                    k: v
                    for k, v in resp.headers.items()
                    if k.lower()
                    in ("content-type", "content-length", "server", "location", "www-authenticate", "cache-control")
                },
            )
            text = body[:400].decode("utf-8", "replace")
            rec["bodyPrefix"] = " ".join(text.split())[:240]
    except urllib.error.HTTPError as e:
        body = e.read() if e.fp is not None else b""
        elapsed = (time.perf_counter() - t0) * 1000
        rec.update(
            outcome="http-error-status",
            status=e.code,
            reason=e.reason,
            bodyBytes=len(body),
            headers={
                k: v
                for k, v in (e.headers or {}).items()
                if k.lower()
                in ("content-type", "content-length", "server", "location", "www-authenticate", "cache-control")
            },
        )
        text = body[:400].decode("utf-8", "replace")
        rec["bodyPrefix"] = " ".join(text.split())[:240]
    except socket.timeout as e:
        elapsed = (time.perf_counter() - t0) * 1000
        rec.update(outcome="timeout", error=repr(e), status=None, bodyBytes=None)
    except Exception as e:  # noqa: BLE001 - 需如实记录任何异常
        elapsed = (time.perf_counter() - t0) * 1000
        rec.update(outcome="exception", error=f"{type(e).__name__}: {e}", status=None, bodyBytes=None)
    rec["elapsedMs"] = round(elapsed, 3)
    rec["respondedAt"] = now()
    return rec


def main():
    results = []
    for path in PATHS:
        rec = probe(path)
        results.append(rec)
        print(
            f"{rec['path']:<16} outcome={rec['outcome']:<18} status={rec['status']} "
            f"bytes={rec['bodyBytes']} ms={rec['elapsedMs']} at={rec['requestedAt']}"
        )
        if rec.get("bodyPrefix"):
            print(f"    body[:240]={rec['bodyPrefix']!r}")
    doc = {
        "task": "LIVE-002",
        "base": BASE,
        "probeKind": "anonymous-readonly-single-GET",
        "credentialsSent": False,
        "redirectsFollowed": False,
        "retries": 0,
        "perEndpointMaxAttempts": 1,
        "timezone": "Asia/Shanghai (+08:00)",
        "startedAt": results[0]["requestedAt"] if results else now(),
        "finishedAt": now(),
        "results": results,
    }
    OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"WROTE {OUT} ({OUT.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
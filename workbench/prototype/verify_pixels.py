#!/usr/bin/env python
"""Verify the prototype's key design decisions actually made it into the pixels.

Checks that specific intended design elements exist in the rendered images:
  1. P0 priority badge color present (#FDECEA bg / #B4231F text)
  2. Accent #4176E6 used, and used sparingly (not more than a few % of pixels)
  3. Sidebar grey-slab bug is GONE: no large contiguous #F0F0F0 block in page 06
  4. Success/warn/error semantic washes present in page 05 (records)
  5. Health status colors present in page 03 (portfolio)
  6. Text density: count dark-text pixels to confirm pages aren't blank
"""
import pathlib
from collections import Counter

import numpy as np
from PIL import Image

SHOTS = pathlib.Path(__file__).resolve().parent / "shots"


def arr(name):
    im = Image.open(SHOTS / f"{name}.png").convert("RGB")
    return np.asarray(im)


def near(px, hexstr, tol=6):
    h = hexstr.lstrip("#")
    target = np.array([int(h[i:i+2], 16) for i in (0, 2, 4)])
    return np.abs(px.astype(int) - target).max(axis=-1) <= tol


def has(px, hexstr, tol=6):
    return int(near(px, hexstr, tol).sum())


def largest_block(px, hexstr, tol=6):
    """Largest count of matching pixels in any single row-run band (approximate)."""
    m = near(px, hexstr, tol)
    return int(m.sum()), int(m.any(axis=1).sum())


print("=" * 78)
print("原型关键设计决策的像素级验证")
print("=" * 78)

fail = []

# ---- 1. P0 badge in overview ----
a = arr("01-管理总览")
n_bg = has(a, "#FDECEA")
n_fg = has(a, "#B4231F")
print(f"\n[01 管理总览] P0 角标  底色#FDECEA {n_bg:>6}px  文字#B4231F {n_fg:>5}px")
if n_bg < 200 or n_fg < 50:
    fail.append("01: P0 优先级角标未渲染")

n_p1 = has(a, "#FEF3E0")
print(f"[01 管理总览] P1 角标  底色#FEF3E0 {n_p1:>6}px")
if n_p1 < 100:
    fail.append("01: P1 角标未渲染")

# ---- 2. accent usage ----
for nm in ["01-管理总览", "03-项目组合", "05-处理记录"]:
    a = arr(nm)
    n = has(a, "#4176E6")
    pct = n / a.shape[0] / a.shape[1] * 100
    print(f"\n[{nm}] 主色#4176E6 {n:>6}px  ({pct:.2f}% 画面)")
    if pct > 4:
        fail.append(f"{nm}: 主色占比 {pct:.2f}% 过高，视觉层级过载")

# ---- 3. grey slab bug gone ----
# A real slab = >=30 CONSECUTIVE rows that each contain a >=200px run of the
# slab colour. (Counting scattered anti-aliased border pixels is not a slab.)
print()


def largest_filled_slab(px, hexstr, tol=6, min_run=200, min_rows=30):
    m = near(px, hexstr, tol)
    cur, best, loc = 0, 0, None
    for r in range(px.shape[0]):
        row = m[r]
        maxrun = 0
        if row.any():
            idx = np.where(row)[0]
            for seg in np.split(idx, np.where(np.diff(idx) > 1)[0] + 1):
                if len(seg) > maxrun:
                    maxrun = len(seg)
        if maxrun >= min_run:
            cur += 1
            if cur > best:
                best, loc = cur, r
        else:
            cur = 0
    return best, loc


for nm in ["06-当前项目-概览", "07-当前项目-任务看板", "08-当前项目-Agent团队"]:
    a = arr(nm)
    # Only inspect the PLUGIN region (device x >= 460*2=920). The host chrome
    # (left of that) legitimately contains a light-grey workspace icon.
    plugin = a[:, 920:]
    best, loc = largest_filled_slab(plugin, "#F0F0F0")
    print(f"[{nm}] 插件区内连续灰砖高度 = {best} 行 (阈值 30)  {'<-- 仍有灰砖' if best >= 30 else 'clean'}")
    if best >= 30:
        fail.append(f"{nm}: 仍存在连续灰砖（{best} 行）")

# The task-group sidebar must be mostly white with per-item borders, not a slab.
print()
a = arr("06-当前项目-概览")
band = a[:, 920:1392]          # CSS x 460..696 = task-group sidebar
flat = band.reshape(-1, 3)
cols, counts = np.unique(flat, axis=0, return_counts=True)
top = cols[np.argmax(counts)]
is_white = np.all(cols == np.array([255, 255, 255]), axis=1)
white_pct = counts[is_white].sum() / flat.shape[0] * 100
print(f"[06] 任务分组侧栏主导色 #{top[0]:02X}{top[1]:02X}{top[2]:02X}, 白色占比 {white_pct:.1f}%")
if white_pct < 70:
    fail.append(f"06: 任务分组侧栏白色占比仅 {white_pct:.1f}%，疑似塌成色块")

# ---- 4. semantic washes in records ----
a = arr("05-处理记录")
print()
for label, hexv, lo in [("成功绿", "#E5F6EC", 800), ("警告橙(浅底)", "#FFF8E7", 400),
                        ("警告橙(深底)", "#FDF1DC", 300), ("失败红", "#FDEAEA", 800),
                        ("信息蓝", "#E6F1F9", 800), ("执行中蓝底", "#EEF3FD", 800)]:
    n = has(a, hexv)
    ok = "OK" if n >= lo else "低"
    print(f"[05 处理记录] {label:14s} {hexv} {n:>7}px  {ok}")
    if n < lo:
        fail.append(f"05: {label} 语义色缺失（{n} < {lo}）")

# ---- 5. health colors in portfolio ----
a = arr("03-项目组合")
print()
for label, hexv, lo in [("异常橙", "#FEF3E0", 400), ("正常绿", "#E5F6EC", 400),
                        ("失败红", "#FDEAEA", 400), ("未知灰", "#EEF1F4", 400)]:
    n = has(a, hexv)
    print(f"[03 项目组合] {label:8s} {hexv} {n:>6}px")
    if n < lo:
        fail.append(f"03: {label} 健康状态色缺失（{n} < {lo}）")

# ---- 6. text density sanity ----
print()
for nm in sorted(p.stem for p in SHOTS.glob("*.png")):
    a = arr(nm)
    # count "ink": pixels darker than 120 in all channels
    ink = int((a.max(axis=-1) < 120).sum())
    pct = ink / a.shape[0] / a.shape[1] * 100
    flag = "  <-- 偏低，可能空白页" if pct < 0.6 else ""
    print(f"[{nm:24s}] 深色文字像素占比 {pct:5.2f}%{flag}")
    if pct < 0.6:
        fail.append(f"{nm}: 文字像素占比过低 ({pct:.2f}%)，疑似渲染空白")

print()
print("=" * 78)
if fail:
    print(f"失败 ({len(fail)})")
    for f in fail:
        print("  ✗ " + f)
else:
    print("全部通过：原型关键设计决策均已落到像素。")
print("=" * 78)

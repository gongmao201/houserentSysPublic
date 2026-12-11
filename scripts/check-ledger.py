#!/usr/bin/env python3
"""README「截图台账」与文件系统逐行对账。

为什么需要它：docs/60 复核时发现台账曾写着「12-10 20:22 重拍」，
但文件创建时间是 14:59——文档与事实脱节过。本脚本把台账里的
尺寸 / 体积 / 抓取时刻 三列拿真实文件重新比一遍，不一致就退出码 1，
可直接挂 pre-commit 或 CI。

用法：python scripts/check-ledger.py [--verbose]
"""
import re
import os
import sys
import json
import struct
import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG_DIR = os.path.join(ROOT, "docs", "images", "readme")
README = os.path.join(ROOT, "README.md")
TOL_KB = 1.5  # 台账按整数 KB 记，允许 1.5 KB 舍入差

# 台账里声明的抓取时刻，用于和文件 mtime 比对（北京时区）
TIME_DECL = re.compile(r"(\d{2})-(\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?")


def real_dim(path):
    """从文件头读真实尺寸与类型，不依赖 Pillow。"""
    with open(path, "rb") as fh:
        head = fh.read(32)
    if head[:4] == b"\x89PNG":
        w, h = struct.unpack(">II", head[16:24])
        return "PNG", w, h
    if head[:3] == b"\xff\xd8\xff":
        # JPEG: 扫 SOF0/SOF2 拿宽高
        with open(path, "rb") as fh:
            data = fh.read()
        i = 2
        while i < len(data) - 9:
            if data[i] != 0xFF:
                i += 1
                continue
            marker = data[i + 1]
            if marker in (0xC0, 0xC1, 0xC2, 0xC3):
                h, w = struct.unpack(">HH", data[i + 5 : i + 9])
                return "JPEG", w, h
            if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7:
                i += 2
                continue
            seg = struct.unpack(">H", data[i + 2 : i + 4])[0]
            i += 2 + seg
        return "JPEG", None, None
    return "UNKNOWN", None, None


def main():
    verbose = "--verbose" in sys.argv
    if not os.path.exists(README):
        print("[FAIL] 找不到 README.md")
        return 2

    text = open(README, encoding="utf-8").read()
    rows = [ln for ln in text.split("\n") if ln.strip().startswith("|") and re.search(r"\.(png|jpe?g)", ln)]

    # 抓取清单：README 台账的「抓取时刻」唯一可信来源
    manifest = {}
    mpath = os.path.join(IMG_DIR, "capture-manifest.json")
    if os.path.exists(mpath):
        try:
            mj = json.load(open(mpath, encoding="utf-8"))
            manifest = {k: v for k, v in (mj.get("shots") or {}).items()}
            print(f"清单：capture-manifest.json（{len(manifest)} 条，生成于 {mj.get('generated_at')}）")
        except Exception as exc:
            print(f"[WARN] 清单解析失败：{exc}")
    else:
        print("[WARN] 无 capture-manifest.json —— 台账的抓取时刻无法证明（压缩会改写 mtime）")

    problems = []
    checked = 0
    total_kb = 0.0

    print("%-30s %-5s %-11s %9s %-9s %s" % ("文件", "类型", "实测尺寸", "实测KB", "mtime", "判定"))
    print("-" * 92)

    for ln in rows:
        cells = [c.strip().strip("`").strip() for c in ln.strip().strip("|").split("|")]
        fname = next((c for c in cells if re.fullmatch(r"[\w.\-]+\.(?:png|jpe?g)", c)), None)
        if not fname or fname.startswith("端-"):  # 跳过命名规则示例行
            continue
        path = os.path.join(IMG_DIR, fname)
        if not os.path.exists(path):
            problems.append((fname, "台账引用但文件不存在"))
            print("%-30s %s" % (fname, "缺失"))
            continue

        magic, w, h = real_dim(path)
        kb = os.path.getsize(path) / 1024
        total_kb += kb
        mtime = datetime.datetime.fromtimestamp(os.path.getmtime(path))
        checked += 1

        # 扩展名 vs 魔数（本仓真实发生过 .png 实为 JPEG，部分渲染器直接碎图）
        ext = os.path.splitext(fname)[1].lower().lstrip(".")
        expect = {"png": "PNG", "jpg": "JPEG", "jpeg": "JPEG"}.get(ext)
        if expect and magic != expect:
            problems.append((fname, f"魔数 {magic} 与扩展名 .{ext} 不一致"))

        # 尺寸列
        declared_dim = next((c for c in cells if re.fullmatch(r"\d{3,4}\s*[x×]\s*\d{3,4}", c)), None)
        if declared_dim and w:
            dw, dh = re.split(r"[x×]", declared_dim)
            if (int(dw), int(dh)) != (w, h):
                problems.append((fname, f"台账尺寸 {declared_dim} ≠ 实测 {w}x{h}"))

        # 体积列
        declared_kb = next((c for c in cells if re.fullmatch(r"\d{2,4}(?:\.\d+)?\s*KB", c)), None)
        if declared_kb:
            dk = float(re.match(r"[\d.]+", declared_kb).group())
            if abs(dk - kb) > TOL_KB:
                problems.append((fname, f"台账体积 {declared_kb} ≠ 实测 {kb:.1f} KB"))

        # 抓取时刻：PNG 被 ffmpeg 重编码后 mtime = 压缩时刻，不能当抓图时间用，
        # 必须比对 capture-manifest.json 的 captured_at；没有清单就是「不可证」。
        declared_time = next((c for c in cells if re.search(r"\d{2}:\d{2}", c) and TIME_DECL.search(c)), None)
        if declared_time:
            m = TIME_DECL.search(declared_time)
            mo, d, hh, mm, ss = (int(x) if x else 0 for x in m.groups())
            want = datetime.datetime(2026, mo, d, hh, mm, ss)
            rec = manifest.get(fname) or manifest.get(os.path.splitext(fname)[0])
            if rec and rec.get("captured_at"):
                # 有清单：以 captured_at 为准，并顺带核对提交版哈希
                got = datetime.datetime.strptime(rec["captured_at"], "%Y-%m-%d %H:%M:%S")
                if abs((want - got).total_seconds()) > 65:
                    problems.append((fname, f"台账时刻 {want:%m-%d %H:%M:%S} ≠ 清单 {got:%m-%d %H:%M:%S}"))
                if rec.get("final_bytes") and abs(rec["final_bytes"] / 1024 - kb) > TOL_KB:
                    problems.append((fname, f"清单 final_bytes {rec['final_bytes']/1024:.1f}KB ≠ 实际 {kb:.1f}KB（压缩后未重跑 stamp-manifest）"))
            elif abs((want - mtime).total_seconds()) <= 65:
                # 无清单但未被重编码（JPG 原样提交）：mtime 即抓取时刻，可证
                pass
            else:
                problems.append((fname, "台账声明了抓取时刻，但清单无 captured_at 且 mtime 对不上（不可证）"))

        print("%-30s %-5s %-11s %9.1f %-9s %s" % (fname, magic, f"{w}x{h}", kb, f"{mtime:%H:%M:%S}", "OK" if not any(fname == p[0] for p in problems) else "见下"))

    print("-" * 92)
    print(f"对账 {checked} 行，合计 {total_kb:.0f} KB")

    # 时效：本轮重拍的管理端截图必须晚于构建；台账里已注明「未参与本轮」的除外（但须显式标注）
    dist = os.path.join(ROOT, "hrent-web", "dist", "index.html")
    if os.path.exists(dist):
        bt = os.path.getmtime(dist)
        declared_stale = set()
        for ln in rows:
            cells = [c.strip().strip("`").strip() for c in ln.strip().strip("|").split("|")]
            fn = next((c for c in cells if re.fullmatch(r"[\w.\-]+\.(?:png|jpe?g)", c)), None)
            if fn and re.search(r"未参与本轮|独立构建|开发者工具", ln):
                declared_stale.add(fn)
        stale = [
            f for f in os.listdir(IMG_DIR)
            if os.path.splitext(f)[1].lower() in (".png", ".jpg", ".jpeg")
            and os.path.getmtime(os.path.join(IMG_DIR, f)) < bt
        ]
        print(f"构建基准 hrent-web/dist/index.html = {datetime.datetime.fromtimestamp(bt):%m-%d %H:%M:%S}")
        undeclared = [f for f in stale if f not in declared_stale]
        if undeclared:
            problems.append(("(时效)", f"{len(undeclared)} 张早于构建且未在台账注明：{', '.join(sorted(undeclared))}"))
        if declared_stale & set(stale):
            print(f"  {len(declared_stale & set(stale))} 张早于构建，但台账已注明未参与本轮（INFO）：{', '.join(sorted(declared_stale & set(stale)))}")
        if not undeclared:
            print("  本轮重拍图全部晚于该构建 ✓")

    if verbose:
        print("\n[detail] 目录实测：")
        for f in sorted(os.listdir(IMG_DIR)):
            p = os.path.join(IMG_DIR, f)
            m, w, h = real_dim(p)
            print(f"  {f:30} {m:5} {w}x{h}  {os.path.getsize(p)/1024:7.1f} KB")

    if problems:
        print(f"\n[FAIL] 台账与事实不一致 {len(problems)} 处：")
        for f, why in problems:
            print(f"  {f}: {why}")
        return 1
    print("\n[OK] 台账全部字段与文件系统一致")
    return 0


if __name__ == "__main__":
    sys.exit(main())

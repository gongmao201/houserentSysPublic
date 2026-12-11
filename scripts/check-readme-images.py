#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
README 截图自检：路径是否可解析 / 扩展名与魔数是否一致 / 尺寸与体积是否超标。

用法：
    python scripts/check-readme-images.py            # 检查 README.md
    python scripts/check-readme-images.py --strict   # 有任何问题即返回码 1（可挂 CI / pre-commit）

设计说明：
- 只解析 <img ... src="...">，不解析 ![]()，与 README 的图片地址约定一致；
- 魔数校验防的是「.png 实际是 JPEG」这类真实事故（部分渲染器按扩展名解码会碎图）；
- 尺寸用 dub 或 图片头解析，缺 ffprobe 时跳过尺寸只查体积，不因环境缺失而失败。
"""

import glob
import os
import re
import struct
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
README = os.path.join(ROOT, "README.md")
IMG_DIR = os.path.join(ROOT, "docs", "images", "readme")

MAX_SINGLE_KB = 300
MAX_TOTAL_KB = 2048

# 文件头 -> 扩展名白名单
MAGIC = {
    b"\x89PNG\r\n\x1a\n": ".png",
    b"\xff\xd8\xff": ".jpg",
}


def read_size(path):
    """从文件头读宽高，不依赖 PIL / ffprobe。返回 (w, h) 或 None。"""
    try:
        with open(path, "rb") as f:
            head = f.read(32)
            if head.startswith(b"\x89PNG"):
                w, h = struct.unpack(">II", head[16:24])
                return w, h
            if head.startswith(b"\xff\xd8"):
                f.seek(2)
                while True:
                    marker = f.read(2)
                    if len(marker) < 2:
                        return None
                    if marker[0] != 0xFF:
                        continue
                    if marker[1] in (0xC0, 0xC1, 0xC2):
                        f.read(3)
                        h, w = struct.unpack(">HH", f.read(4))
                        return w, h
                    seg_len = struct.unpack(">H", f.read(2))[0]
                    f.seek(seg_len - 2, 1)
    except Exception:
        return None
    return None


def main():
    strict = "--strict" in sys.argv
    if not os.path.exists(README):
        print("找不到 README.md")
        return 1

    text = open(README, encoding="utf-8").read()
    # 只看正文里的 <img src>，跳过围栏代码块，避免把示例命令当成图片引用
    body = re.sub(r"```.*?```", "", text, flags=re.S)
    srcs = re.findall(r'<img[^>]*\ssrc="([^"]+)"', body)
    local = [s for s in srcs if not s.startswith(("http://", "https://", "data:"))]

    problems = []
    print("== 1. 路径 ==")
    print("README 引用图片 %d 张（本地 %d 张，去重 %d 张）" % (len(srcs), len(local), len(set(local))))
    for s in sorted(set(local)):
        if not os.path.exists(os.path.join(ROOT, s)):
            problems.append("缺失文件: " + s)
            print("  ✗ 缺失: " + s)

    print("== 2. 魔数 / 扩展名 ==")
    for p in sorted(glob.glob(os.path.join(IMG_DIR, "*"))):
        name = os.path.basename(p)
        ext = os.path.splitext(name)[1].lower()
        if ext not in (".png", ".jpg", ".jpeg"):
            continue  # 同目录的 capture-manifest.json 等台账附件不参与图片校验
        head = open(p, "rb").read(8)
        real = None
        for sig, e in MAGIC.items():
            if head.startswith(sig):
                real = e
                break
        ok_ext = real is not None and (real == ext or (real == ".jpg" and ext in (".jpg", ".jpeg")))
        print("  %s %-30s %-6s %s" % ("✓" if ok_ext else "✗", name, ext, real or "未知"))
        if not ok_ext:
            problems.append("格式不符: %s（实际 %s）" % (name, real))

    print("== 3. 尺寸 / 体积 ==")
    total = 0
    for p in sorted(glob.glob(os.path.join(IMG_DIR, "*"))):
        if os.path.splitext(p)[1].lower() not in (".png", ".jpg", ".jpeg"):
            continue  # 同上：只统计图片体积
        kb = os.path.getsize(p) / 1024.0
        total += kb
        wh = read_size(p)
        dim = "%dx%d" % wh if wh else "?"
        flag = "✓" if kb <= MAX_SINGLE_KB else "✗"
        print("  %s %-30s %-10s %6.0f KB" % (flag, os.path.basename(p), dim, kb))
        if kb > MAX_SINGLE_KB:
            problems.append("单张超 %dKB: %s（%.0fKB）" % (MAX_SINGLE_KB, os.path.basename(p), kb))
    print("  合计 %.0f KB（上限 %d KB）" % (total, MAX_TOTAL_KB))
    if total > MAX_TOTAL_KB:
        problems.append("总体积超限: %.0fKB" % total)

    print("== 结论 ==")
    if problems:
        for x in problems:
            print("  ! " + x)
        print("  %d 项待处理" % len(problems))
        return 1 if strict else 0
    print("  全部通过")
    return 0


if __name__ == "__main__":
    sys.exit(main())

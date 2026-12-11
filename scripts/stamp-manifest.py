#!/usr/bin/env python3
"""给 capture-manifest.json 补记「压缩后」的真实哈希与体积。

背景：capture-readme-screenshots.js 在截图落盘那一刻算 sha256，随后 ffmpeg 无损重编码
会改写文件内容，于是清单里的哈希对最终提交的文件不再成立。本脚本把两个状态都留住：

  raw_bytes / raw_sha256      —— 截图当时的原图（脚本已写，这里只做改名保留）
  final_bytes / final_sha256  —— 压缩后实际提交进仓库的文件

这样「何时截的图」由 captured_at 证明，「提交的是哪一版」由 final_sha256 证明，
两者不再互相冒充（B21 的教训就是拿重编码后的 mtime 当抓图时间）。

用法：python scripts/stamp-manifest.py
"""
import hashlib
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMG = os.path.join(ROOT, "docs", "images", "readme")
MAN = os.path.join(IMG, "capture-manifest.json")


def sha256(path, n=16):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()[:n]


def main():
    if not os.path.exists(MAN):
        print("[FAIL] 无 capture-manifest.json，请先跑 node scripts/capture-readme-screenshots.js")
        return 2

    data = json.load(open(MAN, encoding="utf-8"))
    shots = data.get("shots") or {}
    changed = 0

    for name, rec in shots.items():
        p = os.path.join(IMG, name)
        if not os.path.exists(p):
            print(f"  [WARN] {name} 不在仓库，跳过")
            continue
        size = os.path.getsize(p)
        digest = sha256(p)
        # 首次运行时 sha256/bytes 还是原图值：搬去 raw_*，再写 final_*
        if "raw_sha256" not in rec and rec.get("sha256") and rec["sha256"] != digest:
            rec["raw_sha256"] = rec["sha256"]
            rec["raw_bytes"] = rec.get("bytes")
        if rec.get("final_sha256") != digest or rec.get("final_bytes") != size:
            rec["final_sha256"] = digest
            rec["final_bytes"] = size
            changed += 1
        print(f"  {name:28} final={size/1024:6.1f}KB sha={digest}"
              + (f"  raw={rec.get('raw_bytes', 0)/1024:.1f}KB" if rec.get("raw_bytes") else ""))

    data["note"] = ("captured_at = 截图时刻（重编码会改写 mtime，故 mtime 不可当抓图时间）；"
                    "raw_* = 原图；final_* = 压缩后实际提交的文件")
    with open(MAN, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=2)
        fh.write("\n")

    print(f"[OK] 清单已更新，{changed} 条 final_* 变化")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

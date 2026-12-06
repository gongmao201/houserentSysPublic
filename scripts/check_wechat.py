#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""小程序静态检查：页面三件套、JSON 合法性、JS 语法、empty-state 注册、硬编码残留。
本机没有微信开发者工具 CLI，无法替代 DevTools 编译/真机预览，但可兜住结构性错误。
"""
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WX = os.path.join(ROOT, "hrent-wechat")
FAILS = []
PASSES = []


def check(name, cond, detail=""):
    if cond:
        PASSES.append(name + ((": " + detail) if detail else ""))
    else:
        FAILS.append(name + ((": " + detail) if detail else ""))


def load_json(path):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def main():
    app = load_json(os.path.join(WX, "app.json"))
    pages = app.get("pages", [])
    # 阶段三新增 chat/list、chat/room、layout/editor、preview3d/webview 后为 23 页；
    # 这里只做下限守卫（防止误删注册），不再锁死具体数字。
    check("app.json 页面数", len(pages) >= 20, str(len(pages)))

    missing = []
    for page in pages:
        for ext in (".js", ".json", ".wxml"):
            if not os.path.exists(os.path.join(WX, page + ext)):
                missing.append(page + ext)
    check("页面三件套完整", not missing, ",".join(missing[:5]))

    json_bad = []
    js_bad = []
    js_count = 0
    json_count = 0
    for base, dirs, files in os.walk(WX):
        dirs[:] = [d for d in dirs if d not in ("node_modules", "miniprogram_npm")]
        for name in files:
            path = os.path.join(base, name)
            rel = os.path.relpath(path, ROOT)
            if name.endswith(".json"):
                json_count += 1
                try:
                    load_json(path)
                except Exception as e:  # noqa: BLE001
                    json_bad.append("%s (%s)" % (rel, e))
            elif name.endswith(".js"):
                js_count += 1
                p = subprocess.run([os.environ.get("NODE_BIN", "node"), "--check", path],
                                   capture_output=True, text=True, encoding="utf-8")
                if p.returncode != 0:
                    js_bad.append(rel)
    check("JSON 可解析", not json_bad, ",".join(json_bad[:5]))
    check("JS 语法", not js_bad, ",".join(js_bad[:5]))
    print("  扫描：%d JSON / %d JS" % (json_count, js_count))

    empty_pages = []
    empty_missing = []
    for page in pages:
        wxml = os.path.join(WX, page + ".wxml")
        if not os.path.exists(wxml):
            continue
        text = open(wxml, encoding="utf-8").read()
        if re.search(r"<empty-state\b", text):
            empty_pages.append(page)
            cfg = load_json(os.path.join(WX, page + ".json"))
            if "empty-state" not in (cfg.get("usingComponents") or {}):
                empty_missing.append(page)
    check("empty-state 使用页注册", not empty_missing, ",".join(empty_missing))
    print("  空态页：%d 个" % len(empty_pages))

    hard = []
    for base, dirs, files in os.walk(WX):
        dirs[:] = [d for d in dirs if d not in ("node_modules", "miniprogram_npm")]
        for name in files:
            if not name.endswith((".wxml", ".wxss", ".js", ".json")):
                continue
            path = os.path.join(base, name)
            text = open(path, encoding="utf-8", errors="ignore").read()
            if re.search(r"#3b82f6", text, re.I):
                hard.append(os.path.relpath(path, ROOT))
    check("旧蓝色 #3b82f6 清零", not hard, ",".join(hard[:5]))

    print("PASS %d" % len(PASSES))
    for p in PASSES:
        print("  [PASS] " + p)
    if FAILS:
        print("FAIL %d" % len(FAILS))
        for f in FAILS:
            print("  [FAIL] " + f)
        return 1
    print("ALL WECHAT STATIC CHECKS PASSED (DevTools CLI not installed)")
    return 0


if __name__ == "__main__":
    sys.exit(main())

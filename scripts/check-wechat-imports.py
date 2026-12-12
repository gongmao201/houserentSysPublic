#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
小程序相对路径校验：页面 json 的 usingComponents、js 的 require/import、wxml 的 wxs src。

背景：2026-12-11 新增 pages/index/hotRank 时把 `../../components/...` 写成两级，
而该页在 pages/index/hotRank/ 下（三级才是根），开发者工具报
"Couldn't found the '../../components/empty-state/index.json'"；
同一处 require('../../config/api') 更危险——编译不报，运行时才炸。
本脚本把这类错误前移到提交前。

用法：
    python scripts/check-wechat-imports.py           # 全量检查
    python scripts/check-wechat-imports.py --strict  # 有问题退出码 1（可挂 pre-commit）
"""

import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MP = os.path.join(ROOT, "hrent-wechat")


def exists_module(base):
    """require/import 解析：补 .js / /index.js"""
    for cand in (base, base + ".js", os.path.join(base, "index.js")):
        if os.path.isfile(cand):
            return True
    return False


def exists_component(base):
    """组件解析：四件套至少 js + json 存在（wxml/wxss 缺了也会报）"""
    return all(os.path.isfile(base + ext) for ext in (".js", ".json", ".wxml", ".wxss"))


def rel_to_root(path):
    return os.path.relpath(path, ROOT).replace("\\", "/")


def main():
    strict = "--strict" in sys.argv
    problems = []
    checked = 0

    # 1) app.json 页面四件套
    app_json = os.path.join(MP, "app.json")
    app_conf = json.load(open(app_json, encoding="utf-8"))
    for page in app_conf.get("pages", []):
        for ext in (".js", ".json", ".wxml", ".wxss"):
            p = os.path.join(MP, page + ext)
            if not os.path.isfile(p):
                problems.append("页面缺文件: " + rel_to_root(p))

    # 2) 页面 json 的 usingComponents（只看相对路径，npm 包交给构建）
    for dirpath, _, files in os.walk(os.path.join(MP, "pages")):
        for fn in files:
            if not fn.endswith(".json"):
                continue
            p = os.path.join(dirpath, fn)
            try:
                conf = json.load(open(p, encoding="utf-8"))
            except Exception as e:
                problems.append("JSON 解析失败: %s (%s)" % (rel_to_root(p), e))
                continue
            for name, ref in (conf.get("usingComponents") or {}).items():
                if not str(ref).startswith("."):
                    continue
                checked += 1
                base = os.path.normpath(os.path.join(dirpath, ref))
                if not exists_component(base):
                    problems.append(
                        "组件路径不可解析: %s -> %s（%s）" % (rel_to_root(p), ref, rel_to_root(base))
                    )

    # 3) js 的 require / import（只查相对路径）
    js_re = re.compile(r"""(?:require\s*\(\s*|from\s+)(['"])([^'"]+)\1""")
    for dirpath, _, files in os.walk(MP):
        if "node_modules" in dirpath or "miniprogram_npm" in dirpath or "dist" in dirpath:
            continue
        for fn in files:
            if not fn.endswith(".js"):
                continue
            p = os.path.join(dirpath, fn)
            src = open(p, encoding="utf-8", errors="ignore").read()
            for m in js_re.finditer(src):
                ref = m.group(2)
                if not ref.startswith("."):
                    continue
                checked += 1
                base = os.path.normpath(os.path.join(dirpath, ref))
                if not exists_module(base):
                    problems.append("模块路径不可解析: %s -> %s" % (rel_to_root(p), ref))

    # 4) wxml 的 wxs src
    wxs_re = re.compile(r"<wxs[^>]*src=['\"]([^'\"]+)['\"]")
    for dirpath, _, files in os.walk(os.path.join(MP, "pages")):
        for fn in files:
            if not fn.endswith(".wxml"):
                continue
            p = os.path.join(dirpath, fn)
            src = open(p, encoding="utf-8", errors="ignore").read()
            for m in wxs_re.finditer(src):
                ref = m.group(1)
                if not ref.startswith("."):
                    continue
                checked += 1
                if not os.path.isfile(os.path.normpath(os.path.join(dirpath, ref))):
                    problems.append("wxs 路径不可解析: %s -> %s" % (rel_to_root(p), ref))

    # 5) config/path 的引入方式：导出的是 { path }，直接 const path = require(...) 拿到的是模块对象，
    #    path.houseHot 会是 undefined，运行时抛 "Cannot read properties of undefined (reading 'indexOf')"。
    #    兼容历史写法 path.path.xxx（能用但冗余），只拦「裸变量 + 直接取业务键」这种必炸的写法。
    bare_path = re.compile(
        r"""(?:const|let|var|import)\s+([A-Za-z_$][\w$]*)\s*(?:=\s*require\s*\(\s*|from\s+)(['"])([^'"]*config/path(?:\.js)?)\2"""
    )
    for dirpath, _, files in os.walk(MP):
        if "node_modules" in dirpath or "miniprogram_npm" in dirpath or "dist" in dirpath:
            continue
        for fn in files:
            if not fn.endswith(".js"):
                continue
            p = os.path.join(dirpath, fn)
            src = open(p, encoding="utf-8", errors="ignore").read()
            for m in bare_path.finditer(src):
                ident = m.group(1)
                # require('.../path').path 是正确写法，跳过
                if re.match(r"\)?\s*\.\s*path\b", src[m.end():]):
                    continue
                # 该变量是否被当成常量表直接用（取到非 path 键）；
                # (?<![\w$.]) 防止把历史的 path.path.xxx 里的第二个 path 误判
                misuse = re.search(
                    r"(?<![\w$.])\b" + re.escape(ident) + r"\.(?!path\b)([A-Za-z_$][\w$]*)", src
                )
                if not misuse:
                    continue
                checked += 1
                problems.append(
                    "path 模块未解构: %s -> %s.%s（导入导出是 { path }，应写 const { path } = require(...)）"
                    % (rel_to_root(p), ident, misuse.group(1))
                )

    print("检查相对引用 %d 条" % checked)
    if problems:
        for x in problems:
            print("  ✗ " + x)
        print("共 %d 处问题" % len(problems))
        return 1 if strict else 0
    print("全部可解析")
    return 0


if __name__ == "__main__":
    sys.exit(main())

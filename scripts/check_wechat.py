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
    # 分包改造后（docs/62）主包只剩 17 页，另外 9 页在 5 个 subPackages 里；
    # 守卫口径应为「全部已注册页面」，否则分包一落地这条检查就恒假。
    sub_pages = ["%s/%s" % (sp.get("root", "").rstrip("/"), p)
                 for sp in app.get("subPackages", []) for p in sp.get("pages", [])]
    all_pages = pages + sub_pages
    check("app.json 页面数", len(all_pages) >= 20,
          "主包 %d + 分包 %d = %d" % (len(pages), len(sub_pages), len(all_pages)))

    missing = []
    for page in all_pages:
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
    for page in all_pages:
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

    # [D-01] map 的 show-location 会在渲染瞬间申请 scope.userLocation；
    # app.json 没声明 permission 时，开发版每次进页面都弹「需要在 app.json 中声明 permission
    # scope.userLocation 字段」并挡住整页交互（房源详情页收藏/预约全被卡死）。
    loc_pages = []
    for page in all_pages:
        wxml = os.path.join(WX, page + ".wxml")
        if os.path.exists(wxml) and re.search(r"<map\b[^>]*?show-location", open(wxml, encoding="utf-8").read(), re.S):
            loc_pages.append(page)
    declared = bool(((app.get("permission") or {}).get("scope.userLocation") or {}).get("desc"))
    check("show-location 已声明 scope.userLocation", (not loc_pages) or declared,
          "页面：%s；声明：%s" % (",".join(loc_pages) or "无", declared))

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

    # [A-D2] pages 下的硬编码色：本轮已从 48 处清到 0（色值一律走 styles/tokens.wxss），
    # 这里按 0 卡死，防止后续开发又图省事直接写 hex。
    # 与 shell 版 scripts/check-wxss-colors.sh 同一口径，Python 侧再兜一层（CI 上 bash 不一定可用）。
    hex_hits = []
    pages_dir = os.path.join(WX, "pages")
    for base, dirs, files in os.walk(pages_dir):
        for name in files:
            if not name.endswith(".wxss") or name == "tokens.wxss":
                continue
            path = os.path.join(base, name)
            for no, line in enumerate(open(path, encoding="utf-8", errors="ignore"), 1):
                if re.search(r"#[0-9a-fA-F]{3,8}", line):
                    hex_hits.append("%s:%d" % (os.path.relpath(path, ROOT), no))
    check("pages 硬编码色值清零", not hex_hits,
          "%d 处：" % len(hex_hits) + ",".join(hex_hits[:5]))

    # [A-D3] 基础库版本：2.22.0（2021 年）会让新组件/新 API 直接不可用，基线抬到 3.x。
    lib = ""
    try:
        lib = str(load_json(os.path.join(WX, "project.config.json")).get("libVersion", ""))
    except Exception as e:  # noqa: BLE001
        check("project.config.json 可读", False, str(e))
    major = int(re.match(r"(\d+)", lib).group(1)) if re.match(r"(\d+)", lib) else -1
    check("基础库 libVersion >= 3.x", major >= 3, "当前 %s" % (lib or "未配置"))

    # [A-S8] sitemap 不允许无条件全量放行：带用户身份的页面不应进微信搜一搜。
    sm_rules = []
    try:
        sm_rules = load_json(os.path.join(WX, "sitemap.json")).get("rules", [])
    except Exception as e:  # noqa: BLE001
        check("sitemap.json 可读", False, str(e))
    has_disallow = any(r.get("action") == "disallow" for r in sm_rules)
    allow_all_only = len(sm_rules) == 1 and sm_rules[0].get("page") == "*"
    check("sitemap 非全量放行", has_disallow and not allow_all_only,
          "rules=%d，含 disallow=%s" % (len(sm_rules), has_disallow))

    # [A-S8] urlCheck=false 会关掉开发者工具的业务域名校验，本地联调（http://127.0.0.1:8888）
    # 又确实需要它，所以不作为 FAIL 拦截，只打 WARN 提醒「发布前必须打开」。
    url_check = None
    try:
        url_check = (load_json(os.path.join(WX, "project.config.json")).get("setting") or {}).get("urlCheck")
    except Exception:  # noqa: BLE001
        pass
    if url_check is False:
        print("  [WARN] project.config.json setting.urlCheck=false：本地联调可留，"
              "上传版本前必须在开发者工具里勾上「校验合法域名」")

    # [docs66] 配色统一性门禁：生成物同步 / 全量硬编码色清零 / 令牌引用闭合 / app.json 与图标配色 / AA 对比度。
    theme = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "check-wechat-theme.py")],
                           capture_output=True, text=True, encoding="utf-8")
    theme_tail = " | ".join([ln.strip() for ln in (theme.stdout or "").splitlines() if "[FAIL]" in ln or "THEME FAIL" in ln])
    check("小程序主题一致性（配色/图标/对比度）", theme.returncode == 0,
          theme_tail or (theme.stderr or "").strip()[:200])

    print("PASS %d" % len(PASSES))
    for p in PASSES:
        print("  [PASS] " + p)
    if FAILS:
        print("FAIL %d" % len(FAILS))
        for f in FAILS:
            print("  [FAIL] " + f)
        return 1
    print("ALL WECHAT STATIC CHECKS PASSED (静态门禁 + 主题门禁；模拟器截图见 docs/66 专家 UI 测试记录)")
    return 0


if __name__ == "__main__":
    sys.exit(main())

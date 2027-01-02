#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""小程序主题生成器（单一色源：design/tokens.json 的 color 组）。

从 design/tokens.json 读取跨端共享色值，生成：
  hrent-wechat/styles/tokens.wxss              全局 CSS 变量（page 选择器）
  hrent-wechat/custom-tab-bar/tokens.host.wxss 自定义组件 :host 变量（组件样式隔离，需自带一份）
  hrent-wechat/app.vant-theme.js               Vant Weapp 主题变量
  hrent-wechat/scripts/platform-colors.json    平台色清单（导航栏 / tabBar / 画布）
  hrent-wechat/utils/theme-colors.js           JS 侧色值（canvas / wx.showModal confirmColor 等不能用 CSS 变量的场景）

用法：
  python scripts/gen-wechat-theme.py           重新生成全部文件
  python scripts/gen-wechat-theme.py --check   只校验磁盘文件是否与生成结果一致（漂移则退出码 1）

小程序端专属的少量扩展色（如 --color-price、--overlay-mask）与 rpx 尺寸档集中定义在
MINI_EXTRA / MINI_DIMENSIONS，改这里后重新生成；共享品牌色/语义色只改 design/tokens.json。
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOKENS_PATH = os.path.join(ROOT, "design", "tokens.json")
WX = os.path.join(ROOT, "hrent-wechat")

# 小程序专属扩展色（design/tokens.json 没有对应键）：每个都在注释里写明用途与对比度依据。
MINI_EXTRA = {
    # 暖橙文字档：品牌 accent(#D97706) 在浅底上仅 3.19:1，只够大字号/图形；
    # 小字（徽章/提示）与价格统一用深一档暖橙 #C2410C（白底 5.18:1、浅橙底 4.88:1，过 AA）。
    "brand-accent-ink": "#C2410C",
    "color-price": "#C2410C",
    "text-subtle": "#6B7280",
    "text-body": "#374151",
    "bg-inverse": "#0F172A",
    # 遮罩统一深蓝黑 45%（此前 rgba(0,0,0,.45) 与 rgba(15,23,42,.45) 两套并存）
    "overlay-mask": "rgba(15, 23, 42, 0.45)",
}

MINI_DIMENSIONS = [
    ("--button-border-radius", "12rpx"),
    ("--app-font-family", '-apple-system, BlinkMacSystemFont, "PingFang SC", "Helvetica Neue", "Microsoft YaHei", sans-serif'),
    ("--app-font-mono", 'Menlo, Consolas, "Courier New", monospace'),
    ("--app-font-h1", "36rpx"),
    ("--app-font-h2", "32rpx"),
    ("--app-font-body", "32rpx"),
    ("--app-font-caption", "26rpx"),
    ("--app-font-price", "40rpx"),
    ("--app-space-1", "8rpx"),
    ("--app-space-2", "16rpx"),
    ("--app-space-3", "24rpx"),
    ("--app-space-4", "32rpx"),
    ("--app-space-5", "40rpx"),
    ("--app-space-6", "48rpx"),
    ("--app-space-7", "64rpx"),
    ("--app-radius-card", "16rpx"),
    ("--app-radius-btn", "12rpx"),
    ("--app-radius-tag", "8rpx"),
    ("--app-radius-pill", "1998rpx"),
    # 与 Web design/tokens.json shadow.card / floating 同构（px→rpx ×2）
    ("--app-shadow-card", "0 2rpx 4rpx rgba(15, 23, 42, 0.04), 0 8rpx 24rpx rgba(15, 23, 42, 0.05)"),
    ("--app-shadow-floating", "0 16rpx 48rpx rgba(15, 23, 42, 0.12)"),
    ("--app-shadow-soft", "0 8rpx 32rpx rgba(15, 23, 42, 0.04)"),
    ("--app-shadow-up", "0 -2rpx 16rpx rgba(15, 23, 42, 0.08)"),
    ("--app-shadow-dialog", "0 20rpx 60rpx rgba(15, 23, 42, 0.18)"),
    ("--app-shadow-brand", "0 4rpx 12rpx rgba(11, 110, 248, 0.28)"),
]

HEADER = "/* 由 scripts/gen-wechat-theme.py 从 design/tokens.json 生成，请勿手工修改 */\n"


def kebab(name):
    out = []
    for ch in name:
        if ch.isupper():
            out.append("-" + ch.lower())
        else:
            out.append(ch)
    return "".join(out)


def build_tokens():
    """返回有序 [(name, value, comment)]，共享色从 design/tokens.json 取。"""
    t = json.load(open(TOKENS_PATH, encoding="utf-8"))["color"]
    b, s, st, bg, tx, bd = t["brand"], t["semantic"], t["state"], t["bg"], t["text"], t["border"]
    rows = [
        ("--brand-primary", b["primary"], "主色（与 Web --brand-primary 同源）"),
        ("--brand-primary-hover", b["primaryHover"], "主色深一档：浅底上的品牌文字/链接（白底 6.16:1）"),
        ("--brand-primary-soft", b["primarySoft"], "主色浅底"),
        ("--brand-primary-ink", b["primaryHover"], "浅主色底上的小字（#0B6EF8 在浅蓝底上仅 ~4.0:1，改用深一档过 AA）"),
        ("--brand-accent", b["accent"], "强调橙（与 Web accent 同源，星级/图形 ≥3:1）"),
        ("--brand-accent-soft", b["accentSoft"], "强调橙浅底"),
        ("--brand-accent-ink", MINI_EXTRA["brand-accent-ink"], "强调橙文字档（小字/徽章/提示，过 AA）"),
        ("--brand-warm", b["warm"], "品牌暖橙（装饰/渐变，不作小字色）"),
        ("--brand-warm-soft", b["warmSoft"], "暖橙浅底"),
        ("--color-price", MINI_EXTRA["color-price"], "价格统一色（全端金额同色，白底 5.18:1）"),
        ("--color-success", s["success"], "成功（面性/图形）"),
        ("--color-warning", s["warning"], "警告（面性/图形）"),
        ("--color-danger", s["danger"], "危险（点/图形）"),
        ("--color-info", s["info"], "信息（次要文字，白底 4.76:1）"),
        ("--color-success-soft", st["successBg"], "成功徽章底"),
        ("--color-success-border", st["successBorder"], "成功徽章描边"),
        ("--color-success-text", st["successText"], "成功文字（6.07:1）"),
        ("--color-warning-soft-bg", st["warningBg"], "弱告警底"),
        ("--color-warning-text", st["warningText"], "警告文字（6.39:1）"),
        ("--color-warning-ink", st["warningText"], "弱告警条文字（= warningText，替代 3.0:1 的 #D97706）"),
        ("--color-danger-text", st["dangerText"], "危险文字（5.44:1）"),
        ("--color-danger-soft", st["dangerBg"], "危险浅底"),
        ("--color-danger-border", st["dangerBorder"], "危险描边"),
        ("--brand-danger", st["dangerText"], "实心危险按钮底色（白字 5.44:1，替代 3.76:1 的 #EF4444）"),
        ("--bg-page", bg["page"], "页面画布（与 Web bg.page、Vant --van-background 同值 #F5F7FA）"),
        ("--bg-card", bg["card"], "卡片白"),
        ("--bg-sunken", bg["subtle"], "内嵌面板底"),
        ("--bg-inverse", MINI_EXTRA["bg-inverse"], "深色容器底（3D 预览等）"),
        ("--text-primary", tx["primary"], "主文字 14.68:1"),
        ("--text-secondary", tx["secondary"], "次文字 7.56:1"),
        ("--text-muted", tx["muted"], "辅助文字 4.97:1"),
        ("--text-subtle", MINI_EXTRA["text-subtle"], "弱化文字 4.83:1"),
        ("--text-body", MINI_EXTRA["text-body"], "正文长文 10.3:1"),
        ("--text-faint", tx["muted"], "占位/提示文字（原 #94A3B8 仅 2.56:1，统一并入 text-muted）"),
        ("--text-inverse", tx["inverse"], "反白文字"),
        ("--border-base", bd["base"], "描边"),
        ("--border-hairline", bd["light"], "发丝分隔线"),
        ("--overlay-mask", MINI_EXTRA["overlay-mask"], "弹窗遮罩（统一为深蓝黑 45%）"),
        # Vant Weapp 主题变量
        ("--van-primary-color", b["primary"], ""),
        ("--van-danger-color", s["danger"], ""),
        ("--van-success-color", s["success"], ""),
        ("--van-warning-color", s["warning"], ""),
        ("--van-text-color", tx["primary"], ""),
        ("--van-background", bg["page"], ""),
        ("--van-background-2", bg["card"], ""),
        ("--van-border-color", bd["base"], ""),
        ("--button-primary-background-color", b["primary"], ""),
        ("--button-primary-border-color", b["primary"], ""),
        ("--button-primary-color", tx["inverse"], ""),
        ("--tag-primary-background-color", b["primary"], ""),
        ("--tag-primary-color", tx["inverse"], ""),
        ("--tag-danger-background-color", st["dangerText"], "白字实心危险标签用深一档，过 AA"),
        ("--tag-danger-color", tx["inverse"], ""),
        ("--rate-active-color", b["accent"], "与 Web el-rate 星级同色"),
        ("--progress-active-background-color", b["primary"], ""),
        ("--slider-active-background-color", b["primary"], ""),
        ("--switch-checked-background-color", b["primary"], ""),
        ("--field-label-color", tx["primary"], ""),
        ("--cell-text-color", tx["primary"], ""),
        ("--cell-background-color", bg["card"], ""),
        ("--dialog-confirm-button-text-color", b["primary"], ""),
    ]
    rows += [(k, v, "") for k, v in MINI_DIMENSIONS]
    return rows


def gen_tokens_wxss(rows):
    lines = [HEADER.rstrip("\n"), "/* 唯一色源：design/tokens.json（共享色）+ scripts/gen-wechat-theme.py（小程序尺寸与扩展色）。",
             "   改色请改 design/tokens.json 后执行：python scripts/gen-wechat-theme.py */", "page {"]
    for name, val, note in rows:
        if note:
            lines.append("  /* %s */" % note)
        lines.append("  %s: %s;" % (name, val))
    lines.append("}")
    return "\n".join(lines) + "\n"


def gen_tokens_host(rows):
    want = ["--bg-card", "--border-base", "--text-muted", "--brand-primary", "--brand-primary-soft", "--overlay-mask"]
    vals = {n: v for n, v, _ in rows}
    # 2026-12-31 模拟器实测：只写 `:host { --x: ... }` 时，custom-tab-bar 内 `var(--x)` 全部取不到值
    # （底栏背景透明、选中文字不变蓝、顶部指示条消失）。因此同时在真实根元素 `.tabbar` 上再声明一份，
    # 并保留 :host 以兼容其他基础库。
    lines = [HEADER.rstrip("\n"),
             "/* custom-tab-bar 是独立自定义组件（样式隔离），变量需自带一份同值副本；本文件由生成器产出 */",
             "/* :host 与 .tabbar 双写：部分基础库/开发者工具下 :host 上的自定义属性不会下传到组件内部 */"]
    for selector in (":host", ".tabbar"):
        lines.append("%s {" % selector)
        for n in want:
            lines.append("  %s: %s;" % (n, vals[n]))
        lines.append("}")
    lines.append("")
    return "\n".join(lines)


def gen_vant_theme():
    t = json.load(open(TOKENS_PATH, encoding="utf-8"))["color"]
    obj = {
        "buttonPrimaryBackgroundColor": t["brand"]["primary"],
        "buttonPrimaryBorderColor": t["brand"]["primary"],
        "buttonPrimaryColor": t["text"]["inverse"],
        "tagPrimaryBackgroundColor": t["brand"]["primary"],
        "tagPrimaryColor": t["text"]["inverse"],
        "tagDangerBackgroundColor": t["state"]["dangerText"],
        "tagDangerColor": t["text"]["inverse"],
        "rateActiveColor": t["brand"]["accent"],
        "progressActiveBackgroundColor": t["brand"]["primary"],
        "sliderActiveBackgroundColor": t["brand"]["primary"],
        "switchCheckedBackgroundColor": t["brand"]["primary"],
        "fieldLabelColor": t["text"]["primary"],
        "cellTextColor": t["text"]["primary"],
        "cellBackgroundColor": t["bg"]["card"],
        "dialogConfirmButtonTextColor": t["brand"]["primary"],
    }
    return HEADER + "module.exports = " + json.dumps(obj, ensure_ascii=False, indent=2) + "\n"


def gen_platform_colors():
    t = json.load(open(TOKENS_PATH, encoding="utf-8"))["color"]
    obj = {
        "navigationBarBackgroundColor": t["bg"]["card"],
        "navigationBarTextStyle": "black",
        "tabBarColor": t["text"]["muted"],
        "tabBarSelectedColor": t["brand"]["primary"],
        "tabBarBackgroundColor": t["bg"]["card"],
        "backgroundColor": t["bg"]["page"],
    }
    return json.dumps(obj, ensure_ascii=False, indent=2) + "\n"


def gen_theme_colors(rows):
    keep = [n for n, _, _ in rows if n.startswith(("--brand-", "--color-", "--bg-", "--text-", "--border-", "--overlay-"))
            and not n.startswith(("--brand-danger", "--color-warning-ink"))]
    keep.append("--brand-danger")
    lines = [HEADER.rstrip("\n"),
             "/* JS 侧色值（canvas / wx.showModal confirmColor 等用不了 CSS 变量的场景）；rgba(hex, a) 由主色派生透明色 */",
             "function rgba(hex, alpha) {",
             "  var h = String(hex || '').replace('#', '')",
             "  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]",
             "  var r = parseInt(h.slice(0, 2), 16)",
             "  var g = parseInt(h.slice(2, 4), 16)",
             "  var b = parseInt(h.slice(4, 6), 16)",
             "  return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + alpha + ')'",
             "}",
             "module.exports = {"]
    vals = {n: v for n, v, _ in rows}
    seen = []
    for n in keep:
        if n in seen or n not in vals:
            continue
        seen.append(n)
        key = n[2:]
        parts = key.split("-")
        camel = parts[0] + "".join(p[:1].upper() + p[1:] for p in parts[1:])
        lines.append("  %s: %s," % (json.dumps(camel), json.dumps(vals[n], ensure_ascii=False)))
    lines.append('  "rgba": rgba')
    lines.append("}")
    return "\n".join(lines) + "\n"


def outputs():
    rows = build_tokens()
    return {
        os.path.join(WX, "styles", "tokens.wxss"): gen_tokens_wxss(rows),
        os.path.join(WX, "custom-tab-bar", "tokens.host.wxss"): gen_tokens_host(rows),
        os.path.join(WX, "app.vant-theme.js"): gen_vant_theme(),
        os.path.join(WX, "scripts", "platform-colors.json"): gen_platform_colors(),
        os.path.join(WX, "utils", "theme-colors.js"): gen_theme_colors(rows),
    }


def main():
    check = "--check" in sys.argv
    drift = []
    for path, text in outputs().items():
        rel = os.path.relpath(path, ROOT)
        cur = open(path, encoding="utf-8").read() if os.path.exists(path) else ""
        if cur == text:
            print("  [OK] %s" % rel)
            continue
        if check:
            drift.append(rel)
            print("  [DRIFT] %s" % rel)
        else:
            with open(path, "w", encoding="utf-8", newline="\n") as fh:
                fh.write(text)
            print("  [GEN] %s" % rel)
    if check and drift:
        print("FAIL: 主题生成物与 design/tokens.json 不一致，请运行 python scripts/gen-wechat-theme.py", drift)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

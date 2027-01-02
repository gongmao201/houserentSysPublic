#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
对比度自检：按 WCAG 2.1 相对亮度公式复算 design/tokens.json 里的状态色对。

用法：
    python scripts/check-contrast.py            # 打印对比度表
    python scripts/check-contrast.py --strict   # 有低于阈值的组合即退出码 1（可挂 CI）

阈值口径：正文文字 4.5:1（AA）；非文本 UI 元素 / 大号文字 3:1。
色值一律从 tokens.json 读取，不在此文件硬编码，避免和真实令牌脱节。
"""

import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOKENS = os.path.join(ROOT, "design", "tokens.json")


def channel(c):
    """sRGB 单通道线性化（WCAG 口径，阈值 0.03928）。"""
    c = c / 255.0
    return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4


def luminance(hex_str):
    """#RRGGBB -> 相对亮度 L。"""
    h = hex_str.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)


def contrast(fg, bg):
    """前景 fg 与背景 bg 的对比度，1.0 ~ 21.0。"""
    a, b = luminance(fg), luminance(bg)
    hi, lo = max(a, b), min(a, b)
    return (hi + 0.05) / (lo + 0.05)


def find_color(node, key):
    """在嵌套 dict 里按 key 找第一个十六进制色值。"""
    if isinstance(node, dict):
        for k, v in node.items():
            if k == key and isinstance(v, str) and v.startswith("#"):
                return v
        for v in node.values():
            got = find_color(v, key)
            if got:
                return got
    return None


def resolve(node, ref):
    """把 CASES 里的颜色引用解析成 #RRGGBB。

    支持三种写法：
      1) 字面量  "#FFFFFF"
      2) 点号路径 "color.sidebar.text"（[docs65-2.0.0] 新增，避免同名键歧义）
      3) 单键名  "warningText"（沿用原有递归查找，兼容既有 10 组）
    """
    if ref.startswith("#"):
        return ref
    if "." in ref:
        cur = node
        for part in ref.split("."):
            if not isinstance(cur, dict) or part not in cur:
                return None
            cur = cur[part]
        return cur if isinstance(cur, str) and cur.startswith("#") else None
    return find_color(node, ref)


# (展示名, 前景 ref, 背景 ref, 阈值, 阈值说明)
# ref 取自 tokens.json 的真实字段；带点号的是完整路径，单键名的走递归查找。
CASES = [
    ("状态-警告", "warningText", "warningBg", 4.5, "正文"),
    ("状态-成功", "successText", "successBg", 4.5, "正文"),
    ("状态-危险", "dangerText", "dangerBg", 4.5, "正文"),
    ("状态-信息", "infoText", "infoBg", 4.5, "正文"),
    ("状态-中性", "neutralText", "neutralBg", 4.5, "正文"),
    ("强调色-星级", "accent", "#FFFFFF", 3.0, "非文本 UI"),
    ("辅助文字-白底", "muted", "#FFFFFF", 4.5, "正文"),
    ("辅助文字-页面底", "muted", "#F5F7FA", 4.5, "正文"),
    ("正文-白底", "inkStrong", "#FFFFFF", 4.5, "正文"),
    ("主色-反白", "#FFFFFF", "primary", 4.5, "正文"),
    # ---- [docs65-2.0.0] 深墨蓝侧栏 4 组 ----
    ("侧栏-菜单文字", "color.sidebar.text", "color.sidebar.bg", 4.5, "正文"),
    ("侧栏-次级文字", "color.sidebar.textMuted", "color.sidebar.bg", 4.5, "正文"),
    ("侧栏-激活文字", "color.sidebar.textActive", "color.sidebar.activeBg", 4.5, "正文"),
    ("侧栏-悬停文字", "color.sidebar.textActive", "color.sidebar.hover", 4.5, "正文"),
    # ---- [docs65-2.0.0] 图表类别色 6 组（非文本，3:1）----
    ("图表-cat1", "color.chart.cat1", "#FFFFFF", 3.0, "非文本 UI"),
    ("图表-cat2", "color.chart.cat2", "#FFFFFF", 3.0, "非文本 UI"),
    ("图表-cat3", "color.chart.cat3", "#FFFFFF", 3.0, "非文本 UI"),
    ("图表-cat4", "color.chart.cat4", "#FFFFFF", 3.0, "非文本 UI"),
    ("图表-cat5", "color.chart.cat5", "#FFFFFF", 3.0, "非文本 UI"),
    ("图表-cat6", "color.chart.cat6", "#FFFFFF", 3.0, "非文本 UI"),
    # ---- [docs65-2.0.0] 图表顺序色阶 5 组（非文本，3:1）----
    ("图表-seq1", "color.chart.seq1", "#FFFFFF", 3.0, "非文本 UI"),
    ("图表-seq2", "color.chart.seq2", "#FFFFFF", 3.0, "非文本 UI"),
    ("图表-seq3", "color.chart.seq3", "#FFFFFF", 3.0, "非文本 UI"),
    ("图表-seq4", "color.chart.seq4", "#FFFFFF", 3.0, "非文本 UI"),
    ("图表-seq5", "color.chart.seq5", "#FFFFFF", 3.0, "非文本 UI"),
    # ---- [docs65-2.0.0] 中性业务标签 1 组（复用现有 state 令牌）----
    ("中性标签-文字", "color.state.bodyInk", "color.state.surfaceMuted", 4.5, "正文"),
]


def main():
    strict = "--strict" in sys.argv
    if not os.path.exists(TOKENS):
        print("找不到 " + TOKENS)
        return 1
    data = json.load(open(TOKENS, encoding="utf-8"))

    print("== tokens.json 对比度（WCAG 2.1 相对亮度公式）==")
    bad = []
    for name, fg_key, bg_key, need, note in CASES:
        fg = resolve(data, fg_key)
        bg = resolve(data, bg_key)
        if not fg or not bg:
            print("  ? %-18s 令牌缺失（%s / %s）" % (name, fg_key, bg_key))
            bad.append(name + " 令牌缺失")
            continue
        ratio = contrast(fg, bg)
        ok = ratio >= need
        print("  %s %-18s %s on %s = %.2f:1  需 %.1f:1（%s）%s" % (
            "✓" if ok else "✗", name, fg, bg, ratio, need, note,
            "" if ok else "  差 %.2f" % (need - ratio)))
        if not ok:
            bad.append("%s %.2f:1" % (name, ratio))

    print("== 结论（%d 组）==" % len(CASES))
    if bad:
        print("  %d 组低于 AA/AA-非文本阈值：%s" % (len(bad), ", ".join(bad)))
        return 1 if strict else 0
    print("  全部达标")
    return 0


if __name__ == "__main__":
    sys.exit(main())

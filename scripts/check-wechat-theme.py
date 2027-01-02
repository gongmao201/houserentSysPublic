#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""小程序主题一致性门禁（配色统一性）：
1) 生成物同步：styles/tokens.wxss、custom-tab-bar/tokens.host.wxss、app.vant-theme.js、
   scripts/platform-colors.json、utils/theme-colors.js 必须与 design/tokens.json 同源（漂移即 FAIL）；
2) 全量硬编码色清零：hrent-wechat 下所有 wxss（vitest 同款口径扩到 components / custom-tab-bar / styles）
   与 wxml / js 里不允许出现 hex / rgb / rgba 字面量（注释除外）；
3) 令牌引用闭合：所有 var(--x) 必须在 tokens.wxss（或 tokens.host.wxss）里有定义；
4) app.json 的画布/导航/tabBar 颜色与令牌一致；
5) tabBar 图标配色：4 个 tab × 2 态必须 81×81、未选中 #667085、选中 #0B6EF8，且 icon 目录无 #D81E06 残留；
6) 关键文字对比度：WCAG AA（正文 4.5:1）；
7) 模拟器实测回归护栏：custom-tab-bar 变量 :host+.tabbar 双写、底栏 background-color 用令牌、
   config/api.js 不在模块顶层缓存 getApp()、house-card 评分徽章 align-self: flex-start。
"""
import json
import os
import re
import struct
import subprocess
import sys
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WX = os.path.join(ROOT, "hrent-wechat")
FAILS = []
PASSES = []
SKIP_DIRS = {"node_modules", "miniprogram_npm", "dist"}
GENERATED = {
    "styles/tokens.wxss",
    "custom-tab-bar/tokens.host.wxss",
    "app.vant-theme.js",
    "scripts/platform-colors.json",
    "utils/theme-colors.js",
}


def check(name, cond, detail=""):
    (PASSES if cond else FAILS).append(name + ((": " + detail) if detail else ""))


def read(path):
    with open(path, encoding="utf-8", errors="ignore") as fh:
        return fh.read()


def walk(exts):
    for base, dirs, files in os.walk(WX):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        for name in files:
            if name.endswith(exts):
                rel = os.path.relpath(os.path.join(base, name), WX).replace("\\", "/")
                if rel in GENERATED:
                    continue
                yield rel, os.path.join(base, name)


def strip_comments(text, js=False):
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    if js:
        # 仅去掉整行注释与行尾 // 注释（不处理字符串内的 //，色值不会出现在 URL 里）
        text = re.sub(r"(?m)^\s*//.*$", "", text)
        text = re.sub(r"(?m)//.*$", "", text)
    return text


# ---------- 1) 生成物同步 ----------
p = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "gen-wechat-theme.py"), "--check"],
                   capture_output=True, text=True, encoding="utf-8")
check("主题生成物与 design/tokens.json 同步", p.returncode == 0,
      "" if p.returncode == 0 else (p.stdout or p.stderr).strip().replace("\n", " | ")[-400:])

# ---------- 2) 全量硬编码色清零 ----------
COLOR_RE = re.compile(r"#[0-9a-fA-F]{3,8}\b|(?<![\w.])rgba?\s*\(", re.I)
hits = []
for rel, path in walk((".wxss", ".wxml", ".js")):
    text = strip_comments(read(path), js=rel.endswith(".js"))
    for no, line in enumerate(text.split("\n"), 1):
        if COLOR_RE.search(line):
            hits.append("%s:%d" % (rel, no))
check("小程序全量硬编码色值清零（wxss/wxml/js）", not hits,
      "%d 处：%s" % (len(hits), ",".join(hits[:6])))

# ---------- 3) 令牌引用闭合 ----------
tokens_text = read(os.path.join(WX, "styles", "tokens.wxss"))
host_text = read(os.path.join(WX, "custom-tab-bar", "tokens.host.wxss"))
defined = set(re.findall(r"(--[a-z0-9-]+)\s*:", tokens_text + host_text))
missing = []
for rel, path in walk((".wxss",)):
    text = strip_comments(read(path))
    for name in re.findall(r"var\(\s*(--[a-z0-9-]+)", text):
        if name not in defined:
            missing.append("%s -> %s" % (rel, name))
check("var(--token) 引用闭合（无未定义变量）", not missing, ",".join(sorted(set(missing))[:6]))

# ---------- 4) app.json 颜色与令牌一致 ----------
tok = dict(re.findall(r"(--[a-z0-9-]+)\s*:\s*([^;]+);", tokens_text))
tok = {k: v.strip() for k, v in tok.items()}
app = json.loads(read(os.path.join(WX, "app.json")))
win, tb = app.get("window", {}), app.get("tabBar", {})
color_pairs = [
    ("window.backgroundColor", win.get("backgroundColor"), "--bg-page"),
    ("window.navigationBarBackgroundColor", win.get("navigationBarBackgroundColor"), "--bg-card"),
    ("tabBar.backgroundColor", tb.get("backgroundColor"), "--bg-card"),
    ("tabBar.color", tb.get("color"), "--text-muted"),
    ("tabBar.selectedColor", tb.get("selectedColor"), "--brand-primary"),
]
bad = ["%s=%s≠%s(%s)" % (k, v, t, tok.get(t)) for k, v, t in color_pairs if str(v).upper() != str(tok.get(t, "")).upper()]
check("app.json 画布/导航/tabBar 配色与令牌一致", not bad, "; ".join(bad))

# ---------- 5) tabBar 图标配色 ----------
def png_pixels(path):
    data = open(path, "rb").read()
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    pos, idat, w, h = 8, b"", None, None
    while pos < len(data):
        ln, typ = struct.unpack(">I4s", data[pos:pos + 8])
        chunk = data[pos + 8:pos + 8 + ln]
        pos += 12 + ln
        if typ == b"IHDR":
            w, h, depth, ctype, _, _, interlace = struct.unpack(">IIBBBBB", chunk)
            if depth != 8 or interlace != 0 or ctype not in (2, 6):
                raise ValueError("unsupported png")
            bpp = 4 if ctype == 6 else 3
        elif typ == b"IDAT":
            idat += chunk
        elif typ == b"IEND":
            break
    raw = zlib.decompress(idat)
    stride = w * bpp
    out, prev, i = [], bytearray(stride), 0
    for _ in range(h):
        ft, cur = raw[i], bytearray(raw[i + 1:i + 1 + stride])
        i += 1 + stride
        for x in range(stride):
            a = cur[x - bpp] if x >= bpp else 0
            b = prev[x]
            c = prev[x - bpp] if x >= bpp else 0
            if ft == 1: cur[x] = (cur[x] + a) & 255
            elif ft == 2: cur[x] = (cur[x] + b) & 255
            elif ft == 3: cur[x] = (cur[x] + ((a + b) >> 1)) & 255
            elif ft == 4:
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - c * 2)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                cur[x] = (cur[x] + pr) & 255
        out.append(bytes(cur))
        prev = cur
    px = []
    for row in out:
        for x in range(0, stride, bpp):
            r, g, b = row[x], row[x + 1], row[x + 2]
            a = row[x + 3] if bpp == 4 else 255
            px.append((r, g, b, a))
    return w, h, px


MUTED, BLUE, RED = (0x66, 0x70, 0x85), (0x0B, 0x6E, 0xF8), (0xD8, 0x1E, 0x06)
icon_dir = os.path.join(WX, "images", "icon")
icon_bad, red_bad = [], []
for name in ("home", "ai", "message", "my"):
    for suffix, want in (("", MUTED), ("_select", BLUE)):
        fn = "icon_%s%s.png" % (name, suffix)
        try:
            w, h, px = png_pixels(os.path.join(icon_dir, fn))
            opaque = [p[:3] for p in px if p[3] > 128]
            if (w, h) != (81, 81) or not opaque:
                icon_bad.append("%s size=%dx%d" % (fn, w, h)); continue
            top = max(set(opaque), key=opaque.count)
            if max(abs(top[i] - want[i]) for i in range(3)) > 2:
                icon_bad.append("%s top=#%02X%02X%02X want=#%02X%02X%02X" % ((fn, top[0], top[1], top[2]) + want))
        except Exception as e:  # noqa: BLE001
            icon_bad.append("%s %s" % (fn, e))
for fn in os.listdir(icon_dir):
    if fn.endswith(".png"):
        try:
            _, _, px = png_pixels(os.path.join(icon_dir, fn))
            if any(p[3] > 0 and abs(p[0] - RED[0]) <= 3 and abs(p[1] - RED[1]) <= 3 and abs(p[2] - RED[2]) <= 3 for p in px):
                red_bad.append(fn)
        except Exception:  # noqa: BLE001
            pass
check("tabBar 8 图标：81×81、未选 #667085 / 选中 #0B6EF8", not icon_bad, "; ".join(icon_bad))
check("images/icon 无 #D81E06 红色残留", not red_bad, ",".join(red_bad))

# ---------- 6) 对比度 AA ----------
def lum(h):
    h = h.lstrip("#")
    r, g, b = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    f = lambda c: c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)


def ratio(a, b):
    la, lb = lum(a), lum(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


aa = [("--text-primary", 4.5), ("--text-secondary", 4.5), ("--text-muted", 4.5), ("--text-subtle", 4.5),
      ("--text-faint", 4.5), ("--brand-primary", 4.5), ("--brand-primary-ink", 4.5), ("--brand-accent-ink", 4.5),
      ("--color-price", 4.5), ("--color-success-text", 4.5), ("--color-warning-text", 4.5),
      ("--color-warning-ink", 4.5), ("--color-danger-text", 4.5), ("--color-info", 4.5)]
below = []
for name, need in aa:
    val = tok.get(name, "")
    if not re.match(r"^#[0-9a-fA-F]{6}$", val):
        below.append("%s 非法值 %r" % (name, val)); continue
    r = ratio(val, "#FFFFFF")
    if r < need:
        below.append("%s %.2f<%.1f" % (name, r, need))
# 实心按钮：白字压主色 / 危险色
for bg_name in ("--brand-primary", "--brand-danger"):
    r = ratio("#FFFFFF", tok.get(bg_name, "#FFFFFF"))
    if r < 4.5:
        below.append("白字 on %s %.2f<4.5" % (bg_name, r))
check("关键文字色对比度 ≥ WCAG AA 4.5:1（白底/实心按钮）", not below, "; ".join(below))

# ---------- 7) 模拟器实测回归护栏（2026-12-31 真机/模拟器目视验收发现） ----------
# 7a 组件样式隔离：tokens.host.wxss 必须同时在 :host 与 .tabbar 上声明变量（仅 :host 在部分基础库失效 → 底栏透明/选中色丢失）
host_vars = dict(re.findall(r"(--[a-z0-9-]+)\s*:\s*([^;]+);", host_text))
tabbar_block = re.search(r"\.tabbar\s*\{([^}]*)\}", host_text)
tabbar_vars = dict(re.findall(r"(--[a-z0-9-]+)\s*:\s*([^;]+);", tabbar_block.group(1))) if tabbar_block else {}
host_rule_ok = bool(tabbar_block) and host_vars == tabbar_vars and len(host_vars) >= 6
tabbar_wxss = read(os.path.join(WX, "custom-tab-bar", "index.wxss"))
bg_rule_ok = bool(re.search(r"background-color\s*:\s*var\(--bg-card\)", tabbar_wxss))
# 7b 请求层禁止模块顶层缓存 getApp()（app.js onLaunch 首引时可能为 undefined → 全站请求 TypeError）
api_js = read(os.path.join(WX, "config", "api.js"))
api_lazy_ok = (not re.search(r"(?m)^\s*(?:const|let|var)\s+app\s*=\s*getApp\s*\(\s*\)", api_js)) and ("getBaseUrl" in api_js)
# 7c house-card 评分徽章：父级 flex column 下必须 align-self: flex-start，否则被拉成整行浅橙条
card_wxss = read(os.path.join(WX, "components", "house-card", "index.wxss"))
rating_block = re.search(r"\.hc-rating\s*\{([^}]*)\}", card_wxss)
rating_ok = bool(rating_block) and bool(re.search(r"align-self\s*:\s*flex-start", rating_block.group(1)))
rt_bad = []
if not host_rule_ok: rt_bad.append("tokens.host.wxss 需同时在 :host 与 .tabbar 声明同值变量")
if not bg_rule_ok: rt_bad.append("custom-tab-bar .tabbar 需使用 background-color: var(--bg-card)")
if not api_lazy_ok: rt_bad.append("config/api.js 禁止模块顶层缓存 getApp()，须惰性 getBaseUrl()")
if not rating_ok: rt_bad.append("house-card .hc-rating 需 align-self: flex-start")
check("模拟器实测回归护栏（tabBar 变量双写 / 底栏不透明 / api 惰性 getApp / 评分胶囊不拉伸）", not rt_bad, "; ".join(rt_bad))

print("THEME PASS %d" % len(PASSES))
for x in PASSES:
    print("  [PASS] " + x)
if FAILS:
    print("THEME FAIL %d" % len(FAILS))
    for x in FAILS:
        print("  [FAIL] " + x)
    sys.exit(1)
print("ALL WECHAT THEME CHECKS PASSED")

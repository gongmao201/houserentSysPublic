#!/usr/bin/env bash
# 微信端样式门禁：pages/**/*.wxss 的硬编码色值必须归零，小字号只允许越来越少。
#
# 背景：Web 端有 scripts/check-web-colors.sh，但小程序侧此前只有一条「旧蓝 #3b82f6 清零」
# （scripts/check_wechat.py），任何新色值、任何 var() 兜底都能顺利通过，
# 于是 pages 下攒出了 48 处写死色（layout/editor 一个文件就占 36 处）。
# 审计报告 A-D2 的验收口径是「pages 下硬编码色 ≤10」，本轮已清到 0，因此这里直接按 0 卡死。
#
# 唯一色源：hrent-wechat/styles/tokens.wxss
# 用法：bash scripts/check-wxss-colors.sh
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PAGES="$ROOT/hrent-wechat/pages"

# [A-D2] var(--token, #hex) 的兜底位同样计入：小程序 tokens.wxss 由 app.wxss 全局引入，
# 正常运行时永远用不到兜底；留着它只会掩盖「变量名写错 / token 没定义」，
# room.wxss 就是活例子——var(--primary-color, #1989fa) 引用的根本不是一个 token，
# 结果全站主按钮渲染成 Vant 默认蓝而不是品牌蓝 #0B6EF8。
HITS="$(grep -rnE '#[0-9a-fA-F]{3,8}' "$PAGES" --include='*.wxss' 2>/dev/null || true)"

if [ -n "$HITS" ]; then
  echo "$HITS"
  echo "---- 命中 $(printf '%s\n' "$HITS" | wc -l | tr -d ' ') 行：pages 下的色值必须写成 var(--token)，缺 token 就加到 styles/tokens.wxss。" >&2
  exit 1
fi

# 适老化字号棘轮：正文级样式禁止低于 26rpx。
# 存量还很多，一次性清零不现实，所以记一个只许下降的基线：改坏（新增小字号）会被拦下，
# 顺手修掉几处则把下面的数字同步调小。
MAX_SMALL_FONT=96
SMALL="$(grep -rnoE 'font-size:[[:space:]]*(1[0-9]|2[0-5])rpx' "$PAGES" --include='*.wxss' 2>/dev/null | wc -l | tr -d ' ')"

if [ "${SMALL:-0}" -gt "$MAX_SMALL_FONT" ]; then
  grep -rnE 'font-size:[[:space:]]*(1[0-9]|2[0-5])rpx' "$PAGES" --include='*.wxss' 2>/dev/null
  echo "---- 小于 26rpx 的字号从 $MAX_SMALL_FONT 处增加到了 $SMALL 处：适老化要求正文 ≥26rpx（--app-font-caption），请改用 tokens.wxss 的字号档。" >&2
  exit 1
fi

echo "OK: pages 下硬编码色值为 0；小字号 $SMALL 处（棘轮上限 $MAX_SMALL_FONT，只降不升）"

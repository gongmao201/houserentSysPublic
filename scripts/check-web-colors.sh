#!/usr/bin/env bash
# Web 端色值门禁（可执行版）。
#
# 原门禁只有一条手工 grep，三个问题：
#   1) 只匹配 hex，rgba()/rgb()/hsl() 全部漏过（HouseManage 曾用 rgba(47,124,246,.92)
#      冒充品牌色，与 --brand-primary #0B6EF8 并不一致）；
#   2) 只扫 *.vue / *.css，脚本里的颜色字符串漏过；
#   3) 上一版用「整文件排除 network/core.js」放行，等于给该文件开了无边界后门。
#
# 现在改为「行级豁免」：确实不属于主题色的行，在行尾写 color-ok 注释即可放行，
# 其它任何新增色值都会被拦下。
#
# 唯一色源：design/tokens.json → npm run tokens → styles/tokens.css + styles/element-overrides.css
#
# 用法：bash scripts/check-web-colors.sh
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/hrent-web/src"

# [A-D1] var(--token, <兜底色>) 里的兜底位不是「硬编码」：token 存在时它永远不生效，
# 只是 tokens.css 未加载/变量名写错时的保险。全站 1100+ 处 var() 引用里有 6 处保留了这种兜底，
# 一律报错会让人开始往门禁里塞豁免，反而失去守门作用。
# 判定方式：先把行内的 var(...) 整体抹掉（含一层嵌套，如 var(--x, rgba(0,0,0,.5))），
# 再在剩下的文本里找色值字面量——既放行兜底位，也不会漏掉「var() 之外又写死一个色值」的行。
HITS="$(grep -rnE '#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(' "$SRC" \
  --include='*.vue' --include='*.css' --include='*.js' \
  | grep -v 'styles/tokens.css' \
  | grep -v 'styles/element-overrides.css' \
  | grep -v 'color-ok' \
  | awk -F: '{ line=$0; sub(/^[^:]*:[^:]*:/, "", line); gsub(/var\(([^()]|\([^()]*\))*\)/, "", line); if (line ~ /#[0-9a-fA-F]{3,8}|rgba?\(|hsla?\(/) print $0 }' \
  || true)"

if [ -n "$HITS" ]; then
  echo "$HITS"
  echo "---- 命中 $(printf '%s\n' "$HITS" | wc -l | tr -d ' ') 行：色值必须写成 var(--token)；确实要新增颜色，先改 design/tokens.json 再 npm run tokens。"
  echo "---- 若非主题色（如第三方组件入参），在该行行尾加 color-ok 注释豁免。" >&2
  exit 1
fi

echo "OK: 业务代码零硬编码色值（var() 兜底位、tokens 生成文件与带 color-ok 标记的行不计入）"

#!/usr/bin/env bash
# =============================================================================
# [A-C1] 部署形态冒烟：验证「入口 HTML 能打开 + 它引用的每个静态资源都能 200」
#
# 为什么需要它：webpack 的 publicPath 与部署前缀不匹配时，服务器对 index.html
# 仍返回 200，浏览器却因 /static/** 404 白屏——只看 HTTP 状态码完全发现不了。
# 本脚本顺着真实引用链取一遍资源，任何 404 都直接判失败。
#
# 用法：
#   bash scripts/smoke-web.sh                                   # 默认后端托管形态
#   bash scripts/smoke-web.sh http://localhost:8888/hrent/web/index.html
#   bash scripts/smoke-web.sh http://localhost:18080/index.html # nginx / docker 站点根形态
#   BASE=http://host:port/index.html bash scripts/smoke-web.sh
#
# 退出码：0 = 全部 200；1 = 存在失败项（可接 CI 与发布前检查）。
# =============================================================================
set -uo pipefail

BASE_URL="${1:-${BASE_URL:-http://localhost:8888/hrent/web/index.html}}"
TIMEOUT="${SMOKE_TIMEOUT:-10}"

command -v curl >/dev/null 2>&1 || { echo "[FAIL] 需要 curl"; exit 1; }

# 协议://主机:端口
origin_of() {
    printf '%s' "$1" | grep -Eo '^[a-zA-Z][a-zA-Z0-9+.-]*://[^/]+' || true
}

status_of() {
    curl -s -o /dev/null -m "$TIMEOUT" -w '%{http_code}' "$1" || printf '000'
}

echo "== 前端部署冒烟 =="
echo "入口：$BASE_URL"

HTML="$(curl -sL -m "$TIMEOUT" "$BASE_URL" || true)"
HTML_CODE="$(status_of "$BASE_URL")"
if [ "$HTML_CODE" != "200" ] || [ -z "$HTML" ]; then
    echo "[FAIL] 入口返回 $HTML_CODE 且无内容——后端未启动或路径不对"
    exit 1
fi
echo "[OK]   入口 200（${#HTML} 字节）"

ORIGIN="$(origin_of "$BASE_URL")"
if [ -z "$ORIGIN" ]; then
    echo "[FAIL] 无法从入口 URL 解析 origin：$BASE_URL"
    exit 1
fi

# 抓 src="..." / href="..." 指向的 js/css。HtmlWebpackPlugin 可能开启
# removeAttributeQuotes，因此引号按可选匹配。
ASSETS="$(printf '%s' "$HTML" \
    | grep -Eo '(src|href)="[^"]*\.(js|css)"' \
    | sed -E 's/^(src|href)="//; s/"$//' | sort -u)"
if [ -z "$ASSETS" ]; then
    ASSETS="$(printf '%s' "$HTML" \
        | grep -Eo '(src|href)=[^ >"]*\.(js|css)' \
        | sed -E 's/^(src|href)=//' | sort -u)"
fi

if [ -z "$ASSETS" ]; then
    echo "[FAIL] 入口 HTML 里没有 js/css 引用——产物像是空的或构建异常"
    exit 1
fi

total=0
bad=0
while IFS= read -r ref; do
    [ -n "$ref" ] || continue
    total=$((total + 1))
    case "$ref" in
        http://*|https://*) url="$ref" ;;
        /*)                 url="$ORIGIN$ref" ;;
        *)                  url="$ORIGIN/$ref" ;;
    esac
    code="$(status_of "$url")"
    if [ "$code" = "200" ]; then
        echo "[OK]   $code  $ref"
    else
        bad=$((bad + 1))
        echo "[FAIL] $code  $ref"
        echo "       →  $url"
    fi
done <<EOF
$ASSETS
EOF

echo "----"
if [ "$bad" -eq 0 ]; then
    echo "[PASS] $total 个资源全部 200，publicPath 与部署前缀一致"
    exit 0
fi

echo "[FAIL] $bad/$total 个资源不可达"
echo "多半是 publicPath 与部署形态不匹配（见 docs A-C1）："
echo "  后端托管 /hrent/web/  → HRENT_WEB_PUBLIC_PATH=/hrent/web/ ./start.sh build-web"
echo "  站点根 nginx/docker   → HRENT_WEB_PUBLIC_PATH=/ 构建后交给静态服务器"
exit 1

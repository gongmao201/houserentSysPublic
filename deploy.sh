#!/usr/bin/env bash
# =============================================================================
# houserentSysPublic · 一键容器部署
#
#   ./deploy.sh              # 构建并启动（首次会等 MySQL/Redis 健康后跑 Flyway）
#   ./deploy.sh up           # 同上
#   ./deploy.sh ps           # 查看状态
#   ./deploy.sh logs [svc]   # 跟踪日志
#   ./deploy.sh stop         # 停止（保留数据卷）
#   ./deploy.sh down         # 停止并删除容器（保留数据卷）
#   ./deploy.sh restart      # 重启
#
# 约定：全部环境变量来自同目录 .env（不存在时从 .env.example 复制并提示修改）。
# 端口：Web ${WEB_PORT:-18080}；MySQL 127.0.0.1:${MYSQL_HOST_PORT:-13306}；
#       Redis 127.0.0.1:${REDIS_HOST_PORT:-16379}。不占用 80/3306/6379。
# =============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

# 兼容 docker compose v2 与旧版 docker-compose
if docker compose version >/dev/null 2>&1; then
  DC=(docker compose)
elif command -v docker-compose >/dev/null 2>&1; then
  DC=(docker-compose)
else
  echo "[错误] 未找到 docker compose / docker-compose，请先安装 Docker Engine 与 Compose 插件" >&2
  exit 1
fi

if [ ! -f .env ]; then
  cp .env.example .env
  echo "[提示] 已从 .env.example 生成 .env"
  echo "       请先修改 MYSQL_ROOT_PASSWORD、TOKEN_SECRET、HRENT_PUBLIC_HOST，再重新执行 ./deploy.sh"
  exit 1
fi

# 只按 key 读取脚本需要的值：不能 source .env，
# 因为 BILL_MONTHLY_CRON=0 5 0 1 * ? 这类含空格的值会被 shell 拆成命令。
read_env() {
  local key="$1" default="${2:-}" line
  line="$(grep -E "^[[:space:]]*${key}=" .env | tail -n 1 || true)"
  if [ -n "$line" ]; then
    printf '%s' "${line#*=}" | tr -d '\r'
  else
    printf '%s' "$default"
  fi
}

WEB_PORT="$(read_env WEB_PORT 18080)"
MYSQL_HOST_PORT="$(read_env MYSQL_HOST_PORT 13306)"
REDIS_HOST_PORT="$(read_env REDIS_HOST_PORT 16379)"

wait_healthy() {
  echo "[部署] 等待 Web 健康检查 http://127.0.0.1:${WEB_PORT}/healthz ..."
  for i in $(seq 1 90); do
    if curl -fsS "http://127.0.0.1:${WEB_PORT}/healthz" >/dev/null 2>&1; then
      echo "[部署] Web 已就绪：http://127.0.0.1:${WEB_PORT}/"
      echo "[部署] MySQL 127.0.0.1:${MYSQL_HOST_PORT} / Redis 127.0.0.1:${REDIS_HOST_PORT}（仅本机可连）"
      echo "[部署] 后端健康：${DC[*]} exec -T api curl -fsS http://127.0.0.1:9090/actuator/health"
      return 0
    fi
    sleep 2
  done
  echo "[错误] 180 秒内未通过健康检查，请执行：${DC[*]} ps ; ${DC[*]} logs --tail=200 api web" >&2
  return 1
}

CMD="${1:-up}"
shift || true

case "$CMD" in
  up|start)
    "${DC[@]}" config >/dev/null
    "${DC[@]}" up -d --build
    wait_healthy
    ;;
  ps|status)
    "${DC[@]}" ps
    ;;
  logs)
    "${DC[@]}" logs -f --tail=200 "$@"
    ;;
  stop)
    "${DC[@]}" stop
    ;;
  down)
    "${DC[@]}" down
    ;;
  restart)
    "${DC[@]}" restart
    wait_healthy
    ;;
  *)
    echo "用法：$0 [up|ps|logs [服务名]|stop|down|restart]" >&2
    exit 2
    ;;
esac

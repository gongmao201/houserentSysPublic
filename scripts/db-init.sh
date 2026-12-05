#!/usr/bin/env bash
# =============================================================================
# 数据库自检与自动初始化（start.sh 调用；实际实现在 scripts/db_init.py）
#
# 为什么这里只是个壳：Windows 的 start.cmd 走 PowerShell，Linux/macOS 走 bash。
# 如果两端各写一套判定（库是否存在、表是否齐全、数据是否完整），
# 阈值必然漂移，出问题时无法判断哪一份在说谎。所以逻辑只留 db_init.py 一份。
#
# 子命令：preflight | seed | status
# 退出码：0 就绪/已写入/无法检测（已打印指引）；3 数据库不可用且无法自修
# =============================================================================
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PY_SCRIPT="$ROOT/scripts/db_init.py"

if command -v python3 >/dev/null 2>&1; then
    PY=python3
elif command -v python >/dev/null 2>&1; then
    PY=python
elif command -v py >/dev/null 2>&1; then
    PY=py
else
    echo "[db] 未找到 python，跳过数据库自检（不影响启动，但不会自动建库/灌数据）" >&2
    echo "[db] 如需自动初始化，请安装 Python 3，或手工执行：" >&2
    echo "[db]   mysql -u root -p -e \"CREATE DATABASE IF NOT EXISTS house_rent DEFAULT CHARACTER SET utf8mb4;\"" >&2
    exit 0
fi

exec "$PY" "$PY_SCRIPT" "${1:-status}"

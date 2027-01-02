#!/usr/bin/env python3
"""提交前扫描：把「地址写死」类问题拦在提交之前。

来源：docs/《504 修复与防再发方案》5.2。相对原方案做了两处收敛，
否则会误伤本次修复自身产出的合规文件：
  1) 规则三只拦「非回环」的硬编码 IPv4 —— 127.0.0.1 是合法的本机兜底值。
  2) 白名单补 hrent-wechat/app.js（HOST 常量是小程序唯一出口）与
     hrent-web/config/index.js（本机代理默认值）。

[docs61-2.6 约束层] 追加 GATES：暂存区命中相关路径时，联动跑既有门禁脚本
（图标存在性 / 对比度 / 截图台账 / README 图片红线），任一非 0 即拒绝提交。
measure-ui --assert 需要服务在跑，默认跳过，CI 里设 HRENT_GATE_MEASURE=1 启用。
安装：cp scripts/pre-commit-check.py 由 .git/hooks/pre-commit 调用，见文件末尾。
"""
import os
import re
import subprocess
import sys

RULES = [
    (r'^hrent-wechat/', r'https?://(localhost|127\.0\.0\.1)',
     '小程序硬编码本机地址，请改用 app.js 顶部 HOST 常量'),
    (r'^hrent-api/src/main/resources/application\.yml$', r'^\s*ip:\s*127\.0\.0\.1\s*$',
     '对外地址写死，请用 ${HRENT_PUBLIC_HOST:...} 占位'),
    (r'\.(js|vue|yml|yaml|conf|json)$',
     r'https?://(?!127\.0\.0\.1\b|localhost\b)(?:\d{1,3}\.){3}\d{1,3}',
     '硬编码 IP 地址，请走环境变量 / .env'),
]

# 允许出现固定地址的文件：配置文件的本机兜底、小程序的 HOST 常量、部署模板、接口文档
WHITELIST = {
    'deploy/nginx.conf.example',
    'docs/13_API接口规范.md',
    'hrent-wechat/app.js',
    # [P1-10] 后端地址唯一出口已从 app.js 迁到 config/host.js（develop/trial/release 三套），
    # app.js 不再含任何地址，这里补上新的出口文件白名单。
    'hrent-wechat/config/host.js',
    'hrent-web/config/index.js',
}

# [docs61-2.6 约束层] 暂存路径命中 pattern 时联动执行的门禁（命令、名称）
GATES = [
    (r'^hrent-web/src/', ['node', 'scripts/check-icons.js', '--scan'], '图标存在性'),
    (r'^hrent-web/src/', ['python', 'scripts/check-contrast.py', '--strict'], '对比度'),
    # [docs65 §7.2] 图表规范：echarts.init 只许在 utils/chart.js；smooth:true / option.title 拦回归
    (r'^hrent-web/src/', ['node', 'scripts/check-chart-style.js'], '图表规范'),
    (r'^(README\.md|docs/images/readme/)', ['python', 'scripts/check-ledger.py'], '截图台账对账'),
    (r'^(README\.md|docs/images/readme/)',
     ['python', 'scripts/check-readme-images.py', '--strict'], 'README 图片红线'),
]
# measure-ui 依赖 8888 服务与无头 Chrome，本地默认不跑；CI 设 HRENT_GATE_MEASURE=1
MEASURE_GATE = (r'^hrent-web/src/view/',
                ['node', '--experimental-websocket', 'scripts/measure-ui.js', '--assert'],
                '行高密度红线')


def run_gates(files):
    """按暂存路径挑选并执行门禁，返回失败项列表。"""
    todo = [g for g in GATES if any(re.search(g[0], f) for f in files)]
    if os.environ.get('HRENT_GATE_MEASURE') == '1':
        todo.append(MEASURE_GATE)
    failed = []
    for _pattern, cmd, name in todo:
        try:
            r = subprocess.run(cmd, capture_output=True, text=True,
                               encoding='utf-8', errors='replace')
        except OSError as e:
            print('[pre-commit] 门禁 %s 无法执行：%s' % (name, e))
            failed.append(name)
            continue
        if r.returncode != 0:
            tail = (r.stdout or r.stderr or '').strip().splitlines()[-3:]
            print('[pre-commit] 门禁「%s」未通过：\n    %s' % (name, '\n    '.join(tail)))
            failed.append(name)
        else:
            print('[pre-commit] 门禁「%s」通过' % name)
    return failed


def main():
    try:
        files = subprocess.check_output(
            ['git', 'diff', '--cached', '--name-only'],
            text=True, encoding='utf-8', errors='replace').split()
    except subprocess.CalledProcessError:
        return 0

    bad = []
    for f in files:
        if f in WHITELIST:
            continue
        try:
            with open(f, encoding='utf-8', errors='ignore') as fh:
                text = fh.read()
        except OSError:
            continue  # 已删除的文件
        for file_re, content_re, msg in RULES:
            if re.search(file_re, f) and re.search(content_re, text, re.M):
                bad.append((f, msg))

    for f, msg in bad:
        print('[pre-commit] %s - %s' % (f, msg))
    if bad:
        print('[pre-commit] 命中 %d 处，提交已拒绝。' % len(bad))
        return 1

    gate_failed = run_gates(files)
    if gate_failed:
        print('[pre-commit] 门禁 %s 未过，提交已拒绝。' % '、'.join(gate_failed))
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())

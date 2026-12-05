#!/usr/bin/env python3
"""提交前扫描：把「地址写死」类问题拦在提交之前。

来源：docs/《504 修复与防再发方案》5.2。相对原方案做了两处收敛，
否则会误伤本次修复自身产出的合规文件：
  1) 规则三只拦「非回环」的硬编码 IPv4 —— 127.0.0.1 是合法的本机兜底值。
  2) 白名单补 hrent-wechat/app.js（HOST 常量是小程序唯一出口）与
     hrent-web/config/index.js（本机代理默认值）。
安装：cp scripts/pre-commit-check.py 由 .git/hooks/pre-commit 调用，见文件末尾。
"""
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
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())

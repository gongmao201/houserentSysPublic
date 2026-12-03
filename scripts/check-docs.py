#!/usr/bin/env python3
"""文档地址校对：抽 docs 下所有 http URL 的端口与路径，与 application.yml 的真实
端口、context-path 比对，防止文档把 8080/无前缀写成后端地址（照配会自环成 504）。

来源：docs/《504 修复与防再发方案》5.4。用法：python scripts/check-docs.py
退出码 0 通过，1 有告警。
"""
import glob
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
YML = os.path.join(ROOT, 'hrent-api', 'src', 'main', 'resources', 'application.yml')

SKIP_HOSTS = {'localhost', '127.0.0.1', '<测试机ip>', '<ip>', '<备案域名>', '<域名>'}


def load_expected():
    with open(YML, encoding='utf-8') as f:
        yml = f.read()
    m_port = re.search(r'port:\s*\$\{HRENT_PORT:(\d+)\}', yml)
    m_ctx = re.search(r'context-path:\s*(\S+)', yml)
    if not m_port or not m_ctx:
        print('[docs] 无法从 application.yml 解析 server.port / context-path', file=sys.stderr)
        return None, None
    return m_port.group(1), m_ctx.group(1).strip()


def main():
    port, ctx = load_expected()
    if port is None:
        return 1

    bad = []
    files = sorted(glob.glob(os.path.join(ROOT, 'docs', '*.md')))
    for path in files:
        rel = os.path.relpath(path, ROOT).replace('\\', '/')
        with open(path, encoding='utf-8', errors='ignore') as f:
            text = f.read()
        for m in re.finditer(r'http://([\w.\-<>]+):(\d+)(/\S*)?', text):
            host, got_port, tail = m.group(1), m.group(2), m.group(3) or ''
            if host.lower() in SKIP_HOSTS:
                continue
            if got_port != port:
                bad.append((rel, m.group(0), '端口应为 :%s' % port))
            elif tail and ctx not in tail:
                bad.append((rel, m.group(0), '路径应含 %s' % ctx))

    for rel, url, why in bad:
        print('[docs] %s  %s  ->  %s' % (rel, url, why))

    if bad:
        print('[docs] 共 %d 处地址与实现不一致（真实端口 %s，context-path %s）'
              % (len(bad), port, ctx))
        return 1
    print('[docs] 通过：%d 篇文档，地址与 %s%s 一致' % (len(files), port, ctx))
    return 0


if __name__ == '__main__':
    sys.exit(main())

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""[docs61-2.5/2.6 约束层] 接口契约测试：响应体口径快照校验。

锁定的契约（docs/61 §2.5 验收「故意返回字符串 code → 契约测试红」）：
  1. 所有响应体 code 必须是 JSON 整数（不是 "200" 字符串）；
  2. 所有响应体必须带非空 traceId；
  3. 关键端点的 data 形状（字段名与类型）逐字段核对；
  4. 列表 DTO 不回传 password 等敏感键。

用法：python scripts/check-contract.py            # 对 8888 运行中的服务跑全量
      python scripts/check-contract.py --selftest # 不连服务，验证校验器能拦坏载荷
退出码：0 全过；1 有失败项。
"""
import json
import sys
import urllib.request

BASE = 'http://127.0.0.1:8888/hrent'
results = []


def record(name, ok, detail=''):
    results.append(ok)
    print(('  ✓ ' if ok else '  ✗ ') + name + (('  → ' + detail) if detail else ''))


def check_envelope(body, name):
    """通用信封断言：code 为 int、traceId 非空。返回 data 或 None。"""
    if not isinstance(body, dict):
        record(name + '·信封', False, '响应不是 JSON 对象')
        return None
    code_ok = isinstance(body.get('code'), int)
    trace_ok = isinstance(body.get('traceId'), str) and len(body['traceId']) > 0
    record(name + '·code 为整数', code_ok, 'type=%s value=%r' % (type(body.get('code')).__name__, body.get('code')))
    record(name + '·traceId 非空', trace_ok, repr(body.get('traceId'))[:40])
    return body.get('data') if str(body.get('code')) == '200' else None


def http(method, path, body=None, token=None):
    req = urllib.request.Request(BASE + path, method=method)
    req.add_header('Content-Type', 'application/json; charset=utf-8')
    if token:
        req.add_header('token', token)
    data = json.dumps(body).encode('utf-8') if body is not None else None
    try:
        with urllib.request.urlopen(req, data, timeout=10) as r:
            return json.loads(r.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        return json.loads(e.read().decode('utf-8'))


def is_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def main():
    if '--selftest' in sys.argv:
        # 回退演练：故意构造「字符串 code + 无 traceId」的坏载荷，校验器必须判红
        good = {'code': 200, 'traceId': 'abc123', 'data': {}}
        bad = {'code': '200', 'data': {}}
        before = len(results)
        check_envelope(good, 'selftest-good')
        check_envelope(bad, 'selftest-bad')
        good_pass = all(results[before:before + 2])
        bad_caught = not all(results[before + 2:before + 4])
        print('[selftest] 好载荷通过=%s，坏载荷被拦=%s' % (good_pass, bad_caught))
        return 0 if (good_pass and bad_caught) else 1

    lr = http('POST', '/user/loginJson', {'loginName': 'admin', 'password': '123456'})
    token = lr.get('data') if isinstance(lr.get('data'), str) else (lr.get('data') or {}).get('token')
    check_envelope(lr, '登录')
    if not token:
        print('[FAIL] 未取得 token，后续断言跳过')
        return 1

    areas = http('GET', '/api/v2/stats/areas', token=token)
    d = check_envelope(areas, '小区热度榜')
    rows = (d or {}).get('list') or []
    record('热度榜·list 非空', len(rows) >= 2, '%d 行' % len(rows))
    shape = rows and all(
        is_int(r.get('rank')) and isinstance(r.get('bizArea'), str)
        and is_int(r.get('houseCount')) and is_int(r.get('avgRent'))
        for r in rows)
    record('热度榜·行字段 rank/bizArea/houseCount/avgRent', bool(shape), json.dumps(rows[:1], ensure_ascii=False)[:80])

    dash = http('GET', '/api/v2/stats/dashboard', token=token)
    d = check_envelope(dash, '看板 KPI') or {}
    need = ['houseTotal', 'vacancyRate', 'avgScore', 'applyMom']
    record('看板·字段齐备', all(k in d for k in need), ','.join(k for k in need if k not in d) or 'ok')

    up = http('POST', '/user/findPage', {'pageNo': 1, 'pageSize': 2}, token=token)
    d = check_envelope(up, '用户列表') or {}
    rows = d.get('list') or []
    ok = rows and all('password' not in r and 'roleStr' in r for r in rows)
    record('用户列表·DTO 裁剪（无 password、有 roleStr）', bool(ok), '%d 行' % len(rows))

    rt = http('GET', '/api/v2/rating/houses?ids=SEEDH0001,SEEDH0002', token=token)
    d = check_envelope(rt, '评分批量')
    rows = d if isinstance(d, list) else []
    ok = len(rows) == 2 and all('houseId' in r and 'isNew' in r for r in rows)
    record('评分批量·houseId/isNew 齐备', bool(ok), json.dumps(rows[:1], ensure_ascii=False)[:80])

    bad = http('POST', '/user/findPage', {'pageNo': 1})  # 无 token：拒绝体也要符合信封
    check_envelope(bad, '未登录拒绝体')
    record('未登录·code=600', bad.get('code') == 600, repr(bad.get('code')))

    failed = results.count(False)
    print('\n' + ('[FAIL] %d/%d 项未过' % (failed, len(results)) if failed
          else '[OK] 契约 %d 项全过' % len(results)))
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())

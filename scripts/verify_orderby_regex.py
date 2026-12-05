# -*- coding: utf-8 -*-
"""实测 Page.safeOrderBy 白名单行为（等价 Java 正则的等价实现，验证注入串全部被拒）。"""
import io, re, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
page = io.open(os.path.join(ROOT, 'hrent-api', 'src', 'main', 'java', 'com', 'wt', 'hrentSystem',
                            'common', 'entity', 'Page.java'), encoding='utf-8').read()
m = re.search(r'Pattern\.compile\("([^"]+)"\)', page)
raw = m.group(1)
py = raw.replace('\\\\', '\\')
py = re.sub(r'\(\?i:', '(?i:', py)
rx = re.compile(py)

cases = [
    ("create_time desc", True, "正常排序"),
    ("id", True, "单列名"),
    ("name ASC", True, "大写方向"),
    ("(select sleep(5))", False, "子查询盲注"),
    ("id; drop table sys_user", False, "多语句"),
    ("1=1", False, "恒真条件"),
    ("id union select password from sys_user", False, "UNION 注入"),
    ("id--", False, "注释截断"),
    ("a" * 40, False, "超长列名"),
    ("", False, "空串回落默认"),
]
bad = 0
for value, expect_ok, desc in cases:
    v = value.strip()
    ok = bool(rx.match(v)) if v else False
    status = 'OK ' if ok == expect_ok else 'FAIL'
    if ok != expect_ok:
        bad += 1
    print('[%s] %-14s 期望允许=%-5s 实际=%-5s  输入=%r' % (status, desc, expect_ok, ok, value[:32]))
print('-' * 60)
print('orderBy 白名单实测：%d/%d 通过' % (len(cases) - bad, len(cases)))
raise SystemExit(1 if bad else 0)

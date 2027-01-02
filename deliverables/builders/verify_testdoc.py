# -*- coding: utf-8 -*-
"""对《测试文档最终版_修订.docx》重新运行验收校验：
① 标题层级完整性 ② 用例计数 54=34+15+5 ③ 总览表↔详情标题一致
④ 追溯列↔详情元信息一致 ⑤ 标点/叠字残留 ⑥ 表6 合计 ⑦ 编号说明。
输出 PASS/FAIL 清单，任一 FAIL 退出码 1。"""
import re, sys
from docx import Document
from docx.oxml.ns import qn

DST = r"C:/Users/Administrator/Desktop/houserentSysPublicNo.85-master/houserentSysPublicNo.85-master/deliverables/测试文档最终版_修订.docx"
doc = Document(DST)
results = []

def check(name, ok, detail=''):
    results.append((name, ok, detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  -- {detail}" if detail else ''))

# ---------- ① 标题层级 ----------
h_count = {}
for p in doc.paragraphs:
    sn = p.style.name if p.style else ''
    if sn in ('Title', 'Heading 1', 'Heading 2', 'Heading 3'):
        h_count[sn] = h_count.get(sn, 0) + 1
check('①a 标题计数 Title=1', h_count.get('Title', 0) == 1, f"got {h_count.get('Title', 0)}")
check('①b 标题计数 Heading1=12', h_count.get('Heading 1', 0) == 12, f"got {h_count.get('Heading 1', 0)}")
check('①c 标题计数 Heading2=69', h_count.get('Heading 2', 0) == 69, f"got {h_count.get('Heading 2', 0)}")
check('①d 标题计数 Heading3=111', h_count.get('Heading 3', 0) == 111, f"got {h_count.get('Heading 3', 0)}")

# outlineLvl 与 qFormat 落位
lvl_expect = {'Heading 1': '0', 'Heading 2': '1', 'Heading 3': '2'}
lvl_ok = True
for sname, lvl in lvl_expect.items():
    st = doc.styles[sname]
    ol = st.element.get_or_add_pPr().find(qn('w:outlineLvl'))
    if ol is None or ol.get(qn('w:val')) != lvl:
        lvl_ok = False
        results.append((f'①e {sname} outlineLvl={lvl}', False, str(ol)))
check('①e Heading1-3 outlineLvl 0/1/2', lvl_ok)

# ---------- ② 用例计数 ----------
# 总览表 2/3/4 = P0/P1/P2；行 R1 起为用例
p_counts = {}
ov = {}          # id -> (title, trace, prio)
for ti, prio in ((2, 'P0'), (3, 'P1'), (4, 'P2')):
    tbl = doc.tables[ti]
    ids = []
    for r in tbl.rows[1:]:
        cid = r.cells[0].text.strip()
        if not cid:
            continue
        ids.append(cid)
        ov[cid] = (r.cells[2].text.strip(), r.cells[3].text.strip(), prio)
    p_counts[prio] = len(ids)
check('②a P0 用例数=34', p_counts.get('P0') == 34, f"got {p_counts.get('P0')}")
check('②b P1 用例数=15', p_counts.get('P1') == 15, f"got {p_counts.get('P1')}")
check('②c P2 用例数=5', p_counts.get('P2') == 5, f"got {p_counts.get('P2')}")
total = sum(p_counts.values())
check('②d 合计=54 且 ID 唯一', total == 54 and len(ov) == 54, f"rows={total} unique={len(ov)}")

# 详情标题（Heading 2 中的用例行）
case_re = re.compile(r'^([A-Z]+(?:-[A-Z]+)*-\d+)\s+(.*)$')
detail = {}      # id -> (title, trace)
cur = None
for p in doc.paragraphs:
    if p.style and p.style.name == 'Heading 2':
        m = case_re.match(p.text.strip())
        if m:
            cur = m.group(1)
            detail[cur] = (m.group(2).strip(), '')
    elif cur and p.text.strip().startswith('优先级'):
        m2 = re.search(r'追溯\s*(.+?)\s*$', p.text.strip())
        if m2:
            t, _ = detail[cur]
            detail[cur] = (t, m2.group(1).strip())
        cur = None
check('②e 详情用例数=54 且 ID 唯一', len(detail) == 54, f"got {len(detail)}")
check('②f 总览↔详情 ID 集合一致', set(ov.keys()) == set(detail.keys()),
      f"only-ov={sorted(set(ov)-set(detail))[:5]} only-detail={sorted(set(detail)-set(ov))[:5]}")

# ---------- ③ 总览表↔详情标题 ----------
mism = []
for cid, (t_ov, _, _) in ov.items():
    t_dt = detail.get(cid, ('', ''))[0]
    if t_ov != t_dt:
        mism.append(f"{cid}: 表[{t_ov}]≠详[{t_dt}]")
check('③ 总览表标题↔详情标题逐条一致', not mism, '; '.join(mism[:6]))

# ---------- ④ 追溯列↔详情元信息 ----------
mism = []
for cid, (_, tr_ov, _) in ov.items():
    tr_dt = detail.get(cid, ('', ''))[1]
    # 归一化：去空格后按 、 拆分做集合比较
    norm = lambda s: frozenset(x.strip() for x in re.split(r'[、,，]', s) if x.strip())
    if norm(tr_ov) != norm(tr_dt):
        mism.append(f"{cid}: 表[{tr_ov}]≠详[{tr_dt}]")
check('④ 追溯列↔详情元信息逐条一致', not mism, '; '.join(mism[:6]))

# ---------- ⑤ 标点/叠字残留 ----------
BAD = ['金额金额', '分页页第', '切页页与', '小时 的', '记 阻塞', '存古老', '「', '」']
hits = []
def scan(text, where):
    for b in BAD:
        if b in text:
            hits.append(f"{where}: {b}")
for i, p in enumerate(doc.paragraphs):
    scan(p.text, f"P{i}")
for ti, tbl in enumerate(doc.tables):
    for ri, row in enumerate(tbl.rows):
        for ci, cell in enumerate(row.cells):
            scan(cell.text, f"T{ti}R{ri}C{ci}")
check('⑤a 错字/叠字/直角引号零残留', not hits, '; '.join(hits[:6]))

# 模板行竖线已全角化（P800/P802 附近：含 '缺陷 ID ｜' / '用例 ID ｜'）
tpl = [p.text for p in doc.paragraphs if '缺陷 ID ｜' in p.text or '用例 ID ｜' in p.text]
bad_pipe = [p.text[:40] for p in doc.paragraphs if ('缺陷ID |' in p.text or '用例ID |' in p.text)]
check('⑤b 模板行全角竖线 ｜（2 行）', len(tpl) == 2 and not bad_pipe, f"full-width={len(tpl)} ascii-left={len(bad_pipe)}")

# ASCII 引号残留：只扫散文；curl 命令 / JSON 字面量 / 技术 token 的 ASCII 引号按规则保留
ascii_q = []
for i, p in enumerate(doc.paragraphs):
    t = p.text
    if '"' not in t and "'" not in t:
        continue
    s = t.strip()
    codeish = (s.startswith('curl') or '://' in t
               or bool(re.search(r'"[^"]*"\s*:\s*"', t))      # JSON 字面量 "k":"v"
               or bool(re.search(r"'[/.\w\-:]*'", t)))        # 技术 token '/' 等
    if not codeish:
        ascii_q.append(f"P{i}")
check('⑤c 散文 ASCII 引号零残留（命令/JSON/路径保留）', not ascii_q, ', '.join(ascii_q[:6]))

# ---------- ⑥ 表6 统计合计 ----------
t6 = doc.tables[6]
row_ok = False
for r in t6.rows:
    cells = [c.text.strip() for c in r.cells]
    if cells and cells[0] == '合计':
        row_ok = cells[1] == '54' and cells[2] == '0' and cells[5] == '54'
        detail6 = '|'.join(cells)
        break
check('⑥ 表6 合计行 54/0/54', row_ok, detail6 if 'detail6' in dir() else 'no 合计 row')

# ---------- ⑦ 编号说明 ----------
note = [p.text for p in doc.paragraphs if p.text.strip().startswith('编号说明')]
ok7 = any('WX-02' in t and 'SEC-LOG-01' in t and '不重排' in t for t in note)
check('⑦ 编号说明段落在位（WX-02/SEC-LOG-01/不重排）', ok7, note[0][:60] if note else 'missing')

# ---------- 汇总 ----------
fails = [r for r in results if not r[1]]
print(f"\n==== 汇总：{len(results)-len(fails)}/{len(results)} 通过，失败 {len(fails)} ====")
for name, _, d in fails:
    print(f"  FAIL {name} -- {d}")
sys.exit(1 if fails else 0)

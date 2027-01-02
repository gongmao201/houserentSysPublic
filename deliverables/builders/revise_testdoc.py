# -*- coding: utf-8 -*-
"""修订《测试文档最终版.docx》：文案错漏、总览表↔详情一致性、追溯对齐、
标题层级（Heading 1/2/3 + Title）、编号说明、标点规范。不覆盖源文件。"""
import re, copy, sys
from docx import Document
from docx.enum.style import WD_STYLE_TYPE
from docx.shared import Pt, RGBColor
from docx.oxml.ns import qn
from docx.oxml import OxmlElement
from docx.text.paragraph import Paragraph

SRC = r"D:/Wechar/xwechat_files/wxid_px4v2iv63sn722_af74/msg/file/2026-12/测试文档最终版.docx"
DST = r"C:/Users/Administrator/Desktop/houserentSysPublicNo.85-master/houserentSysPublicNo.85-master/deliverables/测试文档最终版_修订.docx"

doc = Document(SRC)
paras = doc.paragraphs
log = []

def set_eastasia(run_or_style_font, name='等线'):
    rpr = run_or_style_font.element.get_or_add_rPr() if hasattr(run_or_style_font, 'element') else None
    if rpr is None:
        return
    rfonts = rpr.find(qn('w:rFonts'))
    if rfonts is None:
        rfonts = OxmlElement('w:rFonts')
        rpr.append(rfonts)
    rfonts.set(qn('w:eastAsia'), name)

def replace_across_runs(para, old, new):
    """在段落（可跨 run）中替换 old→new，保留各 run 格式。单次替换。"""
    runs = para.runs
    texts = [r.text for r in runs]
    full = ''.join(texts)
    idx = full.find(old)
    if idx < 0:
        return False
    end_idx = idx + len(old)
    pos = 0
    si = ei = None
    so = eo = None
    for i, t in enumerate(texts):
        if si is None and pos + len(t) > idx:
            si, so = i, idx - pos
        if si is not None and pos + len(t) >= end_idx:
            ei, eo = i, end_idx - pos
            break
        pos += len(t)
    if si is None or ei is None:
        return False
    if si == ei:
        t = runs[si].text
        runs[si].text = t[:so] + new + t[eo:]
    else:
        runs[si].text = runs[si].text[:so] + new
        for i in range(si + 1, ei):
            runs[i].text = ''
        runs[ei].text = runs[ei].text[eo:]
    return True

# ---------- 1. 段落级修订（按 dump 索引，插入编号说明之前执行） ----------
P_EDITS = {
    10: [('「已改密」', '“已改密”'), ('「未改密（must_change_password=1）」', '“未改密（must_change_password=1）”')],
    14: [('金额金额字段', '金额字段')],
    41: [('ENV-02 旧库升级迁移与金额/抽样对账', 'ENV-02 旧库升级迁移与金额/抽样对账、老口令升级')],
    50: [('MD5 存古老账号', 'MD5 存量老账号')],
    100: [('6 个服务端分页页第 2 页取数正确', '6 个服务端分页页面第 2 页取数正确')],
    101: [('追溯 A-P1', '追溯 AC-08 相关、A-P1')],
    127: [('PAG-03 本地整批切页与 FULL_FETCH_SIZE=500 上限', 'PAG-03 2 个本地整批切页页面与 FULL_FETCH_SIZE=500 上限')],
    172: [('AUTH-02 老 token 双验宽限期为 1 天', 'AUTH-02 老 token 双验宽限期收敛为 1 天')],
    176: [('已过期 2 小时 的 token', '已过期 2 小时的 token')],
    177: [('已过期 25 小时 的 token', '已过期 25 小时的 token')],
    185: [('AUTH-03 登出吊销与 Redis 故障兜底', 'AUTH-03 登出吊销与 Redis 故障进程内兜底')],
    274: [('「文件不能超过 5MB」', '“文件不能超过 5MB”')],
    309: [('WX-03 个人中心六列表四态', 'WX-03 个人中心六列表四态（含 needLogin）')],
    397: [('追溯 AC-05', '追溯 AC-05、A-C5')],
    477: [('追溯 H5', '追溯 H5、AC-05')],
    489: [('OPS-02 AI 三级降级恒 200', 'OPS-02 AI 三级降级恒 200 不 500')],
    517: [('追溯 H1', '追溯 H1、AC-06')],
    530: [('BUS-07 评分资格链、30 天窗口与贝叶斯展示分', 'BUS-07 评分资格链、30 天窗口、唯一性与贝叶斯展示分')],
    548: [('BUS-08 上传压缩、缩略图与 webp 兜底', 'BUS-08 上传压缩长边 1600/≤200KB 与 400px 缩略图、webp 兜底')],
    574: [('追溯 H4', '追溯 H4、T-06')],
    576: [('传 "天河 2500 以内两房 能养猫"', '传“天河 2500 以内两房 能养猫”')],
    588: [('BUS-11 聊天会话、消息哈希链与纠纷审核', 'BUS-11 聊天会话、消息哈希链、纠纷审核与禁言')],
    635: [('追溯 A-C5', '追溯 A-C5、A-M2')],
    663: [('追溯 docs/62', '追溯 docs/62、A-C4')],
    729: [('OPS-04 Compose 启动、静态缓存与上游兜底', 'OPS-04 Compose 启动、静态缓存与上游兜底页')],
    740: [('记 阻塞（环境）', '记为阻塞（环境）')],
    743: [('PERF-01 2000 套数据集关键接口性能基线', 'PERF-01 2000 套数据集关键接口性能基线（P50/P95/P99）')],
    800: [('缺陷ID | 标题 | 环境(OS/JDK/DB/基础库/浏览器) | 构建SHA | 角色账号类型 | 前置数据ID | 复现步骤 | 实际结果(含traceId/截图/日志) | 期望结果与依据 | 严重度S1-S4 | 影响面 | 责任开发 | 规避方案 | 状态',
           '缺陷 ID ｜ 标题 ｜ 环境（OS/JDK/DB/基础库/浏览器）｜ 构建 SHA ｜ 角色账号类型 ｜ 前置数据 ID ｜ 复现步骤 ｜ 实际结果（含 traceId/截图/日志）｜ 期望结果与依据 ｜ 严重度 S1–S4 ｜ 影响面 ｜ 责任开发 ｜ 规避方案 ｜ 状态')],
    802: [('用例ID | 优先级 | 模块 | 状态 | 缺陷ID | 严重度 | 构建SHA | 证据路径 | 执行人 | 执行时间 | 阻塞原因/下一步',
           '用例 ID ｜ 优先级 ｜ 模块 ｜ 状态 ｜ 缺陷 ID ｜ 严重度 ｜ 构建 SHA ｜ 证据路径 ｜ 执行人 ｜ 执行时间 ｜ 阻塞原因/下一步')],
}
for pi, pairs in P_EDITS.items():
    para = paras[pi]
    for old, new in pairs:
        if replace_across_runs(para, old, new):
            log.append(f"P{pi}: {old[:24]}... -> OK")
        else:
            log.append(f"P{pi}: MISS {old[:24]}...")

# ---------- 2. 表格单元格修订 ----------
def cell_replace(tbl_i, row_i, col_i, old, new):
    cell = doc.tables[tbl_i].rows[row_i].cells[col_i]
    hit = False
    for p in cell.paragraphs:
        if replace_across_runs(p, old, new):
            hit = True
    log.append(f"T{tbl_i}R{row_i}C{col_i}: {'OK' if hit else 'MISS'} {old[:20]}...")
    return hit

cell_replace(2, 6, 2, '6 个服务端分页页第 2 页取数正确', '6 个服务端分页页面第 2 页取数正确')
cell_replace(2, 8, 2, '2 个本地整批切页页与 FULL_FETCH_SIZE=500 上限', '2 个本地整批切页页面与 FULL_FETCH_SIZE=500 上限')
cell_replace(2, 8, 3, 'A-P1', 'A-P1、R-05')
cell_replace(2, 15, 2, 'CORS、Actuator、Swagger、安全响应头', 'CORS、Actuator、Swagger 与安全响应头')
cell_replace(3, 4, 2, 'AI 推荐抽取、放宽 20%、参数非哨兵值', 'AI 推荐抽取、放宽 20% 与参数非哨兵值')
cell_replace(4, 1, 2, '2000 套数据集关键接口 P50/P95/P99', '2000 套数据集关键接口性能基线（P50/P95/P99）')

# 防御性全局扫描：残留错字
BAD_PATTERNS = ['金额金额', '分页页第', '切页页与', '小时 的', '记 阻塞', '存古老', '「', '」']
for ti, tbl in enumerate(doc.tables):
    for ri, row in enumerate(tbl.rows):
        for ci, cell in enumerate(row.cells):
            for p in cell.paragraphs:
                for bp in BAD_PATTERNS:
                    if bp == '分页页第':
                        if replace_across_runs(p, '分页页第', '分页页面第'):
                            log.append(f"RESIDUAL T{ti}R{ri}C{ci}: 分页页第 fixed")
                    elif bp == '切页页与':
                        if replace_across_runs(p, '切页页与', '切页页面与'):
                            log.append(f"RESIDUAL T{ti}R{ri}C{ci}: 切页页与 fixed")
                    elif bp in p.text:
                        log.append(f"RESIDUAL-UNFIXED T{ti}R{ri}C{ci}: {bp}")

# ---------- 3. 插入编号说明（P20 之后） ----------
p20 = paras[20]
new_el = OxmlElement('w:p')
p20._p.addnext(new_el)
note = Paragraph(new_el, p20._parent)
note.style = doc.styles['Normal (Web)']
r1 = note.add_run('编号说明')
r1.bold = True
r1.font.name = '等线'
set_eastasia(r1.font)
r2 = note.add_run('：用例 ID 沿用 docs/64 既有编号，不重排；WX 序列缺 WX-02（历史缺号）、SEC-LOG-01 为独立编号，以保持跨文档追溯一致。')
r2.font.name = '等线'
set_eastasia(r2.font)
log.append('inserted 编号说明 after P20')

# ---------- 4. 标题样式 ----------
def ensure_style(name, size_pt, outline_lvl, bold=True):
    styles = doc.styles
    try:
        st = styles[name]
    except KeyError:
        st = styles.add_style(name, WD_STYLE_TYPE.PARAGRAPH)
        st.base_style = styles['Normal (Web)']
    st.font.name = '等线'
    st.font.size = Pt(size_pt)
    st.font.bold = bold
    st.font.color.rgb = RGBColor(0, 0, 0)
    set_eastasia(st.font)
    if outline_lvl is not None:
        ppr = st.element.get_or_add_pPr()
        for old in ppr.findall(qn('w:outlineLvl')):
            ppr.remove(old)
        ol = OxmlElement('w:outlineLvl')
        ol.set(qn('w:val'), str(outline_lvl))
        ppr.append(ol)
    # quick style
    el = st.element
    if el.find(qn('w:qFormat')) is None:
        el.append(OxmlElement('w:qFormat'))
    return st

ensure_style('Title', 19, None)
ensure_style('Heading 1', 19, 0)
ensure_style('Heading 2', 15, 1)
ensure_style('Heading 3', 12.5, 2)

case_re = re.compile(r'^[A-Z]+(?:-[A-Z]+)*-\d+\s')
section_re = re.compile(r'^\d+\.\d+\s')
chapter_re = re.compile(r'^\d+\.\s')
appendix_re = re.compile(r'^附录\s[A-C]')
appendix_items = {
    '报修状态机（RepairService）', '合同状态机（LeaseContractService）', '账单状态（BillService）',
    '评分公式（RatingService）', '上传（FileService）', '鉴权（application.yml + LegacyAuthInterceptor）',
}
h_count = {'Title': 0, 'Heading 1': 0, 'Heading 2': 0, 'Heading 3': 0}
for p in doc.paragraphs:
    t = p.text.strip()
    if not t:
        continue
    style_name = None
    if t == 'HouseRent 完整测试用例集（D-03）':
        style_name = 'Title'
    elif t == '文档信息' or chapter_re.match(t) or appendix_re.match(t):
        style_name = 'Heading 1'
    elif section_re.match(t) or case_re.match(t) or t in appendix_items:
        style_name = 'Heading 2'
    elif t == '步骤' or t.startswith('步骤（') or t == '预期' or t == '测试数据' or t.startswith('测试数据（'):
        style_name = 'Heading 3'
    if style_name:
        p.style = doc.styles[style_name]
        h_count[style_name] += 1
log.append(f"heading counts: {h_count}")

doc.save(DST)
print('\n'.join(log))
print('SAVED', DST)

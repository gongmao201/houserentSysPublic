# -*- coding: utf-8 -*-
"""交付文档共用：封面、目录标题、分节、字数统计。"""
import re
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tencent_docx.shared import Pt  # noqa: E402
from docbuild import DocBuilder, CN_HEAD, CN_BODY  # noqa: E402

DATE_CN = "2026 年 12 月"
GROUP = "第二课题 · 1 组（24 软件 1 班）"
TEACHER = "指导教师：卢丽旭"
MEMBERS = "梁颖俊　林浩冰　何棋艺　陈建淮　张观宝"


def cover_page(b, title, subtitle=None, doc_kind="", author_line=None):
    """标准封面：课程名 / 大标题 / 文档类型 / 组别与成员 / 日期。"""
    b.blank(4)
    b.cover("《软件工程课程设计》", size=18, bold=True, font=CN_HEAD)
    b.blank(1)
    b.cover(title, size=26, bold=True, font=CN_HEAD, after=6)
    if subtitle:
        b.cover(subtitle, size=14, bold=False, font=CN_BODY, after=6)
    if doc_kind:
        b.cover(doc_kind, size=18, bold=True, font=CN_HEAD, before=6)
    b.blank(6)
    b.cover(GROUP, size=14, bold=False, font=CN_BODY, after=2)
    b.cover(author_line or f"组员：{MEMBERS}", size=12, bold=False, font=CN_BODY, after=2)
    b.cover(TEACHER, size=12, bold=False, font=CN_BODY, after=2)
    b.cover(DATE_CN, size=12, bold=False, font=CN_BODY, before=8)


def section_title(b, text, page_break=False):
    """前置部分的居中大标题（黑体三号），不进目录。"""
    par = b.cover(text, size=16, bold=True, font=CN_HEAD, before=0, after=16)
    if page_break:
        try:
            par.paragraph_format.page_break_before = True
        except Exception:
            pass
    return par


def body_start(b, first_h1_text):
    """正文分节：返回分节后的第一个 h1（不加段前分页，由分节符换页）。"""
    h = b.h1(first_h1_text, page_break=False)
    b.new_section(h)
    return h


def count_cjk(docx_path, exclude_before=None):
    """统计 docx 正文汉字数（不含空白）。"""
    from docx import Document as _D
    d = _D(docx_path)
    text = "".join(p.text for p in d.paragraphs)
    for t in d.tables:
        for row in t.rows:
            for c in row.cells:
                text += c.text
    return len(re.findall(r"[\u4e00-\u9fff]", text)), len(text)


def report(docx_path):
    cjk, total = count_cjk(docx_path)
    print(f"[{os.path.basename(docx_path)}] 汉字 {cjk}，总字符 {total}，大小 {os.path.getsize(docx_path) // 1024} KB")

# -*- coding: utf-8 -*-
"""课程设计交付文档通用构建器（基于 tencent-docx，直接调用本地 Word 引擎）。

格式遵循《软件工程课程设计任务书（2026-10-07）》第五部分：
  A4；上/下 2.5cm、左 3.0cm、右 2.5cm；正文 1.5 倍行距、首行缩进 2 字符；
  正文 宋体 小四(12pt) + 西文 Times New Roman；
  一级标题 黑体 三号(16pt) 加粗居中；二级 黑体 四号(14pt) 加粗居左；三级 黑体 小四(12pt) 加粗居左；
  图题/表题 宋体 五号(10.5pt) 居中（图题在图下、表题在表上）；
  页眉“软件工程课程设计”宋体小五(9pt) 居中；页脚页码居中（前置部分罗马数字，正文阿拉伯数字从 1 起）。
"""
import os
from tencent_docx import Document
from tencent_docx.shared import Pt, Cm
from tencent_docx.enum.text import WD_ALIGN_PARAGRAPH

CN_BODY, EN_BODY, CN_HEAD = "宋体", "Times New Roman", "黑体"
SZ_H1, SZ_H2, SZ_H3, SZ_BODY, SZ_CAP, SZ_SMALL = 16, 14, 12, 12, 10.5, 9


class DocBuilder:
    def __init__(self, header_text="软件工程课程设计"):
        self.doc = Document()
        self.header_text = header_text
        self._body = []      # Normal 正文段落（需首行缩进 2 字符、1.5 倍行距）
        self._h1, self._h2, self._h3 = [], [], []
        self._caps = []      # 图题/表题
        self._refs = []      # 参考文献（悬挂缩进）
        self._noindent = []  # 其他不缩进段落
        self._fig_index = 0
        self._setup_doc_defaults()
        self._setup_page()

    # ---------------- 基础设置 ----------------
    def _setup_doc_defaults(self):
        normal = self.doc.styles["Normal"]
        normal.font.name = EN_BODY
        normal.font.east_asia_name = CN_BODY
        normal.font.size = Pt(SZ_BODY)
        try:
            normal.paragraph_format.line_spacing = 1.5
        except Exception:
            pass

    def _setup_page(self):
        s = self.doc.sections[0]
        s.page_width = Cm(21.0)
        s.page_height = Cm(29.7)
        s.top_margin = Cm(2.5)
        s.bottom_margin = Cm(2.5)
        s.left_margin = Cm(3.0)
        s.right_margin = Cm(2.5)

    # ---------------- 段落 ----------------
    def p(self, text, indent=True):
        par = self.doc.add_paragraph(text)
        (self._body if indent else self._noindent).append(par)
        return par

    def h1(self, text, page_break=True):
        par = self.doc.add_paragraph(text, style="Heading 1")
        self._h1.append(par)
        if page_break:
            try:
                par.paragraph_format.page_break_before = True
            except Exception:
                pass
        return par

    def h2(self, text):
        par = self.doc.add_paragraph(text, style="Heading 2")
        self._h2.append(par)
        return par

    def h3(self, text):
        par = self.doc.add_paragraph(text, style="Heading 3")
        self._h3.append(par)
        return par

    def caption(self, text):
        par = self.doc.add_paragraph(text)
        self._caps.append(par)
        return par

    def cover(self, text, size=16, bold=True, font=CN_HEAD, align="center", before=0, after=0):
        """封面/扉页用行：直接设置字号、字体、加粗、对齐与段前段后（单位 pt）。"""
        par = self.doc.add_paragraph(text)
        self._noindent.append(par)
        al = {"center": WD_ALIGN_PARAGRAPH.CENTER, "left": WD_ALIGN_PARAGRAPH.LEFT,
              "right": WD_ALIGN_PARAGRAPH.RIGHT}[align]
        self.doc.format_paragraphs([par], first_line_indent=Pt(0), line_spacing=1.5,
                                   alignment=al, space_before=Pt(before), space_after=Pt(after))
        self.doc.call_tool("doc_update_text_property", paragraph_ids=[par._id],
                           font_size=size, bold=bold, font_family=font)
        return par

    def blank(self, count=1, size=12):
        for _ in range(count):
            par = self.doc.add_paragraph("")
            self._noindent.append(par)
            self.doc.format_paragraphs([par], first_line_indent=Pt(0), line_spacing=1.0,
                                       space_before=Pt(0), space_after=Pt(0))
            self.doc.call_tool("doc_update_text_property", paragraph_ids=[par._id], font_size=size)

    def ref(self, text):
        par = self.doc.add_paragraph(text)
        self._refs.append(par)
        return par

    # ---------------- 图 ----------------
    def fig(self, path, caption, width_cm=14.0):
        par = self.doc.add_paragraph()
        par.alignment = WD_ALIGN_PARAGRAPH.CENTER
        run = par.add_run()
        run.add_picture(path, width=Cm(width_cm))
        try:
            par.paragraph_format.keep_with_next = True
        except Exception:
            pass
        self._noindent.append(par)
        self.caption(caption)
        return par

    # ---------------- 表 ----------------
    def table(self, headers, rows, caption=None, col_widths=None, font_size=10.5):
        if caption:
            self.caption(caption)
        t = self.doc.add_table(rows=len(rows) + 1, cols=len(headers))
        for j, h in enumerate(headers):
            t.cell(0, j).text = str(h)
        for i, r in enumerate(rows):
            for j, v in enumerate(r):
                t.cell(i + 1, j).text = "" if v is None else str(v)
        self._style_table(t, col_widths, font_size)
        return t

    def _style_table(self, t, col_widths=None, font_size=10.5):
        doc = self.doc
        nrows, ncols = len(t.rows), len(t.columns)
        # 三线表边框：顶/底粗，表头下细，其余无
        def line(sz):
            return {"val": "single", "sz": sz, "color": "000000"}
        none = {"val": "none"}
        doc.call_tool("doc_set_table_properties", table_id=t.table_id,
                      borders={"top": line(12), "bottom": line(12), "left": none, "right": none,
                               "inside_h": none, "inside_v": none},
                      mode="manual" if col_widths else "auto",
                      **({"col_widths_dxa": [round(w * 567) for w in col_widths]} if col_widths else {}))
        # 表头下细线 + 表头底纹
        cells = []
        for c in range(ncols):
            cells.append({"row": 1, "col": c + 1,
                          "property": {"borders": {"bottom": {"style": "single", "size": 6}},
                                       "background_color": "F2F2F2"}})
        doc.call_tool("doc_set_table_cells", table_id=t.table_id, cells=cells,
                      common_cell_properties={"vertical_align": "center"})
        # 表格文字：宋体五号，去掉首行缩进，单元格垂直居中
        paras = [p for r in t.rows for c in r.cells for p in c.paragraphs]
        doc.format_paragraphs(paras, first_line_indent=Pt(0), line_spacing=1.0, space_before=Pt(1), space_after=Pt(1))
        # 表头加粗
        head_paras = [p for c in t.rows[0].cells for p in c.paragraphs]
        doc.call_tool("doc_update_text_property", paragraph_ids=[p._id for p in head_paras],
                      font_size=font_size, bold=True, font_family=CN_BODY)
        # 表身字号统一
        body_paras = [p for r in t.rows[1:] for c in r.cells for p in c.paragraphs] if nrows > 1 else []
        if body_paras:
            doc.call_tool("doc_update_text_property", paragraph_ids=[p._id for p in body_paras],
                          font_size=font_size, font_family=CN_BODY)

    # ---------------- 分节、页码、页眉、目录 ----------------
    def new_section(self, before_par, start_type="new_page"):
        self.doc.insert_section_break(before_par)
        # insert_section_break 返回 Section，起始方式默认下一页

    def finish(self, out_path, front_matter_end=None, toc_after=None, header_sections=(1, 2),
               to_header_text=None, page_numbers=True, body_section_index=2):
        """front_matter_end：正文分节后的第一个正文块（章标题）——它之前为一节（前置部分）。
        调用前需已插入分节符。header_sections：需要页眉的节索引。"""
        doc = self.doc
        hdr = to_header_text or self.header_text
        # 1) 段落格式（正文、题注、参考文献、标题）
        if self._body:
            doc.format_paragraphs(self._body, first_line_indent_chars=2, line_spacing=1.5,
                                  alignment=WD_ALIGN_PARAGRAPH.JUSTIFY, space_before=Pt(0), space_after=Pt(0))
        if self._noindent:
            doc.format_paragraphs(self._noindent, first_line_indent=Pt(0), line_spacing=1.5,
                                  alignment=WD_ALIGN_PARAGRAPH.JUSTIFY, space_before=Pt(0), space_after=Pt(0))
        if self._caps:
            doc.format_paragraphs(self._caps, first_line_indent=Pt(0), line_spacing=1.15,
                                  alignment=WD_ALIGN_PARAGRAPH.CENTER, space_before=Pt(3), space_after=Pt(3))
            doc.call_tool("doc_update_text_property", paragraph_ids=[p._id for p in self._caps],
                          font_size=SZ_CAP, font_family=CN_BODY)
        if self._refs:
            doc.format_paragraphs(self._refs, first_line_indent=Pt(-21), left_indent=Pt(21),
                                  line_spacing=1.25, space_before=Pt(0), space_after=Pt(0))
            doc.call_tool("doc_update_text_property", paragraph_ids=[p._id for p in self._refs],
                          font_size=SZ_CAP, font_family=CN_BODY)
        # 2) 标题格式
        if self._h1:
            doc.format_paragraphs(self._h1, alignment=WD_ALIGN_PARAGRAPH.CENTER, line_spacing=1.5,
                                  space_before=Pt(16), space_after=Pt(16), keep_with_next=True)
            doc.call_tool("doc_update_text_property", paragraph_ids=[p._id for p in self._h1],
                          font_size=SZ_H1, bold=True, font_family=CN_HEAD)
        if self._h2:
            doc.format_paragraphs(self._h2, alignment=WD_ALIGN_PARAGRAPH.LEFT, line_spacing=1.5,
                                  space_before=Pt(12), space_after=Pt(6), keep_with_next=True)
            doc.call_tool("doc_update_text_property", paragraph_ids=[p._id for p in self._h2],
                          font_size=SZ_H2, bold=True, font_family=CN_HEAD)
        if self._h3:
            doc.format_paragraphs(self._h3, alignment=WD_ALIGN_PARAGRAPH.LEFT, line_spacing=1.5,
                                  space_before=Pt(6), space_after=Pt(3), keep_with_next=True)
            doc.call_tool("doc_update_text_property", paragraph_ids=[p._id for p in self._h3],
                          font_size=SZ_H3, bold=True, font_family=CN_HEAD)
        # 3) 目录
        if toc_after is not None:
            doc.insert_toc(after=toc_after, levels=(1, 3))
        # 4) 页眉（居中 宋体小五）；页脚页码
        nsec = len(doc.sections)
        for idx in header_sections:
            if idx < nsec:
                try:
                    doc.call_tool("doc_insert_header", section_index=idx, text=hdr,
                                  horizontal_align="center",
                                  text_format={"font_east_asia": CN_BODY, "font_ascii": EN_BODY,
                                               "font_size": SZ_SMALL})
                except Exception as e:
                    print("header warn", idx, e)
        # 5) 页脚页码：封面节（0）不设；前置部分（1）罗马数字；正文（2）阿拉伯数字从 1 起
        if page_numbers and nsec >= 2:
            fmt_txt = {"font_size": SZ_SMALL, "font_family": CN_BODY}
            try:
                doc.call_tool("doc_set_page_number", scope="current_section", section_index=1,
                              format="romanUpper", start=1, continue_from_prev=False,
                              position="center", text_format=fmt_txt)
            except Exception as e:
                print("page-number warn (roman)", e)
            if nsec >= 3:
                try:
                    doc.call_tool("doc_set_page_number", scope="current_section",
                                  section_index=body_section_index,
                                  format="decimal", start=1, continue_from_prev=False,
                                  position="center", text_format=fmt_txt)
                except Exception as e:
                    print("page-number warn (decimal)", e)
        doc.mark_aigc()
        doc.save(out_path)
        return out_path

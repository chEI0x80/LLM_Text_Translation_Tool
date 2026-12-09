"""三份文件（SRS、SDD、STD）共用的排版工具，沿用課程 SRS 範例的格式：
標楷體＋Times New Roman、頁首系統名稱、頁尾頁碼、灰底表頭的格線表格。

用法：
    import doclib as D
    D.new_document("系統設計說明文件", "(Software Design Description)")
    D.h(1, "Chapter 1 簡介")
    ...
    D.save(path)

目錄欄位由 build.ps1 呼叫 Word 更新。
"""
import os
from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, Cm, RGBColor

HERE = os.path.dirname(os.path.abspath(__file__))
FIG_DIR = os.path.join(HERE, "figures")
EA = "標楷體"
LA = "Times New Roman"
CENTER = WD_ALIGN_PARAGRAPH.CENTER

doc = None  # new_document() 建立


def set_font(style_or_run, size=None, bold=None, color=True):
    f = style_or_run.font
    f.name = LA
    rpr = style_or_run.element.get_or_add_rPr()
    rf = rpr.find(qn("w:rFonts"))
    if rf is None:
        rf = OxmlElement("w:rFonts")
        rpr.append(rf)
    for k in ("w:ascii", "w:hAnsi", "w:cs"):
        rf.set(qn(k), LA)
    rf.set(qn("w:eastAsia"), EA)
    for k in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"):
        if rf.get(qn(k)) is not None:
            del rf.attrib[qn(k)]
    if size:
        f.size = Pt(size)
    if bold is not None:
        f.bold = bold
    if color:
        f.color.rgb = RGBColor(0, 0, 0)


def add_field(par, code):
    r = par.add_run()
    for t, extra in (("begin", None), (None, code), ("separate", None), ("end", None)):
        if t:
            e = OxmlElement("w:fldChar")
            e.set(qn("w:fldCharType"), t)
        else:
            e = OxmlElement("w:instrText")
            e.set(qn("xml:space"), "preserve")
            e.text = extra
        r._r.append(e)
    return r


def new_document(doc_title_zh, doc_title_en, version="1.0", toc_levels="1-3"):
    """建立文件：設定樣式、頁首頁尾、封面與目錄頁"""
    global doc
    doc = Document()
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21), Cm(29.7)
    sec.left_margin = sec.right_margin = Cm(2.5)
    sec.top_margin = sec.bottom_margin = Cm(2.5)

    st = doc.styles
    set_font(st["Normal"], 12)
    st["Normal"].paragraph_format.line_spacing = 1.5
    st["Normal"].paragraph_format.space_after = Pt(0)
    for name, size, align in (("Heading 1", 18, CENTER), ("Heading 2", 15, None), ("Heading 3", 13, None)):
        s = st[name]
        set_font(s, size, True)
        s.font.italic = False
        pf = s.paragraph_format
        pf.space_before, pf.space_after, pf.keep_with_next = Pt(12), Pt(6), True
        if align is not None:
            pf.alignment = align
        if name == "Heading 3":
            pf.left_indent = Cm(0.6)
    set_font(st["Title"], 22, True)
    set_font(st["List Bullet"], 12)

    r = sec.header.paragraphs[0].add_run("LLM 網頁翻譯工具  LLM Text Translation Tool")
    set_font(r, 9)
    r.font.color.rgb = RGBColor(0x59, 0x59, 0x59)
    fp = sec.footer.paragraphs[0]
    fp.alignment = CENTER
    set_font(add_field(fp, "PAGE"), 10)

    # 封面
    for _ in range(5):
        para(indent=False)
    para("LLM 網頁翻譯工具", False, CENTER, 24, True)
    para("LLM Text Translation Tool", False, CENTER, 22)
    para(indent=False)
    para(doc_title_zh, False, CENTER, 18)
    para(doc_title_en, False, CENTER, 16)
    para(f"Version: {version}", False, CENTER, 16, True)
    for _ in range(8):
        para(indent=False)
    para("課程：軟體工程", False, CENTER, 14)
    para("組員：（請填寫）", False, CENTER, 14)
    para("日期：2026 年 12 月", False, CENTER, 14)
    page_break()

    # 目錄
    para("目錄 (Contents)", False, CENTER, 16, True, after=6)
    add_field(doc.add_paragraph(), f'TOC \\o "{toc_levels}" \\h \\z \\u')
    page_break()
    return doc


def para(text="", indent=True, align=None, size=None, bold=False, after=0):
    p = doc.add_paragraph()
    if indent:
        p.paragraph_format.first_line_indent = Pt(24)
    if align is not None:
        p.alignment = align
    p.paragraph_format.space_after = Pt(after)
    if text:
        set_font(p.add_run(text), size, bold)
    return p


def bullets(items):
    for t in items:
        p = doc.add_paragraph(style="List Bullet")
        set_font(p.add_run(t), 12)


def steps(items, indent_cm=0.8):
    """(一)(二)… 形式的步驟段落"""
    for t in items:
        p = para(t, indent=False)
        p.paragraph_format.left_indent = Cm(indent_cm)


def code(text):
    """等寬字型的程式碼／資料範例區塊"""
    for line in text.strip("\n").split("\n"):
        p = doc.add_paragraph()
        p.paragraph_format.left_indent = Cm(0.8)
        p.paragraph_format.line_spacing = 1.0
        r = p.add_run(line or " ")
        r.font.name = "Consolas"
        r.font.size = Pt(9.5)
        r.element.get_or_add_rPr().get_or_add_rFonts().set(qn("w:eastAsia"), "Microsoft JhengHei")
    doc.add_paragraph()


def h(level, text):
    doc.add_heading(text, level)


def page_break():
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)


def shade(cell, hexcolor):
    tcPr = cell._tc.get_or_add_tcPr()
    sh = OxmlElement("w:shd")
    sh.set(qn("w:val"), "clear")
    sh.set(qn("w:color"), "auto")
    sh.set(qn("w:fill"), hexcolor)
    tcPr.append(sh)


STATUS_COLORS = {"通過": "E2F0D9", "未達標": "FBE4E4", "未通過": "FBE4E4", "待執行": "FFF2CC",
                 "部分執行": "FFF2CC", "未實作": "EDEDED", "部分實作": "FFF2CC"}


def table(rows, widths, header=None, bold_first=True, size=11, status_col=None, keep=False):
    """格線表格。status_col：依狀態文字為該欄上色的欄位索引；keep：整個表格不跨頁"""
    t = doc.add_table(rows=0, cols=len(widths))
    t.style = "Table Grid"
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    data = ([header] if header else []) + list(rows)
    for i, row in enumerate(data):
        row_obj = t.add_row()
        trPr = row_obj._tr.get_or_add_trPr()
        trPr.append(OxmlElement("w:cantSplit"))
        is_head = bool(header) and i == 0
        if is_head:
            trPr.append(OxmlElement("w:tblHeader"))
        cells = row_obj.cells
        for j, val in enumerate(row):
            c = cells[j]
            c.width = Cm(widths[j])
            lines = str(val).split("\n")
            for k, line in enumerate(lines):
                p = c.paragraphs[0] if k == 0 else c.add_paragraph()
                p.paragraph_format.line_spacing = 1.15
                if j == 1 and len(widths) >= 3 and not is_head and len(str(val)) <= 2:
                    p.alignment = CENTER
                if is_head:
                    p.alignment = CENTER
                set_font(p.add_run(line), size, bold=(is_head or (bold_first and j == 0)))
                # 表頭不單獨留在頁尾；keep 時除最後一列外都與下一列同頁
                if is_head or (keep and i < len(data) - 1):
                    p.paragraph_format.keep_with_next = True
            if is_head:
                shade(c, "D9E2F3")
            elif status_col is not None and j == status_col:
                for key, color in STATUS_COLORS.items():
                    if str(val).startswith(key):
                        shade(c, color)
                        break
    doc.add_paragraph()
    return t


def figure(png, caption, width=16):
    p = doc.add_paragraph()
    p.alignment = CENTER
    p.paragraph_format.keep_with_next = True  # 圖與圖說同頁
    p.add_run().add_picture(os.path.join(FIG_DIR, png), width=Cm(width))
    para(caption, indent=False, align=CENTER, size=11, after=6)


def save(path):
    doc.save(path)
    print("saved", path)

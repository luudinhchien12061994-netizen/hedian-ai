# -*- coding: utf-8 -*-
"""Export docs/HeDian-AI-V9.2-Proposal.md + 8 V9.2 screenshots into an executive-styled
Word (.docx) proposal with cover banner, verified KPI ribbon, zebra tables, and page numbers."""
from pathlib import Path
import re
from docx import Document
from docx.shared import Inches, Pt, RGBColor, Mm
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

REPO = Path(__file__).resolve().parents[1]
MD = REPO / "docs" / "HeDian-AI-V9.2-Proposal.md"
OUT = REPO / "docs" / "合点AI-V9.2作品方案文档.docx"
SHOTS = REPO / "docs" / "screenshots"

IMAGES = [
    ("01-v92-hero-3d", "叙事首页与 3D 城市场景：北京北城四档个人绕行上限实时试算"),
    ("02-v92-chengdu-consent", "成都原店换店冲突演练：13 分钟上限与独立成员拒绝阻断房主定案"),
    ("03-v92-beijing-3d-sandbox", "北京 4 人混合交通浅色 3D 沙盘、成员全览、千舆真等时圈交集与三种选法对比"),
    ("04-v92-evidence-ledger", "可复算数值账单与权重拆解（天气 8.0% 与千舆 7.0% 权重激活及前端对账）"),
    ("05-v92-family-care", "北京周末家宴：高德同批多套公交方案关怀择优与零额外请求对照卡"),
    ("06-v92-team-report", "北京 8 人跨区团建：企业级《团队出行公平报告》（默认脱敏，一键打印存 PDF）"),
    ("07-v92-shenzhen-hexie", "深圳双人合栖：早高峰反向通勤与 15 分钟步行生活圈逐项实测"),
    ("08-v92-mcp-quota", "支持工具自发现的标准 JSON-RPC 2.0 MCP 试跑台（绕行排除 + 帕累托前沿 + 公平排序）"),
]

DARK_TEAL = RGBColor(0x0F, 0x29, 0x33)
ACCENT_TEAL = RGBColor(0x0F, 0x76, 0x6E)
SLATE_TEXT = RGBColor(0x1E, 0x29, 0x3B)
MUTED_TEXT = RGBColor(0x47, 0x55, 0x69)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
MINT = RGBColor(0x99, 0xF6, 0xE4)


def set_run_font(run, name="Microsoft YaHei", size=10, bold=False, color=SLATE_TEXT, italic=False):
    run.font.name = name
    run.font.size = Pt(size)
    run.bold = bold
    run.italic = italic
    if color:
        run.font.color.rgb = color
    rPr = run._r.get_or_add_rPr()
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        rFonts = OxmlElement("w:rFonts")
        rPr.insert(0, rFonts)
    rFonts.set(qn("w:eastAsia"), name)
    rFonts.set(qn("w:ascii"), name)
    rFonts.set(qn("w:hAnsi"), name)


def set_cell_shading(cell, fill_hex: str):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), fill_hex)
    tcPr.append(shd)


def set_cell_margins(cell, top=80, bottom=80, left=110, right=110):
    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = OxmlElement("w:tcMar")
    for side, val in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        node = OxmlElement(f"w:{side}")
        node.set(qn("w:w"), str(val))
        node.set(qn("w:type"), "dxa")
        tcMar.append(node)
    tcPr.append(tcMar)


def set_table_borders(table, color="CBD5E1", sz="4", inside="E2E8F0"):
    tblPr = table._tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for name, c in (
        ("top", color), ("bottom", color), ("left", color), ("right", color),
        ("insideH", inside), ("insideV", inside),
    ):
        el = OxmlElement(f"w:{name}")
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), sz)
        el.set(qn("w:space"), "0")
        el.set(qn("w:color"), c)
        borders.append(el)
    tblPr.append(borders)


def add_field(p, field_name: str):
    run = p.add_run()
    set_run_font(run, size=8.5, color=MUTED_TEXT)
    fld_begin = OxmlElement("w:fldChar")
    fld_begin.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = f" {field_name} "
    fld_sep = OxmlElement("w:fldChar")
    fld_sep.set(qn("w:fldCharType"), "separate")
    fld_end = OxmlElement("w:fldChar")
    fld_end.set(qn("w:fldCharType"), "end")
    run._r.append(fld_begin)
    run._r.append(instr)
    run._r.append(fld_sep)
    run._r.append(fld_end)


def add_inline(p, text: str, size=10, color=SLATE_TEXT, base_bold=False):
    parts = re.split(r"(\*\*.*?\*\*|`[^`]+`)", text)
    for part in parts:
        if not part:
            continue
        if part.startswith("**") and part.endswith("**"):
            r = p.add_run(part[2:-2])
            set_run_font(r, size=size, bold=True, color=color)
        elif part.startswith("`") and part.endswith("`"):
            r = p.add_run(part[1:-1])
            set_run_font(r, name="Consolas", size=max(8.5, size - 0.8), bold=base_bold, color=ACCENT_TEAL)
        else:
            r = p.add_run(part)
            set_run_font(r, size=size, bold=base_bold, color=color)


def add_executive_masthead(doc: Document, title: str, subtitle: str, abstract: str):
    banner = doc.add_table(rows=1, cols=1)
    banner.alignment = WD_TABLE_ALIGNMENT.CENTER
    cell = banner.cell(0, 0)
    set_cell_shading(cell, "0B2630")
    set_cell_margins(cell, top=180, bottom=180, left=220, right=220)
    set_table_borders(banner, color="0D9488", sz="6", inside="0B2630")

    p_kicker = cell.paragraphs[0]
    p_kicker.paragraph_format.space_after = Pt(4)
    r_k = p_kicker.add_run("2026 高德空间智能开发者大赛 · 探图者计划（形式 B）   |   公网体验：https://47.110.60.37")
    set_run_font(r_k, size=8.5, bold=True, color=MINT)

    p_title = cell.add_paragraph()
    p_title.paragraph_format.space_before = Pt(2)
    p_title.paragraph_format.space_after = Pt(4)
    r_t = p_title.add_run(title)
    set_run_font(r_t, size=17, bold=True, color=WHITE)

    p_sub = cell.add_paragraph()
    p_sub.paragraph_format.space_after = Pt(0)
    r_s = p_sub.add_run(subtitle)
    set_run_font(r_s, size=9, color=RGBColor(0xCB, 0xD5, 0xE1))

    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_before = Pt(2)
    spacer.paragraph_format.space_after = Pt(2)

    kpis = [
        ("10.92 分钟", "五城 15 组均省（14/15 优于中点）"),
        ("10 / 11 人", "武汉两场线下自报到店 · 2 人接受换店"),
        ("4.86 分钟", "关怀评测长辈出站步行组均缩短"),
        ("100% 可复算", "确定性公式对账 · 大模型不打分"),
    ]
    kpi_tbl = doc.add_table(rows=1, cols=4)
    kpi_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    set_table_borders(kpi_tbl, color="99F6E4", sz="4", inside="CCFBF1")
    for idx, (val, lbl) in enumerate(kpis):
        c = kpi_tbl.cell(0, idx)
        set_cell_shading(c, "F0FDFA")
        set_cell_margins(c, top=85, bottom=85, left=95, right=95)
        pv = c.paragraphs[0]
        pv.alignment = WD_ALIGN_PARAGRAPH.CENTER
        pv.paragraph_format.space_after = Pt(2)
        rv = pv.add_run(val)
        set_run_font(rv, size=12, bold=True, color=ACCENT_TEAL)
        pl = c.add_paragraph()
        pl.alignment = WD_ALIGN_PARAGRAPH.CENTER
        pl.paragraph_format.space_after = Pt(0)
        rl = pl.add_run(lbl)
        set_run_font(rl, size=7.8, color=MUTED_TEXT)

    if abstract:
        sp2 = doc.add_paragraph()
        sp2.paragraph_format.space_before = Pt(2)
        sp2.paragraph_format.space_after = Pt(2)
        box = doc.add_table(rows=1, cols=1)
        box.alignment = WD_TABLE_ALIGNMENT.CENTER
        bc = box.cell(0, 0)
        set_cell_shading(bc, "F8FAFC")
        set_cell_margins(bc, top=100, bottom=100, left=160, right=140)
        set_table_borders(box, color="0D9488", sz="8", inside="E2E8F0")
        p_abs = bc.paragraphs[0]
        p_abs.paragraph_format.line_spacing = 1.4
        p_abs.paragraph_format.space_after = Pt(0)
        r_tag = p_abs.add_run("执行摘要　")
        set_run_font(r_tag, size=9.5, bold=True, color=ACCENT_TEAL)
        add_inline(p_abs, abstract, size=9.5, color=SLATE_TEXT)


def add_section_h1(doc: Document, text: str):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(14)
    p.paragraph_format.space_after = Pt(5)
    p.paragraph_format.keep_with_next = True
    pPr = p._p.get_or_add_pPr()
    pBdr = OxmlElement("w:pBdr")
    bottom = OxmlElement("w:bottom")
    bottom.set(qn("w:val"), "single")
    bottom.set(qn("w:sz"), "8")
    bottom.set(qn("w:space"), "3")
    bottom.set(qn("w:color"), "0D9488")
    pBdr.append(bottom)
    pPr.append(pBdr)
    r = p.add_run(text)
    set_run_font(r, size=13, bold=True, color=DARK_TEAL)


def add_section_h2(doc: Document, text: str):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(10)
    p.paragraph_format.space_after = Pt(3)
    p.paragraph_format.keep_with_next = True
    r = p.add_run(text)
    set_run_font(r, size=11, bold=True, color=ACCENT_TEAL)


def add_table(doc: Document, rows: list[list[str]]):
    if not rows:
        return
    cols = max(len(r) for r in rows)
    table = doc.add_table(rows=len(rows), cols=cols)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    set_table_borders(table)
    for r_idx, row in enumerate(rows):
        trPr = table.rows[r_idx]._tr.get_or_add_trPr()
        trPr.append(OxmlElement("w:cantSplit"))
        if r_idx == 0:
            trPr.append(OxmlElement("w:tblHeader"))
        for c_idx in range(cols):
            val = row[c_idx] if c_idx < len(row) else ""
            cell = table.cell(r_idx, c_idx)
            set_cell_margins(cell, top=65, bottom=65, left=85, right=85)
            p = cell.paragraphs[0]
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.28
            p.text = ""
            if r_idx == 0:
                set_cell_shading(cell, "0F2933")
                add_inline(p, val, size=8.8, color=WHITE, base_bold=True)
            else:
                if r_idx % 2 == 0:
                    set_cell_shading(cell, "F8FAFC")
                add_inline(p, val, size=8.8, color=SLATE_TEXT)
    sp = doc.add_paragraph()
    sp.paragraph_format.space_before = Pt(0)
    sp.paragraph_format.space_after = Pt(4)


def main():
    if not MD.exists():
        raise FileNotFoundError(f"Proposal markdown not found: {MD}")

    doc = Document()
    for section in doc.sections:
        section.page_width = Mm(210)
        section.page_height = Mm(297)
        section.top_margin = Mm(18)
        section.bottom_margin = Mm(18)
        section.left_margin = Mm(16)
        section.right_margin = Mm(16)
        section.different_first_page_header_footer = False

        hdr = section.header.paragraphs[0]
        hdr.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        r_hdr = hdr.add_run("合点 AI V9.2 · 2026 高德空间智能开发者大赛（形式 B）作品方案")
        set_run_font(r_hdr, size=8, color=MUTED_TEXT)

        ftr = section.footer.paragraphs[0]
        ftr.alignment = WD_ALIGN_PARAGRAPH.CENTER
        r_f1 = ftr.add_run("公网体验：https://47.110.60.37　｜　GitHub：https://github.com/luudinhchien12061994-netizen/hedian-ai　｜　第 ")
        set_run_font(r_f1, size=7.5, color=MUTED_TEXT)
        add_field(ftr, "PAGE")
        r_f2 = ftr.add_run(" 页 / 共 ")
        set_run_font(r_f2, size=7.5, color=MUTED_TEXT)
        add_field(ftr, "NUMPAGES")
        r_f3 = ftr.add_run(" 页")
        set_run_font(r_f3, size=7.5, color=MUTED_TEXT)

    raw = MD.read_text(encoding="utf-8")
    body_md = raw.split("## 实机界面与核心能力展示")[0]
    lines = body_md.splitlines()

    title_text = "合点 AI V9.2｜不替最远的人沉默，也不替绕路的人慷慨"
    subtitle_text = "2026 高德空间智能开发者大赛 · 探图者计划（形式 B）作品方案文档"
    abstract_text = ""
    body_lines = []
    seen_title = False
    seen_sub = False
    for raw_line in lines:
        s = raw_line.strip()
        if not seen_title and s.startswith("# "):
            title_text = s[2:].strip()
            seen_title = True
            continue
        if seen_title and not seen_sub and s and not s.startswith("## ") and not s.startswith("**摘要**"):
            subtitle_text = s
            seen_sub = True
            continue
        if not abstract_text and s.startswith("**摘要**"):
            abstract_text = re.sub(r"^\*\*摘要\*\*\s*", "", s)
            continue
        body_lines.append(raw_line)

    add_executive_masthead(doc, title_text, subtitle_text, abstract_text)

    table_buf: list[str] = []
    inline_chart_count = 0

    def flush_table():
        nonlocal table_buf
        if not table_buf:
            return
        parsed = []
        for row_line in table_buf:
            s = row_line.strip()
            if re.match(r"^\|\s*:?-{2,}", s):
                continue
            cells = [c.strip() for c in s.strip("|").split("|")]
            parsed.append(cells)
        if parsed:
            add_table(doc, parsed)
        table_buf = []

    for raw_line in body_lines:
        line = raw_line.strip()
        if line.startswith("|"):
            table_buf.append(line)
            continue
        flush_table()
        if not line or line == "---":
            continue
        if line.startswith("## "):
            add_section_h1(doc, line[3:].strip())
        elif line.startswith("### "):
            add_section_h2(doc, line[4:].strip())
        elif re.match(r"^!\[([^\]]*)\]\(([^)]+)\)$", line):
            m_img = re.match(r"^!\[([^\]]*)\]\(([^)]+)\)$", line)
            cap_text, rel_path = m_img.group(1), m_img.group(2)
            chart_path = (REPO / "docs" / rel_path).resolve()
            if chart_path.exists():
                inline_chart_count += 1
                p_img = doc.add_paragraph()
                p_img.alignment = WD_ALIGN_PARAGRAPH.CENTER
                p_img.paragraph_format.space_before = Pt(6)
                p_img.paragraph_format.space_after = Pt(2.5)
                p_img.paragraph_format.keep_with_next = True
                p_img.add_run().add_picture(str(chart_path), width=Inches(6.35))
                p_cap = doc.add_paragraph()
                p_cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
                p_cap.paragraph_format.space_after = Pt(8)
                r_b = p_cap.add_run(f"图表 {inline_chart_count}　")
                set_run_font(r_b, size=9, bold=True, color=ACCENT_TEAL)
                r_c = p_cap.add_run(cap_text)
                set_run_font(r_c, size=9, color=MUTED_TEXT)
        elif line.startswith("- "):
            p = doc.add_paragraph()
            p.paragraph_format.left_indent = Inches(0.2)
            p.paragraph_format.first_line_indent = Inches(-0.12)
            p.paragraph_format.space_before = Pt(2)
            p.paragraph_format.space_after = Pt(2.5)
            p.paragraph_format.line_spacing = 1.45
            rdot = p.add_run("•  ")
            set_run_font(rdot, size=10, bold=True, color=ACCENT_TEAL)
            add_inline(p, line[2:].strip(), size=9.8)
        else:
            p = doc.add_paragraph()
            p.paragraph_format.space_before = Pt(2)
            p.paragraph_format.space_after = Pt(4)
            p.paragraph_format.line_spacing = 1.5
            add_inline(p, line, size=9.8)
    flush_table()

    # Append 8 high-res V9.2 screenshots
    doc.add_page_break()
    add_section_h1(doc, "附：实机界面与核心能力展示（V9.2 全流程实拍）")
    img_count = 0
    for idx, (stem, caption) in enumerate(IMAGES, 1):
        img_path = SHOTS / f"{stem}.png"
        if not img_path.exists():
            continue
        p_img = doc.add_paragraph()
        p_img.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p_img.paragraph_format.space_before = Pt(6)
        p_img.paragraph_format.space_after = Pt(3)
        p_img.paragraph_format.keep_with_next = True
        p_img.add_run().add_picture(str(img_path), width=Inches(6.35))
        p_cap = doc.add_paragraph()
        p_cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p_cap.paragraph_format.space_after = Pt(10)
        r_badge = p_cap.add_run(f"图 {idx}　")
        set_run_font(r_badge, size=9, bold=True, color=ACCENT_TEAL)
        r_cap = p_cap.add_run(caption)
        set_run_font(r_cap, size=9, color=MUTED_TEXT)
        img_count += 1

    doc.save(str(OUT))
    print(f"rebuilt executive docx: {len(doc.paragraphs)} paragraphs, {len(doc.tables)} tables, {inline_chart_count} charts + {img_count} screenshots -> {OUT}")


if __name__ == "__main__":
    main()

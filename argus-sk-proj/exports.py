"""In-memory exports of the event rows selected by the operator."""

import csv
import io
import json
import os
import re
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from xml.sax.saxutils import escape


def json_bytes(rows):
    return json.dumps(
        [dict(row) for row in rows], ensure_ascii=False, indent=2, allow_nan=False
    ).encode("utf-8")


def _csv_cell(value):
    if isinstance(value, (list, dict, tuple)):
        value = json.dumps(value, ensure_ascii=False)
    if isinstance(value, str) and (
        value.startswith(("\t", "\r", "\n"))
        or value.lstrip().startswith(("=", "+", "-", "@", "＝", "＋", "－", "＠"))
    ):
        return "'" + value
    return value


def csv_bytes(rows):
    records = [dict(row) for row in rows]
    fields = list(dict.fromkeys(key for row in records for key in row))
    output = io.StringIO(newline="")
    if fields:
        writer = csv.DictWriter(output, fields)
        writer.writeheader()
        writer.writerows(
            {key: _csv_cell(value) for key, value in row.items()} for row in records
        )
    return output.getvalue().encode("utf-8-sig")


def _pdf_font():
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.cidfonts import UnicodeCIDFont
    from reportlab.pdfbase.ttfonts import TTFont

    font = "ArgusKorean"
    if font in pdfmetrics.getRegisteredFontNames():
        return font
    paths = (
        os.environ.get("ARGUS_PDF_FONT"),
        str(Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts" / "malgun.ttf"),
        "/usr/share/fonts/truetype/nanum/NanumGothic.ttf",
    )
    for path in paths:
        if path and Path(path).is_file():
            pdfmetrics.registerFont(TTFont(font, path))
            return font
    font = "HYSMyeongJo-Medium"
    pdfmetrics.registerFont(UnicodeCIDFont(font))
    return font


def _pdf_text(value):
    if value is None or value == "":
        return "—"
    if isinstance(value, (list, tuple)):
        value = " / ".join(str(item) for item in value)
    if isinstance(value, dict):
        value = json.dumps(value, ensure_ascii=False)
    return escape(re.sub(r"[\x00-\x1f\x7f]", " ", str(value)))


def pdf_bytes(rows, *, mode):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer

    records = [dict(row) for row in rows]
    font = _pdf_font()
    ink = colors.HexColor("#182c3f")
    muted = colors.HexColor("#426176")
    accent = colors.HexColor("#007979")
    title = ParagraphStyle("title", fontName=font, fontSize=23, leading=31, textColor=ink)
    body = ParagraphStyle(
        "body", fontName=font, fontSize=9, leading=14, textColor=muted, wordWrap="CJK"
    )
    label = ParagraphStyle(
        "label", parent=body, fontSize=11, leading=17, textColor=accent
    )
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    levels = Counter(row.get("level") or "—" for row in records)
    distribution = "  ·  ".join(f"{level} {count}" for level, count in levels.most_common())
    story = [
        Paragraph("ARGUS v2.0", label),
        Paragraph("보안 이벤트 보고서", title),
        Paragraph(f"{_pdf_text(mode)}  ·  {len(records)}건  ·  {now}", body),
        Spacer(1, 13),
        Paragraph(_pdf_text(distribution or "선택한 이벤트가 없습니다."), body),
        Spacer(1, 17),
    ]
    for row in records:
        severity = row.get("level")
        score = row.get("score")
        fields = (
            row.get("timestamp"),
            row.get("host"),
            row.get("source"),
            row.get("src_ip"),
            row.get("user"),
            row.get("rule_id"),
        )
        # Keep the event header and metadata together. Long descriptions can span pages.
        story.append(KeepTogether([
            Paragraph(f"{_pdf_text(severity)}  ·  위험 점수 {_pdf_text(score)}", label),
            Paragraph("  ·  ".join(_pdf_text(field) for field in fields), body),
        ]))
        story.extend([
            Paragraph(_pdf_text(row.get("message")), body),
            Paragraph("판단 근거 " + _pdf_text(row.get("reasons")), body),
            Spacer(1, 13),
        ])

    def footer(canvas, document):
        canvas.saveState()
        canvas.setFillColor(muted)
        canvas.setFont("Helvetica", 8)
        canvas.drawString(document.leftMargin, 26, "ARGUS v2.0")
        canvas.drawRightString(A4[0] - document.rightMargin, 26, str(document.page))
        canvas.restoreState()

    output = io.BytesIO()
    document = SimpleDocTemplate(
        output, pagesize=A4, title="ARGUS v2.0 Security Events",
        leftMargin=42, rightMargin=42, topMargin=40, bottomMargin=45,
    )
    document.build(story, onFirstPage=footer, onLaterPages=footer)
    return output.getvalue()

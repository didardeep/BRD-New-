"""Turn an uploaded BRD (.docx / .md / .txt) into plain text the agents can read."""
from __future__ import annotations

import io

from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph

TEXT_EXT = (".md", ".markdown", ".txt")
DOCX_EXT = (".docx",)
ALLOWED_EXT = TEXT_EXT + DOCX_EXT
# Source documents (RFPs, notes) the BRD writer also reads; BMad projects stay on ALLOWED_EXT.
PDF_EXT = (".pdf",)
XLSX_EXT = (".xlsx", ".xlsm")
SOURCE_EXT = ALLOWED_EXT + PDF_EXT + XLSX_EXT


class IngestError(ValueError):
    pass


def extract_text(filename: str, raw: bytes) -> str:
    name = filename.lower()
    if name.endswith(TEXT_EXT):
        for enc in ("utf-8-sig", "cp1252"):
            try:
                return raw.decode(enc)
            except UnicodeDecodeError:
                continue
        raise IngestError("The file is not valid UTF-8 or Windows-1252 text")
    if name.endswith(DOCX_EXT):
        try:
            return docx_to_text(Document(io.BytesIO(raw)))
        except IngestError:
            raise
        except Exception as e:  # python-docx raises several unrelated types on a corrupt file
            raise IngestError(f"Could not read the Word document: {type(e).__name__}") from None
    raise IngestError(f"Unsupported file type; use one of {', '.join(ALLOWED_EXT)}")


def extract_source_text(filename: str, raw: bytes) -> str:
    """Like extract_text, but also reads PDF and Excel files (an RFP or meeting notes to draft a BRD from)."""
    name = filename.lower()
    if name.endswith(PDF_EXT):
        return pdf_to_text(raw)
    if name.endswith(XLSX_EXT):
        return xlsx_to_text(raw)
    if name.endswith(ALLOWED_EXT):
        return extract_text(filename, raw)
    raise IngestError(f"Unsupported file type; use one of {', '.join(SOURCE_EXT)}")


def pdf_to_text(raw: bytes) -> str:
    try:
        from pypdf import PdfReader
    except ImportError:
        raise IngestError("Reading PDF files needs the pypdf package (pip install pypdf)") from None
    try:
        reader = PdfReader(io.BytesIO(raw))
        pages = [(p.extract_text() or "").strip() for p in reader.pages]
    except Exception as e:  # pypdf raises many types on damaged or encrypted files
        raise IngestError(f"Could not read the PDF: {type(e).__name__}") from None
    text = "\n\n".join(f"[Page {i}]\n{t}" for i, t in enumerate(pages, 1) if t)
    if not text:
        raise IngestError("The PDF has no extractable text (it may be a scan)")
    return text


def xlsx_to_text(raw: bytes) -> str:
    try:
        from openpyxl import load_workbook
    except ImportError:
        raise IngestError("Reading Excel files needs the openpyxl package (pip install openpyxl)") from None
    try:
        wb = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
    except Exception as e:
        raise IngestError(f"Could not read the Excel file: {type(e).__name__}") from None
    lines: list[str] = []
    for ws in wb.worksheets:
        rows = []
        for row in ws.iter_rows(values_only=True):
            cells = ["" if v is None else " ".join(str(v).split()).replace("|", "/") for v in row]
            while cells and not cells[-1]:
                cells.pop()
            if any(cells):
                rows.append("| " + " | ".join(cells) + " |")
        if rows:
            lines += [f"## Sheet: {ws.title}", *rows, ""]
    wb.close()
    text = "\n".join(lines).strip()
    if not text:
        raise IngestError("The Excel file has no readable cells")
    return text


def docx_to_text(doc) -> str:
    """Body paragraphs and tables in document order. Headings become markdown headings, tables pipe rows,
    so the BRD's numbered sections and requirement tables survive."""
    lines: list[str] = []
    for child in doc.element.body.iterchildren():
        tag = child.tag.rsplit("}", 1)[-1]
        if tag == "p":
            p = Paragraph(child, doc)
            text = p.text.strip()
            if not text:
                continue
            style = (p.style.name if p.style is not None else "") or ""
            if style.startswith("Heading"):
                level = "".join(c for c in style if c.isdigit()) or "1"
                lines.append(f"{'#' * min(int(level), 6)} {text}")
            elif style.startswith("List"):
                lines.append(f"- {text}")
            else:
                lines.append(text)
        elif tag == "tbl":
            rows = []
            for row in Table(child, doc).rows:
                cells, prev = [], None
                for c in row.cells:
                    # merged cells repeat the same object; keep one copy
                    if c._tc is not prev:
                        cells.append(" ".join(c.text.split()).replace("|", "/"))
                    prev = c._tc
                if any(cells):
                    rows.append("| " + " | ".join(cells) + " |")
            if rows:
                lines.append("")
                lines.extend(rows)
                lines.append("")
    text = "\n".join(lines).strip()
    if not text:
        raise IngestError("The Word document has no readable text")
    return text

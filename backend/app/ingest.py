"""Turn an uploaded BRD (.docx / .md / .txt) into plain text the agents can read."""
from __future__ import annotations

import io

from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph

TEXT_EXT = (".md", ".markdown", ".txt")
DOCX_EXT = (".docx",)
ALLOWED_EXT = TEXT_EXT + DOCX_EXT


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

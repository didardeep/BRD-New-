"""The document template library, following BMad's template rules (assets/guides/write-a-document-template.md).

- Uploaded templates are searched before the shipped ones, so an upload with `template: prd` replaces
  John's PRD template everywhere. Among uploads with one id, the newest wins.
- A file with `extends: <id>` is an extension: every resolution of that id includes it.
- `lint()` runs the checks BMad's template list reports: an id in facilitation_order naming no heading,
  an id listed twice, and a heading left off the list; plus the frontmatter the format requires.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

import yaml
from sqlalchemy import select
from sqlalchemy.orm import Session

ASSETS = Path(__file__).resolve().parent / "assets"
GUIDES = ASSETS / "guides"

# shipped template id -> (file, the stage that uses it by default)
BUILTIN = {
    "brief": ("template-brief.md", "brief"),
    "prd": ("template-prd.md", "prd"),
    "architecture-spine": ("spine-template.md", "architecture"),
    "ticket": ("ticket-template.md", "epics"),
}
STAGE_DEFAULT_TEMPLATE = {stage: tid for tid, (_, stage) in BUILTIN.items()}
# stages whose output is free markdown and so can be driven by a template (build_plan is a fixed JSON contract)
TEMPLATABLE_STAGES = ("brief", "prd", "ux", "architecture", "epics")

KEBAB = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
FRONTMATTER = re.compile(r"\A---\s*\n(.*?)\n---\s*(?:\n|\Z)", re.S)
UNCHECKED_HEADINGS = {"table-of-contents"}


def guide(name: str) -> str:
    return (GUIDES / name).read_text(encoding="utf-8")


def parse(text: str) -> tuple[dict, str]:
    """(frontmatter, body). Invalid or non-mapping YAML yields an empty dict."""
    text = text.lstrip("﻿").replace("\r\n", "\n")
    m = FRONTMATTER.match(text)
    if not m:
        return {}, text
    raw = m.group(1)
    # BMad writes `facilitation_order: [a, b?, c]`; a bare `?` in a flow list is not valid YAML, so read it here
    order = None
    fo = re.search(r"^facilitation_order:\s*\[(.*?)\]\s*$", raw, flags=re.M | re.S)
    if fo:
        order = [x.strip().strip("'\"") for x in fo.group(1).split(",") if x.strip()]
        raw = raw[:fo.start()] + "facilitation_order: []" + raw[fo.end():]
    try:
        meta = yaml.safe_load(raw)
    except yaml.YAMLError:
        meta = None
    meta = meta if isinstance(meta, dict) else {}
    if order is not None:
        meta["facilitation_order"] = order
    return meta, text[m.end():]


def heading_id(heading: str) -> str:
    """BMad's section id: lowercase, punctuation dropped, spaces as hyphens."""
    h = re.sub(r"[^\w\s-]", "", heading.lower()).strip()
    return re.sub(r"[\s_]+", "-", h)


def section_headings(body: str) -> list[str]:
    out, in_fence = [], False
    for line in body.splitlines():
        if line.lstrip().startswith("```"):
            in_fence = not in_fence
        elif not in_fence and line.startswith("## "):
            out.append(line[3:].strip())
    return out


def lint(text: str) -> list[dict]:
    """Findings as {severity: error|warning, rule, message}. No errors means the library will accept it."""
    meta, body = parse(text)
    f: list[dict] = []

    def add(sev, rule, msg):
        f.append({"severity": sev, "rule": rule, "message": msg})

    if not meta:
        add("error", "frontmatter", "No YAML frontmatter: the file must start with --- and set `template:` "
                                    "(or `extends:` for an extension)")
        return f
    tid, ext = meta.get("template"), meta.get("extends")
    if not tid and not ext:
        add("error", "template-id", "Frontmatter sets neither `template:` nor `extends:`")
    for key, val in (("template", tid), ("extends", ext)):
        if val and not (isinstance(val, str) and KEBAB.match(val)):
            add("error", "template-id", f"`{key}: {val}` must be a kebab-case id")
    if tid and not ext:
        desc = meta.get("description")
        if not desc:
            add("warning", "description", "No `description`: help lists every template by it")
        elif len(str(desc)) > 80:
            add("warning", "description", f"`description` is {len(str(desc))} characters; keep it under about 80")
        if "# {title}" not in body:
            add("warning", "title", "The body has no `# {title}` heading")

    headings = section_headings(body)
    ids = [heading_id(h) for h in headings]
    order = meta.get("facilitation_order")
    if order is None:
        if tid and not ext and headings:
            add("warning", "facilitation-order", "No `facilitation_order`: every heading is required, in order")
        return f
    if not isinstance(order, list):
        add("error", "facilitation-order", "`facilitation_order` must be a list of section ids")
        return f
    listed = [str(x).rstrip("?") for x in order]
    for dup in sorted({x for x in listed if listed.count(x) > 1}):
        add("error", "facilitation-order", f"`{dup}` is listed twice in facilitation_order")
    if not ext:  # an extension's order may name sections that live in the base template
        for x in listed:
            if x not in ids:
                add("error", "facilitation-order", f"`{x}` in facilitation_order names no `##` heading")
    for h, i in zip(headings, ids):
        if i not in listed and i not in UNCHECKED_HEADINGS:
            add("error", "facilitation-order", f"Heading `## {h}` (id `{i}`) is missing from facilitation_order")
    return f


def has_errors(findings: list[dict]) -> bool:
    return any(x["severity"] == "error" for x in findings)


@dataclass
class Resolved:
    template_id: str
    source: str                      # "builtin" or "uploaded"
    content: str
    uid: str | None = None
    extensions: list[dict] = field(default_factory=list)  # {uid, content}

    def prompt_blocks(self) -> list[tuple[str, str]]:
        blocks = [(self.template_id, self.content)]
        blocks += [(f"extension of {self.template_id}", e["content"]) for e in self.extensions]
        return blocks


EXTENSION_RULES = ("Template extensions below change the template above it: an extension section is added where "
                   "its comment says, or replaces / adds to the section with the same heading; its stance, inputs, "
                   "writing and done-when comments add to the template's and win where they disagree; its "
                   "frontmatter values replace the template's, and a facilitation_order replaces the whole order.")


def _uploads(s: Session):
    from ..db import Template
    return s.scalars(select(Template).order_by(Template.created_at.desc())).all()


def resolve(s: Session, template_id: str) -> Resolved | None:
    uploads = _uploads(s)
    base = next((t for t in uploads if t.template_id == template_id and not t.extends), None)
    if base is not None:
        r = Resolved(template_id, "uploaded", base.content, base.id)
    elif template_id in BUILTIN:
        r = Resolved(template_id, "builtin", (ASSETS / BUILTIN[template_id][0]).read_text(encoding="utf-8"))
    else:
        return None
    # oldest first, so later extensions read as later changes
    r.extensions = [{"uid": t.id, "content": t.content} for t in reversed(uploads) if t.extends == template_id]
    return r


def library(s: Session) -> list[dict]:
    """Every template the library can resolve, with which file wins."""
    uploads = _uploads(s)
    rows, winners = [], set()
    for t in uploads:
        active = not t.extends and t.template_id not in winners
        if active:
            winners.add(t.template_id)
        rows.append({"uid": t.id, "template_id": t.template_id, "extends": t.extends, "source": "uploaded",
                     "description": t.description, "agent": t.agent, "source_filename": t.source_filename,
                     "active": active or bool(t.extends), "created_at": t.created_at,
                     "default_for_stage": BUILTIN.get(t.template_id or "", (None, None))[1]})
    for tid, (fname, stage) in BUILTIN.items():
        meta, _ = parse((ASSETS / fname).read_text(encoding="utf-8"))
        rows.append({"uid": None, "template_id": tid, "extends": None, "source": "builtin",
                     "description": meta.get("description") or f"BMad {tid} template", "agent": None,
                     "source_filename": fname, "active": tid not in winners, "created_at": None,
                     "default_for_stage": stage})
    return rows

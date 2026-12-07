"""The BRD chat behind the studio page: draft a BRD from a brief or document, revise it from plain-language
requests, and draw / edit process flowcharts. Every reply is checked and coerced to the shape the page renders,
and all model-written HTML is sanitised to a small whitelist before it reaches the browser."""
from __future__ import annotations

import json
import logging
import re
from html import escape
from html.parser import HTMLParser
from typing import Any, Callable

from .bmad.personas import PERSONAS
from .llm import LLMError, LLMResult

log = logging.getLogger(__name__)

MAX_SOURCE_CHARS = 120_000

# The house template's sections, in document order. ids are what the page keys its state on.
SECTIONS: list[dict] = [
    {"id": "exec", "no": "1.1", "name": "Executive Summary",
     "guide": "2 short paragraphs: the client's situation and problem, then what this solution delivers. Use "
              "{{project}} for the project name and mention the delivery approach as {{golive}}."},
    {"id": "objectives", "no": "1.2", "name": "Business Objectives",
     "guide": "<ul> of 4-6 measurable objectives (numbers only when the source gives them, otherwise mark the "
              "target as to be confirmed)."},
    {"id": "scope", "no": "2", "name": "Scope",
     "guide": "<h4>In scope</h4><ul>…</ul> then <h4>Out of scope</h4><ul>…</ul>. If out-of-scope items are "
              "inferred rather than stated, put <span class=\"verify\">VERIFY</span> inside that <h4>."},
    {"id": "asis", "no": "4", "name": "As-Is / To-Be",
     "guide": "<h4>As-Is</h4><ul>…</ul><h4>To-Be</h4><ul>…</ul> describing the current and future process."},
    {"id": "nfr", "no": "5.2", "name": "Non-Functional",
     "guide": "<ul> with <b>Label:</b> value items. MUST include <li><b>Users:</b> {{users}}.</li> and "
              "<li><b>Deployment:</b> {{deployment}}.</li>, then performance, availability, security, "
              "retention and anything else relevant."},
    {"id": "risks", "no": "6", "name": "Open Items & Risks",
     "guide": "<ul> of items like <li><b>Risk:</b> … <i>Mitigation:</i> …</li> and <li><b>Open item:</b> …</li>."},
    {"id": "integrations", "no": "8", "name": "Integrations",
     "guide": "<ul> of <li><b>System:</b> what is exchanged, how and how often</li>, then "
              "<p>Hosting model: <b>{{deployment}}</b>.</p>. If no systems are known, say what must be confirmed."},
    {"id": "stakeholders", "no": "9", "name": "Stakeholders & Roles",
     "guide": "<ul> of <li><b>Role:</b> responsibility</li> for every user group and the sponsor."},
    {"id": "assumptions", "no": "10", "name": "Assumptions & Constraints",
     "guide": "<ul> of assumptions and constraints. MUST include <li><b>Regulatory:</b> {{regs}}.</li> and "
              "<li><b>Timeline:</b> {{golive}}.</li>."},
]
FR_SECTION = {"id": "fr", "no": "5.1", "name": "Functional Requirements"}
FLOW_SECTION = {"id": "flows", "no": "12.1", "name": "Process Flowcharts"}
SECTION_IDS = [s["id"] for s in SECTIONS]
ALL_SECTION_IDS = SECTION_IDS + ["fr"]

QUESTION_IDS = ("users", "deployment", "regs", "golive")
PLACEHOLDERS = ("{{project}}", "{{users}}", "{{deployment}}", "{{regs}}", "{{golive}}")
PRIORITIES = ("Must", "Should", "Could")
CONF = ("H", "M", "L")
FLOW_TYPES = ("process", "decision", "data", "subprocess", "start_end")

DOMAINS = ["Telecom", "Retail", "BFSI", "Public Sector", "Healthcare & Life Sciences", "Pharmaceuticals",
           "Insurance", "Manufacturing", "Automotive", "Energy & Utilities", "Oil & Gas",
           "Logistics & Supply Chain", "Transportation & Aviation", "Education", "Media & Entertainment",
           "Technology & SaaS", "Real Estate & Construction", "Hospitality & Travel", "Consumer Goods (FMCG)",
           "Agriculture", "Mining & Metals", "Government & Defence", "Non-Profit / NGO", "Professional Services"]


# ---- HTML sanitising ------------------------------------------------------------------------------

_ALLOWED_TAGS = {"p", "ul", "ol", "li", "b", "strong", "i", "em", "h4", "table", "thead", "tbody", "tr", "th",
                 "td", "span", "br"}
_VOID = {"br"}


class _Sanitizer(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self.stack: list[str] = []
        self.skip = 0  # inside <script>/<style>: drop the text too

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.skip += 1
            return
        if tag not in _ALLOWED_TAGS or self.skip:
            return
        attr = ""
        if tag == "span":
            cls = dict(attrs).get("class") or ""
            attr = ' class="verify"' if "verify" in cls.split() else ""
        elif tag in ("td", "th"):
            span = dict(attrs).get("colspan")
            if span and span.isdigit() and 1 < int(span) <= 6:
                attr = f' colspan="{span}"'
        self.out.append(f"<{tag}{attr}>")
        if tag not in _VOID:
            self.stack.append(tag)

    def handle_startendtag(self, tag, attrs):
        if tag == "br" and not self.skip:
            self.out.append("<br>")

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.skip = max(0, self.skip - 1)
            return
        if tag not in _ALLOWED_TAGS or tag in _VOID or self.skip or tag not in self.stack:
            return
        while self.stack:
            t = self.stack.pop()
            self.out.append(f"</{t}>")
            if t == tag:
                break

    def handle_data(self, data):
        if not self.skip:
            self.out.append(escape(data, quote=False))

    def close(self):
        super().close()
        while self.stack:
            self.out.append(f"</{self.stack.pop()}>")


def clean_html(html: Any) -> str:
    if not isinstance(html, str):
        return ""
    p = _Sanitizer()
    p.feed(html)
    p.close()
    return "".join(p.out).strip()


def _text(v: Any, limit: int = 2000) -> str:
    return " ".join(str(v).split())[:limit] if v is not None else ""


def _strs(v: Any, limit: int = 40) -> list[str]:
    return [_text(x, 300) for x in v if _text(x)][:limit] if isinstance(v, list) else []


# ---- shared prompt pieces -------------------------------------------------------------------------

HTML_RULES = (
    "Section HTML may use ONLY these tags: p, ul, ol, li, b, i, h4, table, thead, tbody, tr, th, td, br, and "
    '<span class="verify">VERIFY</span> to flag content you inferred. No other tags, no attributes, no markdown.\n'
    "Placeholders {{project}} {{users}} {{deployment}} {{regs}} {{golive}} are replaced by the page with the "
    "project name and the answers to the open questions; write them literally where those values belong."
)

GROUNDING = (
    "Ground every statement in the source. When the source is silent, either use a clearly reasonable "
    "industry default and mark that section's confidence M or L, or say it must be confirmed. Never invent "
    "client names, figures, system versions or dates that the source does not support."
)


def _flow_rules() -> str:
    return (
        'A flowchart is {"title": str, "swim": bool, "steps": [step, ...]} where step is '
        '{"type": one of ' + ", ".join(FLOW_TYPES) + ', "text": short label (max ~8 words), '
        '"no_text": for decisions only, what happens on No (short), "lane": the actor or system doing it}.\n'
        "- Start with a start_end step \"Start\" and finish with a start_end step \"End\"; at most 16 steps.\n"
        "- decision text is a yes/no question ending in '?'; the Yes path is the next step. The No path lives "
        "only in that decision's no_text: never repeat it as a separate step.\n"
        "- data = a step that captures / records / scans / exports data; subprocess = a call to another system.\n"
        "- swim is true when more than one lane is involved."
    )


def normalize_flow(raw: Any, fallback_title: str = "Process") -> dict:
    if not isinstance(raw, dict):
        raise LLMError("The flowchart is not a JSON object")
    steps = []
    for s in raw.get("steps") or []:
        if not isinstance(s, dict) or not _text(s.get("text")):
            continue
        t = s.get("type") if s.get("type") in FLOW_TYPES else "process"
        step = {"type": t, "text": _text(s.get("text"), 120), "lane": _text(s.get("lane"), 40)}
        if t == "decision":
            step["no_text"] = _text(s.get("no_text"), 120)
        steps.append(step)
    if len(steps) < 2:
        raise LLMError("The flowchart has fewer than two steps")
    lanes = {s["lane"] for s in steps if s["lane"]}
    swim = bool(raw.get("swim")) if isinstance(raw.get("swim"), bool) else len(lanes) > 1
    return {"title": _text(raw.get("title"), 100) or fallback_title, "swim": swim and len(lanes) > 0,
            "open": False, "steps": steps[:18]}


# ---- draft ----------------------------------------------------------------------------------------

def _draft_schema() -> str:
    secs = "\n".join(f'    "{s["id"]}": {{"conf": "H|M|L", "source": {{"loc": str, "quote": str}}, "html": str, '
                     f'"more": str}},   // {s["no"]} {s["name"]}: {s["guide"]}' for s in SECTIONS)
    return f"""{{
  "projectName": str,            // short product-style name, e.g. "Clinic Appointment Management"
  "domain": str,                 // one of: {", ".join(DOMAINS)}
  "summary": str,                // one sentence: what the project is
  "sections": {{
{secs}
  }},
  "fr": {{"conf": "H|M|L", "source": {{"loc": str, "quote": str}},
         "rows": [["FR-01", requirement, actor, "Must|Should|Could"], ...],      // 8-14 rows
         "moreRows": [["FR-NN", requirement, actor, "Must|Should|Could"], ...]}}, // 2-4 extra, numbered after rows
  "flowsSource": {{"loc": str, "quote": str}},
  "questions": [                 // exactly 4, ids users, deployment, regs, golive, in that order
    {{"id": "users", "text": question, "why": why the source does not settle it, "placeholder": example answer,
     "type": "single", "options": [3-4 short options], "suggested": one of options}},
    {{"id": "deployment", ...same..., "type": "single"}},
    {{"id": "regs", ...same..., "type": "multi", "options": [3-4 regulations that may apply, plus "None"],
     "suggested": [the ones you believe apply]}},
    {{"id": "golive", ...same..., "type": "single"}}
  ],
  "distribution": [[role, purpose], ...],   // 3-5 people who review/approve the BRD (sponsor, product owner, IT...)
  "integrations": [system name, ...],       // external systems named or clearly implied ([] if none)
  "flows": [flowchart, ...]                 // 1-2 key business processes from the source
}}"""


def _persona(agent_id: str) -> str:
    """The BMad agent's own persona (from its customize.toml / SKILL.md), headless."""
    return PERSONAS[agent_id].system_prompt() + "\n\n"


def draft_system() -> str:
    return _persona("analyst") + (
        "Task: act as a senior business analyst writing a Business Requirements Document (BRD) in a consulting firm's "
        "house template. You are given a project brief and/or a source document (RFP, meeting notes).\n"
        "Return ONLY one JSON object with exactly this shape (// comments explain fields; do not output them):\n"
        f"{_draft_schema()}\n\n"
        "Rules:\n"
        f"- {GROUNDING}\n"
        "- conf: H when the source states it, M when partly stated or inferred, L when mostly defaults.\n"
        "- source.loc: where it came from, e.g. \"§3.2 Functional Needs, p.4\" for a document, \"Your brief\" "
        "for a typed brief, or \"Not stated in source\" / \"Inferred\". source.quote: a short verbatim quote "
        "from the source that supports the section, or one sentence explaining the inference.\n"
        "- more: 1 extra paragraph or list with further detail shown when the user asks to expand the section.\n"
        "- Functional requirements: concrete, testable, one capability each, actors are the real user roles.\n"
        "- flows: each item is a flowchart object (not a string). " + _flow_rules() + "\n"
        "- questions: the 4 most important facts the source leaves open for users (peak concurrent users), "
        "deployment (cloud / on-prem / hybrid and where), regs (regulations that apply in this domain and "
        "country) and golive (timeline). Pick suggested answers that fit the source.\n"
        f"- {HTML_RULES}\n"
        "- Plain, direct business English. No filler."
    )


def draft_prompt(brief: str, source_name: str | None, source_text: str | None, domain: str | None) -> str:
    parts = []
    if domain:
        parts.append(f"The user says the domain is: {domain}. Use it.")
    if brief:
        parts.append(f"PROJECT BRIEF (typed by the user):\n{brief}")
    if source_text:
        parts.append(f'SOURCE DOCUMENT "{source_name}":\n{source_text[:MAX_SOURCE_CHARS]}')
    return "\n\n".join(parts) + "\n\nWrite the BRD JSON now."


def _source(v: Any, default_loc: str) -> dict:
    v = v if isinstance(v, dict) else {}
    return {"loc": _text(v.get("loc"), 120) or default_loc, "quote": _text(v.get("quote"), 400)}


def _fr_rows(v: Any) -> list[list[str]]:
    rows = []
    for r in v if isinstance(v, list) else []:
        if isinstance(r, dict):
            r = [r.get("id"), r.get("text") or r.get("requirement"), r.get("actor"), r.get("priority") or r.get("prio")]
        if not isinstance(r, list) or len(r) < 2 or not _text(r[1]):
            continue
        prio = _text(r[3] if len(r) > 3 else "", 20).capitalize()
        rows.append([_text(r[0], 12), _text(r[1], 400), _text(r[2] if len(r) > 2 else "", 60) or "TBC",
                     prio if prio in PRIORITIES else "Should"])
    return rows


def _renumber(rows: list[list[str]], start: int = 1) -> list[list[str]]:
    for i, r in enumerate(rows):
        r[0] = f"FR-{start + i:02d}"
    return rows


def _questions(v: Any) -> list[dict]:
    by_id = {q.get("id"): q for q in v if isinstance(q, dict)} if isinstance(v, list) else {}
    out = []
    defaults = {"users": "Peak concurrent users", "deployment": "Deployment model",
                "regs": "Applicable regulations", "golive": "Go-live timeline"}
    for qid in QUESTION_IDS:
        q = by_id.get(qid) or {}
        multi = qid == "regs"
        options = _strs(q.get("options"), 6) or (["None"] if multi else ["To be confirmed"])
        sug = q.get("suggested")
        if multi:
            sug = [s for s in _strs(sug if isinstance(sug, list) else [sug]) if s] or [options[0]]
        else:
            sug = _text(sug, 200) or options[0]
        out.append({"id": qid, "type": "multi" if multi else "single",
                    "text": _text(q.get("text"), 200) or defaults[qid] + "?",
                    "why": _text(q.get("why"), 400) or "The source does not state this.",
                    "placeholder": _text(q.get("placeholder"), 120) or "Type your answer",
                    "section": "Non-Functional" if qid in ("users", "deployment") else "Assumptions & Constraints",
                    "options": options, "suggested": sug})
    return out


def normalize_draft(raw: Any) -> dict:
    if not isinstance(raw, dict):
        raise LLMError("The reply is not a JSON object")
    secs_in = raw.get("sections") if isinstance(raw.get("sections"), dict) else {}
    missing = [sid for sid in SECTION_IDS if not isinstance(secs_in.get(sid), dict) or not secs_in[sid].get("html")]
    if len(missing) > 2:
        raise LLMError(f"The reply is missing sections: {', '.join(missing)}")
    fr_in = raw.get("fr") if isinstance(raw.get("fr"), dict) else {}
    rows = _renumber(_fr_rows(fr_in.get("rows")))
    if len(rows) < 3:
        raise LLMError("The reply has fewer than 3 functional requirements in fr.rows")
    more_rows = _renumber(_fr_rows(fr_in.get("moreRows")), len(rows) + 1)

    sections = []
    for spec in SECTIONS:
        s = secs_in.get(spec["id"]) or {}
        html = clean_html(s.get("html")) or "<p><i>Not covered by the source. To be confirmed.</i></p>"
        conf = s.get("conf") if s.get("conf") in CONF else "M"
        sec = {"id": spec["id"], "no": spec["no"], "name": spec["name"], "conf": conf,
               "source": _source(s.get("source"), "Inferred"), "html": html, "more": clean_html(s.get("more"))}
        sections.append(sec)
    fr = {**FR_SECTION, "conf": fr_in.get("conf") if fr_in.get("conf") in CONF else "M", "table": True,
          "source": _source(fr_in.get("source"), "Inferred"), "rows": rows, "moreRows": more_rows}
    flows_sec = {**FLOW_SECTION, "conf": "M", "flow": True, "source": _source(raw.get("flowsSource"), "Inferred")}
    # Document order: 1.1, 1.2, 2, 4, 5.1, 5.2, 6, 8, 9, 10, 12.1
    ordered = sections[:4] + [fr] + sections[4:] + [flows_sec]

    flows = []
    for i, f in enumerate(raw.get("flows") or [] if isinstance(raw.get("flows"), list) else []):
        try:
            flows.append(normalize_flow(f, f"Process {i + 1}"))
        except LLMError:
            continue
    domain = _text(raw.get("domain"), 60)
    dist = []
    for d in raw.get("distribution") or [] if isinstance(raw.get("distribution"), list) else []:
        if isinstance(d, list) and d and _text(d[0]):
            dist.append([_text(d[0], 80), _text(d[1] if len(d) > 1 else "", 120) or "Review"])
        elif isinstance(d, dict) and _text(d.get("role")):
            dist.append([_text(d.get("role"), 80), _text(d.get("purpose"), 120) or "Review"])
    return {
        "projectName": _text(raw.get("projectName"), 80) or "New Project",
        "detectedDomain": domain if domain else "Technology & SaaS",
        "summary": _text(raw.get("summary"), 400),
        "questions": _questions(raw.get("questions")),
        "sections": ordered,
        "flows": flows[:3],
        "distribution": dist[:6],
        "integrations": _strs(raw.get("integrations"), 12),
    }


def draft_report(brd: dict, source_label: str, source_chars: int) -> dict:
    """Progress lines, stats and score computed from what was actually drafted (shown on the page)."""
    secs = [s for s in brd["sections"] if not s.get("flow")]
    fr = next(s for s in secs if s.get("table"))
    n_fr = len(fr["rows"])
    conf = [s["conf"] for s in secs]
    roles = sorted({r[2] for r in fr["rows"] if r[2] and r[2] != "TBC"})
    filled = sum(1 for s in secs if s["conf"] in ("H", "M")) * 3 + n_fr
    low = [s for s in secs if s["conf"] == "L"]
    ints = brd["integrations"]
    steps = [
        {"agent": "Reader", "text": f"reading {source_label}",
         "detail": f"{source_chars:,} characters · domain: {{{{domain}}}}"},
        {"agent": "Analyst agent", "text": "extracting problem, objectives, users, systems",
         "detail": f"{len(roles)} user role{'s' if len(roles) != 1 else ''} · {len(ints)} external system"
                   f"{'s' if len(ints) != 1 else ''} found"},
        {"agent": "Requirements agent", "text": "writing scope, functional requirements, NFRs",
         "detail": f"{n_fr} functional requirements drafted"},
        {"agent": "Architect agent", "text": "mapping integrations",
         "detail": " · ".join(ints[:4]) if ints else "no external systems named: to be confirmed"},
        {"agent": "Checklist agent", "text": f"validating {len(secs)} sections against the house template",
         "detail": f"{conf.count('H')} high · {conf.count('M')} medium · {conf.count('L')} low confidence"},
        {"agent": "Gap finder", "text": "generating gap questions",
         "detail": f"{len(brd['questions'])} questions need your input"},
    ]
    score = max(55, min(95, 60 + conf.count("H") * 4 + conf.count("M") * 2 - conf.count("L") * 2))
    hints = [{"text": f"{s['name']}: low confidence, verify", "section": s["id"]} for s in low[:3]]
    return {"draftSteps": steps, "baseScore": score, "gapHints": hints,
            "stats": {"autoFilled": filled, "needYou": len(brd["questions"]), "minutes": 1}}


# ---- revise ---------------------------------------------------------------------------------------

REVISE_SCHEMA = """{
  "understood": true|false,     // false only if you cannot tell what the user wants changed
  "reply": str,                 // 1-3 sentences to the user; if not understood, ask what they mean
  "changes": [str, ...],        // one short line per change made, e.g. "Added FR-15: Export invoices to PDF"
  "sections": {id: html, ...},  // ONLY sections whose text changed, with their COMPLETE new HTML
  "fr": [[id, requirement, actor, priority], ...] | null,  // the COMPLETE new FR table if it changed, else null
  "answers": {question_id: value, ...} | null,  // only answers the user corrected; regs is a list of strings
  "projectName": str | null,    // only if the user renamed the project
  "domain": str | null          // only if the user changed the domain
}"""


def revise_system() -> str:
    return _persona("analyst") + (
        "You edit a Business Requirements Document (BRD) for the user, who asks for changes in plain words.\n"
        "You get the current BRD as JSON (sections with their HTML, the functional requirements table, the "
        "answers to the open questions) and the user's request. Apply exactly what was asked, nothing more; "
        "keep everything else word for word.\n"
        f"Return ONLY a JSON object of this shape:\n{REVISE_SCHEMA}\n\n"
        "Rules:\n"
        f"- Section ids: {', '.join(SECTION_IDS)}. The functional requirements table is NOT a section: change "
        "it through \"fr\" only. Keep existing FR ids; a new FR takes the next unused number; priorities are "
        "Must, Should or Could.\n"
        "- Questions/answers (ids users, deployment, regs, golive) fill the placeholders in the sections. When "
        "the user corrects one of them (e.g. \"we expect 500 users\", \"it will run on AWS\", \"go-live in Q3\"), "
        "put the new value in \"answers\" as a short phrase and do NOT hard-code it into the section HTML.\n"
        "- To make a section shorter/longer, a table or a paragraph, rewrite that section's HTML accordingly.\n"
        f"- {HTML_RULES}\n"
        "- Keep the placeholders that are already in a section unless the user asks to remove that content.\n"
        "- Do not invent facts the user did not give; if a change needs a detail you do not have, make the "
        "change with a clear \"to be confirmed\" and say so in reply."
    )


def revise_prompt(brd: dict, instruction: str) -> str:
    return (f"CURRENT BRD (JSON):\n{json.dumps(brd, ensure_ascii=False)[:150_000]}\n\n"
            f"USER REQUEST:\n{instruction}")


def normalize_revision(raw: Any, valid_answers: tuple[str, ...] = QUESTION_IDS) -> dict:
    if not isinstance(raw, dict):
        raise LLMError("The reply is not a JSON object")
    secs = {}
    for sid, html in (raw.get("sections") or {}).items() if isinstance(raw.get("sections"), dict) else []:
        if sid in SECTION_IDS:
            h = clean_html(html)
            if h:
                secs[sid] = h
    fr = None
    if isinstance(raw.get("fr"), list):
        fr = _fr_rows(raw["fr"])
        seen, out = set(), []
        for r in fr:
            if not re.fullmatch(r"FR-\d{1,3}", r[0]) or r[0] in seen:
                r[0] = ""
            seen.add(r[0])
            out.append(r)
        nxt = max([int(r[0][3:]) for r in out if r[0]] + [0]) + 1
        for r in out:
            if not r[0]:
                r[0] = f"FR-{nxt:02d}"
                nxt += 1
        fr = out
    answers = {}
    for k, v in (raw.get("answers") or {}).items() if isinstance(raw.get("answers"), dict) else []:
        if k not in valid_answers:
            continue
        if k == "regs":
            vals = _strs(v if isinstance(v, list) else re.split(r",|;", str(v)))
            if vals:
                answers[k] = vals
        elif _text(v):
            answers[k] = _text(v, 300)
    domain = _text(raw.get("domain"), 60) or None
    return {
        "understood": raw.get("understood") is not False,
        "reply": _text(raw.get("reply"), 1200),
        "changes": _strs(raw.get("changes"), 30),
        "sections": secs,
        "fr": fr,
        "answers": answers or None,
        "projectName": _text(raw.get("projectName"), 80) or None,
        "domain": domain,
    }


# ---- flowcharts -----------------------------------------------------------------------------------

def flow_system() -> str:
    return _persona("architect") + (
        "You draw business process flowcharts for a BRD annexure. Return ONLY a JSON object: "
        '{"title": str, "swim": bool, "steps": [...], "changes": [str, ...]}.\n'
        f"{_flow_rules()}\n"
        "- When given an existing flowchart and a change request, apply only that change, keep the other steps "
        "as they are, and list each change in \"changes\" (e.g. 'added decision \"Payment approved?\" after "
        "\"Submit claim\"'). When creating a new flowchart, \"changes\" may be empty.\n"
        "- Use the actors and systems named in the description and the BRD context for lanes."
    )


def flow_prompt(instruction: str, title: str | None, flow: dict | None, context: str) -> str:
    parts = []
    if context:
        parts.append(f"BRD CONTEXT:\n{context[:20_000]}")
    if flow:
        parts.append(f"EXISTING FLOWCHART (JSON):\n{json.dumps(flow, ensure_ascii=False)}")
        parts.append(f"CHANGE REQUEST:\n{instruction}")
    else:
        if title:
            parts.append(f"FLOWCHART TITLE: {title}")
        parts.append(f"PROCESS DESCRIPTION:\n{instruction}")
    return "\n\n".join(parts)


# ---- the service ----------------------------------------------------------------------------------

class BrdWriter:
    def __init__(self, llm):
        self.llm = llm

    async def _ask(self, system: str, prompt: str, temperature: float, check: Callable[[Any], Any]):
        attempt_prompt = prompt
        for attempt in (1, 2):
            res: LLMResult = await self.llm.generate(attempt_prompt, system=system, json_mode=True,
                                                     temperature=temperature)
            try:
                return check(res.json()), res.model
            except LLMError as e:
                if attempt == 2:
                    raise
                log.warning("Rejected BRD writer reply (%s); asking again", e)
                attempt_prompt = (f"{prompt}\n\nYOUR PREVIOUS REPLY WAS REJECTED: {e}. "
                                  "Return the complete JSON object again, in the required shape.")
        raise AssertionError("unreachable")

    async def draft(self, brief: str, source_name: str | None, source_text: str | None,
                    domain: str | None) -> dict:
        brd, model = await self._ask(draft_system(), draft_prompt(brief, source_name, source_text, domain), 0.3,
                                     normalize_draft)
        label = f'"{source_name}"' if source_name else "your brief"
        chars = len(source_text or "") + len(brief or "")
        brd.update(draft_report(brd, label, chars))
        brd["model"] = model
        return brd

    async def revise(self, brd: dict, instruction: str) -> dict:
        out, model = await self._ask(revise_system(), revise_prompt(brd, instruction), 0.2, normalize_revision)
        out["model"] = model
        return out

    async def flow(self, instruction: str, title: str | None, flow: dict | None, context: str) -> dict:
        def check(raw):
            f = normalize_flow(raw, title or (flow or {}).get("title") or "Process")
            f["changes"] = _strs(raw.get("changes"), 20) if isinstance(raw, dict) else []
            return f

        out, model = await self._ask(flow_system(), flow_prompt(instruction, title, flow, context), 0.2, check)
        out["model"] = model
        return out

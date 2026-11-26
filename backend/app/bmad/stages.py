"""The BMad Method planning pipeline, run headless over a BRD.

Order follows the method's planning and solutioning phases:
    brief (Mary) -> prd (John) -> ux (Sally) -> architecture (Winston) -> epics (Sofia) -> build_plan (Winston)
Each stage is asked for one JSON envelope, the same shape BMAD's headless skills return:
    {"status", "documents": {filename: markdown}, "data": {...}, "assumptions": [], "open_questions": []}
"""
from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

ASSETS = Path(__file__).resolve().parent / "assets"


@lru_cache
def template(name: str) -> str:
    return (ASSETS / name).read_text(encoding="utf-8")


HEADLESS_RULES = """This is a HEADLESS BMad Method run: no person is present, so ask nothing.
- Infer from the inputs, but never invent: no made-up metrics, quotes, market sizes, vendors or dates.
- Every inference that was not directly confirmed by the inputs goes in "assumptions".
- Every gap only a human can decide goes in "open_questions" (say who should answer and what it blocks).
- A template is expert prior knowledge, not a checklist: keep the sections the inputs support, drop the rest,
  never emit empty headings, and never copy the template's HTML comments into the output.
- Keep requirement ids stable and reuse the ids the inputs already use (BR-, FR-, NFR-, UJ-, RULE-, AD-).
- "status" is "complete", "partial" (produced, but important gaps remain) or "blocked" (inputs too thin;
  then explain why in open_questions and leave documents empty).
- Respond with ONE JSON object only. Markdown goes inside JSON strings."""

ENVELOPE = """{{
  "status": "complete | partial | blocked",
  "documents": {documents},
  "data": {data},
  "assumptions": ["..."],
  "open_questions": ["..."]
}}"""

PLAN_SCHEMA = """{
  "summary": "2-3 sentences: what will be built, how long, team size",
  "risks": ["delivery risks, e.g. timeline vs go-live target"],
  "phases": [{"name": "", "weeks": 2, "goal": "", "deliverables": [""], "frs": ["FR-01"]}],
  "team": [{"role": "", "count": 1, "why": ""}],
  "needs": [{"area": "Infrastructure | Access & approvals | Devices & licences | Data | Compliance | Business decisions still open", "items": [""]}],
  "stack": [{"layer": "Web app | Mobile app | Backend API | Database | Messaging | Integration | Sign-in | Notifications | Analytics | Hosting | DevOps | Monitoring", "choice": "", "why": "reason tied to the BRD"}],
  "arch": {"columns": [{"title": "Users | Apps | Platform | Data | External systems", "nodes": [{"id": "short-id", "label": "", "sub": "technology"}]}],
           "edges": [["from-node-id", "to-node-id", "optional short label"]]},
  "screens": [{"id": "kebab-id", "name": "", "kind": "login | dashboard | list | form", "role": "who uses it", "purpose": "",
               "roles": ["login screen only: role names"], "kpis": [{"label": "", "value": ""}],
               "columns": [""], "rows": [["realistic sample values"]], "fields": ["form fields"],
               "actions": [{"label": "", "goto": "screen-id"}]}]
}"""

PLAN_RULES = """- Base everything on the BRD. Cover every functional requirement ID in some phase (Could-have items may go in a
  final "Backlog" phase with weeks 0). Respect the deployment model, regulations and go-live timeline stated in it.
- Phases: 5-8, realistic weeks. If the total exceeds the go-live target, say so in "risks".
- Stack: mainstream, supportable choices; each "why" must point to something in the BRD.
- Architecture: 4-5 columns, at most 8 nodes per column; every edge must use node ids that exist.
- Screens: 6-10 screens forming a clickable flow: one "login" screen (with "roles"), one "dashboard",
  a "list" screen per main module and "form" screens for the main actions. Every "goto" must be an existing
  screen id. Use realistic sample data for the domain.
- Plain business English, no markdown inside strings."""


@dataclass(frozen=True)
class Stage:
    id: str
    agent: str
    title: str
    depends_on: tuple[str, ...]
    task: str
    documents: tuple[str, ...]   # files the model must return
    data_shape: str
    template_files: tuple[str, ...] = ()
    temperature: float = 0.4

    def public(self) -> dict:
        return {"id": self.id, "agent": self.agent, "title": self.title,
                "depends_on": list(self.depends_on), "documents": list(self.documents)}

    def envelope(self) -> str:
        docs = "{" + ", ".join(f'"{d}": "markdown"' for d in self.documents) + "}" if self.documents else "{}"
        return ENVELOPE.format(documents=docs, data=self.data_shape)


STAGES: dict[str, Stage] = {s.id: s for s in [
    Stage(
        "brief", "analyst", "Product brief and BRD validation", (),
        "Read the BRD. (1) Write BRIEF.md, the product brief, following the brief template. "
        "(2) Validate the BRD as an analyst would: list findings where requirements are vague, untestable, "
        "contradictory, missing an owner, or missing for a stakeholder the BRD itself names.",
        ("BRIEF.md",),
        '{"brd_findings": [{"severity": "critical | high | medium | low", "section": "BRD section or id", '
        '"finding": "", "suggestion": ""}]}',
        ("template-brief.md",),
    ),
    Stage(
        "prd", "pm", "Product requirements document", ("brief",),
        "Write PRD.md at initiative altitude, following the PRD template. Carry the BRD's business requirement ids "
        "into traceable FR-N capabilities (one checkable result each), name journeys with a named protagonist, "
        "state non-goals and MVP scope explicitly. Headless: list MVP-cut candidates as open questions, cut nothing.",
        ("PRD.md",),
        '{"requirements": [{"id": "FR-1", "feature": "", "text": "", "source": "BRD id or section"}], '
        '"journeys": [{"id": "UJ-1", "title": ""}]}',
        ("template-prd.md",),
    ),
    Stage(
        "ux", "ux", "UX design and experience spines", ("prd",),
        "Produce the two BMad UX spines. DESIGN.md (visual identity, Google Labs design.md spec): YAML frontmatter "
        "tokens (colors, typography, rounded, spacing, components) then Brand & Style, Colors, Typography, "
        "Layout & Spacing, Elevation & Depth, Shapes, Components, Do's and Don'ts. EXPERIENCE.md (how it works): "
        "Foundation, Information Architecture, Voice and Tone, Component Patterns, State Patterns, Interaction "
        "Primitives, Accessibility Floor, Key Flows (named-protagonist journeys with a climax beat). The BRD names "
        "no brand, so pick a restrained, accessible enterprise default and record that choice as an assumption.",
        ("DESIGN.md", "EXPERIENCE.md"),
        '{"key_screens": [{"id": "kebab-id", "name": "", "purpose": "", "frs": ["FR-1"]}]}',
    ),
    Stage(
        "architecture", "architect", "Architecture spine", ("prd", "ux"),
        "Write ARCHITECTURE.md, the architecture spine at feature altitude, following the spine template: design "
        "paradigm, AD-N invariants (Binds / Prevents / Rule), consistency conventions, pinned stack, structural "
        "seed with valid mermaid diagrams, capability-to-architecture map over the PRD's FR ids, and deferred "
        "decisions. Respect deployment, regulatory and integration constraints from the BRD. Prefer boring, "
        "supportable technology. Do not claim a version is current unless you are confident; otherwise note it.",
        ("ARCHITECTURE.md",),
        '{"stack": [{"name": "", "version": ""}], "decisions": [{"id": "AD-1", "decision": "", "binds": ["FR-1"]}]}',
        ("spine-template.md",),
    ),
    Stage(
        "epics", "po", "Initiative, epics and stories", ("prd", "ux", "architecture"),
        "Slice the PRD into the BMad ticket tree: one initiative, its epics ordered so the first proves the "
        "riskiest path, and stories under each epic. Every PRD FR must be covered by exactly one epic. Each story "
        "has numbered Given/When/Then acceptance criteria naming the FR ids they prove, including a failure path. "
        "Respect the architecture spine's ADs. Story ids are '<epic number>.<story number>' (e.g. 1.1).",
        (),
        '{"initiative": {"title": "", "outcome": "", "done_when": [""], "boundaries": [""]}, '
        '"epics": [{"id": "epic-<slug>", "number": 1, "title": "", "outcome": "", "covers": ["FR-1"], '
        '"after": ["epic-<slug>"], "risk": "low | medium | high", "done_when": [""], '
        '"stories": [{"id": "1.1", "title": "what works when done", "description": "", "covers": ["FR-1"], '
        '"risk": "low | medium | high", "after": [], '
        '"acceptance_criteria": [{"name": "", "given": "", "when": "", "then": "", "and": []}]}]}]}',
        ("ticket-template.md",),
        temperature=0.3,
    ),
    Stage(
        "build_plan", "architect", "Delivery build plan", ("prd", "architecture", "epics"),
        "Turn the BRD, PRD, architecture spine and epics into the delivery build plan in data.plan. Keep the stack "
        "and architecture consistent with ARCHITECTURE.md, and make phases follow the epic order.\n" + PLAN_RULES,
        (),
        '{"plan": ' + PLAN_SCHEMA + '}',
        temperature=0.3,
    ),
]}

PIPELINE_ORDER: tuple[str, ...] = tuple(STAGES)


def resolve_order(requested: list[str] | None) -> list[str]:
    """Requested stages plus everything they depend on, in pipeline order."""
    if not requested:
        return list(PIPELINE_ORDER)
    unknown = [s for s in requested if s not in STAGES]
    if unknown:
        raise KeyError(", ".join(unknown))
    needed: set[str] = set()

    def add(s: str):
        if s not in needed:
            needed.add(s)
            for d in STAGES[s].depends_on:
                add(d)

    for s in requested:
        add(s)
    return [s for s in PIPELINE_ORDER if s in needed]


def _input_blocks(inputs: dict[str, dict]) -> list[str]:
    parts = []
    for dep, art in inputs.items():
        for fname, body in (art.get("documents") or {}).items():
            parts += ["", f'<input stage="{dep}" file="{fname}">', body, "</input>"]
        if dep == "epics" and art.get("data"):
            parts += ["", '<input stage="epics" file="epics.json">', _compact_json(art["data"]), "</input>"]
    return parts


def template_blocks(templates: list[tuple[str, str]]) -> list[str]:
    from .templates import EXTENSION_RULES
    parts = []
    if len(templates) > 1:
        parts += ["", EXTENSION_RULES]
    for label, text in templates:
        parts += ["", f'<template name="{label}">', text, "</template>"]
    return parts


def build_prompt(stage: Stage, brd: str, inputs: dict[str, dict], project_name: str,
                 templates: list[tuple[str, str]] | None = None, current: dict | None = None,
                 instructions: str | None = None) -> str:
    """`inputs` maps a dependency stage id to its stored artifact (documents/data). `templates` are the
    resolved template and its extensions. With `current`, this is BMad's UPDATE intent on that artifact."""
    task = stage.task
    if current is not None:
        task = ("UPDATE intent: revise the CURRENT artifact below. Keep everything the change does not touch, "
                "including ids; return the complete updated artifact, not a diff.\nOriginal task: " + task)
    parts = [HEADLESS_RULES, "", f"PROJECT: {project_name}", "", f"TASK: {task}"]
    if templates is None:
        templates = [(t, template(t)) for t in stage.template_files]
    parts += template_blocks(templates)
    parts += ["", "<input type=\"brd\">", brd, "</input>"]
    parts += _input_blocks(inputs)
    if current is not None:
        parts += _input_blocks({f"{stage.id} (CURRENT)": current})
    if instructions:
        parts += ["", "<change-request>", instructions, "</change-request>"]
    parts += ["", "OUTPUT: one JSON object with exactly this shape:", stage.envelope()]
    return "\n".join(parts)


def _compact_json(obj) -> str:
    import json
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


def render_epics_markdown(data: dict) -> str:
    """EPICS.md from Sofia's structured output, so the model doesn't have to write it twice."""
    ini = data.get("initiative") or {}
    out = [f"# {ini.get('title') or 'Initiative'}", ""]
    if ini.get("outcome"):
        out += ["## Outcome", "", ini["outcome"], ""]
    if ini.get("done_when"):
        out += ["## Done when", ""] + [f"- {x}" for x in ini["done_when"]] + [""]
    if ini.get("boundaries"):
        out += ["## Boundaries", ""] + [f"- {x}" for x in ini["boundaries"]] + [""]
    for ep in data.get("epics") or []:
        out += [f"## Epic {ep.get('number', '')}: {ep.get('title', '')}  (`{ep.get('id', '')}`)", ""]
        meta = [f"**Risk:** {ep['risk']}" if ep.get("risk") else "",
                f"**Covers:** {', '.join(ep['covers'])}" if ep.get("covers") else "",
                f"**After:** {', '.join(ep['after'])}" if ep.get("after") else ""]
        if any(meta):
            out += [" · ".join(m for m in meta if m), ""]
        if ep.get("outcome"):
            out += [ep["outcome"], ""]
        if ep.get("done_when"):
            out += ["Done when:", ""] + [f"- {x}" for x in ep["done_when"]] + [""]
        for st in ep.get("stories") or []:
            out += [f"### Story {st.get('id', '')}: {st.get('title', '')}", ""]
            if st.get("description"):
                out += [st["description"], ""]
            if st.get("covers"):
                out += [f"Covers: {', '.join(st['covers'])}", ""]
            for i, ac in enumerate(st.get("acceptance_criteria") or [], 1):
                out.append(f"{i}. **{ac.get('name', 'Criterion')}**")
                for kw in ("given", "when", "then"):
                    if ac.get(kw):
                        out.append(f"   **{kw.capitalize()}** {ac[kw]}")
                for extra in ac.get("and") or []:
                    out.append(f"   **And** {extra}")
            out.append("")
    return "\n".join(out).rstrip() + "\n"


# ---- on-demand stage: Amelia implements one story ----------------------------------------------

DEV_TASK = """Implement the story below against the architecture spine. Write the smallest production-ready code
that satisfies every acceptance criterion, test-first: include tests that prove each criterion (name the AC in the
test name, not in code comments). Follow the spine's conventions, stack and directory seed exactly. Paths are
relative to the repository root. No placeholder or TODO bodies; if something cannot be built from the inputs,
leave it out and say so in open_questions."""

DEV_SHAPE = ('{"files": [{"path": "src/...", "content": "full file content"}], '
             '"tests": [{"path": "tests/...", "content": "full file content"}], '
             '"verify": "the commands that run the tests", "notes": "what was built, by AC number"}')


TESTS_TASK = """Generate API and end-to-end tests for the story below as it is specified (BMad QA test
generation): one test per acceptance criterion and its failure path, named for the criterion. Use the test stack the
architecture spine pins. Return only test files and any fixtures they need, under "tests"; "files" stays empty."""


def build_dev_prompt(story: dict, epic: dict, inputs: dict[str, dict], project_name: str,
                     instructions: str | None = None, tests_only: bool = False) -> str:
    parts = [HEADLESS_RULES, "", f"PROJECT: {project_name}", "", f"TASK: {TESTS_TASK if tests_only else DEV_TASK}",
             "", '<input type="story">', _compact_json({"epic": {k: epic.get(k) for k in ("id", "title", "outcome")},
                                                       "story": story}), "</input>"]
    parts += _input_blocks(inputs)
    if instructions:
        parts += ["", "<change-request>", instructions, "</change-request>"]
    parts += ["", "OUTPUT: one JSON object with exactly this shape:",
              ENVELOPE.format(documents="{}", data=DEV_SHAPE)]
    return "\n".join(parts)


# ---- VALIDATE intent: review an artifact against its template and rubric ---------------------------

VALIDATE_TASK = """VALIDATE intent: review the artifact below; the artifact itself does not change.
Use the rubric: rate each dimension strong, adequate, thin or broken, judged against the document's purpose and
stakes. Then check the template's `done when` lines. Write review-rubric.md: a two-sentence verdict, the three fixes
that matter most, then findings by dimension with severity, location and fix. Zero findings is a valid result;
never pad."""

VALIDATE_SHAPE = ('{"verdict": "two sentences", "ratings": {"<dimension>": "strong | adequate | thin | broken"}, '
                  '"findings": [{"dimension": "", "severity": "critical | high | medium | low", "location": "", '
                  '"finding": "", "fix": ""}]}')


def build_validate_prompt(target: str, artifact: dict, brd: str, rubric: str, project_name: str,
                          templates: list[tuple[str, str]], focus: str | None = None) -> str:
    parts = [HEADLESS_RULES, "", f"PROJECT: {project_name}", "", f"TASK: {VALIDATE_TASK}",
             "", "<rubric>", rubric, "</rubric>"]
    parts += template_blocks(templates)
    parts += ["", "<input type=\"brd\">", brd, "</input>"]
    parts += _input_blocks({f"{target} (UNDER REVIEW)": artifact})
    if focus:
        parts += ["", "<focus>", focus, "</focus>"]
    parts += ["", "OUTPUT: one JSON object with exactly this shape:",
              ENVELOPE.format(documents='{"review-rubric.md": "markdown"}', data=VALIDATE_SHAPE)]
    return "\n".join(parts)


# ---- free-form menu work (BRAINSTORM, RESEARCH, SPEC, RETRO, a team's own prompt items) ------------

def build_task_prompt(code: str, description: str, prompt: str, brd: str, inputs: dict[str, dict],
                      project_name: str, instructions: str | None) -> str:
    parts = [HEADLESS_RULES, "", f"PROJECT: {project_name}", "",
             f"TASK ({code}): {description}" + (f"\nMenu instruction: {prompt}" if prompt else ""),
             "", "<input type=\"brd\">", brd, "</input>"]
    parts += _input_blocks(inputs)
    if instructions:
        parts += ["", "<request>", instructions, "</request>"]
    parts += ["", "OUTPUT: one JSON object with exactly this shape:",
              ENVELOPE.format(documents='{"<CODE>.md": "markdown: the result of the task"}', data="{}")]
    return "\n".join(parts)

"""What each BMad agent menu code does in this backend.

The menus themselves come from the agents' customize.toml (see personas.py). A code a team adds through
an override, with a `prompt`, runs as a task with that prompt; codes that need something this API does not
have (a code repository, an issue tracker) say so instead of pretending.
"""
from __future__ import annotations

from dataclasses import dataclass

from .personas import PERSONAS


@dataclass(frozen=True)
class Action:
    kind: str                    # stage | update | create_or_update | validate | task | build | tests
                                 # | extend | review_template | fill | unsupported
    target: str | None = None    # default stage / artifact
    needs_target: bool = False
    needs_instructions: bool = False
    note: str | None = None


ACTIONS: dict[tuple[str, str], Action] = {
    ("analyst", "CREATE"): Action("stage", "brief"),
    ("analyst", "UPDATE"): Action("update", "brief", needs_instructions=True),
    ("analyst", "VALIDATE"): Action("validate", "brief"),
    ("analyst", "BRAINSTORM"): Action("task"),
    ("analyst", "RESEARCH"): Action("task", note="Grounded in the BRD and the project's artifacts only; "
                                                 "this backend does not search the web."),
    ("analyst", "CONTEXT"): Action("unsupported", note="CONTEXT writes agent instructions into a code repository "
                                                       "(bmad-project-context); run it with BMad in that repo."),
    ("pm", "CREATE"): Action("stage", "prd"),
    ("pm", "UPDATE"): Action("update", "prd", needs_instructions=True),
    ("pm", "VALIDATE"): Action("validate", "prd"),
    ("ux", "DESIGN"): Action("create_or_update", "ux"),
    ("architect", "ARCHITECTURE"): Action("create_or_update", "architecture"),
    ("po", "TICKETS"): Action("create_or_update", "epics"),
    ("po", "REFINE"): Action("update", "epics", needs_target=True,
                             note="target is the story id to refine, e.g. 1.2"),
    ("po", "REPLAN"): Action("update", "epics", needs_instructions=True),
    ("po", "VALIDATE"): Action("validate", "epics"),
    ("po", "SPEC"): Action("task"),
    ("po", "BOARD"): Action("unsupported", note="BOARD moves tickets on a tracker; no tracker is connected here."),
    ("po", "STORE"): Action("unsupported", note="STORE connects a tracker (GitHub, Jira, Linear, Notion); "
                                                "not available in this backend."),
    ("dev", "BUILD"): Action("build", needs_target=True, note="target is the story id, e.g. 1.1"),
    ("dev", "TESTS"): Action("tests", needs_target=True, note="target is the story id, e.g. 1.1"),
    ("dev", "REVIEW"): Action("validate", needs_target=True,
                              note="target is the story id whose code to review, e.g. 1.1"),
    ("dev", "RETRO"): Action("task"),
    ("templates", "IMPORT"): Action("unsupported", note="Upload the file to POST /api/templates/upload."),
    ("templates", "EXTEND"): Action("extend", needs_target=True, needs_instructions=True,
                                    note="target is the template id; instructions are the team's rules"),
    ("templates", "VALIDATE"): Action("review_template", needs_target=True, note="target is the template id"),
    ("templates", "FILL"): Action("fill", needs_target=True, note="target is the template id"),
}

NEEDS_PROJECT = {"stage", "update", "create_or_update", "validate", "task", "build", "tests", "fill"}


class MenuError(ValueError):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def action_for(agent_id: str, code: str) -> Action:
    persona = PERSONAS[agent_id]
    item = persona.menu_item(code)
    if item is None:
        raise MenuError(404, f"{persona.name} has no menu code '{code}'. "
                             f"Codes: {', '.join(m.code for m in persona.menu)}")
    act = ACTIONS.get((agent_id, item.code))
    if act is None:  # added by a team override
        return Action("task") if item.prompt else Action("unsupported", note="This menu item names a skill this "
                                                                             "backend does not run.")
    return act


def menu_table() -> dict[str, list[dict]]:
    out = {}
    for aid, p in PERSONAS.items():
        rows = []
        for m in p.menu:
            a = action_for(aid, m.code)
            rows.append({"code": m.code, "description": m.description, "action": a.kind,
                         "available": a.kind != "unsupported", "needs_project": a.kind in NEEDS_PROJECT,
                         "needs_target": a.needs_target, "needs_instructions": a.needs_instructions,
                         "default_target": a.target, "note": a.note})
        out[aid] = rows
    return out


async def run_menu(svc, agent_id: str, code: str, project_id: str | None, target: str | None,
                   instructions: str | None, template_id: str | None = None):
    """Returns ("artifact", Artifact) | ("template", (row, lint)) | ("review", dict)."""
    act = action_for(agent_id, code)
    item = PERSONAS[agent_id].menu_item(code)
    if act.kind == "unsupported":
        raise MenuError(501, act.note or "Not available in this backend")
    if act.kind in NEEDS_PROJECT and not project_id:
        raise MenuError(422, f"{code} works on a project: send project_id")
    if act.needs_target and not target:
        raise MenuError(422, f"{code} needs a target ({act.note})" if act.note else f"{code} needs a target")
    if act.needs_instructions and not instructions:
        raise MenuError(422, f"{code} needs instructions: say what should change")
    target = target or act.target

    if act.kind == "stage":
        return "artifact", await svc.run_stage(project_id, target, template_id=template_id,
                                               instructions=instructions)
    if act.kind == "create_or_update":
        from ..db import latest_artifact
        with svc.db.session() as s:
            exists = latest_artifact(s, project_id, target) is not None
        return "artifact", await svc.run_stage(project_id, target, template_id=template_id,
                                               instructions=instructions, update=exists and bool(instructions))
    if act.kind == "update":
        if target.startswith("doc:"):
            return "artifact", await svc.fill_template(project_id, target.removeprefix("doc:"), instructions,
                                                       agent_id)
        stage = act.target
        if code.upper() == "REFINE":
            instructions = f"Refine story {target} only: its acceptance criteria, risk and boundaries. " + (
                instructions or "")
        elif target != stage:
            from .stages import STAGES
            if target not in STAGES:
                raise MenuError(422, f"Unknown stage '{target}'")
            stage = target
        return "artifact", await svc.run_stage(project_id, stage, template_id=template_id,
                                               instructions=instructions, update=True)
    if act.kind == "validate":
        if agent_id == "dev":
            target = f"dev:{target}"
        return "artifact", await svc.validate_artifact(project_id, target, agent_id, focus=instructions)
    if act.kind == "task":
        return "artifact", await svc.run_task(project_id, agent_id, item, instructions)
    if act.kind == "build":
        return "artifact", await svc.implement_story(project_id, target, instructions=instructions)
    if act.kind == "tests":
        return "artifact", await svc.implement_story(project_id, target, instructions=instructions, tests_only=True)
    if act.kind == "extend":
        return "template", await svc.extend_template(target, instructions)
    if act.kind == "review_template":
        return "review", await svc.review_template(target)
    if act.kind == "fill":
        return "artifact", await svc.fill_template(project_id, target, instructions)
    raise MenuError(501, f"Unhandled action {act.kind}")

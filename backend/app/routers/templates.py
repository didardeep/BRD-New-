"""The template library and Tess, the Template Steward.

Upload a format your team already uses (.docx, .md, .txt): a file that is already a BMad template is kept as
written; anything else Tess converts. Upload with `template_id` set to a shipped id (brief, prd,
architecture-spine, ticket) to replace that template for every project, or name the template in a run.
"""
from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile

from ..bmad import templates as lib
from ..bmad.personas import PERSONAS
from ..bmad.pipeline import PipelineService, TemplateRejected
from ..config import Settings
from ..db import Template
from ..ingest import ALLOWED_EXT, IngestError, extract_text
from ..schemas import ArtifactOut, ExtendIn, FillIn, TemplateOut, TemplateSaved

router = APIRouter(prefix="/api")


def service(request: Request) -> PipelineService:
    return request.app.state.pipeline


def settings_dep(request: Request) -> Settings:
    return request.app.state.settings


def template_out(t: Template) -> TemplateOut:
    return TemplateOut(uid=t.id, template_id=t.template_id, extends=t.extends, description=t.description,
                       agent=t.agent, source_filename=t.source_filename, content=t.content,
                       assumptions=t.assumptions or [], open_questions=t.open_questions or [],
                       created_at=t.created_at)


def _rejected(e: TemplateRejected) -> HTTPException:
    return HTTPException(422, {"message": str(e), "lint": e.findings})


@router.get("/templates")
def list_templates(svc: PipelineService = Depends(service)):
    """Shipped and uploaded templates. `active` marks the file that wins for its id (uploads first, newest)."""
    with svc.db.session() as s:
        return lib.library(s)


@router.get("/templates/{template_id}")
def get_template(template_id: str, svc: PipelineService = Depends(service)):
    """The template as the agents will read it: the winning file plus every extension, with lint."""
    with svc.db.session() as s:
        r = lib.resolve(s, template_id)
    if r is None:
        raise HTTPException(404, f"Template '{template_id}' is not in the library")
    return {"template_id": r.template_id, "source": r.source, "uid": r.uid, "content": r.content,
            "extensions": r.extensions, "lint": lib.lint(r.content) if r.source == "uploaded" else []}


@router.post("/templates/upload", status_code=201, response_model=TemplateSaved)
async def upload_template(file: UploadFile = File(...),
                          template_id: str | None = Form(default=None,
                                                         description="Template id; a shipped id replaces it"),
                          agent: str | None = Form(default=None, description="Agent who fills it: "
                                                   + ", ".join(PERSONAS)),
                          convert: bool | None = Form(default=None, description="Force (true) or skip (false) "
                                                      "Tess's conversion; default: convert unless the file is "
                                                      "already a BMad template"),
                          svc: PipelineService = Depends(service), settings: Settings = Depends(settings_dep)):
    filename = Path(file.filename or "").name
    if not filename.lower().endswith(ALLOWED_EXT):
        raise HTTPException(415, f"Upload a {', '.join(ALLOWED_EXT)} file")
    if template_id and not lib.KEBAB.match(template_id):
        raise HTTPException(422, "template_id must be kebab-case, e.g. 'house-brd'")
    if agent and agent not in PERSONAS:
        raise HTTPException(422, f"Unknown agent '{agent}'")
    raw = await file.read(settings.max_upload_bytes + 1)
    if len(raw) > settings.max_upload_bytes:
        raise HTTPException(413, "The file is too large")
    try:
        text = extract_text(filename, raw)
    except IngestError as e:
        raise HTTPException(422, str(e)) from None
    if filename.lower().endswith(".docx") and convert is False:
        raise HTTPException(422, "A Word file has no BMad frontmatter, so it must be converted")
    try:
        row, findings, converted = await svc.import_template(filename, text, template_id=template_id, agent=agent,
                                                             convert=convert)
    except TemplateRejected as e:
        raise _rejected(e) from None
    return TemplateSaved(template=template_out(row), converted=converted, lint=findings)


@router.post("/templates/{template_id}/extend", status_code=201, response_model=TemplateSaved)
async def extend_template(template_id: str, body: ExtendIn, svc: PipelineService = Depends(service)):
    """Tess writes an `extends:` file with the team's rules; the template itself is not copied."""
    row, findings = await svc.extend_template(template_id, body.rules)
    return TemplateSaved(template=template_out(row), converted=True, lint=findings)


@router.post("/templates/{template_id}/validate")
async def validate_template(template_id: str, svc: PipelineService = Depends(service)):
    """Lint (certain) plus Tess's review (judgement). The template does not change."""
    return await svc.review_template(template_id)


@router.get("/templates/files/{uid}", response_model=TemplateOut)
def get_template_file(uid: str, svc: PipelineService = Depends(service)):
    with svc.db.session() as s:
        t = s.get(Template, uid)
        if t is None:
            raise HTTPException(404, "No such uploaded template")
        return template_out(t)


@router.delete("/templates/files/{uid}", status_code=204)
def delete_template_file(uid: str, svc: PipelineService = Depends(service)):
    """Remove one uploaded file; a shipped template with the same id becomes active again."""
    with svc.db.session() as s:
        t = s.get(Template, uid)
        if t is None:
            raise HTTPException(404, "No such uploaded template")
        s.delete(t)
        s.commit()


@router.post("/projects/{project_id}/templates/{template_id}/fill", response_model=ArtifactOut)
async def fill_template(project_id: str, template_id: str, body: FillIn | None = None,
                        svc: PipelineService = Depends(service)):
    """Write the project's document from any template (artifact stage `doc:<template_id>`), by the agent the
    template names, else Tess."""
    body = body or FillIn()
    if body.agent and body.agent not in PERSONAS:
        raise HTTPException(422, f"Unknown agent '{body.agent}'")
    return await svc.fill_template(project_id, template_id, body.instructions, body.agent)

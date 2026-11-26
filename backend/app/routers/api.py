"""Projects, BMad pipeline runs, artifacts, agent chat and story implementation."""
from __future__ import annotations

import io
import json
import re
import zipfile
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select

from ..bmad.personas import PERSONAS
from ..bmad.pipeline import PipelineService
from ..bmad.stages import STAGES
from ..config import Settings
from ..db import Artifact, Project, Run, latest_artifacts
from ..ingest import ALLOWED_EXT, IngestError, extract_text
from ..bmad.actions import MenuError, menu_table, run_menu
from ..schemas import (ArtifactOut, ChatIn, ChatOut, MenuRunIn, ProjectCreate, ProjectDetail, ProjectImport,
                       ProjectOut, RunCreate, RunOut, StageRunIn)

router = APIRouter(prefix="/api")


def service(request: Request) -> PipelineService:
    return request.app.state.pipeline


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def _project_out(p: Project) -> ProjectOut:
    return ProjectOut(id=p.id, name=p.name, source_filename=p.source_filename, brd_chars=len(p.brd_text),
                      created_at=p.created_at, updated_at=p.updated_at)


def _create(svc: PipelineService, settings: Settings, name: str, text: str, source: str | None) -> ProjectOut:
    text = text.strip()
    if not text:
        raise HTTPException(422, "The BRD is empty")
    if len(text) > settings.max_brd_chars:
        raise HTTPException(413, f"The BRD is {len(text):,} characters; the limit is {settings.max_brd_chars:,}")
    with svc.db.session() as s:
        p = Project(name=name.strip(), brd_text=text, source_filename=source)
        s.add(p)
        s.commit()
        return _project_out(p)


# ---- reference ---------------------------------------------------------------------------------

@router.get("/llm/status")
def llm_status(request: Request):
    llm = request.app.state.llm
    return llm.status() if hasattr(llm, "status") else {"configured": True}


@router.get("/agents")
def list_agents():
    """The BMad agents, loaded from their customize.toml, with what each menu code does here."""
    menus = menu_table()
    return [{**p.public(), "menu": menus[aid]} for aid, p in PERSONAS.items()]


@router.post("/agents/{agent_id}/menu/{code}")
async def run_agent_menu(agent_id: str, code: str, body: MenuRunIn, svc: PipelineService = Depends(service)):
    """Run one of an agent's BMad menu codes (e.g. pm/VALIDATE, po/REPLAN, dev/BUILD, templates/FILL)."""
    if agent_id not in PERSONAS:
        raise HTTPException(404, f"Unknown agent '{agent_id}'")
    try:
        kind, result = await run_menu(svc, agent_id, code, body.project_id, body.target, body.instructions,
                                      body.template_id)
    except MenuError as e:
        raise HTTPException(e.status, str(e)) from None
    except ValueError as e:
        raise HTTPException(422, str(e)) from None
    if kind == "artifact":
        return {"kind": kind, "artifact": ArtifactOut.model_validate(result)}
    if kind == "template":
        row, lint = result
        from .templates import template_out
        return {"kind": kind, "template": template_out(row), "lint": lint}
    return {"kind": kind, "review": result}


@router.get("/stages")
def list_stages():
    return [{**s.public(), "agent_name": PERSONAS[s.agent].name} for s in STAGES.values()]


# ---- projects ----------------------------------------------------------------------------------

@router.post("/projects", status_code=201, response_model=ProjectOut)
def create_project(body: ProjectCreate, svc: PipelineService = Depends(service),
                   settings: Settings = Depends(get_settings)):
    return _create(svc, settings, body.name, body.brd_text, None)


@router.post("/projects/upload", status_code=201, response_model=ProjectOut)
async def upload_project(file: UploadFile = File(...), name: str | None = Form(default=None),
                         svc: PipelineService = Depends(service), settings: Settings = Depends(get_settings)):
    filename = Path(file.filename or "").name
    if not filename.lower().endswith(ALLOWED_EXT):
        raise HTTPException(415, f"Upload a {', '.join(ALLOWED_EXT)} file")
    raw = await file.read(settings.max_upload_bytes + 1)
    if len(raw) > settings.max_upload_bytes:
        raise HTTPException(413, "The file is too large")
    try:
        text = extract_text(filename, raw)
    except IngestError as e:
        raise HTTPException(422, str(e)) from None
    return _create(svc, settings, name or Path(filename).stem, text, filename)


@router.get("/brd-outputs")
def list_brd_outputs(settings: Settings = Depends(get_settings)):
    """BRDs the Flask studio has generated, newest first, ready for /projects/import."""
    d = settings.brd_outputs_dir
    if not d.is_dir():
        return []
    files = [f for f in d.glob("*.docx") if not f.name.startswith(("~$", "_"))]
    files.sort(key=lambda f: f.stat().st_mtime, reverse=True)
    return [{"filename": f.name, "bytes": f.stat().st_size} for f in files]


@router.post("/projects/import", status_code=201, response_model=ProjectOut)
def import_project(body: ProjectImport, svc: PipelineService = Depends(service),
                   settings: Settings = Depends(get_settings)):
    filename = Path(body.filename).name
    path = (settings.brd_outputs_dir / filename).resolve()
    if (filename != body.filename or not filename.lower().endswith(".docx")
            or path.parent != settings.brd_outputs_dir.resolve() or not path.is_file()):
        raise HTTPException(404, "No such BRD in the outputs folder")
    try:
        text = extract_text(filename, path.read_bytes())
    except IngestError as e:
        raise HTTPException(422, str(e)) from None
    default_name = re.sub(r"_v\d+_\d+.*$", "", path.stem.removeprefix("BRD_")).replace("_", " ").strip()
    return _create(svc, settings, body.name or default_name or path.stem, text, filename)


@router.get("/projects", response_model=list[ProjectOut])
def list_projects(svc: PipelineService = Depends(service)):
    with svc.db.session() as s:
        return [_project_out(p) for p in s.scalars(select(Project).order_by(Project.created_at.desc()))]


@router.get("/projects/{project_id}", response_model=ProjectDetail)
def get_project(project_id: str, svc: PipelineService = Depends(service)):
    with svc.db.session() as s:
        p = s.get(Project, project_id)
        if p is None:
            raise HTTPException(404, "Project not found")
        stages = {k: {"version": a.version, "status": a.status, "agent": a.agent, "created_at": a.created_at}
                  for k, a in latest_artifacts(s, project_id).items()}
        return ProjectDetail(**_project_out(p).model_dump(), brd_text=p.brd_text, stages=stages)


@router.delete("/projects/{project_id}", status_code=204)
def delete_project(project_id: str, svc: PipelineService = Depends(service)):
    with svc.db.session() as s:
        p = s.get(Project, project_id)
        if p is None:
            raise HTTPException(404, "Project not found")
        if s.scalars(select(Run).where(Run.project_id == project_id, Run.status.in_(("queued", "running")))).first():
            raise HTTPException(409, "A run is in progress for this project")
        s.delete(p)
        s.commit()


# ---- runs --------------------------------------------------------------------------------------

@router.post("/projects/{project_id}/runs", status_code=202, response_model=RunOut)
async def start_run(project_id: str, body: RunCreate | None = None, svc: PipelineService = Depends(service)):
    # async on purpose: the run is scheduled on the event loop, which a threadpool endpoint doesn't have
    try:
        return svc.start_run(project_id, body.stages if body else None, body.templates if body else None)
    except KeyError as e:
        raise HTTPException(422, f"Unknown stage: {e.args[0]}") from None
    except ValueError as e:
        raise HTTPException(422, str(e)) from None
    except RuntimeError as e:
        raise HTTPException(409, str(e)) from None


@router.get("/projects/{project_id}/runs", response_model=list[RunOut])
def list_runs(project_id: str, svc: PipelineService = Depends(service)):
    with svc.db.session() as s:
        return s.scalars(select(Run).where(Run.project_id == project_id).order_by(Run.created_at.desc())).all()


@router.get("/runs/{run_id}", response_model=RunOut)
def get_run(run_id: str, svc: PipelineService = Depends(service)):
    with svc.db.session() as s:
        run = s.get(Run, run_id)
        if run is None:
            raise HTTPException(404, "Run not found")
        return run


@router.post("/projects/{project_id}/stages/{stage_id}", response_model=ArtifactOut)
async def run_stage_now(project_id: str, stage_id: str, body: StageRunIn | None = None,
                        svc: PipelineService = Depends(service)):
    """Run one stage and wait for it, as a new version. Its inputs must already exist. With `update`, the agent
    revises the latest version per `instructions` (BMad's UPDATE intent); `template_id` picks the template."""
    if stage_id not in STAGES:
        raise HTTPException(404, f"Unknown stage '{stage_id}'")
    body = body or StageRunIn()
    try:
        return await svc.run_stage(project_id, stage_id, template_id=body.template_id,
                                   instructions=body.instructions, update=body.update)
    except ValueError as e:
        raise HTTPException(422, str(e)) from None


# ---- artifacts ---------------------------------------------------------------------------------

@router.get("/projects/{project_id}/artifacts", response_model=list[ArtifactOut])
def list_artifacts(project_id: str, svc: PipelineService = Depends(service)):
    """The latest version of every stage's artifact."""
    with svc.db.session() as s:
        if s.get(Project, project_id) is None:
            raise HTTPException(404, "Project not found")
        return list(latest_artifacts(s, project_id).values())


@router.get("/projects/{project_id}/artifacts/{stage}", response_model=ArtifactOut)
def get_artifact(project_id: str, stage: str, version: int | None = None, svc: PipelineService = Depends(service)):
    with svc.db.session() as s:
        q = select(Artifact).where(Artifact.project_id == project_id, Artifact.stage == stage)
        q = q.where(Artifact.version == version) if version else q.order_by(Artifact.version.desc())
        art = s.scalars(q.limit(1)).first()
        if art is None:
            raise HTTPException(404, "No such artifact")
        return art


@router.get("/projects/{project_id}/export")
def export_project(project_id: str, svc: PipelineService = Depends(service)):
    """Every latest artifact as a zip laid out like a BMad output folder."""
    with svc.db.session() as s:
        p = s.get(Project, project_id)
        if p is None:
            raise HTTPException(404, "Project not found")
        arts = latest_artifacts(s, project_id)
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("BRD.md", p.brd_text)
            for stage, a in arts.items():
                folder = stage.replace(":", "-")
                for fname, body in a.documents.items():
                    z.writestr(f"{folder}/{fname}", body)
                z.writestr(f"{folder}/_meta.json", json.dumps(
                    {"agent": a.agent, "version": a.version, "status": a.status, "model": a.model,
                     "assumptions": a.assumptions, "open_questions": a.open_questions, "data": a.data},
                    indent=2, ensure_ascii=False, default=str))
        slug = re.sub(r"[^A-Za-z0-9]+", "-", p.name).strip("-")[:60] or "project"
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/zip",
                             headers={"Content-Disposition": f'attachment; filename="bmad-{slug}.zip"'})


# ---- agents at work ----------------------------------------------------------------------------

@router.post("/projects/{project_id}/stories/{story_id}/implement", response_model=ArtifactOut)
async def implement_story(project_id: str, story_id: str, svc: PipelineService = Depends(service)):
    """Amelia (dev) writes the code and tests for one story from the epics stage."""
    return await svc.implement_story(project_id, story_id)


@router.post("/projects/{project_id}/agents/{agent_id}/chat", response_model=ChatOut)
async def chat(project_id: str, agent_id: str, body: ChatIn, svc: PipelineService = Depends(service)):
    if agent_id not in PERSONAS:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"Unknown agent '{agent_id}'")
    res = await svc.chat(project_id, agent_id, body.message, [t.model_dump() for t in body.history])
    p = PERSONAS[agent_id]
    return ChatOut(agent=agent_id, name=p.name, answer=res.text, model=res.model)

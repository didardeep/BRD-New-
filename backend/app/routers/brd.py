"""The studio page's BRD chat: draft (Mary, BMad Analyst), revise, flowcharts (Winston, BMad Architect), and a
hand-off that turns the finished BRD into a BMad project and runs the agent pipeline on it."""
from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from pydantic import BaseModel, Field

from ..brd_writer import QUESTION_IDS, BrdWriter
from ..db import Project
from ..ingest import SOURCE_EXT, IngestError, extract_source_text

router = APIRouter(prefix="/api/brd", tags=["brd"])


def writer(request: Request) -> BrdWriter:
    return request.app.state.brd_writer


class SectionIn(BaseModel):
    id: str
    no: str = ""
    name: str = ""
    html: str = Field(default="", max_length=60_000)


class QuestionIn(BaseModel):
    id: str
    text: str = ""


class ReviseIn(BaseModel):
    instruction: str = Field(min_length=1, max_length=8_000)
    projectName: str = ""
    domain: str = ""
    sections: list[SectionIn] = Field(default_factory=list, max_length=40)
    fr: list[list[str]] = Field(default_factory=list, max_length=200)
    answers: dict[str, Any] = Field(default_factory=dict)
    questions: list[QuestionIn] = Field(default_factory=list, max_length=10)


class FlowIn(BaseModel):
    instruction: str = Field(min_length=1, max_length=8_000)
    title: str | None = Field(default=None, max_length=200)
    flow: dict | None = None
    context: str = Field(default="", max_length=60_000)


class HandoffIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    brd_text: str = Field(min_length=1, max_length=200_000)
    run: bool = True
    stages: list[str] | None = None


@router.post("/draft")
async def draft(request: Request, brief: str = Form(default=""), domain: str = Form(default=""),
                file: UploadFile | None = File(default=None)):
    """Draft a BRD in the house template from a typed brief and/or an uploaded RFP / notes
    (.docx, .pdf, .xlsx, .md, .txt)."""
    settings = request.app.state.settings
    brief = brief.strip()[:20_000]
    source_name = source_text = None
    if file is not None and file.filename:
        source_name = Path(file.filename).name
        if not source_name.lower().endswith(SOURCE_EXT):
            raise HTTPException(415, f"Upload one of: {', '.join(SOURCE_EXT)}")
        raw = await file.read(settings.max_upload_bytes + 1)
        if len(raw) > settings.max_upload_bytes:
            raise HTTPException(413, "The file is too large")
        try:
            source_text = extract_source_text(source_name, raw)
        except IngestError as e:
            raise HTTPException(422, str(e)) from None
    if not brief and not source_text:
        raise HTTPException(422, "Describe the project or attach a document")
    if len(brief) < 15 and not source_text:
        raise HTTPException(422, "Tell me a bit more about the project (a sentence or two)")
    dom = domain.strip()
    dom = None if not dom or dom.lower() == "auto-detect" else dom
    return await writer(request).draft(brief, source_name, source_text, dom)


@router.post("/revise")
async def revise(body: ReviseIn, request: Request):
    """Apply a plain-language change request to the BRD; returns only what changed."""
    brd = {
        "projectName": body.projectName,
        "domain": body.domain,
        "sections": [s.model_dump() for s in body.sections if s.id != "fr"],
        "functional_requirements": [{"id": r[0], "requirement": r[1] if len(r) > 1 else "",
                                     "actor": r[2] if len(r) > 2 else "", "priority": r[3] if len(r) > 3 else ""}
                                    for r in body.fr if r],
        "questions": [{"id": q.id, "question": q.text, "answer": body.answers.get(q.id)}
                      for q in body.questions if q.id in QUESTION_IDS],
    }
    return await writer(request).revise(brd, body.instruction)


@router.post("/flow")
async def flow(body: FlowIn, request: Request):
    """Draw a flowchart from a process description, or apply a change to an existing one."""
    return await writer(request).flow(body.instruction, body.title, body.flow, body.context)


@router.post("/handoff", status_code=201)
async def handoff(body: HandoffIn, request: Request):
    """Save the BRD as a BMad project and (by default) start the agent pipeline on it:
    brief (Mary) → PRD (John) → UX (Sally) → architecture (Winston) → epics & stories (Sofia)."""
    svc = request.app.state.pipeline
    with svc.db.session() as s:
        p = Project(name=body.name.strip(), brd_text=body.brd_text.strip(), source_filename="BRD Studio chat")
        s.add(p)
        s.commit()
        project_id = p.id
    out: dict[str, Any] = {"project_id": project_id, "run": None}
    if body.run:
        stages = body.stages or ["brief", "prd", "ux", "architecture", "epics"]
        try:
            run = svc.start_run(project_id, stages, None)
        except (KeyError, ValueError) as e:
            raise HTTPException(422, str(e)) from None
        except RuntimeError as e:
            raise HTTPException(409, str(e)) from None
        out["run"] = {"id": run.id, "stages": run.stages, "status": run.status}
    return out

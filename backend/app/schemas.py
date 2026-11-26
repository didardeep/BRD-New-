"""Request and response models."""
from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    brd_text: str = Field(min_length=1)


class ProjectImport(BaseModel):
    filename: str = Field(min_length=1, max_length=300, description="A .docx file in the studio's outputs/ folder")
    name: str | None = Field(default=None, max_length=200)


class ProjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    source_filename: str | None
    brd_chars: int
    created_at: datetime
    updated_at: datetime


class ProjectDetail(ProjectOut):
    brd_text: str
    stages: dict[str, dict]  # stage -> {version, status, agent, created_at}


class RunCreate(BaseModel):
    stages: list[str] | None = Field(default=None, description="Stages to run; their dependencies are added. "
                                                               "Omit for the whole pipeline.")
    templates: dict[str, str] = Field(default_factory=dict,
                                      description="stage -> template id to use instead of the stage's default")


class StageRunIn(BaseModel):
    template_id: str | None = None
    instructions: str | None = Field(default=None, max_length=8_000)
    update: bool = Field(default=False, description="UPDATE the latest artifact instead of creating anew")


class MenuRunIn(BaseModel):
    project_id: str | None = None
    target: str | None = Field(default=None, description="stage, story id or template id, per the menu item")
    instructions: str | None = Field(default=None, max_length=8_000)
    template_id: str | None = Field(default=None, description="for CREATE-type codes: the template to use")


class TemplateOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    uid: str
    template_id: str | None
    extends: str | None
    description: str
    agent: str | None
    source_filename: str | None
    content: str
    assumptions: list[str]
    open_questions: list[str]
    created_at: datetime


class TemplateSaved(BaseModel):
    template: TemplateOut
    converted: bool
    lint: list[dict]


class ExtendIn(BaseModel):
    rules: str = Field(min_length=1, max_length=8_000)


class FillIn(BaseModel):
    instructions: str | None = Field(default=None, max_length=8_000)
    agent: str | None = None


class RunOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    project_id: str
    status: str
    stages: list[str]
    stage_status: dict[str, str]
    current_stage: str | None
    templates: dict[str, str] = {}
    error: str | None
    created_at: datetime
    finished_at: datetime | None


class ArtifactOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    project_id: str
    run_id: str | None
    stage: str
    agent: str
    version: int
    status: str
    documents: dict[str, str]
    data: dict
    assumptions: list[str]
    open_questions: list[str]
    model: str | None
    created_at: datetime


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=20_000)


class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=8_000)
    history: list[ChatTurn] = Field(default_factory=list, max_length=40)


class ChatOut(BaseModel):
    agent: str
    name: str
    answer: str
    model: str


class BuildPlanIn(BaseModel):
    brd: str = ""


class BuildPlanAskIn(BaseModel):
    brd: str = ""
    question: str = ""
    plan: dict | None = None

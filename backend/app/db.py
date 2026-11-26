"""SQLite persistence: projects (a BRD), runs (a pipeline execution) and versioned artifacts per stage."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, Text, create_engine, func, select
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column, relationship, sessionmaker


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _id() -> str:
    return uuid.uuid4().hex


class Base(DeclarativeBase):
    pass


class Project(Base):
    __tablename__ = "projects"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_id)
    name: Mapped[str] = mapped_column(String(200))
    brd_text: Mapped[str] = mapped_column(Text)
    source_filename: Mapped[str | None] = mapped_column(String(300), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, onupdate=_now)

    runs: Mapped[list["Run"]] = relationship(back_populates="project", cascade="all, delete-orphan")
    artifacts: Mapped[list["Artifact"]] = relationship(back_populates="project", cascade="all, delete-orphan")


class Run(Base):
    __tablename__ = "runs"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_id)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(20), default="queued")  # queued|running|completed|failed
    stages: Mapped[list] = mapped_column(JSON)
    stage_status: Mapped[dict] = mapped_column(JSON, default=dict)     # stage -> pending|running|done|failed|skipped
    current_stage: Mapped[str | None] = mapped_column(String(40), nullable=True)
    templates: Mapped[dict] = mapped_column(JSON, default=dict)        # stage -> template id chosen for this run
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    project: Mapped[Project] = relationship(back_populates="runs")


class Artifact(Base):
    __tablename__ = "artifacts"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_id)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    run_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    stage: Mapped[str] = mapped_column(String(60), index=True)
    agent: Mapped[str] = mapped_column(String(40))
    version: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(20))
    documents: Mapped[dict] = mapped_column(JSON, default=dict)
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    assumptions: Mapped[list] = mapped_column(JSON, default=list)
    open_questions: Mapped[list] = mapped_column(JSON, default=list)
    model: Mapped[str | None] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)

    project: Mapped[Project] = relationship(back_populates="artifacts")

    def as_input(self) -> dict:
        return {"documents": self.documents or {}, "data": self.data or {}}


class Template(Base):
    """An uploaded document template, or an extension of one (`extends` set)."""
    __tablename__ = "templates"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=_id)
    template_id: Mapped[str | None] = mapped_column(String(100), index=True, nullable=True)
    extends: Mapped[str | None] = mapped_column(String(100), index=True, nullable=True)
    description: Mapped[str] = mapped_column(String(300), default="")
    agent: Mapped[str | None] = mapped_column(String(40), nullable=True)  # short agent id that fills it
    content: Mapped[str] = mapped_column(Text)
    source_filename: Mapped[str | None] = mapped_column(String(300), nullable=True)
    assumptions: Mapped[list] = mapped_column(JSON, default=list)
    open_questions: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class Database:
    def __init__(self, url: str):
        if url.startswith("sqlite:///"):
            Path(url.removeprefix("sqlite:///")).parent.mkdir(parents=True, exist_ok=True)
        self.engine = create_engine(url, connect_args={"check_same_thread": False} if url.startswith("sqlite") else {})
        self.SessionLocal = sessionmaker(self.engine, expire_on_commit=False)
        Base.metadata.create_all(self.engine)

    def session(self) -> Session:
        return self.SessionLocal()

    def mark_interrupted_runs(self) -> int:
        """Runs left 'running' by a previous process can never finish; say so instead of leaving them hanging."""
        with self.session() as s:
            stale = s.scalars(select(Run).where(Run.status.in_(("queued", "running")))).all()
            for r in stale:
                r.status, r.error, r.finished_at = "failed", "Interrupted: the server restarted during this run", _now()
            s.commit()
            return len(stale)


def latest_artifact(s: Session, project_id: str, stage: str) -> Artifact | None:
    return s.scalars(select(Artifact).where(Artifact.project_id == project_id, Artifact.stage == stage)
                     .order_by(Artifact.version.desc()).limit(1)).first()


def latest_artifacts(s: Session, project_id: str) -> dict[str, Artifact]:
    out: dict[str, Artifact] = {}
    for a in s.scalars(select(Artifact).where(Artifact.project_id == project_id).order_by(Artifact.version)):
        out[a.stage] = a
    return out


def next_version(s: Session, project_id: str, stage: str) -> int:
    v = s.scalar(select(func.max(Artifact.version)).where(Artifact.project_id == project_id, Artifact.stage == stage))
    return (v or 0) + 1

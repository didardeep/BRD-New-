"""FastAPI backend: BRD -> BMad Method agents (Mary, John, Sally, Winston, Sofia, Amelia) on Gemini.

Run from the backend/ folder:
    uvicorn app.main:app --reload --port 8000
API docs at http://127.0.0.1:8000/docs ; the studio's prototype page at http://127.0.0.1:8000/
"""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .bmad.pipeline import PipelineService, StageInputMissing
from .brd_writer import BrdWriter
from .config import Settings, get_settings
from .db import Database
from .llm import GeminiClient, LLMError, LLMUnavailable
from .routers import api, brd, buildplan, templates

log = logging.getLogger("bmad")


def create_app(settings: Settings | None = None, llm=None) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.settings = settings
        app.state.db = Database(settings.database_url)
        n = app.state.db.mark_interrupted_runs()
        if n:
            log.warning("Marked %d unfinished run(s) from a previous process as failed", n)
        app.state.llm = llm or GeminiClient(settings.api_keys, settings.gemini_model, settings.fallback_models,
                                            base_url=settings.gemini_base_url, timeout_s=settings.gemini_timeout_s,
                                            max_wait_s=settings.gemini_max_wait_s)
        if not getattr(app.state.llm, "configured", True):
            log.warning("GEMINI_API_KEYS is empty: agent endpoints will answer 503 until keys are set")
        app.state.pipeline = PipelineService(app.state.db, app.state.llm)
        app.state.brd_writer = BrdWriter(app.state.llm)
        yield
        await app.state.pipeline.shutdown()
        app.state.db.engine.dispose()

    app = FastAPI(title="BRD Studio — BMad agents API", version="0.1.0", lifespan=lifespan)
    app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origin_list, allow_methods=["*"],
                       allow_headers=["*"])

    @app.exception_handler(LLMUnavailable)
    async def _unavailable(_: Request, e: LLMUnavailable):
        return JSONResponse({"detail": str(e)}, status_code=503)

    @app.exception_handler(LLMError)
    async def _llm_error(_: Request, e: LLMError):
        return JSONResponse({"detail": str(e)}, status_code=502)

    @app.exception_handler(StageInputMissing)
    async def _missing(_: Request, e: StageInputMissing):
        return JSONResponse({"detail": str(e)}, status_code=409)

    @app.exception_handler(LookupError)
    async def _not_found(_: Request, e: LookupError):
        return JSONResponse({"detail": str(e.args[0]) if e.args else "Not found"}, status_code=404)

    @app.get("/api/health")
    def health():
        return {"status": "ok"}

    app.include_router(api.router)
    app.include_router(brd.router)
    app.include_router(buildplan.router)
    app.include_router(templates.router)

    page = settings.studio_dir / "templates" / "prototype.html"
    static = settings.studio_dir / "static"
    if page.is_file() and static.is_dir():
        app.mount("/static", StaticFiles(directory=static), name="static")

        @app.get("/", include_in_schema=False)
        def prototype():
            return FileResponse(page, headers={"Cache-Control": "no-store"})

    return app


logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
app = create_app()

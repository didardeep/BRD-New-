"""Drop-in replacements for prototype_demo.py's endpoints, so static/buildplan.js works unchanged.

Same contract as the Flask version: errors are {"error": ...}, 501 when no model is configured
(the page then falls back to its rule-based planner), 502 when the model call fails.
"""
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from ..llm import LLMError, LLMUnavailable
from ..schemas import BuildPlanAskIn, BuildPlanIn

router = APIRouter(prefix="/api/build-plan")
MAX_BRD_CHARS = 60_000


def _err(code: int, msg: str) -> JSONResponse:
    return JSONResponse({"error": msg}, status_code=code)


def _configured(request: Request) -> bool:
    return getattr(request.app.state.llm, "configured", True)


@router.post("")
async def build_plan(body: BuildPlanIn, request: Request):
    if not _configured(request):
        return _err(501, "Gemini is not configured")
    brd = body.brd[:MAX_BRD_CHARS]
    if not brd.strip():
        return _err(400, "No BRD text was sent")
    try:
        plan, model = await request.app.state.pipeline.quick_build_plan(brd)
    except (LLMError, LLMUnavailable) as e:
        return _err(502, str(e))
    return {"plan": plan, "model": model}


@router.post("/ask")
async def build_plan_ask(body: BuildPlanAskIn, request: Request):
    if not _configured(request):
        return _err(501, "Gemini is not configured")
    question = body.question[:2000].strip()
    if not question:
        return _err(400, "No question was sent")
    try:
        out, model = await request.app.state.pipeline.ask_build_plan(body.brd[:MAX_BRD_CHARS], body.plan or {},
                                                                      question)
    except (LLMError, LLMUnavailable) as e:
        return _err(502, str(e))
    new_plan = out.get("plan") if isinstance(out.get("plan"), dict) else None
    return {"answer": str(out.get("answer", "")), "plan": new_plan, "model": model}

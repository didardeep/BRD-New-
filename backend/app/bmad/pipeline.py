"""Runs BMad agents against the LLM and stores what each produces."""
from __future__ import annotations

import asyncio
import json
import logging
import posixpath
from datetime import datetime, timezone
from typing import Any, Callable, Protocol

from sqlalchemy import select

from ..db import Artifact, Database, Project, Run, Template, latest_artifact, latest_artifacts, next_version
from ..llm import LLMError, LLMResult, LLMUnavailable
from . import template_agent as tess
from . import templates as lib
from .personas import PERSONAS, SKILL_IDS, MenuItem
from .stages import (PLAN_RULES, PLAN_SCHEMA, STAGES, Stage, build_dev_prompt, build_prompt, build_task_prompt,
                     build_validate_prompt, render_epics_markdown, resolve_order)

log = logging.getLogger(__name__)

STATUSES = ("complete", "partial", "blocked")
MAX_CHAT_CONTEXT = 150_000
PLANNING_TARGETS = ("brief", "prd", "architecture", "epics")


class LLM(Protocol):
    async def generate(self, prompt: str, *, system: str | None = None, json_mode: bool = False,
                       temperature: float = 0.4, max_output_tokens: int | None = None,
                       history: list[dict] | None = None) -> LLMResult: ...


class StageInputMissing(LookupError):
    pass


class TemplateRejected(ValueError):
    """An uploaded template that fails the BMad template checks."""

    def __init__(self, message: str, findings: list[dict]):
        super().__init__(message)
        self.findings = findings


def _strs(v: Any) -> list[str]:
    return [str(x) for x in v if str(x).strip()] if isinstance(v, list) else []


def safe_relpath(path: str) -> str | None:
    """A model-supplied file path, kept only if it stays inside the output folder."""
    p = posixpath.normpath(str(path).replace("\\", "/")).lstrip("/")
    if not p or p == "." or p.startswith("..") or ":" in p.split("/")[0]:
        return None
    return p


def _envelope(raw: Any, required_docs: tuple[str, ...] = (), any_doc: bool = False) -> dict:
    if not isinstance(raw, dict):
        raise LLMError("The reply is not a JSON object")
    status = raw.get("status") if raw.get("status") in STATUSES else "partial"
    docs_in = raw.get("documents") if isinstance(raw.get("documents"), dict) else {}
    docs = {str(k): v for k, v in docs_in.items() if isinstance(v, str) and v.strip()}
    data = raw.get("data") if isinstance(raw.get("data"), dict) else {}
    if status != "blocked":
        missing = [d for d in required_docs if d not in docs]
        if missing:
            raise LLMError(f"The reply is missing {', '.join(missing)}")
        if any_doc and not docs:
            raise LLMError("The reply contains no document")
    return {"status": status, "documents": docs, "data": data,
            "assumptions": _strs(raw.get("assumptions")), "open_questions": _strs(raw.get("open_questions"))}


def normalize_envelope(raw: Any, stage: Stage) -> dict:
    """Check one stage's JSON reply and coerce it to the stored shape; raise LLMError if it is unusable."""
    env = _envelope(raw, stage.documents)
    data = env["data"]
    if env["status"] != "blocked":
        if stage.id == "epics" and not (isinstance(data.get("epics"), list) and data["epics"]):
            raise LLMError("The reply has no epics in data.epics")
        if stage.id == "build_plan" and not isinstance(data.get("plan"), dict):
            raise LLMError("The reply has no plan object in data.plan")
    if stage.id == "epics" and data.get("epics"):
        env["documents"]["EPICS.md"] = render_epics_markdown(data)
    return env


class PipelineService:
    def __init__(self, db: Database, llm: LLM):
        self.db = db
        self.llm = llm
        self._tasks: set[asyncio.Task] = set()

    # ---- one LLM call with a single repair retry ----------------------------------------------

    async def _ask_json(self, system: str, prompt: str, temperature: float,
                        check: Callable[[Any], Any]) -> tuple[Any, LLMResult]:
        attempt_prompt = prompt
        for attempt in (1, 2):
            res = await self.llm.generate(attempt_prompt, system=system, json_mode=True, temperature=temperature)
            try:
                return check(res.json()), res
            except LLMError as e:
                if attempt == 2:
                    raise
                log.warning("Rejected model reply (%s); asking again", e)
                attempt_prompt = (f"{prompt}\n\nYOUR PREVIOUS REPLY WAS REJECTED: {e}. "
                                  "Return the complete JSON object again, in the required shape.")
        raise AssertionError("unreachable")

    def _store(self, project_id: str, stage_id: str, agent: str, run_id: str | None, env: dict,
               model: str | None) -> Artifact:
        with self.db.session() as s:
            art = Artifact(project_id=project_id, run_id=run_id, stage=stage_id, agent=agent,
                           version=next_version(s, project_id, stage_id), model=model, **env)
            s.add(art)
            s.commit()
            return art

    def _project(self, s, project_id: str) -> Project:
        project = s.get(Project, project_id)
        if project is None:
            raise LookupError("Project not found")
        return project

    @staticmethod
    def _usable(s, project_id: str, stages) -> dict[str, dict]:
        out = {}
        for st in stages:
            art = latest_artifact(s, project_id, st)
            if art is not None and art.status != "blocked":
                out[st] = art.as_input()
        return out

    @staticmethod
    def _all_planning_inputs(s, project_id: str) -> dict[str, dict]:
        return {k: a.as_input() for k, a in latest_artifacts(s, project_id).items()
                if a.status != "blocked" and k in STAGES}

    # ---- templates for a stage ------------------------------------------------------------------

    @staticmethod
    def _stage_templates(s, stage: Stage, template_id: str | None) -> list[tuple[str, str]]:
        tid = template_id or lib.STAGE_DEFAULT_TEMPLATE.get(stage.id)
        if tid is None:
            return []
        if stage.id not in lib.TEMPLATABLE_STAGES:
            raise ValueError(f"Stage '{stage.id}' has a fixed output format and takes no template")
        resolved = lib.resolve(s, tid)
        if resolved is None:
            raise LookupError(f"Template '{tid}' is not in the library")
        return resolved.prompt_blocks()

    # ---- CREATE / UPDATE a stage ----------------------------------------------------------------

    async def run_stage(self, project_id: str, stage_id: str, run_id: str | None = None, *,
                        template_id: str | None = None, instructions: str | None = None,
                        update: bool = False) -> Artifact:
        stage = STAGES[stage_id]
        persona = PERSONAS[stage.agent]
        with self.db.session() as s:
            project = self._project(s, project_id)
            inputs = {}
            for dep in stage.depends_on:
                art = latest_artifact(s, project_id, dep)
                if art is None or art.status == "blocked":
                    raise StageInputMissing(f"Stage '{stage.id}' needs a usable '{dep}' artifact first")
                inputs[dep] = art.as_input()
            current = None
            if update:
                cur = latest_artifact(s, project_id, stage_id)
                if cur is None:
                    raise StageInputMissing(f"There is no '{stage_id}' artifact to update yet")
                current = cur.as_input()
            templates = self._stage_templates(s, stage, template_id)
            prompt = build_prompt(stage, project.brd_text, inputs, project.name, templates=templates,
                                  current=current, instructions=instructions)
            name = project.name

        env, res = await self._ask_json(persona.system_prompt(), prompt, stage.temperature,
                                        lambda raw: normalize_envelope(raw, stage))
        if template_id:
            env["data"] = {**env["data"], "template_id": template_id}
        log.info("Stage %s for %s done by %s via %s (%s)", stage_id, name, persona.name, res.model, res.key_label)
        return self._store(project_id, stage_id, stage.agent, run_id, env, res.model)

    # ---- VALIDATE an artifact (it does not change; the review is its own artifact) ---------------

    async def validate_artifact(self, project_id: str, target: str, agent_id: str,
                                focus: str | None = None) -> Artifact:
        with self.db.session() as s:
            project = self._project(s, project_id)
            art = latest_artifact(s, project_id, target)
            if art is None:
                raise StageInputMissing(f"There is no '{target}' artifact to validate")
            tid = (art.data or {}).get("template_id") or lib.STAGE_DEFAULT_TEMPLATE.get(target)
            if target.startswith("doc:"):
                tid = target.removeprefix("doc:")
            resolved = lib.resolve(s, tid) if tid else None
            blocks = resolved.prompt_blocks() if resolved else []
            planning = target in PLANNING_TARGETS or target.startswith("doc:")
            rubric = lib.guide("rubric-planning.md" if planning else "rubric-general.md")
            if planning:
                rubric += "\n\n" + lib.guide("guidance-planning.md")
            prompt = build_validate_prompt(target, art.as_input(), project.brd_text, rubric, project.name,
                                           blocks, focus)
        env, res = await self._ask_json(PERSONAS[agent_id].system_prompt(), prompt, 0.2,
                                        lambda raw: _envelope(raw, ("review-rubric.md",)))
        env["data"] = {**env["data"], "target": target, "target_version": art.version}
        return self._store(project_id, f"validation:{target}", agent_id, None, env, res.model)

    # ---- a menu item with no fixed workflow here (BRAINSTORM, RESEARCH, a team's own item) --------

    async def run_task(self, project_id: str, agent_id: str, item: MenuItem, instructions: str | None) -> Artifact:
        with self.db.session() as s:
            project = self._project(s, project_id)
            inputs = self._all_planning_inputs(s, project_id)
            prompt = build_task_prompt(item.code, item.description, item.prompt or "", project.brd_text, inputs,
                                       project.name, instructions)
        env, res = await self._ask_json(PERSONAS[agent_id].system_prompt(), prompt, 0.6,
                                        lambda raw: _envelope(raw, any_doc=True))
        return self._store(project_id, f"task:{agent_id}:{item.code.lower()}", agent_id, None, env, res.model)

    # ---- whole pipeline in the background --------------------------------------------------------

    def start_run(self, project_id: str, stages: list[str] | None, templates: dict[str, str] | None = None) -> Run:
        order = resolve_order(stages)
        templates = templates or {}
        with self.db.session() as s:
            self._project(s, project_id)
            for st, tid in templates.items():
                if st not in STAGES:
                    raise KeyError(st)
                if st not in lib.TEMPLATABLE_STAGES:
                    raise ValueError(f"Stage '{st}' has a fixed output format and takes no template")
                if lib.resolve(s, tid) is None:
                    raise LookupError(f"Template '{tid}' is not in the library")
            active = s.scalars(select(Run).where(Run.project_id == project_id,
                                                 Run.status.in_(("queued", "running")))).first()
            if active:
                raise RuntimeError(f"Run {active.id} is still in progress for this project")
            run = Run(project_id=project_id, stages=order, stage_status={st: "pending" for st in order},
                      templates=templates)
            s.add(run)
            s.commit()
        task = asyncio.create_task(self._execute(run.id))
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)
        return run

    def _update_run(self, run_id: str, **fields):
        with self.db.session() as s:
            run = s.get(Run, run_id)
            for k, v in fields.items():
                setattr(run, k, v)
            s.commit()

    def _set_stage(self, run_id: str, stage: str, state: str):
        with self.db.session() as s:
            run = s.get(Run, run_id)
            run.stage_status = {**run.stage_status, stage: state}  # reassign so the JSON column is flushed
            run.current_stage = stage if state == "running" else run.current_stage
            s.commit()

    async def _execute(self, run_id: str):
        with self.db.session() as s:
            run = s.get(Run, run_id)
            project_id, order, templates = run.project_id, list(run.stages), dict(run.templates or {})
        self._update_run(run_id, status="running")
        final_status, error = "completed", None
        for i, stage_id in enumerate(order):
            self._set_stage(run_id, stage_id, "running")
            try:
                art = await self.run_stage(project_id, stage_id, run_id, template_id=templates.get(stage_id))
            except (LLMError, StageInputMissing, LookupError) as e:
                final_status, error = "failed", f"{stage_id}: {e}"
                self._set_stage(run_id, stage_id, "failed")
            except Exception as e:  # keep the run record truthful whatever went wrong
                log.exception("Stage %s crashed", stage_id)
                final_status, error = "failed", f"{stage_id}: unexpected {type(e).__name__}: {e}"
                self._set_stage(run_id, stage_id, "failed")
            else:
                if art.status == "blocked":
                    final_status = "blocked"
                    error = f"{stage_id}: blocked — " + ("; ".join(art.open_questions) or "inputs too thin")
                    self._set_stage(run_id, stage_id, "blocked")
                else:
                    self._set_stage(run_id, stage_id, "done")
                    continue
            for rest in order[i + 1:]:
                self._set_stage(run_id, rest, "skipped")
            break
        self._update_run(run_id, status=final_status, error=error, current_stage=None,
                         finished_at=datetime.now(timezone.utc))

    async def shutdown(self):
        for t in list(self._tasks):
            t.cancel()
        await asyncio.gather(*self._tasks, return_exceptions=True)

    # ---- Amelia: BUILD / TESTS for one story -----------------------------------------------------

    async def implement_story(self, project_id: str, story_id: str, *, instructions: str | None = None,
                              tests_only: bool = False) -> Artifact:
        with self.db.session() as s:
            project = self._project(s, project_id)
            epics = latest_artifact(s, project_id, "epics")
            if epics is None or epics.status == "blocked":
                raise StageInputMissing("Run the 'epics' stage before implementing a story")
            found = next(((ep, st) for ep in epics.data.get("epics", []) for st in ep.get("stories", [])
                          if str(st.get("id")) == story_id), None)
            if found is None:
                raise LookupError(f"Story {story_id} is not in the latest epics")
            inputs = self._usable(s, project_id, ("architecture", "ux"))
            if "architecture" not in inputs:
                raise StageInputMissing("Run the 'architecture' stage before implementing a story")
            if tests_only:
                built = latest_artifact(s, project_id, f"dev:{story_id}")
                if built is not None:
                    inputs[f"dev:{story_id}"] = built.as_input()
            prompt = build_dev_prompt(found[1], found[0], inputs, project.name, instructions, tests_only)

        def check(raw):
            env = _envelope(raw)
            data = env["data"]
            files = {}
            for f in (data.get("files") or []) + (data.get("tests") or []):
                if isinstance(f, dict) and isinstance(f.get("content"), str):
                    p = safe_relpath(f.get("path", ""))
                    if p:
                        files[p] = f["content"]
            if not files and env["status"] != "blocked":
                raise LLMError("The reply contains no files")
            env["documents"] = files
            env["data"] = {"story_id": story_id, "verify": str(data.get("verify", "")),
                           "notes": str(data.get("notes", "")), "paths": sorted(files)}
            return env

        env, res = await self._ask_json(PERSONAS["dev"].system_prompt(), prompt, 0.2, check)
        stage = f"{'tests' if tests_only else 'dev'}:{story_id}"
        return self._store(project_id, stage, "dev", None, env, res.model)

    # ---- Tess: the template library --------------------------------------------------------------

    def _save_template(self, content: str, filename: str | None, agent: str | None, env: dict | None) -> Template:
        meta, _ = lib.parse(content)
        agent = agent if agent in SKILL_IDS else None
        if agent is None:
            # a template's `agents:` frontmatter names the skills that run it
            for skill in meta.get("agents") or []:
                agent = next((k for k, v in SKILL_IDS.items() if v == skill), None)
                if agent:
                    break
        with self.db.session() as s:
            t = Template(template_id=meta.get("template"), extends=meta.get("extends"),
                         description=str(meta.get("description") or "")[:300], agent=agent, content=content,
                         source_filename=filename, assumptions=(env or {}).get("assumptions", []),
                         open_questions=(env or {}).get("open_questions", []))
            s.add(t)
            s.commit()
            return t

    async def import_template(self, filename: str, text: str, *, template_id: str | None = None,
                              agent: str | None = None, convert: bool | None = None) -> tuple[Template, list, bool]:
        """Store an uploaded template. A file that is already a BMad template (frontmatter with `template:` or
        `extends:`) is kept as written; anything else is converted by Tess. Returns (row, lint, converted)."""
        meta, _ = lib.parse(text)
        already = bool(meta.get("template") or meta.get("extends"))
        if convert is None:
            convert = not already
        if not convert:
            findings = lib.lint(text)
            if lib.has_errors(findings):
                raise TemplateRejected("The file is not a valid BMad template", findings)
            if template_id and meta.get("template") != template_id:
                raise TemplateRejected(f"The file's `template:` is '{meta.get('template')}', not '{template_id}'",
                                       findings)
            return self._save_template(text, filename, agent, None), findings, False

        def check(raw):
            env = _envelope(raw, ("TEMPLATE.md",))
            if env["status"] == "blocked":
                raise TemplateRejected("Tess could not turn this file into a template: "
                                       + ("; ".join(env["open_questions"]) or "no structure found"), [])
            content = env["documents"]["TEMPLATE.md"]
            findings = lib.lint(content)
            if lib.has_errors(findings):
                raise LLMError("The template fails the BMad checks: "
                               + "; ".join(f["message"] for f in findings if f["severity"] == "error"))
            got = lib.parse(content)[0].get("template")
            if template_id and got != template_id:
                raise LLMError(f"The template id must be '{template_id}', not '{got}'")
            return env, content, findings

        (env, content, findings), _ = await self._ask_json(
            PERSONAS["templates"].system_prompt(), tess.import_prompt(text, filename, template_id, agent), 0.2, check)
        suggested = env["data"].get("agent")
        return self._save_template(content, filename, agent or suggested, env), findings, True

    async def extend_template(self, template_id: str, rules: str) -> tuple[Template, list]:
        with self.db.session() as s:
            resolved = lib.resolve(s, template_id)
        if resolved is None:
            raise LookupError(f"Template '{template_id}' is not in the library")

        def check(raw):
            env = _envelope(raw, ("EXTENSION.md",))
            content = env["documents"].get("EXTENSION.md", "")
            findings = lib.lint(content)
            if lib.has_errors(findings):
                raise LLMError("The extension fails the BMad checks: "
                               + "; ".join(f["message"] for f in findings if f["severity"] == "error"))
            if lib.parse(content)[0].get("extends") != template_id:
                raise LLMError(f"The extension must set `extends: {template_id}`")
            return env, content, findings

        (env, content, findings), _ = await self._ask_json(
            PERSONAS["templates"].system_prompt(), tess.extend_prompt(template_id, resolved.prompt_blocks(), rules),
            0.2, check)
        return self._save_template(content, None, None, env), findings

    async def review_template(self, template_id: str) -> dict:
        with self.db.session() as s:
            resolved = lib.resolve(s, template_id)
        if resolved is None:
            raise LookupError(f"Template '{template_id}' is not in the library")
        findings = lib.lint(resolved.content) if resolved.source == "uploaded" else []
        for e in resolved.extensions:
            findings += [{**f, "message": f"extension {e['uid'][:8]}: {f['message']}"} for f in lib.lint(e["content"])]
        env, res = await self._ask_json(PERSONAS["templates"].system_prompt(),
                                        tess.review_prompt(resolved.prompt_blocks(), findings), 0.2,
                                        lambda raw: _envelope(raw, ("template-review.md",)))
        return {"template_id": template_id, "source": resolved.source, "lint": findings,
                "review": env["documents"]["template-review.md"], "verdict": env["data"].get("verdict", ""),
                "findings": env["data"].get("findings", []), "model": res.model}

    async def fill_template(self, project_id: str, template_id: str, instructions: str | None = None,
                            agent_id: str | None = None) -> Artifact:
        with self.db.session() as s:
            project = self._project(s, project_id)
            resolved = lib.resolve(s, template_id)
            if resolved is None:
                raise LookupError(f"Template '{template_id}' is not in the library")
            if agent_id is None and resolved.uid:
                agent_id = s.get(Template, resolved.uid).agent
            agent_id = agent_id if agent_id in PERSONAS else "templates"
            filename = f"{template_id.upper()}.md"
            prompt = tess.fill_prompt(template_id, resolved.prompt_blocks(), project.brd_text,
                                      self._all_planning_inputs(s, project_id), project.name, instructions, filename)
        env, res = await self._ask_json(PERSONAS[agent_id].system_prompt(), prompt, 0.4,
                                        lambda raw: _envelope(raw, (filename,)))
        env["data"] = {**env["data"], "template_id": template_id}
        return self._store(project_id, f"doc:{template_id}", agent_id, None, env, res.model)

    # ---- talk to one agent about the project -----------------------------------------------------

    async def chat(self, project_id: str, agent_id: str, message: str, history: list[dict]) -> LLMResult:
        persona = PERSONAS[agent_id]
        with self.db.session() as s:
            project = self._project(s, project_id)
            arts = latest_artifacts(s, project_id)
            ctx = [f'<input type="brd">\n{project.brd_text}\n</input>']
            for stage_id, art in arts.items():
                if stage_id.startswith(("dev:", "tests:")):
                    continue
                for fname, body in art.documents.items():
                    ctx.append(f'<input stage="{stage_id}" file="{fname}">\n{body}\n</input>')
            name = project.name
        menu = "\n".join(f"- {m.code}: {m.description}" for m in persona.menu)
        context = "\n\n".join(ctx)[:MAX_CHAT_CONTEXT]
        system = (persona.system_prompt(headless=False) + f"\n\nYour menu (the user can run these by code):\n{menu}"
                  f"\n\nYou are working on the project '{name}'. Ground every answer in the BRD and the BMad "
                  "artifacts below; when they do not cover something, say so instead of guessing. Be concise."
                  "\n\n" + context)
        return await self.llm.generate(message, system=system, history=history[-20:], temperature=0.5)

    # ---- the prototype page's build-plan endpoints ----------------------------------------------

    async def quick_build_plan(self, brd: str) -> tuple[dict, str]:
        system = (PERSONAS["architect"].system_prompt() + "\n\nYou read a Business Requirements Document (BRD) and "
                  "produce a practical plan to build the application.\nReturn ONLY a JSON object with exactly "
                  f"this shape:\n{PLAN_SCHEMA}\nRules:\n{PLAN_RULES}")

        def check(raw):
            if not isinstance(raw, dict) or not raw.get("phases"):
                raise LLMError("The reply is not a build plan")
            return raw

        plan, res = await self._ask_json(system, "BRD:\n\n" + brd, 0.3, check)
        return plan, res.model

    async def ask_build_plan(self, brd: str, plan: dict, question: str) -> tuple[dict, str]:
        system = (PERSONAS["architect"].system_prompt() + "\n\nYou are helping a team with the build plan for an "
                  "application. You are given the BRD, the current build plan (JSON) and the user's message.\n"
                  'Return ONLY a JSON object: {"answer": "...", "plan": null}\n'
                  '- "answer": a direct, concise reply in plain English. You may use short "- " bullet lines and '
                  "**bold**. Ground it in the BRD and the plan; say so when the BRD does not cover something.\n"
                  "- If the user asks to CHANGE the plan (stack, phases, team, architecture, screens), apply the "
                  'change and return the COMPLETE updated plan in "plan" using the same shape as the current plan, '
                  f'keeping everything else as it was; otherwise "plan" must be null.\nPlan shape:\n{PLAN_SCHEMA}')
        user = (f"BRD:\n\n{brd}\n\nCURRENT BUILD PLAN (JSON):\n{json.dumps(plan)[:40_000]}\n\n"
                f"USER MESSAGE:\n{question}")

        def check(raw):
            if not isinstance(raw, dict) or "answer" not in raw:
                raise LLMError("The reply has no answer")
            return raw

        out, res = await self._ask_json(system, user, 0.4, check)
        return out, res.model

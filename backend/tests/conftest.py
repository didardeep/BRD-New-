import json
import re
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import Settings  # noqa: E402
from app.llm import LLMResult  # noqa: E402
from app.main import create_app  # noqa: E402

BRD = """# Introduction
## Project Background
TeleResolve handles telecom customer complaints.
| BR# | Module | Business requirement |
| BR-01 | Intake | Customers log complaints by phone and WhatsApp |
| BR-02 | SLA | Supervisors see SLA breaches |
"""

PLAN = {"summary": "s", "risks": [], "phases": [{"name": "P1", "weeks": 2, "goal": "g", "deliverables": [], "frs": []}],
        "team": [], "needs": [], "stack": [], "arch": {"columns": [], "edges": []}, "screens": []}

EPICS = {"initiative": {"title": "TeleResolve", "outcome": "Faster resolution", "done_when": ["live"]},
         "epics": [{"id": "epic-intake", "number": 1, "title": "Intake", "covers": ["FR-1"], "risk": "high",
                    "stories": [{"id": "1.1", "title": "Log a complaint", "covers": ["FR-1"],
                                 "acceptance_criteria": [{"name": "Logged", "given": "an agent",
                                                          "when": "they save", "then": "a ticket exists"}]}]}]}


def fake_template(tid: str) -> str:
    return f"""---
title: ""
template: {tid}
version: 1.0.0
description: "House BRD"
facilitation_order: [background, scope, risks?]
status: draft
---

<!-- purpose: Agree what is built. -->

# {{title}}

## Background
<!-- Why. -->

## Scope
<!-- What is in. -->

## Risks
<!-- optional. What could go wrong. -->
"""


def reply_for(full: str) -> dict:
    prompt = full.split("OUTPUT:")[-1]  # route on the requested shape, not on the inputs
    env = {"status": "complete", "assumptions": ["a1"], "open_questions": ["q1"], "documents": {}, "data": {}}
    if '"TEMPLATE.md"' in prompt:
        m = re.search(r"The template id must be `([a-z0-9-]+)`", full)
        env["documents"] = {"TEMPLATE.md": fake_template(m.group(1) if m else "house-brd")}
        env["data"] = {"template_id": "house-brd", "agent": "analyst"}
    elif '"EXTENSION.md"' in prompt:
        tid = re.search(r"`extends: ([a-z0-9-]+)`", full).group(1)
        env["documents"] = {"EXTENSION.md": f"---\nextends: {tid}\n---\n\n## Quote\n<!-- First. A quote. -->\n"}
    elif '"template-review.md"' in prompt:
        env["documents"] = {"template-review.md": "# Review"}
        env["data"] = {"verdict": "Fine.", "findings": []}
    elif '"review-rubric.md"' in prompt:
        env["documents"] = {"review-rubric.md": "# Verdict"}
        env["data"] = {"verdict": "ok", "ratings": {"Testable": "thin"}, "findings": []}
    elif '"<CODE>.md"' in prompt:
        env["documents"] = {"RESULT.md": "# Ideas"}
    elif "TASK: FILL" in full:
        fname = re.search(r'"documents": \{"([^"]+)"', prompt).group(1)
        env["documents"] = {fname: "# Filled"}
    elif '"BRIEF.md"' in prompt:
        env["documents"] = {"BRIEF.md": "# Brief"}
        env["data"] = {"brd_findings": []}
    elif '"PRD.md"' in prompt:
        env["documents"] = {"PRD.md": "# PRD\nFR-1"}
    elif '"DESIGN.md"' in prompt:
        env["documents"] = {"DESIGN.md": "# Design", "EXPERIENCE.md": "# Experience"}
    elif '"ARCHITECTURE.md"' in prompt:
        env["documents"] = {"ARCHITECTURE.md": "# Spine"}
    elif '"initiative"' in prompt and '"epics"' in prompt:
        env["data"] = EPICS
    elif '"plan":' in prompt:
        env["data"] = {"plan": PLAN}
    elif '"files"' in prompt:
        env["data"] = {"files": [{"path": "src/complaints.py", "content": "x = 1\n"},
                                 {"path": "../escape.py", "content": "bad"}],
                       "tests": [{"path": "tests/test_complaints.py", "content": "def test_logged(): pass\n"}],
                       "verify": "pytest"}
    return env


class FakeLLM:
    configured = True

    def __init__(self):
        self.calls = []
        self.override = None  # callable(prompt) -> str, to inject bad replies

    async def generate(self, prompt, *, system=None, json_mode=False, temperature=0.4, max_output_tokens=None,
                       history=None):
        self.calls.append({"prompt": prompt, "system": system, "json_mode": json_mode, "history": history})
        if self.override:
            text = self.override(prompt)
        elif not json_mode:
            text = "Chat answer"
        elif "USER MESSAGE:" in prompt:
            text = json.dumps({"answer": "Yes", "plan": None})
        elif prompt.startswith("BRD:"):
            text = json.dumps(PLAN)
        else:
            text = json.dumps(reply_for(prompt))
        return LLMResult(text=text, model="fake-model", key_label="key1…test")


@pytest.fixture
def llm():
    return FakeLLM()


@pytest.fixture
def client(tmp_path, llm):
    outputs = tmp_path / "outputs"
    outputs.mkdir()
    settings = Settings(database_url=f"sqlite:///{(tmp_path / 't.db').as_posix()}", brd_outputs_dir=outputs,
                        gemini_api_keys="", _env_file=None)
    with TestClient(create_app(settings, llm=llm)) as c:
        c.outputs_dir = outputs
        yield c


@pytest.fixture
def project(client):
    r = client.post("/api/projects", json={"name": "TeleResolve", "brd_text": BRD})
    assert r.status_code == 201, r.text
    return r.json()

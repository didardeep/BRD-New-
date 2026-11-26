import io
import time

from docx import Document

from app.bmad import templates as lib
from app.bmad.personas import AGENTS_DIR, PERSONAS, load_agent, merge


def wait_for(client, run_id, timeout=5):
    deadline = time.time() + timeout
    while time.time() < deadline:
        run = client.get(f"/api/runs/{run_id}").json()
        if run["status"] not in ("queued", "running"):
            return run
        time.sleep(0.05)
    raise AssertionError(run)


def run_pipeline(client, pid, **body):
    run = wait_for(client, client.post(f"/api/projects/{pid}/runs", json=body).json()["id"])
    assert run["status"] == "completed", run
    return run


# ---- agents come from BMAD's own files -----------------------------------------------------------

def test_agents_load_from_bmad_customize_toml():
    assert (AGENTS_DIR / "bmad-agent-pm" / "customize.toml").is_file()
    pm = PERSONAS["pm"]
    assert (pm.name, pm.title, pm.icon) == ("John", "Product Manager", "📋")
    assert [m.code for m in pm.menu] == ["CREATE", "UPDATE", "VALIDATE"]
    assert pm.mission.startswith("You are John, the Product Manager. What you add is the BMad Method")
    assert [m.code for m in PERSONAS["po"].menu] == ["SPEC", "TICKETS", "REFINE", "BOARD", "VALIDATE", "REPLAN",
                                                    "STORE"]
    assert PERSONAS["po"].mission.startswith("You are Sofia, the Product Owner. Your work: turns any input")
    assert [m.code for m in PERSONAS["dev"].menu] == ["BUILD", "TESTS", "REVIEW", "RETRO"]
    assert "start every message with 📋" in pm.system_prompt(headless=False)
    assert "Headless" in pm.system_prompt()


def test_override_merge_rules(tmp_path):
    (tmp_path / "bmad-agent-pm.toml").write_text('''
[agent]
name = "Bob"
icon = "🧭"
principles = ["Every PRD cites the policy register."]
persistent_facts = ["We are AWS-only.", "file:{project-root}/docs/x.md"]

[[agent.menu]]
code = "VALIDATE"
description = "Our validation"

[[agent.menu]]
code = "POLICY"
description = "Check a PRD against the policy register"
prompt = "Compare the PRD with the policy register."
''', encoding="utf-8")
    pm = load_agent("pm", tmp_path)
    assert pm.name == "John"  # identity is not overridable
    assert pm.icon == "🧭"  # scalar overrides
    assert pm.principles[-1] == "Every PRD cites the policy register." and len(pm.principles) == 4  # arrays append
    assert pm.menu_item("VALIDATE").description == "Our validation"  # matching code replaces
    assert pm.menu_item("POLICY").prompt  # new code appends
    sp = pm.system_prompt()
    assert "We are AWS-only." in sp and "file:" not in sp
    assert merge({"menu": [{"code": "A", "x": 1}]}, {"menu": [{"code": "A", "y": 2}]})["menu"] == [
        {"code": "A", "x": 1, "y": 2}]


def test_agents_endpoint_shows_menu_actions(client):
    agents = {a["id"]: a for a in client.get("/api/agents").json()}
    po = {m["code"]: m for m in agents["po"]["menu"]}
    assert po["TICKETS"]["action"] == "create_or_update" and po["BOARD"]["available"] is False
    assert agents["templates"]["name"] == "Tess" and agents["templates"]["skill_id"] == "bmad-agent-templates"


# ---- menu codes ----------------------------------------------------------------------------------

def test_menu_create_validate_update(client, project, llm):
    pid = project["id"]
    r = client.post("/api/agents/analyst/menu/CREATE", json={"project_id": pid})
    assert r.status_code == 200 and r.json()["artifact"]["stage"] == "brief"

    r = client.post("/api/agents/analyst/menu/validate", json={"project_id": pid})
    art = r.json()["artifact"]
    assert art["stage"] == "validation:brief" and art["data"]["target_version"] == 1
    assert "Decision-ready" in llm.calls[-1]["prompt"]  # BMAD's planning rubric
    assert client.get(f"/api/projects/{pid}/artifacts/brief").json()["version"] == 1  # unchanged by VALIDATE

    assert client.post("/api/agents/analyst/menu/UPDATE", json={"project_id": pid}).status_code == 422
    r = client.post("/api/agents/analyst/menu/UPDATE", json={"project_id": pid, "instructions": "Add SMS intake"})
    assert r.json()["artifact"]["version"] == 2
    p = llm.calls[-1]["prompt"]
    assert "UPDATE intent" in p and "Add SMS intake" in p and 'stage="brief (CURRENT)" file="BRIEF.md"' in p


def test_menu_task_unsupported_and_unknown(client, project):
    pid = project["id"]
    r = client.post("/api/agents/analyst/menu/BRAINSTORM", json={"project_id": pid, "instructions": "Intake"})
    assert r.json()["artifact"]["stage"] == "task:analyst:brainstorm"
    assert client.post("/api/agents/po/menu/BOARD", json={"project_id": pid}).status_code == 501
    r = client.post("/api/agents/pm/menu/DANCE", json={"project_id": pid})
    assert r.status_code == 404 and "CREATE, UPDATE, VALIDATE" in r.json()["detail"]
    assert client.post("/api/agents/pm/menu/CREATE", json={}).status_code == 422  # no project


def test_menu_po_and_dev(client, project, llm):
    pid = project["id"]
    run_pipeline(client, pid)
    r = client.post("/api/agents/po/menu/REFINE", json={"project_id": pid, "target": "1.1"})
    assert r.json()["artifact"]["stage"] == "epics" and r.json()["artifact"]["version"] == 2
    assert "Refine story 1.1 only" in llm.calls[-1]["prompt"]

    assert client.post("/api/agents/dev/menu/BUILD", json={"project_id": pid}).status_code == 422
    assert client.post("/api/agents/dev/menu/BUILD", json={"project_id": pid, "target": "1.1"}).json()[
        "artifact"]["stage"] == "dev:1.1"
    r = client.post("/api/agents/dev/menu/TESTS", json={"project_id": pid, "target": "1.1"})
    assert r.json()["artifact"]["stage"] == "tests:1.1" and "QA test" in llm.calls[-1]["prompt"]
    r = client.post("/api/agents/dev/menu/REVIEW", json={"project_id": pid, "target": "1.1"})
    assert r.json()["artifact"]["stage"] == "validation:dev:1.1"


# ---- template library ----------------------------------------------------------------------------

BMAD_TEMPLATE = """---
title: ""
template: runbook
version: 1.0.0
description: "Step-by-step instructions for one alert."
facilitation_order: [when-to-use, steps, rollback?]
status: draft
---

# {title}

## When to use
<!-- The alert. -->

## Steps
<!-- Numbered actions. -->

## Rollback
<!-- include when: a step changes production. -->
"""


def test_lint_rules():
    assert lib.lint(BMAD_TEMPLATE) == []
    bad = BMAD_TEMPLATE.replace("[when-to-use, steps, rollback?]", "[when-to-use, steps, steps, ghost?]")
    msgs = " ".join(f["message"] for f in lib.lint(bad))
    assert "listed twice" in msgs and "`ghost` in facilitation_order names no" in msgs
    assert "`## Rollback` (id `rollback`) is missing" in msgs
    assert lib.has_errors(lib.lint("# no frontmatter"))
    assert lib.heading_id("What's next?") == "whats-next"
    # BMAD's own shipped templates pass
    for tid in ("brief", "prd"):
        assert lib.lint((lib.ASSETS / lib.BUILTIN[tid][0]).read_text(encoding="utf-8")) == [], tid


def test_upload_bmad_template_kept_as_written(client, llm):
    r = client.post("/api/templates/upload", files={"file": ("runbook.md", BMAD_TEMPLATE.encode())})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["converted"] is False and body["template"]["template_id"] == "runbook" and not llm.calls
    assert client.get("/api/templates/runbook").json()["source"] == "uploaded"

    broken = BMAD_TEMPLATE.replace("rollback?]", "rollback?, ghost]")
    r = client.post("/api/templates/upload", files={"file": ("b.md", broken.encode())})
    assert r.status_code == 422 and r.json()["detail"]["lint"]


def _docx_format():
    d = Document()
    d.add_heading("Background", 2)
    d.add_heading("Scope", 2)
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def test_upload_docx_is_converted_by_tess(client, llm):
    r = client.post("/api/templates/upload", files={"file": ("House BRD.docx", _docx_format())})
    assert r.status_code == 201, r.text
    t = r.json()["template"]
    assert r.json()["converted"] is True and t["template_id"] == "house-brd" and t["agent"] == "analyst"
    call = llm.calls[-1]
    assert call["system"].startswith("You are Tess, the Template Steward")
    assert "## Background" in call["prompt"] and "Write a Document Template" in call["prompt"]  # BMAD's guide
    lib_rows = {x["template_id"]: x for x in client.get("/api/templates").json()}
    assert lib_rows["house-brd"]["active"] and lib_rows["prd"]["source"] == "builtin"


def test_uploaded_prd_replaces_shipped_and_is_used(client, project, llm):
    r = client.post("/api/templates/upload", files={"file": ("ours.docx", _docx_format())},
                    data={"template_id": "prd"})
    assert r.status_code == 201 and r.json()["template"]["template_id"] == "prd"
    rows = [x for x in client.get("/api/templates").json() if x["template_id"] == "prd"]
    assert [(x["source"], x["active"]) for x in rows] == [("uploaded", True), ("builtin", False)]

    pid = project["id"]
    client.post(f"/api/projects/{pid}/stages/brief")
    client.post(f"/api/projects/{pid}/stages/prd")
    prd_prompt = llm.calls[-1]["prompt"]
    assert "House BRD" in prd_prompt and "Requirements a team builds from" not in prd_prompt

    client.delete(f"/api/templates/files/{r.json()['template']['uid']}")
    client.post(f"/api/projects/{pid}/stages/prd")
    assert "Requirements a team builds from" in llm.calls[-1]["prompt"]  # shipped one is back


def test_run_with_template_choice(client, project, llm):
    client.post("/api/templates/upload", files={"file": ("runbook.md", BMAD_TEMPLATE.encode())})
    pid = project["id"]
    run = run_pipeline(client, pid, stages=["brief"], templates={"brief": "runbook"})
    assert run["templates"] == {"brief": "runbook"}
    assert "Step-by-step instructions for one alert" in llm.calls[-1]["prompt"]
    assert client.get(f"/api/projects/{pid}/artifacts/brief").json()["data"]["template_id"] == "runbook"
    assert client.post(f"/api/projects/{pid}/runs", json={"templates": {"brief": "nope"}}).status_code == 404
    assert client.post(f"/api/projects/{pid}/runs", json={"templates": {"build_plan": "runbook"}}).status_code == 422


def test_extend_validate_and_fill(client, project, llm):
    r = client.post("/api/templates/prd/extend", json={"rules": "Every PRD opens with a quote"})
    assert r.status_code == 201, r.text
    assert r.json()["template"]["extends"] == "prd"
    resolved = client.get("/api/templates/prd").json()
    assert resolved["source"] == "builtin" and len(resolved["extensions"]) == 1

    pid = project["id"]
    client.post(f"/api/projects/{pid}/stages/brief")
    client.post(f"/api/projects/{pid}/stages/prd")
    assert "## Quote" in llm.calls[-1]["prompt"] and "Template extensions below" in llm.calls[-1]["prompt"]

    v = client.post("/api/templates/prd/validate").json()
    assert v["verdict"] == "Fine." and v["source"] == "builtin"

    client.post("/api/templates/upload", files={"file": ("runbook.md", BMAD_TEMPLATE.encode())})
    r = client.post(f"/api/projects/{pid}/templates/runbook/fill", json={"instructions": "for SLA alerts"})
    assert r.status_code == 200, r.text
    art = r.json()
    assert art["stage"] == "doc:runbook" and "RUNBOOK.md" in art["documents"] and art["agent"] == "templates"

    # menu equivalents
    r = client.post("/api/agents/templates/menu/VALIDATE", json={"target": "runbook"})
    assert r.json()["kind"] == "review"
    r = client.post("/api/agents/templates/menu/FILL", json={"project_id": pid, "target": "runbook"})
    assert r.json()["artifact"]["version"] == 2
    assert client.post("/api/agents/templates/menu/IMPORT", json={}).status_code == 501
    assert client.post(f"/api/projects/{pid}/templates/ghost/fill").status_code == 404

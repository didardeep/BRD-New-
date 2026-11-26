import io
import json
import time
import zipfile

from docx import Document


def wait_for(client, run_id, timeout=5):
    deadline = time.time() + timeout
    while time.time() < deadline:
        run = client.get(f"/api/runs/{run_id}").json()
        if run["status"] not in ("queued", "running"):
            return run
        time.sleep(0.05)
    raise AssertionError(f"run did not finish: {run}")


def test_reference_endpoints(client):
    agents = {a["id"]: a["name"] for a in client.get("/api/agents").json()}
    assert agents == {"analyst": "Mary", "pm": "John", "ux": "Sally", "architect": "Winston", "po": "Sofia",
                      "dev": "Amelia", "templates": "Tess"}
    stages = [s["id"] for s in client.get("/api/stages").json()]
    assert stages == ["brief", "prd", "ux", "architecture", "epics", "build_plan"]


def test_full_pipeline(client, project, llm):
    r = client.post(f"/api/projects/{project['id']}/runs")
    assert r.status_code == 202
    run = wait_for(client, r.json()["id"])
    assert run["status"] == "completed", run
    assert set(run["stage_status"].values()) == {"done"}

    arts = {a["stage"]: a for a in client.get(f"/api/projects/{project['id']}/artifacts").json()}
    assert set(arts) == {"brief", "prd", "ux", "architecture", "epics", "build_plan"}
    assert "Story 1.1: Log a complaint" in arts["epics"]["documents"]["EPICS.md"]
    assert arts["build_plan"]["data"]["plan"]["phases"]
    assert arts["prd"]["assumptions"] == ["a1"]

    # each stage speaks as its BMAD persona and sees the BRD plus its inputs
    systems = [c["system"] for c in llm.calls]
    assert systems[0].startswith("You are Mary") and systems[1].startswith("You are John")
    assert systems[3].startswith("You are Winston") and systems[4].startswith("You are Sofia")
    arch_prompt = llm.calls[3]["prompt"]
    assert "BR-01" in arch_prompt and 'stage="prd" file="PRD.md"' in arch_prompt
    assert 'stage="ux" file="DESIGN.md"' in arch_prompt


def test_rerun_creates_new_version_and_requires_inputs(client, project):
    pid = project["id"]
    r = client.post(f"/api/projects/{pid}/stages/prd")
    assert r.status_code == 409 and "brief" in r.json()["detail"]
    assert client.post(f"/api/projects/{pid}/stages/brief").json()["version"] == 1
    assert client.post(f"/api/projects/{pid}/stages/brief").json()["version"] == 2
    assert client.get(f"/api/projects/{pid}/artifacts/brief?version=1").json()["version"] == 1


def test_partial_run_adds_dependencies(client, project):
    r = client.post(f"/api/projects/{project['id']}/runs", json={"stages": ["ux"]})
    assert r.json()["stages"] == ["brief", "prd", "ux"]
    assert client.post(f"/api/projects/{project['id']}/runs", json={"stages": ["nope"]}).status_code == 422


def test_bad_reply_is_retried_then_fails_run(client, project, llm):
    llm.override = lambda prompt: "not json at all"
    run = wait_for(client, client.post(f"/api/projects/{project['id']}/runs").json()["id"])
    assert run["status"] == "failed" and "not valid JSON" in run["error"]
    assert run["stage_status"]["brief"] == "failed" and run["stage_status"]["prd"] == "skipped"
    assert len(llm.calls) == 2  # one repair retry


def test_repair_retry_succeeds(client, project, llm):
    from tests.conftest import reply_for
    seen = []

    def flaky(prompt):
        seen.append(prompt)
        if len(seen) == 1:
            return json.dumps({"status": "complete", "documents": {}})  # missing BRIEF.md
        return json.dumps(reply_for(prompt))
    llm.override = flaky
    r = client.post(f"/api/projects/{project['id']}/stages/brief")
    assert r.status_code == 200
    assert "missing BRIEF.md" in seen[1]


def test_blocked_stage_stops_run(client, project, llm):
    llm.override = lambda p: json.dumps({"status": "blocked", "open_questions": ["BRD has no requirements"]})
    run = wait_for(client, client.post(f"/api/projects/{project['id']}/runs").json()["id"])
    assert run["status"] == "blocked" and "no requirements" in run["error"]


def test_implement_story_and_export(client, project):
    pid = project["id"]
    wait_for(client, client.post(f"/api/projects/{pid}/runs").json()["id"])
    r = client.post(f"/api/projects/{pid}/stories/1.1/implement")
    assert r.status_code == 200, r.text
    art = r.json()
    assert art["stage"] == "dev:1.1" and art["agent"] == "dev"
    assert set(art["documents"]) == {"src/complaints.py", "tests/test_complaints.py"}  # ../escape.py dropped
    assert client.post(f"/api/projects/{pid}/stories/9.9/implement").status_code == 404

    z = zipfile.ZipFile(io.BytesIO(client.get(f"/api/projects/{pid}/export").content))
    names = set(z.namelist())
    assert {"BRD.md", "prd/PRD.md", "epics/EPICS.md", "dev-1.1/src/complaints.py"} <= names


def test_chat(client, project, llm):
    r = client.post(f"/api/projects/{project['id']}/agents/pm/chat",
                    json={"message": "What is out of scope?", "history": [{"role": "user", "content": "hi"},
                                                                          {"role": "assistant", "content": "hello"}]})
    assert r.status_code == 200 and r.json()["name"] == "John"
    assert "BR-01" in llm.calls[-1]["system"] and len(llm.calls[-1]["history"]) == 2
    assert client.post(f"/api/projects/{project['id']}/agents/bob/chat", json={"message": "x"}).status_code == 404


def _docx_bytes():
    d = Document()
    d.add_heading("Functional Requirements", 2)
    t = d.add_table(rows=2, cols=2)
    t.cell(0, 0).text, t.cell(0, 1).text = "BR#", "Requirement"
    t.cell(1, 0).text, t.cell(1, 1).text = "BR-07", "Escalate after 48h"
    buf = io.BytesIO()
    d.save(buf)
    return buf.getvalue()


def test_upload_docx(client):
    r = client.post("/api/projects/upload", files={"file": ("BRD.docx", _docx_bytes())}, data={"name": "Up"})
    assert r.status_code == 201, r.text
    text = client.get(f"/api/projects/{r.json()['id']}").json()["brd_text"]
    assert "## Functional Requirements" in text and "| BR-07 | Escalate after 48h |" in text
    assert client.post("/api/projects/upload", files={"file": ("x.exe", b"MZ")}).status_code == 415
    assert client.post("/api/projects/upload", files={"file": ("x.docx", b"junk")}).status_code == 422


def test_import_from_outputs(client):
    (client.outputs_dir / "BRD_TeleResolve_v1_0_20260824.docx").write_bytes(_docx_bytes())
    listed = client.get("/api/brd-outputs").json()
    assert listed[0]["filename"] == "BRD_TeleResolve_v1_0_20260824.docx"
    r = client.post("/api/projects/import", json={"filename": "BRD_TeleResolve_v1_0_20260824.docx"})
    assert r.status_code == 201 and r.json()["name"] == "TeleResolve"
    for bad in ("../t.db", "..\\t.db", "missing.docx", "C:/Windows/win.ini"):
        assert client.post("/api/projects/import", json={"filename": bad}).status_code == 404, bad


def test_build_plan_compat(client):
    r = client.post("/api/build-plan", json={"brd": "BR-01 ..."})
    assert r.status_code == 200 and r.json()["model"] == "fake-model" and r.json()["plan"]["phases"]
    assert client.post("/api/build-plan", json={"brd": "  "}).json() == {"error": "No BRD text was sent"}
    r = client.post("/api/build-plan/ask", json={"brd": "b", "plan": {}, "question": "Why React?"})
    assert r.json() == {"answer": "Yes", "plan": None, "model": "fake-model"}


def test_prototype_page_served(client):
    r = client.get("/")
    assert r.status_code == 200 and "<html" in r.text.lower()
    assert client.get("/static/buildplan.js").status_code == 200


def test_delete_project(client, project):
    assert client.delete(f"/api/projects/{project['id']}").status_code == 204
    assert client.get(f"/api/projects/{project['id']}").status_code == 404

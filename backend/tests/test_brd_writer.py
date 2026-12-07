"""The studio page's BRD chat endpoints: draft, revise, flow, handoff."""
import io
import json

from app.brd_writer import SECTION_IDS, clean_html

DRAFT = {
    "projectName": "Clinic Booking",
    "domain": "Healthcare & Life Sciences",
    "summary": "Online booking for 12 clinics.",
    "sections": {sid: {"conf": "M", "source": {"loc": "Your brief", "quote": "q"},
                       "html": f"<p>{sid} text {{{{users}}}}</p><script>alert(1)</script>", "more": "<p>more</p>"}
                 for sid in SECTION_IDS},
    "fr": {"conf": "H", "source": {"loc": "Your brief", "quote": "q"},
           "rows": [["FR-01", "Book online", "Patient", "Must"], ["FR-9", "SMS reminders", "System", "should"],
                    {"id": "x", "text": "Check-in queue", "actor": "Receptionist", "priority": "Could"}],
           "moreRows": [["FR-04", "Waitlist", "Patient", "Could"]]},
    "questions": [{"id": "users", "text": "How many?", "options": ["<100", "100-500"], "suggested": "100-500"},
                  {"id": "regs", "options": ["HIPAA", "None"], "suggested": ["HIPAA"]}],
    "distribution": [["Clinic director", "Sponsor"]],
    "integrations": ["SMS gateway"],
    "flows": [{"title": "Booking", "steps": [{"type": "start_end", "text": "Start", "lane": "Patient"},
                                             {"type": "decision", "text": "Slot free?", "no_text": "Waitlist",
                                              "lane": "System"},
                                             {"type": "start_end", "text": "End", "lane": "Patient"}]},
              "not a flow"],
}


def test_clean_html_whitelist():
    out = clean_html('<p onclick="x">Hi <b>there</b><img src=x onerror=alert(1)><script>bad()</script>'
                     '<span class="verify other">VERIFY</span><a href="javascript:x">link</a></p><ul><li>open')
    assert out == '<p>Hi <b>there</b><span class="verify">VERIFY</span>link</p><ul><li>open</li></ul>'


def test_draft_from_brief(client, llm):
    llm.override = lambda p: json.dumps(DRAFT)
    r = client.post("/api/brd/draft", data={"brief": "Twelve clinics need online booking and SMS reminders."})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["projectName"] == "Clinic Booking"
    assert [s["no"] for s in d["sections"]] == ["1.1", "1.2", "2", "4", "5.1", "5.2", "6", "8", "9", "10", "12.1"]
    fr = next(s for s in d["sections"] if s.get("table"))
    assert [r[0] for r in fr["rows"]] == ["FR-01", "FR-02", "FR-03"] and fr["rows"][1][3] == "Should"
    assert fr["moreRows"][0][0] == "FR-04"
    assert "<script>" not in json.dumps(d) and "{{users}}" in d["sections"][0]["html"]
    assert [q["id"] for q in d["questions"]] == ["users", "deployment", "regs", "golive"]
    assert d["questions"][2]["suggested"] == ["HIPAA"]
    assert len(d["flows"]) == 1 and d["flows"][0]["steps"][1]["no_text"] == "Waitlist"
    assert len(d["draftSteps"]) == 6 and "3 functional requirements" in d["draftSteps"][2]["detail"]
    # the drafting agent is BMad's analyst
    assert "Mary" in llm.calls[0]["system"]


def test_draft_reads_uploaded_file(client, llm):
    llm.override = lambda p: json.dumps(DRAFT)
    r = client.post("/api/brd/draft", files={"file": ("rfp.txt", io.BytesIO(b"RFP: clinics want booking"), "text/plain")})
    assert r.status_code == 200, r.text
    assert "RFP: clinics want booking" in llm.calls[0]["prompt"]


def test_draft_needs_input_and_known_types(client):
    assert client.post("/api/brd/draft", data={"brief": "hi"}).status_code == 422
    r = client.post("/api/brd/draft", files={"file": ("x.exe", io.BytesIO(b"MZ"), "application/octet-stream")})
    assert r.status_code == 415


def test_draft_retries_then_fails_on_bad_reply(client, llm):
    llm.override = lambda p: json.dumps({"sections": {}})
    r = client.post("/api/brd/draft", data={"brief": "Twelve clinics need online booking."})
    assert r.status_code == 502
    assert len(llm.calls) == 2


def test_revise(client, llm):
    llm.override = lambda p: json.dumps({
        "understood": True, "reply": "Done.", "changes": ["Added FR-04"],
        "sections": {"exec": "<p>Short.</p>", "bogus": "<p>x</p>"},
        "fr": [["FR-01", "Book", "Patient", "Must"], ["FR-01", "Dup id", "Patient", "Must"], ["", "Pay", "Patient", "must"]],
        "answers": {"users": "800 concurrent users", "regs": "HIPAA, GDPR", "nope": "x"},
        "projectName": None, "domain": None})
    r = client.post("/api/brd/revise", json={"instruction": "add payment", "sections": [{"id": "exec", "html": "<p>x</p>"}],
                                              "fr": [["FR-01", "Book", "Patient", "Must"]], "answers": {"users": "100"}})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["sections"] == {"exec": "<p>Short.</p>"}
    assert [x[0] for x in d["fr"]] == ["FR-01", "FR-02", "FR-03"] and d["fr"][2][3] == "Must"
    assert d["answers"] == {"users": "800 concurrent users", "regs": ["HIPAA", "GDPR"]}


def test_flow_edit(client, llm):
    llm.override = lambda p: json.dumps({"title": "Booking", "swim": True, "changes": ["added check"],
                                         "steps": [{"type": "start_end", "text": "Start", "lane": "A"},
                                                   {"type": "weird", "text": "Do it", "lane": "B"},
                                                   {"type": "start_end", "text": "End", "lane": "B"}]})
    r = client.post("/api/brd/flow", json={"instruction": "add a check", "flow": {"title": "Booking", "steps": []}})
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["steps"][1]["type"] == "process" and d["changes"] == ["added check"] and d["swim"] is True
    assert "Winston" in llm.calls[0]["system"]


def test_handoff_runs_bmad_pipeline(client):
    r = client.post("/api/brd/handoff", json={"name": "Clinic", "brd_text": "# BRD\nFR-01 Book online"})
    assert r.status_code == 201, r.text
    d = r.json()
    assert d["run"]["stages"] == ["brief", "prd", "ux", "architecture", "epics"]
    run = client.get(f"/api/runs/{d['run']['id']}").json()
    for _ in range(50):
        if run["status"] not in ("queued", "running"):
            break
        run = client.get(f"/api/runs/{d['run']['id']}").json()
    assert run["status"] == "completed", run
    arts = client.get(f"/api/projects/{d['project_id']}/artifacts").json()
    assert {a["stage"] for a in arts} >= {"brief", "prd", "ux", "architecture", "epics"}

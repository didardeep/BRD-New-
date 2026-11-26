"""
Standalone launcher for the AI-assisted BRD Studio PROTOTYPE (demo only).

Does NOT import or modify app.py. It serves:
  templates/prototype.html, static/prototype.js, static/prototype.css,
  static/buildplan.js, static/buildplan_ask.js
  (plus the existing static/style.css, read-only)
and two optional Azure OpenAI endpoints for the build plan:
  POST /api/build-plan       BRD text      -> build plan JSON
  POST /api/build-plan/ask   BRD + plan + question -> answer (+ changed plan)

Azure OpenAI is used only when these environment variables are set
(otherwise the endpoints return 501 and the page uses its rule-based planner):
  AZURE_OPENAI_ENDPOINT      e.g. https://my-resource.openai.azure.com
  AZURE_OPENAI_API_KEY
  AZURE_OPENAI_DEPLOYMENT    your deployment name, e.g. gpt-4o
  AZURE_OPENAI_API_VERSION   optional, default 2024-10-21

Run:   python prototype_demo.py            -> http://127.0.0.1:5050
       python prototype_demo.py --port 8080
"""
import argparse
import json
import os
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path
from threading import Timer

from flask import Flask, jsonify, render_template, request

BASE_DIR = Path(__file__).resolve().parent

demo = Flask(__name__,
             template_folder=str(BASE_DIR / "templates"),
             static_folder=str(BASE_DIR / "static"))
demo.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0
demo.config["TEMPLATES_AUTO_RELOAD"] = True

MAX_BRD_CHARS = 60_000

PLAN_SCHEMA = """{
  "summary": "2-3 sentences: what will be built, how long, team size",
  "risks": ["delivery risks, e.g. timeline vs go-live target"],
  "phases": [{"name": "", "weeks": 2, "goal": "", "deliverables": [""], "frs": ["FR-01"]}],
  "team": [{"role": "", "count": 1, "why": ""}],
  "needs": [{"area": "Infrastructure | Access & approvals | Devices & licences | Data | Compliance | Business decisions still open", "items": [""]}],
  "stack": [{"layer": "Web app | Mobile app | Backend API | Database | Messaging | Integration | Sign-in | Notifications | Analytics | Hosting | DevOps | Monitoring", "choice": "", "why": "reason tied to the BRD"}],
  "arch": {"columns": [{"title": "Users | Apps | Platform | Data | External systems", "nodes": [{"id": "short-id", "label": "", "sub": "technology"}]}],
           "edges": [["from-node-id", "to-node-id", "optional short label"]]},
  "screens": [{"id": "kebab-id", "name": "", "kind": "login | dashboard | list | form", "role": "who uses it", "purpose": "",
               "roles": ["login screen only: role names"], "kpis": [{"label": "", "value": ""}],
               "columns": [""], "rows": [["realistic sample values"]], "fields": ["form fields"],
               "actions": [{"label": "", "goto": "screen-id"}]}]
}"""

PLAN_SYSTEM = f"""You are a senior solution architect at a consulting firm. You read a Business
Requirements Document (BRD) and produce a practical plan to build the application.
Return ONLY a JSON object with exactly this shape:
{PLAN_SCHEMA}
Rules:
- Base everything on the BRD. Cover every functional requirement ID in some phase (Could-have items may go in a
  final "Backlog" phase with weeks 0). Respect the deployment model, regulations and go-live timeline stated in it.
- Phases: 5-8, realistic weeks. If the total exceeds the go-live target, say so in "risks".
- Stack: mainstream, supportable choices; each "why" must point to something in the BRD.
- Architecture: 4-5 columns, at most 8 nodes per column; every edge must use node ids that exist.
- Screens: 6-10 screens forming a clickable flow: one "login" screen (with "roles"), one "dashboard",
  a "list" screen per main module and "form" screens for the main actions. Every "goto" must be an existing
  screen id. Use realistic sample data for the domain.
- Plain business English, no markdown inside strings."""

ASK_SYSTEM = f"""You are a senior solution architect helping a team with the build plan for an application.
You are given the BRD, the current build plan (JSON) and the user's message.
Return ONLY a JSON object: {{"answer": "...", "plan": null}}
- "answer": a direct, concise reply in plain English. You may use short "- " bullet lines and **bold**.
  Ground it in the BRD and the plan; say so when the BRD does not cover something.
- If the user asks to CHANGE the plan (stack, phases, team, architecture, screens), apply the change and
  return the COMPLETE updated plan in "plan" using the same shape as the current plan, keeping everything
  else as it was; otherwise "plan" must be null.
Plan shape for reference:
{PLAN_SCHEMA}"""


def _azure_config():
    cfg = {k: os.environ.get(k, "").strip() for k in
           ("AZURE_OPENAI_ENDPOINT", "AZURE_OPENAI_API_KEY", "AZURE_OPENAI_DEPLOYMENT")}
    if not all(cfg.values()):
        return None
    cfg["AZURE_OPENAI_API_VERSION"] = os.environ.get("AZURE_OPENAI_API_VERSION", "2024-10-21").strip()
    return cfg


def _azure_json(system, user):
    """One chat-completions call in JSON mode. Returns (dict, deployment) or raises RuntimeError."""
    cfg = _azure_config()
    url = (f"{cfg['AZURE_OPENAI_ENDPOINT'].rstrip('/')}/openai/deployments/"
           f"{cfg['AZURE_OPENAI_DEPLOYMENT']}/chat/completions?api-version={cfg['AZURE_OPENAI_API_VERSION']}")
    payload = {
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "response_format": {"type": "json_object"},
    }
    req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"), method="POST",
                                 headers={"api-key": cfg["AZURE_OPENAI_API_KEY"], "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=110) as r:
            data = json.load(r)
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:300]
        raise RuntimeError(f"Azure OpenAI returned HTTP {e.code}: {detail}") from None
    except (urllib.error.URLError, TimeoutError) as e:
        raise RuntimeError(f"Could not reach Azure OpenAI: {getattr(e, 'reason', e)}") from None
    try:
        content = data["choices"][0]["message"]["content"]
        return json.loads(content), cfg["AZURE_OPENAI_DEPLOYMENT"]
    except (KeyError, IndexError, TypeError, json.JSONDecodeError):
        raise RuntimeError("Azure OpenAI returned a reply that is not valid JSON") from None


@demo.get("/")
def prototype():
    return render_template("prototype.html")


@demo.post("/api/build-plan")
def build_plan():
    if not _azure_config():
        return jsonify(error="Azure OpenAI is not configured"), 501
    body = request.get_json(silent=True) or {}
    brd = str(body.get("brd", ""))[:MAX_BRD_CHARS]
    if not brd.strip():
        return jsonify(error="No BRD text was sent"), 400
    try:
        plan, model = _azure_json(PLAN_SYSTEM, "BRD:\n\n" + brd)
    except RuntimeError as e:
        return jsonify(error=str(e)), 502
    return jsonify(plan=plan, model=model)


@demo.post("/api/build-plan/ask")
def build_plan_ask():
    if not _azure_config():
        return jsonify(error="Azure OpenAI is not configured"), 501
    body = request.get_json(silent=True) or {}
    brd = str(body.get("brd", ""))[:MAX_BRD_CHARS]
    question = str(body.get("question", ""))[:2000].strip()
    plan = body.get("plan") if isinstance(body.get("plan"), dict) else {}
    if not question:
        return jsonify(error="No question was sent"), 400
    user = f"BRD:\n\n{brd}\n\nCURRENT BUILD PLAN (JSON):\n{json.dumps(plan)[:40_000]}\n\nUSER MESSAGE:\n{question}"
    try:
        out, model = _azure_json(ASK_SYSTEM, user)
    except RuntimeError as e:
        return jsonify(error=str(e)), 502
    new_plan = out.get("plan") if isinstance(out.get("plan"), dict) else None
    return jsonify(answer=str(out.get("answer", "")), plan=new_plan, model=model)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description="BRD Studio AI prototype (demo)")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=5050)
    ap.add_argument("--no-browser", action="store_true", help="don't open a browser tab")
    args = ap.parse_args()

    url = f"http://{args.host}:{args.port}/"
    print(f"\n  BRD Studio AI prototype running at {url}")
    print("  Build plan engine: " + ("Azure OpenAI (" + _azure_config()["AZURE_OPENAI_DEPLOYMENT"] + ")"
                                     if _azure_config() else "rule-based (set AZURE_OPENAI_* to use Azure OpenAI)") + "\n")
    if not args.no_browser:
        Timer(1.0, lambda: webbrowser.open(url)).start()
    demo.run(host=args.host, port=args.port, debug=False, use_reloader=False)

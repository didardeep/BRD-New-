# BRD Studio — BMad agents backend (FastAPI + Gemini)

Takes a BRD (typed, uploaded, or one the Flask studio generated) and runs it through the
[BMad Method](https://github.com/bmad-code-org/BMAD-METHOD) agents, headless:

| Stage          | Agent                    | Produces                                                   |
| -------------- | ------------------------ | ---------------------------------------------------------- |
| `brief`        | 📊 Mary, Analyst          | `BRIEF.md` + BRD validation findings                       |
| `prd`          | 📋 John, PM               | `PRD.md` (FR-N traced to the BRD's BR ids)                 |
| `ux`           | 🎨 Sally, UX Designer     | `DESIGN.md` + `EXPERIENCE.md`                              |
| `architecture` | 🏗️ Winston, Architect     | `ARCHITECTURE.md` (BMad architecture spine)                |
| `epics`        | 🎯 Sofia, Product Owner   | initiative → epics → stories with Given/When/Then, `EPICS.md` |
| `build_plan`   | 🏗️ Winston                | the build plan JSON the prototype page renders             |
| on demand      | 💻 Amelia, Developer      | code + tests for one story                                 |

Every stage returns BMad's headless envelope: documents, data, `assumptions` and `open_questions`
(the agents are told to record gaps there rather than invent), stored as a new version each run.

## Agents, as BMAD defines them

The agents are loaded from BMAD-METHOD's own files (MIT), vendored in `app/bmad/assets/agents/<skill-id>/`:
each `customize.toml` gives the persona (name, icon, role, identity, style, principles) and the **menu**, and
`SKILL.md` gives the agent's mission. Nothing is retyped, so updating BMAD means copying the new files in.

Customize them the BMad way: put `<skill-id>.toml` (team) or `<skill-id>.user.toml` (personal) in
`backend/bmad_custom/`. Scalars override, arrays (principles, persistent_facts) append, menu items with the same
`code` replace and new codes append; name and title stay fixed. A new menu item with a `prompt` runs as a task.

Run any menu code: `POST /api/agents/{agent}/menu/{CODE}` with `{project_id, target, instructions}`.

| Agent | Codes that run here | Not available here |
| --- | --- | --- |
| 📊 Mary `analyst` | CREATE (brief), UPDATE, VALIDATE, BRAINSTORM, RESEARCH (BRD-grounded, no web) | CONTEXT (needs a code repo) |
| 📋 John `pm` | CREATE (PRD), UPDATE, VALIDATE | |
| 🎨 Sally `ux` | DESIGN | |
| 🏗️ Winston `architect` | ARCHITECTURE | |
| 🎯 Sofia `po` | TICKETS, REFINE (story id), REPLAN, VALIDATE, SPEC | BOARD, STORE (need a tracker) |
| 💻 Amelia `dev` | BUILD, TESTS, REVIEW (story id), RETRO | |
| 📐 Tess `templates` | EXTEND, VALIDATE, FILL (template id) | IMPORT is the upload endpoint |

VALIDATE never changes the document: it writes `review-rubric.md` against BMAD's rubric as `validation:<stage>`.
UPDATE revises the latest version per your instructions and keeps ids.

## Templates (Tess, the Template Steward)

Tess is a custom agent in BMAD's agent format (`assets/agents/bmad-agent-templates/`). The library follows BMAD's
template rules (`assets/guides/write-a-document-template.md`):

- **Upload** `POST /api/templates/upload` (`file`: .docx/.md/.txt, optional `template_id`, `agent`). A file
  that is already a BMad template is kept as written (after lint). Anything else, like your house BRD format in
  Word, Tess converts: your headings and order kept, frontmatter and guidance comments added.
- **Replace a shipped template** by uploading with its id: `brief`, `prd`, `architecture-spine`, `ticket`.
  Uploads win over shipped ones; deleting the upload brings the shipped one back.
- **Use one for a run**: `POST /api/projects/{id}/runs {"templates": {"prd": "house-prd"}}`, or
  `template_id` on `POST /api/projects/{id}/stages/{stage}`.
- **Extend** without copying: `POST /api/templates/{id}/extend {"rules": "..."}` writes an `extends:` file.
- **Fill** any template for a project: `POST /api/projects/{id}/templates/{tid}/fill` → artifact `doc:<tid>`.
- **Validate**: `POST /api/templates/{id}/validate` = deterministic lint (facilitation_order vs headings,
  frontmatter) + Tess's review.

## Run

```bash
cd brd_studio/backend
pip install -r requirements.txt
copy .env.example .env        # then put your Gemini keys in GEMINI_API_KEYS
uvicorn app.main:app --reload --port 8000
```

- API docs: http://127.0.0.1:8000/docs
- The studio page (`templates/prototype.html`) is served at http://127.0.0.1:8000/ and runs on this backend:
  - **Draft**: describe the project or attach an RFP / notes (.docx, .pdf, .xlsx, .md, .txt) and Mary (BMad
    Analyst) writes the BRD in the house template, with confidence, sources and gap questions.
  - **Edit**: every change request in plain words ("add a must-have FR for card payments", "we expect 800
    users", "make the scope shorter") is applied by Mary.
  - **Flowcharts**: Winston (BMad Architect) draws and edits the Annexure 12.1 process flows.
  - **🤖 BMad agents**: hands the BRD to the full pipeline (brief → PRD → UX → architecture → epics & stories)
    and shows every document in the chat, with a zip download.
  - **Build plan**: phases, team, stack, architecture and a clickable prototype, from Gemini.

### BRD chat endpoints (used by the page)

```
POST /api/brd/draft     multipart: brief?, domain?, file?   -> the BRD (sections, FRs, questions, flows)
POST /api/brd/revise    {instruction, sections, fr, answers, ...} -> only what changed
POST /api/brd/flow      {instruction, title?, flow?, context?}   -> a new or edited flowchart
POST /api/brd/handoff   {name, brd_text, run?, stages?}           -> BMad project + pipeline run
```
All model-written HTML is sanitised to a small tag whitelist before it is returned.
- Key health: `GET /api/llm/status` (keys shown masked, with cooldowns).

## API

```
POST /api/projects                       {name, brd_text}
POST /api/projects/upload                multipart: file (.docx/.md/.txt), name?
GET  /api/brd-outputs                    BRDs the Flask studio generated
POST /api/projects/import                {filename}   one of the above
POST /api/projects/{id}/runs             {stages?: [...]}   whole pipeline in the background -> 202
GET  /api/runs/{run_id}                  status per stage
POST /api/projects/{id}/stages/{stage}   run/re-run one stage and wait
GET  /api/projects/{id}/artifacts[/{stage}?version=N]
GET  /api/projects/{id}/export           zip of every latest artifact
POST /api/projects/{id}/stories/{story_id}/implement     Amelia writes code + tests
POST /api/projects/{id}/agents/{agent}/chat              {message, history}
GET  /api/agents                         agents with their BMAD menus
POST /api/agents/{agent}/menu/{CODE}     {project_id, target, instructions}
GET  /api/templates, /api/templates/{id}
POST /api/templates/upload | /{id}/extend | /{id}/validate
POST /api/projects/{id}/templates/{tid}/fill
DELETE /api/templates/files/{uid}
POST /api/build-plan, /api/build-plan/ask                prototype page contract
```

## Free-tier keys

Calls round-robin across `GEMINI_API_KEYS`. A 429 parks that key for the delay Google returns (an hour if
it is the daily quota) and moves on; an invalid key is dropped; when all keys are parked on the main model
the fallback model is tried, and short cooldowns are waited out up to `GEMINI_MAX_WAIT_S`. A full pipeline is
six calls (plus at most one repair retry each when a reply is malformed).

## Tests

```bash
python -m pytest -q
```
Tests use a fake LLM and a mocked Gemini transport; no key or network needed.

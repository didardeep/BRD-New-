"""BMad Method agents, loaded from BMAD-METHOD's own definitions.

Each agent is `assets/agents/<skill-id>/customize.toml` (persona + menu) plus the opening of its
`SKILL.md` (what the agent adds). Team and personal overrides work like BMad's `_bmad/custom/`:
put `<skill-id>.toml` or `<skill-id>.user.toml` in `backend/bmad_custom/`, and they merge per BMad's
structural rules: scalars override, arrays append, menu items with a matching `code` replace, new codes
append. `name` and `title` are the agent's hardcoded identity and cannot be overridden.
"""
from __future__ import annotations

import re
import tomllib

import yaml
from dataclasses import dataclass
from pathlib import Path

AGENTS_DIR = Path(__file__).resolve().parent / "assets" / "agents"
CUSTOM_DIR = Path(__file__).resolve().parents[2] / "bmad_custom"

# short API id -> BMAD skill id
SKILL_IDS = {
    "analyst": "bmad-agent-analyst",
    "pm": "bmad-agent-pm",
    "ux": "bmad-agent-ux-designer",
    "architect": "bmad-agent-architect",
    "po": "bmad-agent-po",
    "dev": "bmad-agent-dev",
    "templates": "bmad-agent-templates",  # custom agent of this backend, same format as BMAD's
}
IDENTITY_KEYS = ("name", "title")


@dataclass(frozen=True)
class MenuItem:
    code: str
    description: str
    skill: str | None = None
    prompt: str | None = None


@dataclass(frozen=True)
class Persona:
    id: str
    skill_id: str
    name: str
    title: str
    icon: str
    role: str
    identity: str
    communication_style: str
    principles: tuple[str, ...]
    persistent_facts: tuple[str, ...]
    menu: tuple[MenuItem, ...]
    mission: str  # the SKILL.md opening: "You are X. What you add is ..."

    def system_prompt(self, *, headless: bool = True) -> str:
        principles = "\n".join(f"- {p}" for p in self.principles)
        lines = [self.mission or f"You are {self.name}, the {self.title}.",
                 "You are an agent of the BMad Method (github.com/bmad-code-org/BMAD-METHOD).",
                 f"Role: {self.role}", f"Identity: {self.identity}",
                 f"Communication style: {self.communication_style}", f"Principles:\n{principles}"]
        # persistent_facts: literal facts only; `file:` entries point into a BMad project tree we don't have
        facts = [f for f in self.persistent_facts if not f.startswith("file:")]
        if facts:
            lines.append("Standing facts:\n" + "\n".join(f"- {f}" for f in facts))
        if headless:
            lines.append("Headless: no greeting, ask nothing; stay in character in what you write.")
        else:
            lines.append(f"Stay {self.name} for the whole conversation and start every message with {self.icon}.")
        return "\n".join(lines)

    def menu_item(self, code: str) -> MenuItem | None:
        return next((m for m in self.menu if m.code == code.upper()), None)

    def public(self) -> dict:
        return {"id": self.id, "skill_id": self.skill_id, "name": self.name, "title": self.title, "icon": self.icon,
                "role": self.role, "identity": self.identity, "communication_style": self.communication_style,
                "principles": list(self.principles),
                "menu": [{"code": m.code, "description": m.description} for m in self.menu]}


def merge(base: dict, override: dict) -> dict:
    """BMad structural merge for one [agent] table."""
    out = dict(base)
    for k, v in override.items():
        if k in IDENTITY_KEYS:
            continue
        if k == "menu" and isinstance(v, list):
            items = {m["code"]: m for m in out.get("menu", [])}
            for m in v:
                if isinstance(m, dict) and m.get("code"):
                    items[m["code"]] = {**items.get(m["code"], {}), **m}
            out["menu"] = list(items.values())
        elif isinstance(v, list) and isinstance(out.get(k), list):
            out[k] = out[k] + v
        else:
            out[k] = v
    return out


def _mission(skill_md: str, name: str, title: str) -> str:
    """The SKILL.md paragraph that introduces the agent ("You are ..."). Some SKILL.md files are only a
    render stub; then the frontmatter description says what the agent does."""
    skill_md = skill_md.replace("\r\n", "\n")
    m = re.match(r"^---\n(.*?)\n---\s*", skill_md, flags=re.S)
    body = skill_md[m.end():] if m else skill_md
    for para in re.split(r"\n\s*\n", body):
        para = para.strip()
        if para.startswith("You are "):
            return " ".join(para.split())
    desc = ""
    if m:
        try:
            desc = str((yaml.safe_load(m.group(1)) or {}).get("description", ""))
        except yaml.YAMLError:
            pass
    desc = re.sub(rf"^{re.escape(name)}, the {re.escape(title)}[:,.]?\s*", "", desc).strip()
    return f"You are {name}, the {title}." + (f" Your work: {desc}" if desc else "")


def load_agent(short_id: str, custom_dir: Path | None = CUSTOM_DIR) -> Persona:
    skill_id = SKILL_IDS[short_id]
    folder = AGENTS_DIR / skill_id
    agent = tomllib.loads((folder / "customize.toml").read_text(encoding="utf-8"))["agent"]
    if custom_dir is not None:
        for f in (custom_dir / f"{skill_id}.toml", custom_dir / f"{skill_id}.user.toml"):
            if f.is_file():
                agent = merge(agent, tomllib.loads(f.read_text(encoding="utf-8")).get("agent", {}))
    return Persona(
        id=short_id, skill_id=skill_id, name=agent["name"], title=agent["title"], icon=agent.get("icon", ""),
        role=agent.get("role", ""), identity=agent.get("identity", ""),
        communication_style=agent.get("communication_style", ""),
        principles=tuple(agent.get("principles", [])), persistent_facts=tuple(agent.get("persistent_facts", [])),
        menu=tuple(MenuItem(m["code"], m.get("description", ""), m.get("skill"), m.get("prompt"))
                   for m in agent.get("menu", [])),
        mission=_mission((folder / "SKILL.md").read_text(encoding="utf-8"), agent["name"], agent["title"]),
    )


def load_agents(custom_dir: Path | None = CUSTOM_DIR) -> dict[str, Persona]:
    return {sid: load_agent(sid, custom_dir) for sid in SKILL_IDS}


PERSONAS: dict[str, Persona] = load_agents()

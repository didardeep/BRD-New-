"""Prompts for Tess, the Template Steward (IMPORT, EXTEND, VALIDATE, FILL)."""
from __future__ import annotations

import json

from .stages import ENVELOPE, HEADLESS_RULES, _input_blocks, template, template_blocks
from .templates import guide

AGENT_IDS = "analyst | pm | ux | architect | po | dev | templates"

IMPORT_TASK = """IMPORT: turn the uploaded file below into a BMad document template, following the template guide.
- The file is the team's format: keep its headings, their wording and their order. If it is a filled-in document
  rather than a blank format, keep its structure and drop its content.
- Add the frontmatter (template id, version 1.0.0, a description under 80 characters, not_for when obvious,
  facilitation_order listing every `##` section id with `?` on sections that are not required, status: draft,
  title/created/updated empty), the purpose / stance / inputs / writing / done when comments above the first
  heading, `# {title}`, and one comment per `##` section saying what goes in it. Put any `###` sub-headings the file
  has inside their `##` section.
- A section is required unless the file marks it optional or conditional; then start its comment with `optional`
  or `include when:` and the condition.
- Never put example content in the template. Table columns the file defines are kept as an empty markdown table.
- In data.agent, name the agent who should fill documents from it: analyst (brief, BRD, research), pm (PRD and
  planning documents), ux, architect, po (tickets, backlog), dev, or templates when none fits."""

EXTEND_TASK = """EXTEND: write a BMad template extension that adds the team's rules below to the template, without
copying it. Frontmatter: `extends: {tid}` plus only the keys the rules change. Add a section only for a rule that
needs one, with a comment saying where it goes and what goes in it. Rules about how to coach or write go in stance,
inputs, writing or done when comments. Do not set facilitation_order unless the rules reorder or remove sections."""

REVIEW_TASK = """VALIDATE: review the template below against the template guide; the template does not change.
The lint findings are already certain; do not repeat them. Look for what lint cannot see: section comments that say
how to write well instead of what goes there, example content the model would copy, a missing or vague `done when`,
inputs that ask what the sources already hold, a description that would not help choose the template, a section
marked required that should be optional or the other way round. Zero findings is a valid result."""

FILL_TASK = """FILL: write the project's document from the template below, headless. Follow the template's comments
as the coach would, settle every section (fill required ones; for optional and include-when ones, decide from the
inputs and name what you left out and why in assumptions), and never emit the template's comments. Use the BRD and
the project's BMad artifacts as sources; keep their ids."""


def _guide_block() -> list[str]:
    return ["", '<guide name="write-a-document-template.md">', guide("write-a-document-template.md"), "</guide>"]


def import_prompt(source_text: str, filename: str, template_id: str | None, agent: str | None) -> str:
    hints = []
    if template_id:
        hints.append(f"The template id must be `{template_id}`.")
    if agent:
        hints.append(f"The agent who fills it is `{agent}`.")
    parts = [HEADLESS_RULES, "", f"TASK: {IMPORT_TASK}"] + ([""] + hints if hints else [])
    parts += _guide_block()
    parts += ["", '<example-template name="brief">', template("template-brief.md"), "</example-template>"]
    parts += ["", f'<uploaded-file name="{filename}">', source_text, "</uploaded-file>",
              "", "OUTPUT: one JSON object with exactly this shape:",
              ENVELOPE.format(documents='{"TEMPLATE.md": "the full template file"}',
                              data='{"template_id": "", "description": "", "agent": "' + AGENT_IDS + '"}')]
    return "\n".join(parts)


def extend_prompt(tid: str, blocks: list[tuple[str, str]], rules: str) -> str:
    parts = [HEADLESS_RULES, "", "TASK: " + EXTEND_TASK.format(tid=tid)]
    parts += _guide_block() + template_blocks(blocks)
    parts += ["", "<team-rules>", rules, "</team-rules>", "", "OUTPUT: one JSON object with exactly this shape:",
              ENVELOPE.format(documents='{"EXTENSION.md": "the full extension file"}', data="{}")]
    return "\n".join(parts)


def review_prompt(blocks: list[tuple[str, str]], lint_findings: list[dict]) -> str:
    parts = [HEADLESS_RULES, "", f"TASK: {REVIEW_TASK}"]
    parts += _guide_block() + template_blocks(blocks)
    parts += ["", "<lint-findings>", json.dumps(lint_findings, ensure_ascii=False), "</lint-findings>",
              "", "OUTPUT: one JSON object with exactly this shape:",
              ENVELOPE.format(documents='{"template-review.md": "markdown"}',
                              data='{"verdict": "", "findings": [{"severity": "high | medium | low", '
                                   '"location": "section or frontmatter key", "finding": "", "fix": ""}]}')]
    return "\n".join(parts)


def fill_prompt(tid: str, blocks: list[tuple[str, str]], brd: str, inputs: dict[str, dict],
                project_name: str, instructions: str | None, filename: str) -> str:
    parts = [HEADLESS_RULES, "", f"PROJECT: {project_name}", "", f"TASK: {FILL_TASK}"]
    parts += template_blocks(blocks)
    parts += ["", "<input type=\"brd\">", brd, "</input>"] + _input_blocks(inputs)
    if instructions:
        parts += ["", "<request>", instructions, "</request>"]
    parts += ["", "OUTPUT: one JSON object with exactly this shape:",
              ENVELOPE.format(documents='{"' + filename + '": "markdown"}', data="{}")]
    return "\n".join(parts)

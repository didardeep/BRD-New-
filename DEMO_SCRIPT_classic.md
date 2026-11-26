# BRD Studio (classic app): demo script

About 10 minutes. Spoken lines are in quotes; **[DO]** is what you click.

---

## Before the meeting (5 min)

1. Start the app:
   ```
   cd brd_studio
   python app.py
   ```
   Open http://127.0.0.1:5000. Use `python app.py --host 0.0.0.0` only if
   the audience joins from their own machines.
2. Click **Clear** in the top bar so you start from an empty draft.
3. Have `Sample_RFP_Inventory_System.docx` (in the parent folder) ready
   to upload.
4. Backup: run `python demo_kbot.py` once. It writes
   `outputs/BRD_KBOT_AI_v1_0.docx`, a finished BRD you can open if
   anything misbehaves live.

---

## 1. Opening (1 min)

"Writing a BRD usually takes a business analyst two to three days, and
every team formats it differently. BRD Studio produces a BRD in our house
template in minutes, from an RFP or from a short guided interview."

"Three things to keep in mind as I go:
- it fills the **real house template**: cover page, document control,
  numbered sections and tables;
- it is **transparent**: anything it could not ground in your input is
  marked `[VERIFY]`;
- it runs **on this machine**: no API key, no data leaves the network."

**[DO]** Click **Sample BRD** in the top bar and scroll a couple of pages.

"This is the target output, our in-house BRD. Everything the tool
produces follows this layout."

Close the sample.

---

## 2. Prefill from an RFP (1.5 min)

**[DO]** Top bar → **Upload RFP** → choose `Sample_RFP_Inventory_System.docx`.

"Most engagements start with an RFP or a pile of notes. Instead of
retyping, I upload it. The tool reads each paragraph and routes it to the
question it best answers."

"This matching runs locally. By default it uses keyword similarity, and
it can use a small local language model if one is installed. Either way
the output is a **draft**: we review it in the next steps."

---

## 3. Step 1: Project Details (1 min)

**[DO]** Open **Project Details** in the left rail.

"These fields feed the cover page and document control: project name,
client, version, who prepared, reviewed and sponsored it."

"**Project type** matters. Pick Agile, AI/GenAI, Infrastructure, or
Research, and section 9, Roles and RACI, switches to the matching house
preset. AI projects also get the AI stakeholder role mapping."

**[DO]** Fill or confirm a couple of fields and pick a project type.

---

## 4. Step 2: Core Questions (1.5 min)

**[DO]** Open **Core Questions**. Show a couple that were prefilled from
the RFP.

"These are the questions a functional person can answer without IT: the
problem, objectives, scope, users, success metrics. Several are already
filled from the RFP."

**[DO]** Click the mic and dictate one answer (optional).

"If it's quicker to talk, you can dictate. Speech-to-text also works
offline."

"Nothing asked here is asked again later, so there's no duplication."

---

## 5. Step 3: Detail Fields (1 min)

**[DO]** Open **Detail Fields** and scroll.

"These are the technical follow-ups: interfaces, NFRs, challenges, to-be
process. Most are derived from the core answers automatically, and you
override only where you know better."

---

## 6. Step 4: Template Tables (1.5 min)

**[DO]** Open **Template Tables**. Show Functional Requirements and
Integrations.

"These are the house template tables: functional and non-functional
requirements, open items, change control, integrations, assumptions,
dependencies, constraints. IDs such as FR-01, NFR-01 and OI-01 are
numbered automatically."

**[DO]** Open the flowchart drawer, add or edit a couple of steps, and
show the live diagram.

"Process flowcharts are built from simple steps, with swim lanes when
there are several roles, and they go into the annexure."

---

## 7. Step 5: Create Document (1.5 min)

**[DO]** Open **Create Document**. Point to the **Readiness Checklist** ring.

"Before generating, the readiness checklist shows how complete each
section is. Nothing is ever blocked: a draft that starts the
conversation is better than a blank page."

**[DO]** Generate, preview, then **Download .docx** and open it in Word.

"Here is the BRD in Word: cover page, document control, a table of
contents that refreshes when the file opens, and sections 1 to 12 with
the real tables."

"Notice the amber `[VERIFY]` tags. Every sentence from your input is
plain text; every sentence that fell back to standard wording is flagged.
The reviewer sees at a glance what still needs confirming."

"There's an optional annexure with a readiness table and a prioritised
list of open questions for the client, ready to paste into the next
discovery call."

---

## 8. Your own template, and saving work (30 sec)

"If a client has their own template, upload the .docx or .dotx and the
tool fills it in place, keeping their letterhead and styles."

"Drafts can be saved with **Save Draft** and reopened from **Projects** in the top bar, so a
BRD can be built over several sessions."

---

## 9. Close (30 sec)

"To sum up: hours instead of days, our house format every time, honest
about what is still unverified, and fully on-premise. A short intro
email gets you to about 40% grounded content; answering the core
questions gets you to 60–75%."

"Next step: pilot it on one live engagement and compare the time spent
against our usual BRD effort."

---

## Likely questions

| Question | Answer |
|---|---|
| Does it use ChatGPT / send data out? | No. All generation is rule-based and runs locally. The optional matching model also runs on this machine. |
| How accurate is it? | It doesn't invent content. Ungrounded text is tagged `[VERIFY]`, and the grounding score shows the share that came from your input. |
| Can we edit the output? | Yes. It's a normal Word document. |
| Can it use a client's template? | Yes. Upload the .docx/.dotx and it fills tables and placeholders in place. |
| What if the RFP is messy? | Prefill is a draft. You review it in Core Questions and Detail Fields before generating. |

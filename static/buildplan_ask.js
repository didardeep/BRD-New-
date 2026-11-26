/* =====================================================================
   BRD Studio prototype: ASK ABOUT THE BUILD PLAN
   Questions and changes in plain words once a build plan exists.
   Azure OpenAI answers when configured (POST /api/build-plan/ask);
   otherwise localAnswer() handles the common questions and changes.
   Uses globals from prototype.js and buildplan.js.
   ===================================================================== */


const PLAN_CREATE = /\b(build ?plan|implementation plan|delivery plan|project plan|how (do|would|should|can|will) we build|how to build|plan (the )?build)\b/;
const PLAN_REFRESH = /\b(update|refresh|regenerate|re-?generate|redo|rebuild|recreate)\b.*\b(build ?plan|plan)\b/;
const PLAN_WORDS = /\b(plan|phases?|tech ?stack|stack|architecture|archi|diagram|prototype|screens?|team|people|resources?|fte|effort|cost|budget|weeks?|backend|back-end|frontend|front-end|web app|mobile app|database|db|framework|queue|messaging|hosting|monitoring|devops|sso|analytics|power bi|react|fastapi|python|java|node|postgres\w*|prerequisites?|from the client|before (we|you) start)\b|\.net\b/;
const QUESTION = /\?|^(what|why|how|which|when|who|where|explain|tell|show|list|describe|can|could|should|is|are|do|does|give)\b/;
const CHANGE = /\b(use|switch|move|change|replace|swap|instead)\b/;

/* BRD edits (assumptions, sections, requirements, exports) belong to the BRD chat. */
function isBrdEdit(t) {
  return /\b(deploy\w*|host\w*|go-?live|concurrent|users?|regulat\w*|fr-?\s?\d+|section|scope|summary|objectives?|risks?|assumptions?|stakeholders?|integrations?|flow ?charts?|rename|domain|final|word|pdf|download|export)\b/.test(t)
    && !/\b(plan|stack|architecture|prototype|phases?)\b/.test(t) && !/\b(aws|azure|gcp|on-?prem\w*)\b.*\binstead\b/.test(t);
}

/* Decide whether a message is about the build plan. Returns the action to run, or null.
   Every action shows its result in the Build plan chat (PLAN_BOX). */
function planAction(text) {
  const t = text.toLowerCase().trim();
  if (!state.drafted) return null;
  if (PLAN_REFRESH.test(t) || (!BP.plan && (PLAN_CREATE.test(t) || /\b(tech ?stack|architecture|clickable prototype)\b/.test(t)))) {
    return () => startBuildPlan();
  }
  if (!BP.plan) return null;
  // "download / save the prototype" -> standalone HTML; "download the plan" -> Word
  if (/\b(download|save|export|give me|send)\b/.test(t)) {
    if (/\b(prototype|screens?)\b/.test(t)) return () => { exportPrototype(); botReply(300, b => { b.innerHTML = "<p>Saved the clickable prototype as a single HTML file. It opens offline in any browser and is also kept in <b>History</b>.</p>"; }, PLAN_BOX); };
    if (/\b(plan|build plan)\b/.test(t)) return () => { exportBuildPlan(); botReply(300, b => { b.innerHTML = "<p>Downloaded the build plan as a Word document. It is also kept in <b>History</b>.</p>"; }, PLAN_BOX); };
  }
  // "show the plan / prototype / stack / phases": post the plan card on that tab
  if (/\b(show|open|see|view|display)\b/.test(t) && !CHANGE.test(t)) {
    const tab = /\bprototype|screens?\b/.test(t) ? "proto" : /\b(architecture|archi|diagram)\b/.test(t) ? "arch"
      : /\b(tech ?stack|stack)\b/.test(t) ? "stack" : /\b(team|needs?|needed|required)\b/.test(t) ? "needs"
      : (PLAN_CREATE.test(t) || /\b(plan|phases?)\b/.test(t)) ? "phases" : null;
    if (tab) return () => showPlanCard(tab);
  }
  if (isBrdEdit(t)) return null;
  const cloudSwitch = /\b(aws|amazon|azure|gcp|google cloud|on-?prem\w*)\b/.test(t) && CHANGE.test(t);
  if (!PLAN_WORDS.test(t) && !cloudSwitch) return null;
  return () => askPlan(text);
}

/* Message typed in the Build plan chat. */
function sendPlan() {
  if (state.busy) return;
  const ta = $("#plan-msg");
  const text = ta.value.trim();
  if (!text) { ta.focus(); return; }
  addMsg("user", esc(text), false, PLAN_BOX);
  ta.value = ""; autoGrow(ta);
  handlePlan(text);
}
function handlePlan(text) {
  if (!state.drafted) {
    return botReply(400, b => { b.innerHTML = `<p>There's no BRD yet. Use <b>＋ Plan another project</b> to pick a saved BRD, upload one or describe the project, and I'll draft the BRD and its build plan.</p>`; }, PLAN_BOX);
  }
  if (!BP.plan) return startBuildPlan();   // on this page, any message before the plan exists means "make the plan"
  const act = planAction(text);
  if (act) return act();
  if (isBrdEdit(text.toLowerCase())) {
    return botReply(400, b => {
      b.innerHTML = `<p>That's a change to the BRD itself. Make it in <b>BRD Chat</b>, then say “update the build plan” here to refresh the plan.</p>
        <p><button class="btn small primary" data-view-go="chat">💬 Go to BRD Chat</button></p>`;
    }, PLAN_BOX);
  }
  askPlan(text);   // anything else: answered by Azure OpenAI or the rule-based planner
}

async function askPlan(question) {
  if (state.busy) return;
  const b = addMsg("bot", '<span class="typing" aria-label="AI is typing"><i></i><i></i><i></i></span>', false, PLAN_BOX);
  setBusy(true);
  const [ai] = await Promise.all([fetchAiAnswer(question), new Promise(r => later(r, 600))]);
  let html;
  BP.changed = false;
  if (ai.answer) {
    if (ai.plan) { BP.plan = { ...mergePlan(ai.plan, BP.plan), source: BP.plan.source }; BP.changed = true; }
    html = mdLite(ai.answer);
  } else {
    if (ai.error && !["not-configured", "offline"].includes(ai.error)) showToast("Azure OpenAI call failed: " + ai.error + ". Answering with the rule-based planner.");
    html = localAnswer(question);
  }
  // A changed plan is re-posted in the chat, opened on the tab the change touched.
  const t = question.toLowerCase();
  if (BP.changed) {
    const tab = /\b(phases?|weeks?|timeline)\b/.test(t) ? "phases" : /\b(team|people|roles?)\b/.test(t) ? "needs"
      : /\b(architecture|diagram)\b/.test(t) ? "arch" : /\b(prototype|screens?)\b/.test(t) ? "proto" : "stack";
    html += `<p class="bp-src">Updated build plan:</p>` + planCardHtml(BP.plan, tab) + askChipsHtml();
  } else if (/\b(prototype|screens?)\b/.test(t)) {
    html += planCardHtml(BP.plan, "proto");
  }
  setBusy(false);
  b.classList.add("wide-bubble");
  b.innerHTML = html;
  hydratePlanCards(b);
  renderDocBar();
  scrollDown();
  saveSessionSoon();
}
function showPlanCard(tab) {
  const intro = { proto: "Here's the clickable prototype. Sign in, open each module and use the buttons.",
    arch: "Here's the architecture.", stack: "Here's the tech stack.", needs: "Here's what's needed: team, infrastructure, access and data.",
    phases: "Here's the build plan." }[tab];
  botReply(500, b => {
    b.classList.add("wide-bubble");
    b.innerHTML = `<p>${intro}</p>` + planCardHtml(BP.plan, tab) + askChipsHtml();
    hydratePlanCards(b);
  }, PLAN_BOX);
}
async function fetchAiAnswer(question) {
  if (location.protocol === "file:") return { error: "offline" };
  try {
    const plan = { ...BP.plan }; delete plan.source;
    const r = await fetch("/api/build-plan/ask", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ brd: brdText(), plan, question }) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 501 || r.status === 404) return { error: "not-configured" };
    if (!r.ok || !j.answer) return { error: j.error || `HTTP ${r.status}` };
    return { answer: str(j.answer, 6000), plan: j.plan && typeof j.plan === "object" ? j.plan : null };
  } catch (e) { return { error: e.message }; }
}
/* Minimal, safe markdown: paragraphs, bullets and **bold**. */
function mdLite(s) {
  const bold = x => esc(x).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  const out = []; let list = null;
  String(s).split(/\n/).forEach(l => {
    const m = l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)/);
    if (m) { (list = list || []).push(`<li>${bold(m[1])}</li>`); return; }
    if (list) { out.push(`<ul>${list.join("")}</ul>`); list = null; }
    if (l.trim()) out.push(`<p>${bold(l.trim().replace(/^#+\s*/, ""))}</p>`);
  });
  if (list) out.push(`<ul>${list.join("")}</ul>`);
  return out.join("");
}

const LAYER_ALIASES = [
  ["Backend API", /\b(backend|back-end|api|server)\b/], ["Web app", /\b(frontend|front-end|web ?app|ui)\b/],
  ["Mobile app", /\bmobile\b/], ["Database", /\b(database|db)\b/],
  ["Messaging", /\b(queue|messaging)\b/], ["Analytics", /\b(analytics|dashboards?|bi)\b/],
  ["Monitoring", /\bmonitoring\b/], ["DevOps", /\b(devops|ci\/?cd|pipeline)\b/], ["Sign-in", /\b(sso|sign-?in|auth\w*|login)\b/],
];
const niceTech = s => s.replace(/\b\w/g, c => c.toUpperCase()).replace(/\.net\b/i, ".NET").replace(/\bAws\b/, "AWS").replace(/sql\b/i, "SQL");

function localAnswer(q) {
  const p = BP.plan, t = q.toLowerCase();
  const weeks = p.phases.reduce((s, x) => s + x.weeks, 0);
  const people = p.team.reduce((s, x) => s + x.count, 0);
  const list = items => `<ul>${items.join("")}</ul>`;

  // Change: cloud provider
  const prov = t.match(/\b(aws|amazon|azure|gcp|google cloud|on-?prem\w*)\b/);
  if (prov && CHANGE.test(t) && !LAYER_ALIASES.some(([, re]) => re.test(t))) {
    const P = /aws|amazon/.test(prov[1]) ? "AWS" : /gcp|google/.test(prov[1]) ? "GCP" : /on-?prem/.test(prov[1]) ? "On-prem" : "Azure";
    BP.over.provider = P; BP.changed = true;
    BP.plan = { ...localPlan(), source: p.source };
    return `<p>Done. Hosting switched to <b>${P}</b>. I updated the tech stack, the architecture diagram and the infrastructure needs:</p>` +
      list(BP.plan.stack.filter(s => /Database|Messaging|Hosting|Sign-in|Monitoring|Integration/.test(s.layer)).map(s => `<li><b>${esc(s.layer)}:</b> ${esc(s.choice)}</li>`));
  }
  // Change: one layer of the stack ("use .NET for the backend", "switch the database to MongoDB")
  const lay = CHANGE.test(t) && LAYER_ALIASES.find(([, re]) => re.test(t));
  if (lay) {
    const m = t.match(/\b(?:use|with)\s+(.+?)\s+(?:for|as|on|in)\b/) || t.match(/\b(?:to|with|use)\s+([^,.!?]+?)(?:\s+instead)?[.!?]*$/);
    const choice = m && m[1].replace(/^(a|an|the)\s+/, "").replace(/\b(backend|back-end|frontend|front-end|database|db)\b/g, "").trim();
    if (choice) {
      const nice = niceTech(choice);
      BP.over.layers[lay[0]] = nice; BP.changed = true;
      const row = p.stack.find(s => s.layer === lay[0]);
      if (row) { row.choice = nice; row.why = "Changed at your request"; }
      else p.stack.push({ layer: lay[0], choice: nice, why: "Added at your request" });
      return `<p>Done. <b>${esc(lay[0])}</b> is now <b>${esc(nice)}</b> in the tech stack. Check that the team has these skills; the timeline assumes the same effort.</p>`;
    }
  }
  // "why X?" about a stack choice
  if (/\bwhy\b/.test(t)) {
    const STOP = ["for", "with", "and", "the", "database", "apps", "app", "azure", "amazon", "google", "cloud"];
    const words = t.split(/[^a-z0-9.#+]+/);
    const row = (/\b(aws|azure|gcp|cloud|on-?prem\w*)\b/.test(t) && p.stack.find(s => s.layer === "Hosting"))
      || (/\bqueue\b/.test(t) && p.stack.find(s => s.layer === "Messaging"))
      || p.stack.find(s => t.includes(s.layer.toLowerCase())
        || s.choice.toLowerCase().split(/[^a-z0-9.#+]+/).some(w => w.length > 2 && !STOP.includes(w) && words.includes(w)));
    if (row) return `<p><b>${esc(row.layer)}: ${esc(row.choice)}.</b> ${esc(row.why)}.</p><p>Want something else? Say e.g. “use .NET for the backend”.</p>`;
  }
  // A named phase
  const ph = p.phases.find(x => x.name.toLowerCase().split(/[^a-z]+/).filter(w => w.length > 4).some(w => t.includes(w)));
  if (ph && !/\b(team|people|stack|architecture|prototype)\b/.test(t)) {
    return `<p><b>${esc(ph.name)}</b>: ${ph.weeks ? `${ph.weeks} weeks` : "not scheduled yet"}. ${esc(ph.goal)}</p>` + (ph.deliverables.length ? list(ph.deliverables.map(d => `<li>${esc(d)}</li>`)) : "");
  }
  if (/\b(cost|budget|effort|person|man)\b/.test(t)) {
    const pw = Math.round(people * weeks);
    return `<p>Effort is roughly <b>${pw} person-weeks</b> (about ${people} people for ${weeks} weeks). Multiply by your blended weekly rate for a first budget figure, and add licences and cloud costs separately.</p>`;
  }
  if (/\b(team|people|resources?|fte|roles?|hire|skills?)\b/.test(t)) return `<p>About <b>${people} people</b>:</p>` + list(p.team.map(x => `<li><b>${esc(x.role)}</b> × ${x.count}: ${esc(x.why)}</li>`));
  if (/\b(prototype|screens?|ux|pages?)\b/.test(t)) return `<p>The clickable prototype has <b>${p.screens.length} screens</b>:</p>` + list(p.screens.map(s => `<li><b>${esc(s.name)}</b> (${esc(s.role)}): ${esc(s.purpose)}</li>`));
  if (/\b(architecture|archi|diagram|components?)\b/.test(t)) {
    return `<p>The architecture has ${p.arch.columns.length} layers:</p>` + list(p.arch.columns.map(c => `<li><b>${esc(c.title)}:</b> ${c.nodes.map(n => esc(n.label)).join(", ")}</li>`)) +
      `<div class="bp-arch">${archSvg(p.arch)}</div>`;
  }
  if (/\b(stack|tech\w*|tools?|framework|languages?|backend|frontend|database|db|hosting)\b/.test(t)) return list(p.stack.map(s => `<li><b>${esc(s.layer)}:</b> ${esc(s.choice)}. ${esc(s.why)}</li>`));
  if (/\b(need|needed|required|prerequisites?|access|licen[cs]es?|devices?|infra\w*|before (we|you) start)\b/.test(t)) return p.needs.map(n => `<p><b>${esc(n.area)}</b></p>` + list(n.items.map(i => `<li>${esc(i)}</li>`))).join("");
  if (/\b(risks?|concerns?|feasib\w*|deadline|on time)\b/.test(t)) {
    return p.risks.length ? list(p.risks.map(r => `<li>${esc(r)}</li>`)) : `<p>The plan (${weeks} weeks) fits the go-live target in the BRD. The main delivery risks are in section 6 of the BRD.</p>`;
  }
  if (/\b(phases?|plan|timeline|weeks?|how long|duration|schedule)\b/.test(t)) {
    return `<p>About <b>${weeks} weeks</b> in ${p.phases.length} phases:</p>` + list(p.phases.map(x => `<li><b>${esc(x.name)}</b>: ${x.weeks ? x.weeks + " wk" : "later"}. ${esc(x.goal)}</li>`));
  }
  return `<p>I can answer questions about the build plan: phases and timeline, team and effort, tech stack (“why PostgreSQL?”), architecture, prototype screens and what's needed. I can also change it, e.g. “use AWS instead” or “use .NET for the backend”.</p>
    <p class="bp-src">With Azure OpenAI configured, any free-form question works.</p>`;
}

/* =====================================================================
   BRD Studio prototype: BUILD PLAN
   Reads the drafted BRD and proposes how to build it: phases, what is
   needed, tech stack, architecture diagram and a clickable prototype.

   Source of the plan:
     1. Azure OpenAI, through POST /api/build-plan (prototype_demo.py),
        when AZURE_OPENAI_* environment variables are set on the server;
     2. otherwise the rule-based planner below (works offline).
   Both produce the same JSON shape, so the renderers don't care which
   one ran. Uses globals from prototype.js (state, MOCK, esc, ...).
   ===================================================================== */

const BP = { plan: null, tab: "phases", over: { provider: null, layers: {} } };
/* The build plan has its own chat on the Build plan page; every plan message goes there. */
const PLAN_BOX = "#plan-chat";

/* ---------------------------------------------------------------------
   READ THE BRD
   --------------------------------------------------------------------- */
function htmlToText(html) {
  const d = document.createElement("div");
  d.innerHTML = String(html)
    .replace(/<\/(li|p|h4|tr|ul)>/gi, "$&\n")
    .replace(/<\/t[dh]>/gi, " | $&");
  return d.textContent.replace(/[ \t]+\n/g, "\n").replace(/\n{2,}/g, "\n").trim();
}
/* Plain text of the current BRD (with the user's edits): what the LLM reads. */
function brdText() {
  return `Project: ${state.projectName}\nDomain: ${domainName()}\n\n` +
    MOCK.sections.filter(s => !s.flow)
      .map(s => `## ${s.no} ${s.name}\n${htmlToText(sectionHtml(s))}`).join("\n\n") +
    (state.flows.length ? `\n\n## 12.1 Process flowcharts\n${state.flows.map(f => "- " + f.title).join("\n")}` : "");
}

const MODULE_RULES = [
  ["Receiving & Transfers", /receipt|receiv|transfer|dispatch|goods/i],
  ["Replenishment",         /reorder|min\/max|requisition|replenish|purchase/i],
  ["Stock Counts",          /count|variance|adjust/i],
  ["Dashboards & Reports",  /dashboard|report|export|kpi|analytics/i],
  ["Notifications",         /notif|push|sms|email|whatsapp/i],
];
function brdFacts() {
  const text = brdText();
  const low = text.toLowerCase();
  const frs = state.fr.map(r => ({ id: r[0], text: r[1], actor: r[2], prio: r[3] }));
  const actors = [...new Set(frs.map(f => f.actor).filter(a => a && a !== "TBC"))];
  const integrations = [...sectionHtml(secById("integrations")).matchAll(/<li><b>([^<]+?):?<\/b>/g)]
    .map(m => m[1].replace(/:$/, "").trim());
  const modules = [];
  frs.forEach(f => {
    const name = (MODULE_RULES.find(([, re]) => re.test(f.text)) || ["Core Features"])[0];
    let m = modules.find(x => x.name === name);
    if (!m) modules.push(m = { name, frs: [] });
    m.frs.push(f);
  });
  const dep = String(state.answers.deployment || "");
  const fromBrd = /aws|amazon/i.test(dep) ? "AWS" : /gcp|google/i.test(dep) ? "GCP"
    : /on-?prem/i.test(dep) && !/hybrid|cloud/i.test(dep) ? "On-prem" : "Azure";
  const provider = (BP.over && BP.over.provider) || fromBrd;   // "use AWS instead" in chat wins
  return {
    text, frs, actors, integrations, modules, provider,
    hybrid: /hybrid/i.test(dep) || (/on-?prem/i.test(low) && provider !== "On-prem"),
    mobile: /scan|handheld|mobile|barcode/.test(low),
    offline: /offline/.test(low),
    dashboards: /dashboard|report|kpi/.test(low),
    notify: /alert|notif/.test(low),
    sap: /\bsap\b/.test(low),
    regs: (state.answers.regs || []).filter(r => r !== "None"),
    golive: String(state.answers.golive || ""),
    users: String(state.answers.users || ""),
    open: MOCK.questions.filter(q => !state.confirmed[q.id]).map(q => GAP_LABEL[q.id]),
  };
}

/* ---------------------------------------------------------------------
   RULE-BASED PLANNER (offline fallback)
   --------------------------------------------------------------------- */
const STACKS = {
  Azure:  { host: "Azure Container Apps", db: "Azure Database for PostgreSQL", queue: "Azure Service Bus", auth: "Microsoft Entra ID (SSO)", mon: "Azure Monitor + Application Insights", push: "Azure Notification Hubs", int: "Azure API Management + Logic Apps", ci: "GitHub Actions or Azure DevOps, Terraform" },
  AWS:    { host: "AWS ECS Fargate", db: "Amazon RDS for PostgreSQL", queue: "Amazon SQS", auth: "Amazon Cognito (federated with corporate SSO)", mon: "Amazon CloudWatch", push: "Amazon SNS", int: "Amazon API Gateway + AWS Step Functions", ci: "GitHub Actions, Terraform" },
  GCP:    { host: "Google Cloud Run", db: "Cloud SQL for PostgreSQL", queue: "Google Pub/Sub", auth: "Google Identity Platform (SSO)", mon: "Google Cloud Monitoring", push: "Firebase Cloud Messaging", int: "Apigee + Cloud Workflows", ci: "GitHub Actions, Terraform" },
  "On-prem": { host: "Docker on Kubernetes (on-prem cluster)", db: "PostgreSQL", queue: "RabbitMQ", auth: "Keycloak, federated with Active Directory", mon: "Prometheus + Grafana", push: "Firebase Cloud Messaging", int: "Integration service in the API layer", ci: "GitLab CI or Jenkins, Ansible" },
};

function localPlan() {
  const f = brdFacts();
  const S = STACKS[f.provider];
  const must = f.frs.filter(x => x.prio === "Must"), should = f.frs.filter(x => x.prio === "Should"), could = f.frs.filter(x => x.prio === "Could");
  const pilot = /pilot|phased|wave/i.test(f.golive);

  const phases = [
    { name: "Discovery & design", weeks: 2, goal: "Confirm open points, design the screens and sign off the architecture.",
      deliverables: ["Signed-off BRD", "Clickable UX wireframes", "Solution architecture and integration specs",
        ...(f.open.length ? [`Answers for open assumptions: ${f.open.join(", ")}`] : [])], frs: [] },
    { name: "Foundation", weeks: 2, goal: "Environments, pipelines, sign-in and the data model.",
      deliverables: [`Dev / Test / Prod on ${f.provider}`, "CI/CD pipeline", S.auth + " sign-in", "Database schema", "Integration stubs"], frs: [] },
    { name: "MVP build (Must have)", weeks: Math.max(4, Math.ceil(must.length * 0.8)), goal: "Build every Must-have requirement in 2-week sprints.",
      deliverables: must.map(x => `${x.id}: ${x.text}`), frs: must.map(x => x.id) },
  ];
  if (f.integrations.length) phases.push({ name: "Integrations", weeks: Math.max(3, Math.ceil(f.integrations.length * 1.5)),
    goal: "Connect to the systems named in the BRD, with retries and monitoring.", deliverables: f.integrations.map(i => `Interface: ${i}`), frs: [] });
  if (should.length) phases.push({ name: "Release 2 (Should have)", weeks: Math.max(2, Math.ceil(should.length * 0.8)),
    goal: "Add the Should-have requirements.", deliverables: should.map(x => `${x.id}: ${x.text}`), frs: should.map(x => x.id) });
  phases.push({ name: "Testing & UAT", weeks: 3, goal: "System, performance, security and user acceptance testing.",
    deliverables: ["Test cases traced to every FR", "Performance test against the NFR targets", "Security / VAPT report",
      ...f.regs.map(r => `${r} compliance check`), "UAT sign-off"], frs: [] });
  phases.push(pilot
    ? { name: "Pilot & rollout", weeks: 6, goal: "Pilot in a few sites, fix issues, then roll out in waves.", deliverables: ["Pilot go-live", "Training and super-users", "Rollout waves", "Hypercare (2 weeks per wave)"], frs: [] }
    : { name: "Go-live & hypercare", weeks: 3, goal: "Cut-over, training and early-life support.", deliverables: ["Cut-over plan", "User training", "Hypercare (2 weeks)"], frs: [] });
  if (could.length) phases.push({ name: "Backlog (Could have)", weeks: 0, goal: "Not planned yet. Pick these up after go-live.",
    deliverables: could.map(x => `${x.id}: ${x.text}`), frs: could.map(x => x.id) });

  const team = [
    { role: "Project manager", count: 1, why: "Plan, RAID log, client governance" },
    { role: "Business analyst", count: 1, why: "Owns the BRD, user stories and UAT" },
    { role: "Solution architect", count: 0.5, why: "Architecture, integrations, NFRs" },
    { role: "UX / UI designer", count: 1, why: "Wireframes and design system (first phases)" },
    { role: "Frontend developer", count: f.modules.length > 3 ? 2 : 1, why: "Web app for " + (f.actors.filter(a => !/staff/i.test(a)).join(", ") || "users") },
    ...(f.mobile ? [{ role: "Mobile developer", count: 1, why: `Mobile app${f.offline ? " with offline sync" : ""}` }] : []),
    { role: "Backend developer", count: 2, why: `${f.modules.length} modules: ${f.modules.map(m => m.name).join(", ")}` },
    ...(f.integrations.length ? [{ role: f.sap ? "SAP / integration developer" : "Integration developer", count: 1, why: f.integrations.join(", ") }] : []),
    ...(f.dashboards ? [{ role: "BI developer", count: 0.5, why: "Dashboards and reports" }] : []),
    { role: "QA engineer", count: f.frs.length > 10 ? 2 : 1, why: "Functional, regression and performance testing" },
    { role: "DevOps engineer", count: 0.5, why: "Environments, CI/CD, monitoring" },
  ];

  const REG_NEEDS = { "DPDP Act 2023": "DPDP: consent notices, data stored in an India region, privacy impact assessment",
    GST: "GST: e-way bill / e-invoice rules for stock transfers", "PCI-DSS": "PCI-DSS: never store card data; use a tokenising payment provider" };
  const needs = [
    { area: "Infrastructure", items: [`${f.provider} subscription with Dev, Test and Prod environments`,
      ...(f.hybrid && f.provider !== "On-prem" ? [`Secure link to on-prem systems (site-to-site VPN or ${{ Azure: "ExpressRoute", AWS: "AWS Direct Connect", GCP: "Cloud Interconnect" }[f.provider]})`] : []),
      `Sized for ${!f.users ? "the expected users" : /user/i.test(f.users) ? f.users : f.users + " concurrent users"}`] },
    { area: "Access & approvals", items: [`SSO app registration (${S.auth})`,
      ...f.integrations.map(i => `Test access and credentials for ${i}`), "Architecture and security sign-off from client IT"] },
    ...(f.mobile || f.dashboards ? [{ area: "Devices & licences", items: [
      ...(f.mobile ? ["Handheld scanners or Android devices, enrolled in MDM (e.g. Microsoft Intune)"] : []),
      ...(f.dashboards ? ["BI licences for dashboard users (e.g. Power BI Pro)"] : [])] }] : []),
    { area: "Data", items: ["Clean master data (items, locations, users)", "Opening balances / migration from the current system", "Test data for UAT"] },
    ...(f.regs.length ? [{ area: "Compliance", items: f.regs.map(r => REG_NEEDS[r] || `${r}: compliance review`) }] : []),
    ...(f.open.length ? [{ area: "Business decisions still open", items: f.open.map(o => `${o} (assumed in the BRD, needs confirmation)`) }] : []),
  ];

  const stack = [
    { layer: "Web app", choice: "React + TypeScript", why: "Dashboards and admin screens for office users" },
    ...(f.mobile ? [{ layer: "Mobile app", choice: f.offline ? "React Native (Expo) + SQLite offline store" : "React Native (Expo)",
      why: f.offline ? "Barcode scanning that keeps working offline and syncs later" : "Barcode scanning on handhelds" }] : []),
    { layer: "Backend API", choice: "Python FastAPI (REST)", why: "Fast to build, typed, easy to test" },
    { layer: "Database", choice: S.db, why: "Transactions and the audit trail for every record" },
    { layer: "Messaging", choice: S.queue, why: "Reliable, retryable sync with other systems" },
    ...(f.integrations.length ? [{ layer: "Integration", choice: f.sap && f.provider !== "On-prem" ? S.int + " (SAP connector: IDoc / BAPI)" : S.int, why: f.integrations.join(", ") }] : []),
    { layer: "Sign-in", choice: S.auth, why: "Single sign-on and role-based access" },
    ...(f.notify ? [{ layer: "Notifications", choice: S.push, why: "Alerts to users' phones" }] : []),
    ...(f.dashboards ? [{ layer: "Analytics", choice: "Power BI (embedded)", why: "Dashboards without building charts by hand" }] : []),
    { layer: "Hosting", choice: S.host, why: `${f.provider} deployment from the BRD` },
    { layer: "DevOps", choice: S.ci, why: "Repeatable environments and releases" },
    { layer: "Monitoring", choice: S.mon, why: "Logs, alerts and interface failures in one place" },
  ];

  // Layer changes asked for in chat ("use .NET for the backend")
  Object.entries((BP.over && BP.over.layers) || {}).forEach(([layer, choice]) => {
    const row = stack.find(s => s.layer === layer);
    if (row) { row.choice = choice; row.why = "Changed at your request"; }
    else stack.push({ layer, choice, why: "Added at your request" });
  });

  /* architecture: columns of nodes + edges */
  const mods = f.modules.map((m, i) => ({ id: "m" + i, label: m.name, sub: m.frs.map(x => x.id).join(", ") }));
  const arch = {
    columns: [
      { title: "Users", nodes: f.actors.map((a, i) => ({ id: "u" + i, label: a, sub: "" })) },
      { title: "Apps", nodes: [{ id: "web", label: "Web app", sub: "React" }, ...(f.mobile ? [{ id: "mob", label: "Mobile app", sub: f.offline ? "offline-first" : "React Native" }] : [])] },
      { title: "Gateway", nodes: [{ id: "gw", label: "API gateway + SSO", sub: S.auth.replace(/ \(.*\)/, "") }] },
      { title: "Services", nodes: mods },
      { title: "Data", nodes: [{ id: "db", label: "Database", sub: S.db.replace(/^(Azure Database for|Amazon RDS for|Cloud SQL for) /, "") },
        { id: "q", label: "Message queue", sub: S.queue }, ...(f.dashboards ? [{ id: "bi", label: "Analytics", sub: "Power BI" }] : [])] },
      ...(f.integrations.length ? [{ title: "External systems", nodes: f.integrations.map((n, i) => ({ id: "x" + i, label: n.replace(/\s*\(.*\)/, ""), sub: (n.match(/\((.*)\)/) || [, ""])[1] })) }] : []),
    ],
    edges: [],
  };
  f.actors.forEach((a, i) => {
    arch.edges.push(["u" + i, f.mobile && /staff/i.test(a) ? "mob" : "web", ""]);
  });
  arch.edges.push(["web", "gw", "HTTPS"]);
  if (f.mobile) arch.edges.push(["mob", "gw", f.offline ? "sync" : "HTTPS"]);
  mods.forEach(m => { arch.edges.push(["gw", m.id, ""]); arch.edges.push([m.id, "db", ""]); });
  mods.filter(m => !/dashboard|notification/i.test(m.label)).slice(0, 2).forEach(m => arch.edges.push([m.id, "q", "events"]));
  f.integrations.forEach((n, i) => arch.edges.push(["q", "x" + i, ""]));
  const dm = mods.find(m => /dashboard/i.test(m.label));
  if (dm && f.dashboards) arch.edges.push([dm.id, "bi", ""]);

  const weeks = phases.reduce((s, p) => s + p.weeks, 0);
  const gm = f.golive.match(/(\d+)\s*months?/i);
  const risk = gm && weeks > +gm[1] * 4.3
    ? `The plan needs about ${weeks} weeks, but the BRD targets go-live in ${gm[1]} months (about ${Math.round(+gm[1] * 4.3)} weeks). Move some Should-have items to Release 2 or add a second build team.` : "";

  return {
    summary: `${state.projectName}: ${f.frs.length} requirements in ${f.modules.length} modules, ${f.integrations.length} integration${f.integrations.length === 1 ? "" : "s"}, hosted on ${f.provider}${f.hybrid ? " (hybrid)" : ""}. Estimated ${weeks} weeks with a team of about ${team.reduce((s, t) => s + t.count, 0)} people.`,
    risks: risk ? [risk] : [],
    phases, team, needs, stack, arch,
    screens: localScreens(f),
  };
}

/* sample content for each module's screens in the clickable prototype */
const SCREEN_KIT = {
  "Receiving & Transfers": { kpi: ["Pending receipts", "6"], action: "New receipt",
    columns: ["Document", "Type", "Store", "Items", "Status"],
    rows: [["PO 4500123", "Receipt", "Andheri", "24", "Awaiting scan"], ["TR-0091", "Transfer", "Bandra → Thane", "8", "In transit"], ["PO 4500119", "Receipt", "Powai", "40", "Mismatch"]],
    fields: ["Scan barcode", "PO / transfer number", "Quantity received", "Remarks"] },
  "Replenishment": { kpi: ["Open reorder alerts", "14"], action: "Create draft PR",
    columns: ["SKU", "Store", "On hand", "Min", "Status"],
    rows: [["Basmati rice 5 kg", "Andheri", "12", "40", "Below min"], ["Sunflower oil 1 L", "Powai", "30", "60", "Below min"], ["Toor dal 1 kg", "Thane", "75", "50", "OK"]],
    fields: ["SKU", "Store", "Suggested quantity", "Supplier"] },
  "Stock Counts": { kpi: ["Stock accuracy", "97.8%"], action: "Start count",
    columns: ["Count", "Store", "Category", "Variance", "Status"],
    rows: [["CC-221", "Andheri", "Staples", "-3", "Needs approval"], ["CC-220", "Bandra", "Beverages", "0", "Approved"]],
    fields: ["Count task", "Scanned quantity", "Reason for variance"] },
  "Dashboards & Reports": { kpi: ["Stock-outs (7 days)", "23"], action: "Export to Excel",
    columns: ["Store", "Stock value", "Stock-outs", "Accuracy"],
    rows: [["Andheri", "₹ 42.1 L", "4", "98.2%"], ["Bandra", "₹ 38.7 L", "7", "96.9%"], ["Powai", "₹ 29.3 L", "2", "98.8%"]],
    fields: [] },
  "Notifications": { kpi: ["Unread alerts", "5"], action: "Mark all read",
    columns: ["Time", "Alert", "Store", "Status"],
    rows: [["09:42", "Stock-out: Basmati rice 5 kg", "Andheri", "New"], ["08:15", "Transfer TR-0091 dispatched", "Bandra", "Read"]],
    fields: [] },
};
function localScreens(f) {
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const screens = [
    { id: "login", name: "Sign in", kind: "login", role: "All users", purpose: "Single sign-on, then pick your role.",
      fields: [], columns: [], rows: [], kpis: [], actions: [{ label: "Sign in", goto: "home" }], roles: f.actors },
    { id: "home", name: "Dashboard", kind: "dashboard", role: "All users", purpose: "What needs attention today.",
      kpis: f.modules.map(m => { const k = (SCREEN_KIT[m.name] || {}).kpi || [m.name + ": open items", String(m.frs.length * 3)]; return { label: k[0], value: k[1] }; }),
      columns: ["Time", "Activity", "By"], rows: [["09:42", "Reorder alert raised", "System"], ["09:10", "Receipt PO 4500123 started", "Store Staff"], ["08:55", "Count CC-221 submitted", "Store Manager"]],
      fields: [], actions: [] },
  ];
  f.modules.forEach(m => {
    const k = SCREEN_KIT[m.name] || { action: "New item", columns: ["Item", "Owner", "Status", "Updated"],
      rows: m.frs.slice(0, 3).map((x, i) => [x.text.slice(0, 40), x.actor, ["Open", "In progress", "Done"][i % 3], "Today"]), fields: ["Title", "Description", "Owner"] };
    const id = slug(m.name);
    const hasForm = k.fields && k.fields.length;
    screens.push({ id, name: m.name, kind: "list", role: [...new Set(m.frs.map(x => x.actor))].join(", "),
      purpose: m.frs.map(x => x.text).join(" · "), columns: k.columns, rows: k.rows, fields: [], kpis: [],
      actions: [{ label: k.action, goto: hasForm ? id + "-form" : id }] });
    if (hasForm) screens.push({ id: id + "-form", name: k.action, kind: "form", role: screens[screens.length - 1].role,
      purpose: `Covers ${m.frs.map(x => x.id).join(", ")}.`, fields: k.fields, columns: [], rows: [], kpis: [],
      actions: [{ label: "Submit", goto: id }, { label: "Cancel", goto: id }] });
  });
  return screens;
}

/* ---------------------------------------------------------------------
   AZURE OPENAI (via the Flask endpoint) + validation
   --------------------------------------------------------------------- */
const arr = v => (Array.isArray(v) ? v : []);
const str = (v, max = 400) => String(v ?? "").slice(0, max);
/* Keep only well-formed fields from the LLM; anything missing falls back to the local plan. */
function mergePlan(ai, local) {
  const p = { ...local };
  if (ai.summary) p.summary = str(ai.summary, 800);
  p.risks = arr(ai.risks).map(r => str(r)).filter(Boolean);
  const phases = arr(ai.phases).filter(x => x && x.name).map(x => ({ name: str(x.name, 80), weeks: Math.max(0, Math.min(52, +x.weeks || 0)),
    goal: str(x.goal), deliverables: arr(x.deliverables).map(d => str(d, 200)).slice(0, 20), frs: arr(x.frs).map(d => str(d, 10)) }));
  if (phases.length) p.phases = phases;
  const team = arr(ai.team).filter(x => x && x.role).map(x => ({ role: str(x.role, 60), count: Math.max(0, Math.min(20, +x.count || 1)), why: str(x.why, 200) }));
  if (team.length) p.team = team;
  const needs = arr(ai.needs).filter(x => x && x.area).map(x => ({ area: str(x.area, 60), items: arr(x.items).map(d => str(d, 200)).slice(0, 12) }));
  if (needs.length) p.needs = needs;
  const stack = arr(ai.stack).filter(x => x && x.layer && x.choice).map(x => ({ layer: str(x.layer, 40), choice: str(x.choice, 120), why: str(x.why, 200) }));
  if (stack.length) p.stack = stack;
  const a = ai.arch || {};
  const cols = arr(a.columns).filter(c => c && arr(c.nodes).length).slice(0, 6).map(c => ({ title: str(c.title, 30),
    nodes: arr(c.nodes).slice(0, 8).map((n, i) => ({ id: str(n.id || c.title + i, 40), label: str(n.label, 40), sub: str(n.sub, 40) })) }));
  if (cols.length >= 2) {
    const ids = new Set(cols.flatMap(c => c.nodes.map(n => n.id)));
    p.arch = { columns: cols, edges: arr(a.edges).filter(e => Array.isArray(e) && ids.has(String(e[0])) && ids.has(String(e[1])))
      .slice(0, 60).map(e => [String(e[0]), String(e[1]), str(e[2], 20)]) };
  }
  const screens = arr(ai.screens).filter(s => s && s.id && s.name).slice(0, 14).map(s => ({
    id: str(s.id, 40).replace(/[^\w-]/g, "-"), name: str(s.name, 50), kind: ["login", "dashboard", "list", "form"].includes(s.kind) ? s.kind : "list",
    role: str(s.role, 80), purpose: str(s.purpose, 300), roles: arr(s.roles).map(r => str(r, 40)),
    kpis: arr(s.kpis).slice(0, 6).map(k => ({ label: str(k.label, 40), value: str(k.value, 20) })),
    columns: arr(s.columns).slice(0, 7).map(c => str(c, 30)), rows: arr(s.rows).slice(0, 8).map(r => arr(r).slice(0, 7).map(c => str(c, 60))),
    fields: arr(s.fields).slice(0, 10).map(c => str(c, 50)),
    actions: arr(s.actions).slice(0, 4).map(x => ({ label: str(x.label, 30), goto: str(x.goto, 40).replace(/[^\w-]/g, "-") })) }));
  if (screens.length >= 2) p.screens = screens;
  return p;
}
async function fetchAiPlan() {
  if (location.protocol === "file:") return { error: "offline" };
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 120000);
  try {
    const r = await fetch("/api/build-plan", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ brd: brdText() }), signal: ctl.signal });
    const j = await r.json().catch(() => ({}));
    if (r.status === 501 || r.status === 404) return { error: "not-configured" };
    if (!r.ok || !j.plan) return { error: j.error || `HTTP ${r.status}` };
    return { plan: j.plan, model: j.model };
  } catch (e) {
    return { error: e.name === "AbortError" ? "timed out" : e.message };
  } finally { clearTimeout(t); }
}

/* ---------------------------------------------------------------------
   CHAT FLOW
   --------------------------------------------------------------------- */
function startBuildPlan() {
  if (state.busy) return;
  showView("plan", true);
  if (!state.drafted) { botReply(400, b => { b.innerHTML = "<p>Draft the BRD first. Describe your project or attach an RFP in <b>BRD Chat</b>, then I can plan how to build it.</p>"; }, PLAN_BOX); return; }
  const f = brdFacts();
  const steps = [
    ["Reader agent", "reading the BRD", `${MOCK.sections.length} sections · ${f.frs.length} requirements · ${f.integrations.length} integrations`],
    ["Planner agent", "splitting the work into phases", `Must / Should / Could priorities · go-live: ${f.golive}`],
    ["Architect agent", "choosing the tech stack and drawing the architecture", `${f.provider}${f.hybrid ? " (hybrid)" : ""} · ${f.modules.length} modules`],
    ["UX agent", "building a clickable prototype", `${f.modules.length + 2} screens for ${f.actors.length} roles`],
  ];
  const b = addMsg("bot", `<p class="draft-head">🛠 Reading the BRD and planning how to build it…</p>
    <div class="ai-bar"><div class="ai-bar-fill"></div></div><ul class="ai-log"></ul>`, true, PLAN_BOX);
  setBusy(true);
  renderPlanBar();
  const log = b.querySelector(".ai-log"), bar = b.querySelector(".ai-bar-fill");
  const line = (s, st) => `<li class="${st}"><span class="log-ic">${st === "done" ? "✓" : ""}</span>
    <span><span class="log-agent">${esc(s[0])}:</span> ${esc(s[1])}${st === "done" ? `<span class="log-detail">${esc(s[2])}</span>` : ""}</span></li>`;
  const STEP = 650;
  steps.forEach((s, i) => {
    later(() => { log.insertAdjacentHTML("beforeend", line(s, "running")); bar.style.width = Math.round((i + .5) / steps.length * 90) + "%"; scrollDown(); }, i * STEP);
    later(() => { log.children[i].outerHTML = line(s, "done"); bar.style.width = Math.round((i + 1) / steps.length * 90) + "%"; }, i * STEP + STEP - 80);
  });
  const minWait = new Promise(res => later(res, steps.length * STEP));
  Promise.all([fetchAiPlan(), minWait]).then(([ai]) => {
    const local = localPlan();
    let plan = local, source = "Rule-based planner (Azure OpenAI not configured)";
    if (ai.plan) { plan = mergePlan(ai.plan, local); source = `Azure OpenAI · ${ai.model || "deployment"}`; }
    else if (ai.error && ai.error !== "not-configured" && ai.error !== "offline") {
      source = "Rule-based planner (Azure OpenAI call failed)";
      showToast("Azure OpenAI call failed: " + ai.error + ". Showing the rule-based plan.");
    }
    plan.source = source;
    BP.plan = plan;
    bar.style.width = "100%";
    b.querySelector(".draft-head").innerHTML = "🛠 Build plan ready.";
    setBusy(false);
    addMsg("bot", buildSummaryHtml(plan) + planCardHtml(plan, "phases") + askChipsHtml(), true, PLAN_BOX);
    // Leave a pointer in the BRD chat: the plan and its conversation live on the Build plan page.
    addMsg("bot", `<p>🛠 The build plan for <b>${esc(state.projectName)}</b> is ready on the <b>Build plan</b> page, where you can ask about it or change it.</p>
      <p><button class="btn small primary" data-view-go="plan">Open build plan</button></p>`);
    renderDocBar();
    saveBrdSnapshot();
    saveSessionSoon();
  });
}
function buildSummaryHtml(p) {
  const weeks = p.phases.reduce((s, x) => s + x.weeks, 0);
  const people = p.team.reduce((s, t) => s + t.count, 0);
  return `<p>${esc(p.summary)}</p>
    <ul class="changes">
      <li><b>${p.phases.length} phases</b>, about <b>${weeks} weeks</b>: ${p.phases.map(x => esc(x.name)).join(" → ")}</li>
      <li><b>Team:</b> about ${people} people (${p.team.map(t => esc(t.role)).slice(0, 5).join(", ")}${p.team.length > 5 ? "…" : ""})</li>
      <li><b>Stack:</b> ${p.stack.slice(0, 5).map(s => esc(s.choice)).join(" · ")}</li>
      <li><b>Prototype:</b> ${p.screens.length} clickable screens</li>
    </ul>
    ${p.risks.map(r => `<p class="bp-risk">⚠ ${esc(r)}</p>`).join("")}`;
}

/* ---------------------------------------------------------------------
   PLAN CARD IN THE CHAT: tabs inside the conversation. Each card keeps a
   snapshot of the plan it was posted with, so earlier cards don't change.
   --------------------------------------------------------------------- */
BP.cards = {};
let bpCardSeq = 0;
function planCardHtml(p, tab) {
  const id = "bpc" + (++bpCardSeq);
  BP.cards[id] = JSON.parse(JSON.stringify(p));
  return `<div class="doc-card bp-card" data-bpcard="${id}">
    <div class="doc-card-head"><b>🛠 ${esc(state.projectName)} · Build plan</b>
      <span class="db-actions"><button class="btn small" data-doc="buildopen" data-card="${id}">⤢ Full screen</button>
        <button class="btn small" data-doc="buildword" data-card="${id}" title="Download the build plan as a Word document">⬇ Plan (Word)</button>
        <button class="btn small" data-doc="buildproto" data-card="${id}" title="Save the clickable prototype as one HTML file">⬇ Prototype (HTML)</button></span></div>
    <div class="bp-tabs" role="tablist">${BP_TABS.map(([t, label]) => `<button role="tab" data-bptab="${t}" aria-selected="${t === tab}">${label}</button>`).join("")}</div>
    <div class="bp-card-body">${tabHtml(p, tab)}</div>
    <div class="bp-card-foot">${esc(p.source || "")}</div>
  </div>`;
}
/* Fill any prototype iframes that were just added to the chat. */
function hydratePlanCards(root) {
  (root || document).querySelectorAll(".bp-card").forEach(c => {
    const fr = c.querySelector("iframe.bp-frame");
    if (fr && !fr.srcdoc) fr.srcdoc = protoHtml(BP.cards[c.dataset.bpcard] || BP.plan);
  });
}
function switchCardTab(card, tab) {
  const p = BP.cards[card.dataset.bpcard] || BP.plan;
  card.querySelectorAll("[data-bptab]").forEach(b => b.setAttribute("aria-selected", b.dataset.bptab === tab));
  const body = card.querySelector(".bp-card-body");
  body.innerHTML = tabHtml(p, tab);
  const fr = body.querySelector("iframe");
  if (fr) fr.srcdoc = protoHtml(p);
}
const ASK_CHIPS = ["How many people do we need?", "Why PostgreSQL?", "What do we need from the client before we start?",
  "How long will the integrations phase take?", "Use AWS instead of Azure", "Use .NET for the backend", "Show the clickable prototype"];
function askChipsHtml() {
  return `<div class="ask-chips"><span>Ask about the plan:</span>${ASK_CHIPS.map(q => `<button class="chip" data-ask="${esc(q)}">${esc(q)}</button>`).join("")}</div>`;
}

/* ---------------------------------------------------------------------
   RENDERERS
   --------------------------------------------------------------------- */
function archSvg(a) {
  const CW = 156, GAP = 52, NH = 48, NG = 14, TOP = 44, PAD = 16;
  const pos = {};
  const maxN = Math.max(...a.columns.map(c => c.nodes.length));
  const H = TOP + maxN * (NH + NG) + PAD;
  const W = PAD * 2 + a.columns.length * CW + (a.columns.length - 1) * GAP;
  let out = "";
  a.columns.forEach((c, ci) => {
    const x = PAD + ci * (CW + GAP);
    const colH = c.nodes.length * (NH + NG) - NG;
    const y0 = TOP + (maxN * (NH + NG) - NG - colH) / 2;
    out += `<text x="${x + CW / 2}" y="22" text-anchor="middle" font-size="12" font-weight="700" fill="#5E6A82" letter-spacing="1">${esc(c.title.toUpperCase())}</text>`;
    c.nodes.forEach((n, ni) => {
      const y = y0 + ni * (NH + NG);
      pos[n.id] = { x, y, col: ci };
      const fillC = ci === 0 ? "#E5F7F7" : "#fff", stroke = ci === 0 ? "#00A3A1" : "#00338D";
      out += `<g><rect x="${x}" y="${y}" width="${CW}" height="${NH}" rx="8" fill="${fillC}" stroke="${stroke}" stroke-width="1.5"/>
        <text x="${x + CW / 2}" y="${y + (n.sub ? 20 : 29)}" text-anchor="middle" font-size="12.5" font-weight="700" fill="#101A33">${esc(n.label.length > 24 ? n.label.slice(0, 23) + "…" : n.label)}</text>
        ${n.sub ? `<text x="${x + CW / 2}" y="${y + 36}" text-anchor="middle" font-size="10.5" fill="#5E6A82">${esc(n.sub.length > 28 ? n.sub.slice(0, 27) + "…" : n.sub)}</text>` : ""}</g>`;
    });
  });
  let lines = "";
  a.edges.forEach(([s, t, lab]) => {
    const A = pos[s], B = pos[t];
    if (!A || !B) return;
    const fwd = B.col >= A.col;
    const x1 = fwd ? A.x + CW : A.x, y1 = A.y + NH / 2, x2 = fwd ? B.x : B.x + CW, y2 = B.y + NH / 2;
    if (A.col === B.col) {          // same column: loop out to the right
      const xr = A.x + CW + 22;
      lines += `<path d="M${A.x + CW} ${y1} C${xr} ${y1} ${xr} ${y2} ${A.x + CW} ${y2}" fill="none" stroke="#9AA8C2" stroke-width="1.3" marker-end="url(#ah)"/>`;
      return;
    }
    const mx = (x1 + x2) / 2;
    lines += `<path d="M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}" fill="none" stroke="#9AA8C2" stroke-width="1.3" marker-end="url(#ah)"/>`;
    if (lab) lines += `<text x="${mx}" y="${(y1 + y2) / 2 - 4}" text-anchor="middle" font-size="10" fill="#005EB8" paint-order="stroke" stroke="#fff" stroke-width="3">${esc(lab)}</text>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px" font-family="Arial, Helvetica, sans-serif" role="img" aria-label="Solution architecture diagram">
    <defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#9AA8C2"/></marker></defs>
    <rect width="${W}" height="${H}" fill="#fff"/>${lines}${out}</svg>`;
}

/* A self-contained mini app, run in a sandboxed iframe. */
function protoHtml(p) {
  const S = p.screens;
  const nav = S.filter(s => s.kind === "dashboard" || s.kind === "list");
  const first = S.find(s => s.kind === "login") || S[0];
  const btn = (a, primary) => `<button class="b ${primary ? "p" : ""}" data-goto="${esc(a.goto)}"${/^(submit|save|export|mark|approve|send)/i.test(a.label) ? ` data-toast="${esc(a.label)}: done (demo)"` : ""}>${esc(a.label)}</button>`;
  const table = s => s.columns.length ? `<table><thead><tr>${s.columns.map(c => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>${
    s.rows.map(r => `<tr>${r.map(c => `<td>${/^(below min|mismatch|needs approval|new|open|overdue)$/i.test(c) ? `<span class="tag w">${esc(c)}</span>` : /^(ok|approved|done|read)$/i.test(c) ? `<span class="tag g">${esc(c)}</span>` : esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>` : "";
  const body = s => {
    if (s.kind === "login") return `<div class="login"><div class="lcard"><div class="logo">${esc(state.projectName)}</div>
      <p>${esc(s.purpose)}</p><label>Role<select id="role">${(s.roles && s.roles.length ? s.roles : ["User"]).map(r => `<option>${esc(r)}</option>`).join("")}</select></label>
      ${s.actions.map(a => btn(a, true)).join("") || `<button class="b p" data-goto="${esc((nav[0] || S[0]).id)}">Sign in</button>`}</div></div>`;
    if (s.kind === "form") return `<p class="muted">${esc(s.purpose)}</p><form class="card frm">${s.fields.map(f => `<label>${esc(f)}<input placeholder="${esc(f)}"></label>`).join("")}
      <div class="row">${s.actions.map((a, i) => btn(a, i === 0)).join("")}</div></form>`;
    return `<p class="muted">${esc(s.purpose)}</p>
      ${s.kpis.length ? `<div class="kpis">${s.kpis.map(k => `<div class="kpi"><b>${esc(k.value)}</b><span>${esc(k.label)}</span></div>`).join("")}</div>` : ""}
      ${s.actions.length ? `<div class="row">${s.actions.map((a, i) => btn(a, i === 0)).join("")}</div>` : ""}
      <div class="card">${table(s) || "<p class='muted'>No records yet.</p>"}</div>`;
  };
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(state.projectName)} · Prototype</title><style>
*{box-sizing:border-box}body{margin:0;font:14px/1.5 Arial,Helvetica,sans-serif;color:#101A33;background:#F4F6FA}
.app{display:grid;grid-template-columns:200px 1fr;min-height:100vh}.app.nologin{grid-template-columns:1fr}
nav{background:#00338D;color:#fff;padding:14px 10px}nav .brand{font-weight:800;font-size:14px;padding:4px 8px 14px}
nav button{display:block;width:100%;text-align:left;background:none;border:0;color:#fff;padding:9px 10px;border-radius:6px;font:inherit;cursor:pointer;opacity:.85}
nav button:hover{background:rgba(255,255,255,.1)}nav button.on{background:rgba(255,255,255,.18);opacity:1;font-weight:700}
main{padding:20px 24px;min-width:0}.top{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}
h1{font-size:19px;margin:0;color:#00338D}.who{font-size:12px;color:#5E6A82;background:#fff;border:1px solid #DDE3EE;border-radius:20px;padding:3px 10px}
.muted{color:#5E6A82;font-size:12.5px;margin:0 0 14px}.card{background:#fff;border:1px solid #DDE3EE;border-radius:10px;padding:12px;overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:13px}th{text-align:left;color:#5E6A82;font-size:11.5px;text-transform:uppercase;letter-spacing:.04em;border-bottom:1px solid #DDE3EE;padding:6px 8px}
td{padding:8px;border-bottom:1px solid #EEF0F5}.kpis{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin-bottom:14px}
.kpi{background:#fff;border:1px solid #DDE3EE;border-radius:10px;padding:12px}.kpi b{display:block;font-size:22px;color:#00338D}.kpi span{font-size:12px;color:#5E6A82}
.row{display:flex;gap:8px;margin:0 0 12px;flex-wrap:wrap}.b{border:1px solid #B8C3D8;background:#fff;border-radius:6px;padding:7px 14px;font:inherit;font-size:13px;cursor:pointer}
.b.p{background:#00338D;border-color:#00338D;color:#fff}.b:hover{filter:brightness(.95)}
.frm{max-width:460px;display:flex;flex-direction:column;gap:10px}.frm label,.lcard label{display:flex;flex-direction:column;font-size:12px;font-weight:700;color:#5E6A82;gap:4px}
input,select{font:inherit;padding:8px 10px;border:1px solid #B8C3D8;border-radius:6px;color:#101A33}
.tag{font-size:11px;font-weight:700;padding:2px 8px;border-radius:10px}.tag.w{background:#FFF5E0;color:#C47F0A}.tag.g{background:#E5F7F7;color:#007B79}
.login{min-height:100vh;display:grid;place-items:center;background:linear-gradient(135deg,#00338D,#005EB8)}
.lcard{background:#fff;border-radius:14px;padding:28px;width:min(340px,90vw);display:flex;flex-direction:column;gap:14px}.logo{font-weight:800;color:#00338D;font-size:18px}.lcard p{margin:0;color:#5E6A82;font-size:13px}
.toast{position:fixed;bottom:16px;right:16px;background:#101A33;color:#fff;padding:10px 14px;border-radius:8px;font-size:13px;opacity:0;transition:opacity .2s}.toast.on{opacity:1}
.hint{position:fixed;bottom:10px;left:10px;font-size:11px;color:#5E6A82;background:#FFF5E0;border-radius:6px;padding:2px 8px}
@media(max-width:640px){.app{grid-template-columns:1fr}nav{display:flex;overflow-x:auto;gap:4px;padding:8px}nav .brand{display:none}nav button{width:auto;white-space:nowrap}}
</style></head><body>
${S.map(s => s.kind === "login"
    ? `<section class="scr" id="s-${esc(s.id)}" hidden>${body(s)}</section>`
    : `<section class="scr" id="s-${esc(s.id)}" hidden><div class="app"><nav><div class="brand">${esc(state.projectName)}</div>${nav.map(n => `<button data-goto="${esc(n.id)}" class="${n.id === s.id || (s.kind === "form" && s.id.startsWith(n.id)) ? "on" : ""}">${esc(n.name)}</button>`).join("")}
        ${first.kind === "login" ? `<button data-goto="${esc(first.id)}">⎋ Sign out</button>` : ""}</nav>
      <main><div class="top"><h1>${esc(s.name)}</h1><span class="who">Signed in as <b class="rolename">User</b> · for: ${esc(s.role)}</span></div>${body(s)}</main></div></section>`).join("")}
<div class="hint">Prototype · sample data</div><div class="toast" id="t"></div>
<script>
function show(id){var f=document.getElementById('s-'+id);if(!f)return;document.querySelectorAll('.scr').forEach(function(s){s.hidden=s!==f});window.scrollTo(0,0)}
function toast(m){var t=document.getElementById('t');t.textContent=m;t.classList.add('on');clearTimeout(t._h);t._h=setTimeout(function(){t.classList.remove('on')},1800)}
document.addEventListener('click',function(e){var g=e.target.closest('[data-goto]');if(!g)return;e.preventDefault();
  var r=document.getElementById('role');if(r)document.querySelectorAll('.rolename').forEach(function(x){x.textContent=r.value});
  show(g.getAttribute('data-goto'));if(g.dataset.toast)toast(g.dataset.toast)});
document.addEventListener('submit',function(e){e.preventDefault()});
show(${JSON.stringify(first.id)});
<\/script></body></html>`;
}

function tabHtml(p, tab) {
  if (tab === "phases") {
    let wk = 0;
    return `<p class="bp-lead">${esc(p.summary)}</p>${p.risks.map(r => `<p class="bp-risk">⚠ ${esc(r)}</p>`).join("")}
      <ol class="bp-phases">${p.phases.map(x => {
        const from = wk + 1; wk += x.weeks;
        return `<li><div class="bp-ph-head"><b>${esc(x.name)}</b><span>${x.weeks ? `${x.weeks} wk · weeks ${from}–${wk}` : "not scheduled"}</span></div>
          <p>${esc(x.goal)}</p>${x.deliverables.length ? `<ul>${x.deliverables.map(d => `<li>${esc(d)}</li>`).join("")}</ul>` : ""}</li>`;
      }).join("")}</ol>`;
  }
  if (tab === "needs") {
    return `<h3 class="bp-h">Team</h3><table class="bp-table"><thead><tr><th>Role</th><th>FTE</th><th>Why</th></tr></thead><tbody>${
      p.team.map(t => `<tr><td><b>${esc(t.role)}</b></td><td>${t.count}</td><td>${esc(t.why)}</td></tr>`).join("")}</tbody></table>
      ${p.needs.map(n => `<h3 class="bp-h">${esc(n.area)}</h3><ul class="bp-list">${n.items.map(i => `<li>${esc(i)}</li>`).join("")}</ul>`).join("")}`;
  }
  if (tab === "stack") {
    return `<table class="bp-table"><thead><tr><th>Layer</th><th>Choice</th><th>Why (from the BRD)</th></tr></thead><tbody>${
      p.stack.map(s => `<tr><td><b>${esc(s.layer)}</b></td><td>${esc(s.choice)}</td><td>${esc(s.why)}</td></tr>`).join("")}</tbody></table>`;
  }
  if (tab === "arch") return `<div class="bp-arch">${archSvg(p.arch)}</div><p class="bp-src">Boxes come from the BRD: users from the requirement actors, modules from grouped requirements, external systems from the Integrations section.</p>`;
  return `<div class="bp-proto"><iframe class="bp-frame" sandbox="allow-scripts" title="Clickable prototype"></iframe></div>
    <p class="bp-src">Click through it: sign in, open each module, use the action buttons. Sample data only.
    <button class="btn small" data-doc="buildproto">⬇ Save prototype as HTML</button></p>`;
}
const BP_TABS = [["phases", "Phases"], ["needs", "What's needed"], ["stack", "Tech stack"], ["arch", "Architecture"], ["proto", "Clickable prototype"]];
function openBuildPlan(p = BP.plan) {
  if (!p || $("#bp")) return;
  const ov = document.createElement("div");
  ov.className = "xp-overlay"; ov.id = "bp";
  ov.innerHTML = `<div class="xp bp" role="dialog" aria-modal="true" aria-labelledby="bp-title">
      <header class="xp-head"><h2 id="bp-title">${esc(state.projectName)} · Build plan</h2>
        <span class="db-actions"><button class="btn small" data-doc="buildword" title="Download the build plan as a Word document">⬇ Plan (Word)</button>
          <button class="btn small" data-doc="buildproto" title="Save the clickable prototype as one HTML file">⬇ Prototype (HTML)</button></span>
        <button class="xp-close" aria-label="Close build plan">✕</button></header>
      <div class="bp-tabs" role="tablist">${BP_TABS.map(([id, label]) => `<button role="tab" data-bptab="${id}" aria-selected="${id === BP.tab}">${label}</button>`).join("")}</div>
      <div class="bp-body" id="bp-body"></div>
      <footer class="bp-foot">${esc(p.source)}</footer>
    </div>`;
  document.body.appendChild(ov);
  document.body.classList.add("xp-open");
  const show = tab => {
    BP.tab = tab;
    ov.querySelectorAll("[data-bptab]").forEach(b => b.setAttribute("aria-selected", b.dataset.bptab === tab));
    $("#bp-body").innerHTML = tabHtml(p, tab);
    if (tab === "proto") ov.querySelector(".bp-frame").srcdoc = protoHtml(p);
  };
  show(BP.tab);
  const close = () => { ov.remove(); document.body.classList.remove("xp-open"); document.removeEventListener("keydown", onKey); };
  const onKey = e => { if (e.key === "Escape") close(); };
  ov.addEventListener("click", e => {
    const t = e.target.closest("[data-bptab]");
    if (t) return show(t.dataset.bptab);
    if (e.target === ov || e.target.closest(".xp-close")) close();
  });
  document.addEventListener("keydown", onKey);
  ov.querySelector(".xp-close").focus();
}

/* Prototype export: protoHtml() is already a self-contained page (inline CSS + JS,
   no external files), so the downloaded .html opens offline in any browser. */
function exportPrototype(p = BP.plan) {
  if (!p) return;
  const html = protoHtml(p);
  const name = `Prototype_${state.projectName.replace(/\W+/g, "_")}.html`;
  download(new Blob([html], { type: "text/html;charset=utf-8" }), name);
  recordDownload("html", { name, data: html });
  showToast(`⬇ Downloaded ${name}. Open it in any browser. Also kept in History.`);
}

/* Word export: same MHT approach as the BRD export, with the diagram as a PNG. */
async function exportBuildPlan(p = BP.plan) {
  if (!p) return;
  try {
    const img = await svgToPng(archSvg(p.arch));
    const css = `body{font-family:Arial,Helvetica,sans-serif;font-size:10.5pt;color:#101A33}h1{color:#00338D;font-size:18pt}
      h2{color:#00338D;font-size:13pt;border-bottom:1.5pt solid #00338D;margin-top:18pt}table{border-collapse:collapse;width:100%}
      th{background:#00338D;color:#fff;text-align:left;padding:4pt 6pt}td{border:1px solid #DDE3EE;padding:4pt 6pt;vertical-align:top}`;
    const section = (t, b) => `<h2>${t}</h2>${b}`;
    const shotW = Math.min(640, img.W), shotH = Math.round(img.H * shotW / img.W);
    const html = `<html><head><meta charset="utf-8"><title>Build plan</title><style>${css}</style></head><body>
      <h1>${esc(state.projectName)}: Build plan</h1><p>${esc(p.summary)}</p>${p.risks.map(r => `<p><b>Risk:</b> ${esc(r)}</p>`).join("")}
      ${section("1. Phases", tabHtml(p, "phases").replace(/<p class="bp-lead">[\s\S]*?<\/p>/, "").replace(/<p class="bp-risk">[\s\S]*?<\/p>/g, ""))}
      ${section("2. What's needed", tabHtml(p, "needs"))}
      ${section("3. Tech stack", tabHtml(p, "stack"))}
      ${section("4. Architecture", `<p><img src="file:///C:/BRDStudio/arch.png" width="${shotW}" height="${shotH}"></p>`)}
      ${section("5. Prototype screens", `<table><thead><tr><th>Screen</th><th>For</th><th>Purpose</th></tr></thead><tbody>${
        p.screens.map(s => `<tr><td><b>${esc(s.name)}</b></td><td>${esc(s.role)}</td><td>${esc(s.purpose)}</td></tr>`).join("")}</tbody></table>`)}
      <p style="color:#5E6A82;font-size:9pt">Generated by: ${esc(p.source)}</p></body></html>`;
    const B = "----=_BRDStudioPlan_" + Date.now(), loc = "file:///C:/BRDStudio/";
    const mht = `MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="${B}"; type="text/html"\r\n\r\n` +
      `--${B}\r\nContent-Type: text/html; charset="utf-8"\r\nContent-Transfer-Encoding: base64\r\nContent-Location: ${loc}plan.htm\r\n\r\n${b64lines(utf8b64(html))}\r\n` +
      `--${B}\r\nContent-Type: image/png\r\nContent-Transfer-Encoding: base64\r\nContent-Location: ${loc}arch.png\r\n\r\n${b64lines(img.data)}\r\n--${B}--\r\n`;
    const name = `Build_Plan_${state.projectName.replace(/\W+/g, "_")}.doc`;
    download(new Blob([mht], { type: "application/msword" }), name);
    recordDownload("word", { name, data: mht });
    showToast(`⬇ Downloaded ${name}`);
  } catch (e) { showToast("Export failed: " + e.message); }
}

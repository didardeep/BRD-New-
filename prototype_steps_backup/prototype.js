/* =====================================================================
   BRD Studio — AI-assisted flow PROTOTYPE
   Frontend only: no fetch(), no backend, no LLM. Every "AI" step below
   is simulated with the MOCK data and setTimeout delays.
   ===================================================================== */

/* ---------------------------------------------------------------------
   MOCK DATA: swap this object to demo a different project.
   Placeholders {{users}} {{deployment}} {{regs}} {{golive}} in section
   HTML are filled from the Quick Questions answers.
   --------------------------------------------------------------------- */
const MOCK = {
  sampleFile: "Sample_RFP_Inventory_System.docx",
  dictation:
    "We need a smart inventory system for our 40 retail stores. Store staff should scan barcodes " +
    "on handhelds, get automatic reorder alerts when stock runs low, and everything has to sync " +
    "with SAP MM at head office. Go-live before the festive season.",
  detectedDomain: "Retail",
  projectName: "Smart Inventory Management",

  draftSteps: [
    { agent: "Parser",           text: "Parsing document",                                           detail: "14 pages · 3 tables · domain detected: {{domain}}" },
    { agent: "Analyst agent",    text: "extracting problem, objectives, users, systems",             detail: "6 objectives · 5 user roles · 3 source systems found" },
    { agent: "Requirements agent", text: "writing scope, functional requirements, NFRs",             detail: "12 functional requirements · 7 NFRs drafted" },
    { agent: "Architect agent",  text: "mapping integrations",                                       detail: "SAP MM (IDoc/BAPI) · POS · Supplier EDI · Handheld MDM" },
    { agent: "Checklist agent",  text: "validating 12 sections against the KPMG house template",     detail: "41 fields auto-filled · 4 low-confidence items" },
    { agent: "Gap finder",       text: "generating gap questions",                                   detail: "4 questions need your input (~1 min)" },
  ],

  stats: { autoFilled: 41, needYou: 4, minutes: 1 },

  questions: [
    {
      id: "users", placeholder: "e.g. around 8 per store, peak 400", type: "single", section: "Non-Functional",
      text: "How many concurrent users should the system support?",
      why: "The RFP mentions 40 stores but no headcount. Estimated from ~8 staff per store plus HQ planners.",
      options: ["Under 100", "100–300", "300–600", "600+"],
      suggested: "300–600",
    },
    {
      id: "deployment", placeholder: "e.g. azure cloud, india region, sap stays on prem", type: "single", section: "Non-Functional / Integrations",
      text: "Where will the solution be deployed?",
      why: "RFP §4.2 says SAP MM stays on-premise, but handheld scanning in stores implies a cloud API layer.",
      options: ["Cloud", "On-prem", "Hybrid"],
      suggested: "Hybrid",
    },
    {
      id: "regs", placeholder: "e.g. dpdp, gst, legal metrology", type: "multi", section: "Assumptions & Constraints",
      text: "Which regulations apply?",
      why: "Staff and supplier personal data is stored (DPDP), and stock transfers raise GST e-way bills. No card payments are in scope.",
      options: ["DPDP Act 2023", "GST", "PCI-DSS", "None"],
      suggested: ["DPDP Act 2023", "GST"],
    },
    {
      id: "golive", placeholder: "e.g. 6 months, pilot first in mumbai stores", type: "single", section: "Scope / Timeline",
      text: "What is the go-live timeline?",
      why: "The RFP only says \"before the festive season\". No date was given.",
      options: ["3 months", "6 months", "9 months", "Phased: 5-store pilot, then rollout"],
      suggested: "Phased: 5-store pilot, then rollout",
    },
  ],

  baseScore: 86,
  gapHints: [
    { text: "Out-of-scope inferred – verify", section: "scope" },
    { text: "NFR targets are defaults",       section: "nfr" },
    { text: "Assumptions not in RFP",         section: "assumptions" },
  ],

  sections: [
    {
      id: "exec", no: "1.1", name: "Executive Summary", conf: "H",
      source: { loc: "§1 Introduction, p.1", quote: "The client operates 40 stores and faces frequent stock-outs and excess inventory due to manual stock tracking." },
      html:
        "<p>The client, a retail chain with <b>40 stores</b>, tracks stock manually in spreadsheets and through periodic SAP MM uploads. This causes frequent stock-outs of fast-moving SKUs and over-stocking of slow movers.</p>" +
        "<p>This BRD defines a <b>Smart Inventory Management</b> solution that gives store staff handheld barcode scanning, raises automatic reorder alerts based on min/max levels, and synchronises stock positions with SAP MM in near real time. Delivery approach: <b>{{golive}}</b>.</p>",
      more: "<p>Expected benefits are a 30% cut in stock-outs, 15% less working capital tied up in inventory, and the end of the weekly manual stock reconciliation (about 6 hours per store).</p>",
    },
    {
      id: "objectives", no: "1.2", name: "Business Objectives", conf: "H",
      source: { loc: "§1.3 Objectives, p.2", quote: "Reduce stock-outs by at least 30% and provide real-time visibility of stock across all stores." },
      html:
        "<ul><li>Reduce stock-outs of A-class SKUs by at least <b>30%</b> within 6 months of go-live.</li>" +
        "<li>Give HQ and store managers real-time stock visibility across all 40 stores.</li>" +
        "<li>Replace manual stock counts with barcode-driven cycle counting.</li>" +
        "<li>Automate replenishment through reorder alerts and draft purchase requisitions in SAP MM.</li>" +
        "<li>Cut inventory carrying cost by 15%.</li>" +
        "<li>Provide an audit trail for every stock movement.</li></ul>",
      more: "<h4>Success measures</h4><ul><li>Stock accuracy ≥ 98% at cycle count.</li><li>Reorder alert acted on within 24 h for 90% of alerts.</li></ul>",
    },
    {
      id: "scope", no: "2", name: "Scope", conf: "M",
      source: { loc: "§3 Scope of Work, p.4", quote: "The solution shall cover goods receipt, stock transfer, cycle counting and replenishment for all stores." },
      html:
        "<h4>In scope</h4><ul><li>Goods receipt at store with barcode scan against PO.</li><li>Inter-store stock transfer.</li><li>Cycle counting and stock adjustment.</li><li>Min/max reorder alerts and draft PR creation in SAP MM.</li><li>Store and HQ inventory dashboards.</li></ul>" +
        "<h4>Out of scope <span class=\"verify\">VERIFY</span></h4><ul><li>POS billing and payments (inferred: RFP does not mention POS changes).</li><li>Warehouse / DC management.</li><li>Supplier portal.</li></ul>",
      more: "<p>Rollout plan: <b>{{golive}}</b>. Stores outside the first wave keep the current process until their cut-over date.</p>",
    },
    {
      id: "asis", no: "4", name: "As-Is / To-Be", conf: "M",
      source: { loc: "§2.1 Current Process, p.3", quote: "Store staff record receipts on paper; data is keyed into Excel and uploaded to SAP weekly." },
      html:
        "<h4>As-Is</h4><ul><li>Receipts are recorded on paper and keyed into Excel.</li><li>Stock is uploaded to SAP MM weekly in a batch.</li><li>Reorders depend on the store manager's judgement.</li></ul>" +
        "<h4>To-Be</h4><ul><li>Receipts are scanned on handhelds against the open PO.</li><li>Stock syncs with SAP MM every 15 minutes.</li><li>The system raises reorder alerts and draft PRs automatically.</li></ul>",
      more: "<p>Process flowcharts can be added in Annexure 12.1.</p>",
    },
    {
      id: "fr", no: "5.1", name: "Functional Requirements", conf: "H", table: true,
      source: { loc: "§3.2 Functional Needs, pp.4–6", quote: "Staff must be able to scan items on receipt; the system should alert when stock drops below the reorder level." },
      rows: [
        ["FR-01", "Goods receipt by barcode scan against open SAP PO", "Store Staff", "Must"],
        ["FR-02", "Flag quantity mismatches between PO and received stock", "Store Staff", "Must"],
        ["FR-03", "Inter-store stock transfer with dispatch and receipt confirmation", "Store Manager", "Must"],
        ["FR-04", "Configurable min/max levels per SKU per store", "Category Planner", "Must"],
        ["FR-05", "Automatic reorder alert when stock falls below the minimum", "Store Manager", "Must"],
        ["FR-06", "Create draft purchase requisition in SAP MM from an alert", "Category Planner", "Should"],
        ["FR-07", "Cycle count tasks with variance approval workflow", "Store Manager", "Should"],
        ["FR-08", "Real-time stock dashboard by store, category and SKU", "HQ Ops", "Should"],
        ["FR-09", "Offline scanning with auto-sync when the connection returns", "Store Staff", "Should"],
        ["FR-10", "Export stock and movement reports to Excel", "HQ Ops", "Could"],
      ],
      moreRows: [
        ["FR-11", "Expiry / batch tracking for perishable SKUs", "Store Staff", "Could"],
        ["FR-12", "Push notifications for critical stock-outs", "Store Manager", "Could"],
      ],
    },
    {
      id: "nfr", no: "5.2", name: "Non-Functional", conf: "L",
      source: { loc: "Not stated in RFP", quote: "No performance or availability targets were given. Industry defaults applied." },
      html:
        "<ul><li><b>Users:</b> {{users}}.</li>" +
        "<li><b>Deployment:</b> {{deployment}}.</li>" +
        "<li><b>Performance:</b> scan-to-confirm under 2 s; dashboard load under 3 s.</li>" +
        "<li><b>Availability:</b> 99.5% during store hours (08:00–23:00 IST).</li>" +
        "<li><b>Security:</b> SSO with role-based access; data encrypted at rest and in transit.</li>" +
        "<li><b>Offline:</b> handhelds hold up to 8 h of transactions offline.</li>" +
        "<li><b>Retention:</b> stock movement history kept for 7 years.</li></ul>",
      more: "<p>Load test target: 2× peak festive-season volume (about 120k scans/hour).</p>",
    },
    {
      id: "risks", no: "6", name: "Open Items & Risks", conf: "M",
      source: { loc: "§5 Constraints, p.7", quote: "SAP MM upgrade is planned for next year; interfaces must be upgrade-safe." },
      html:
        "<ul><li><b>Risk:</b> the planned SAP MM upgrade may change IDoc structures. <i>Mitigation:</i> isolate mapping in a middleware layer.</li>" +
        "<li><b>Risk:</b> unreliable store Wi-Fi. <i>Mitigation:</i> offline mode on handhelds.</li>" +
        "<li><b>Risk:</b> low adoption by store staff. <i>Mitigation:</i> pilot stores and super-user training.</li>" +
        "<li><b>Open item:</b> confirm handheld device model and MDM tool.</li></ul>",
      more: "<p>A risk register with owners and review dates will be kept in the project RAID log.</p>",
    },
    {
      id: "integrations", no: "8", name: "Integrations", conf: "H",
      source: { loc: "§4.2 Systems Landscape, p.6", quote: "SAP MM (ECC 6.0) is the system of record for materials and purchasing." },
      html:
        "<ul><li><b>SAP MM (ECC 6.0):</b> material master, open POs, stock postings (IDoc MBGMCR / BAPI), every 15 min.</li>" +
        "<li><b>POS:</b> sales depletion feed, hourly batch (read-only).</li>" +
        "<li><b>Supplier EDI:</b> ASN for incoming deliveries.</li>" +
        "<li><b>Handheld MDM:</b> device enrolment and app distribution.</li></ul>" +
        "<p>Hosting model: <b>{{deployment}}</b>.</p>",
      more: "<p>All interfaces log payloads and failures to a monitoring console with automatic retries (3 attempts, exponential back-off).</p>",
    },
    {
      id: "stakeholders", no: "9", name: "Stakeholders & Roles", conf: "M",
      source: { loc: "§1.4 Users, p.2", quote: "Users include store staff, store managers, category planners and head-office operations." },
      html:
        "<ul><li><b>Store Staff:</b> scan receipts, transfers and counts.</li>" +
        "<li><b>Store Manager:</b> approve variances and act on reorder alerts.</li>" +
        "<li><b>Category Planner:</b> set min/max levels and approve PRs.</li>" +
        "<li><b>HQ Operations:</b> monitor dashboards and KPIs.</li>" +
        "<li><b>IT / SAP Team:</b> integration support and master data.</li></ul>",
      more: "<p>Business sponsor: Head of Retail Operations. Product owner: Supply Chain Manager (to be confirmed).</p>",
    },
    {
      id: "assumptions", no: "10", name: "Assumptions & Constraints", conf: "L",
      source: { loc: "Inferred, not stated in RFP", quote: "Derived from the systems landscape and your answers to the Quick Questions." },
      html:
        "<ul><li>All SKUs already carry GS1 barcodes.</li>" +
        "<li>Every store has Wi-Fi coverage on the shop floor and in the back room.</li>" +
        "<li>SAP MM master data is clean and owned by the IT / SAP team.</li>" +
        "<li><b>Regulatory:</b> {{regs}}.</li>" +
        "<li><b>Timeline:</b> {{golive}}.</li></ul>",
      more: "<p><b>Dependency:</b> handheld devices must be procured and enrolled 4 weeks before the pilot.</p>",
    },
    {
      id: "flows", no: "12.1", name: "Process Flowcharts", conf: "M", flow: true,
      source: { loc: "§2.1 Current Process & §3.2, pp.3–5", quote: "On receipt, staff check items against the PO; discrepancies are referred to the store manager before posting to SAP." },
    },
  ],
};

/* ---------------------------------------------------------------------
   STATE
   --------------------------------------------------------------------- */
const STEPS = [
  { label: "Upload / Describe", sub: "RFP, notes or a short brief" },
  { label: "AI Drafting",       sub: "Analyst · Requirements · Checklist agents" },
  { label: "Quick Questions",   sub: "Only the gaps" },
  { label: "Review & Export",   sub: "Edit, preview, download" },
];

const IC_MIC = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="8" y1="22" x2="16" y2="22"/></svg>`;

let state;
let timers = [];

function freshState() {
  const answers = {};
  MOCK.questions.forEach(q => { answers[q.id] = Array.isArray(q.suggested) ? [...q.suggested] : q.suggested; });
  return {
    step: 0, maxStep: 0,
    file: null, brief: "", domain: "Auto-detect",
    drafted: false,
    answers,
    activeSec: MOCK.sections[0].id,
    content: {},          // per-section edited HTML
    conf: Object.fromEntries(MOCK.sections.map(s => [s.id, s.conf])),
    notes: {},            // per-section "AI applied" notes
    custom: {},           // per-question typed answer + AI refinement
    flows: [],            // Annexure 12.1 flowcharts (added by the user)
    xp: { format: "word", version: "draft", flows: true, sources: false, highlight: true },  // export options
    place: {},            // reuse: section content placed elsewhere as para/table
    fq: { title: "", text: "", busy: false, log: [] },  // Quick Questions: add a flowchart
    upgrades: 0,
    busy: false,
  };
}

/* ---------------------------------------------------------------------
   HELPERS
   --------------------------------------------------------------------- */
const $ = sel => document.querySelector(sel);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const later = (fn, ms) => { const t = setTimeout(fn, ms); timers.push(t); return t; };
const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };
const CONF_LABEL = { H: "High", M: "Medium", L: "Low" };

function showToast(msg) {
  // Reuses the existing .draft-toast style from style.css
  let el = document.getElementById("draft-toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "draft-toast";
    el.className = "draft-toast";
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove("show"), 2400);
}

function fill(html) {
  const a = state.answers;
  const regs = a.regs.length ? a.regs.join(", ") : "None identified";
  return html
    .replace(/\{\{users\}\}/g, esc(MOCK.questions[0].options.includes(a.users) ? a.users + " concurrent users across 40 stores and HQ" : a.users))
    .replace(/\{\{deployment\}\}/g, esc(a.deployment))
    .replace(/\{\{regs\}\}/g, esc(regs))
    .replace(/\{\{golive\}\}/g, esc(a.golive))
    .replace(/\{\{domain\}\}/g, esc(state.domain === "Auto-detect" ? MOCK.detectedDomain + " (auto, 94%)" : state.domain));
}

function frTable(rows) {
  return `<table class="builder"><thead><tr><th style="width:70px">ID</th><th>Requirement</th><th style="width:140px">Actor</th><th style="width:80px">Priority</th></tr></thead><tbody>` +
    rows.map(r => `<tr><td><b>${esc(r[0])}</b></td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td><span class="prio ${esc(r[3])}">${esc(r[3])}</span></td></tr>`).join("") +
    `</tbody></table>`;
}

function originalHtml(sec) {
  return sec.table ? frTable(sec.rows) : fill(sec.html);
}
function sectionHtml(sec) {
  return state.content[sec.id] ?? originalHtml(sec);
}

/* ---------------------------------------------------------------------
   RAIL + TOPBAR
   --------------------------------------------------------------------- */
function renderRail() {
  const el = $("#steps");
  el.innerHTML = STEPS.map((s, i) => {
    const isActive = i === state.step;
    const isDone = i < state.maxStep && !isActive;
    const locked = i > state.maxStep;
    const num = isDone ? "✓" : String(i + 1).padStart(2, "0");
    const sub = i === 2 && state.drafted ? `${MOCK.stats.needYou} gaps to confirm` : s.sub;
    return `
    <div class="step-item ${isActive ? "active" : ""} ${isDone ? "done" : ""} ${locked ? "locked" : ""}" data-step="${i}" style="position:relative;" ${locked ? 'aria-disabled="true"' : ""}>
      ${i < STEPS.length - 1 ? `<div class="step-connector ${isDone ? "done" : ""}"></div>` : ""}
      <div class="step-num">${num}</div>
      <div class="step-meta">
        <span class="step-label">${esc(s.label)}</span>
        <span class="step-sublabel">${esc(sub)}</span>
      </div>
    </div>`;
  }).join("");
  el.querySelectorAll("[data-step]").forEach(n => n.addEventListener("click", () => {
    const i = +n.dataset.step;
    if (i <= state.maxStep && !state.busy) goTo(i);
  }));

  const pct = Math.round(((state.maxStep + (state.step === STEPS.length - 1 ? 1 : 0)) / STEPS.length) * 100);
  $("#progress-fill").style.width = pct + "%";
  $("#progress-label").textContent = `Step ${state.step + 1} / ${STEPS.length}`;
}

function goTo(i) {
  clearTimers();
  state.busy = false;
  state.step = i;
  state.maxStep = Math.max(state.maxStep, i);
  render();
  window.scrollTo({ top: 0 });
}

function pageHead(n, title) {
  const nn = String(n).padStart(2, "0");
  return `<div class="page-head"><span class="page-step-num">${nn}</span><h1 class="page-title">${esc(title)}</h1><span class="page-wm" aria-hidden="true">${nn}</span></div>`;
}

function render() {
  renderRail();
  const main = $("#main");
  main.style.animation = "none"; void main.offsetWidth; main.style.animation = "";
  [renderUpload, renderDrafting, renderQuestions, renderReview][state.step](main);
}

/* ---------------------------------------------------------------------
   STEP 1 — Upload / Describe
   --------------------------------------------------------------------- */
function renderUpload(main) {
  const domains = [
    "Auto-detect",
    "Telecom", "Retail", "BFSI", "Public Sector",
    "Healthcare & Life Sciences", "Pharmaceuticals", "Insurance",
    "Manufacturing", "Automotive", "Energy & Utilities", "Oil & Gas",
    "Logistics & Supply Chain", "Transportation & Aviation",
    "Education", "Media & Entertainment", "Technology & SaaS",
    "Real Estate & Construction", "Hospitality & Travel",
    "Consumer Goods (FMCG)", "Agriculture", "Mining & Metals",
    "Government & Defence", "Non-Profit / NGO", "Professional Services",
  ];
  main.innerHTML = `
    ${pageHead(1, "Upload or Describe")}
    <p class="panel-desc" style="margin:-12px 0 26px;">Give the AI an RFP, meeting notes, or a two-line brief. It drafts the whole BRD and only asks you about the gaps.</p>

    <div class="field">
      <label>RFP or notes</label>
      <div class="dropzone ${state.file ? "has-file" : ""}" id="dz" tabindex="0" role="button" aria-label="Upload RFP or notes">
        ${state.file
          ? `<div class="dz-file">📄 ${esc(state.file)} <button id="dz-clear" title="Remove file" aria-label="Remove file">✕</button></div>
             <div class="dz-sub" style="margin-top:10px;">Ready. The AI will parse this document.</div>`
          : `<div class="dz-icon">📂</div>
             <div class="dz-title">Drop a file here or click to browse</div>
             <div class="dz-sub">.docx · .pdf · .xlsx · .txt (up to 20 MB)</div>`}
      </div>
    </div>

    <div class="or-divider">OR</div>

    <div class="field">
      <label for="brief">Describe the project in 2–3 lines</label>
      <div class="ta-wrap">
        <textarea id="brief" rows="4" style="padding-right:130px;" placeholder="e.g. Inventory system for 40 stores with barcode scanning, reorder alerts and SAP MM integration…">${esc(state.brief)}</textarea>
        <button class="mic-btn" id="dictate" title="Dictate a brief" style="width:auto;padding:0 12px;top:auto;bottom:10px;transform:none;">
          <span class="btn-icon">${IC_MIC}</span><span class="mic-label">Dictate</span>
        </button>
      </div>
      <div class="input-hint">Tip: click Dictate to fill in a sample brief.</div>
    </div>

    <div class="field" style="max-width:340px;">
      <label for="domain">Domain</label>
      <select id="domain">${domains.map(d => `<option ${d === state.domain ? "selected" : ""}>${d}</option>`).join("")}</select>
    </div>

    <div class="footer-nav">
      <span></span>
      <button class="btn primary lg" id="generate">Generate draft →</button>
    </div>`;

  const dz = $("#dz"), brief = $("#brief"), gen = $("#generate");
  const sync = () => { gen.disabled = !(state.file || state.brief.trim()); };
  sync();

  const pickFile = name => { state.file = name; renderUpload(main); };
  dz.addEventListener("click", e => { if (!e.target.closest("#dz-clear")) pickFile(MOCK.sampleFile); });
  dz.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pickFile(MOCK.sampleFile); } });
  dz.addEventListener("dragover", e => { e.preventDefault(); dz.classList.add("drag"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("drag"));
  dz.addEventListener("drop", e => {
    e.preventDefault();
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    pickFile(f ? f.name : MOCK.sampleFile);   // name only; the file is never read
  });
  const clr = $("#dz-clear");
  if (clr) clr.addEventListener("click", e => { e.stopPropagation(); state.file = null; renderUpload(main); });

  brief.addEventListener("input", () => { state.brief = brief.value; sync(); });
  $("#domain").addEventListener("change", e => { state.domain = e.target.value; });

  $("#dictate").addEventListener("click", function () {
    if (this.classList.contains("recording")) return;
    this.classList.add("recording");
    this.querySelector(".mic-label").textContent = "Listening…";
    const words = MOCK.dictation.split(" ");
    brief.value = ""; state.brief = "";
    words.forEach((w, i) => later(() => {
      brief.value += (i ? " " : "") + w;
      state.brief = brief.value; sync();
      if (i === words.length - 1) {
        this.classList.remove("recording");
        this.querySelector(".mic-label").textContent = "Dictate";
      }
    }, 300 + i * 55));
  });

  gen.addEventListener("click", () => {
    if (gen.disabled) return;
    state.drafted = false;
    state.content = {}; state.notes = {}; state.upgrades = 0;
    state.flows = [];
    state.place = {}; state.fq = { title: "", text: "", busy: false, log: [] };
    state.conf =Object.fromEntries(MOCK.sections.map(s => [s.id, s.conf]));
    state.maxStep = 1;          // re-drafting resets later steps
    goTo(1);
  });
}

/* ---------------------------------------------------------------------
   STEP 2 — AI Drafting (simulated, ~4 s)
   --------------------------------------------------------------------- */
function renderDrafting(main) {
  const n = MOCK.draftSteps.length;
  const src = state.file ? state.file : "your brief";
  main.innerHTML = `
    ${pageHead(2, "AI Drafting")}
    <p class="panel-desc" style="margin:-12px 0 26px;">Drafting a KPMG-format BRD from <b>${esc(src)}</b>.</p>
    <div class="ai-progress-card">
      <div class="ai-progress-head">
        <span class="ai-progress-title">✨ ${state.drafted ? "Draft complete" : "Generating draft…"}</span>
        <span class="ai-progress-pct" id="pct">0%</span>
      </div>
      <div class="ai-bar"><div class="ai-bar-fill" id="bar"></div></div>
      <ul class="ai-log" id="log"></ul>
      <div id="done-slot"></div>
    </div>
    <div class="footer-nav">
      <button class="btn" id="back">← Back</button>
      <span></span>
    </div>`;
  $("#back").addEventListener("click", () => goTo(0));

  const log = $("#log"), bar = $("#bar"), pct = $("#pct");
  const lineHtml = (s, status) => `
    <li class="${status}"><span class="log-ic">${status === "done" ? "✓" : ""}</span>
      <span><span class="log-agent">${esc(s.agent)}:</span> ${esc(s.text)}
      ${status === "done" ? `<span class="log-detail">${fill(esc(s.detail))}</span>` : ""}</span></li>`;
  const setPct = p => { bar.style.width = p + "%"; pct.textContent = p + "%"; };

  const finish = () => {
    state.drafted = true;
    state.busy = false;
    state.maxStep = Math.max(state.maxStep, 2);
    renderRail();
    main.querySelector(".ai-progress-title").textContent = "✨ Draft complete";
    $("#done-slot").innerHTML = `
      <div class="ai-done-banner">
        <span>✓ ${MOCK.stats.autoFilled} fields auto-filled · ${MOCK.stats.needYou} questions need you</span>
        <button class="btn primary" id="to-q">Answer ${MOCK.stats.needYou} questions →</button>
      </div>`;
    $("#to-q").addEventListener("click", () => goTo(2));
  };

  if (state.drafted) {        // revisiting: show the finished log
    log.innerHTML = MOCK.draftSteps.map(s => lineHtml(s, "done")).join("");
    setPct(100);
    finish();
    return;
  }

  state.busy = true;
  const STEP_MS = 580;  // 7 steps ≈ 4 s
  MOCK.draftSteps.forEach((s, i) => {
    later(() => {
      log.insertAdjacentHTML("beforeend", lineHtml(s, "running"));
      setPct(Math.round((i / n) * 100 + 100 / n / 2));
    }, i * STEP_MS);
    later(() => {
      log.children[i].outerHTML = lineHtml(s, "done");
      setPct(Math.round(((i + 1) / n) * 100));
      if (i === n - 1) finish();
    }, i * STEP_MS + STEP_MS - 80);
  });
}

/* ---------------------------------------------------------------------
   STEP 3 — Quick Questions (gaps only)
   --------------------------------------------------------------------- */
function renderQuestions(main) {
  const st = MOCK.stats;
  main.innerHTML = `
    ${pageHead(3, "Quick Questions")}
    <div class="stat-row">
      <div class="stat-tile"><b>${st.autoFilled}</b><span>fields auto-filled</span></div>
      <div class="stat-tile warn"><b>${st.needYou}</b><span>need you</span></div>
      <div class="stat-tile"><b>~${st.minutes} min</b><span>to finish</span></div>
    </div>
    <p class="panel-desc" style="margin:0 0 22px;">The AI was not confident about these ${st.needYou} items. Its suggestion is already selected (✨). Pick another option, or type your own answer and let the AI refine it.</p>
    <div id="qlist">${MOCK.questions.map(qCard).join("")}</div>
    <div id="fq-wrap">${fqCard()}</div>
    <div class="footer-nav">
      <button class="btn" id="back">← Back</button>
      <div style="display:flex;gap:10px;">
        <button class="btn" id="skip">Skip – use AI suggestions</button>
        <button class="btn primary" id="cont">Continue →</button>
      </div>
    </div>`;

  $("#back").addEventListener("click", () => goTo(1));
  $("#skip").addEventListener("click", () => {
    MOCK.questions.forEach(q => { state.answers[q.id] = Array.isArray(q.suggested) ? [...q.suggested] : q.suggested; });
    state.custom = {};
    toReview();
  });
  $("#cont").addEventListener("click", toReview);

  wireFq();

  // Event delegation: cards re-render one at a time, so text typed in other cards survives.
  const list = $("#qlist");
  list.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    const q = MOCK.questions.find(x => x.id === b.closest(".qcard").dataset.qid);
    const c = customOf(q.id);

    if (b.classList.contains("opt-pill")) {
      const v = b.dataset.v;
      if (q.type === "multi") {
        let cur = state.answers[q.id];
        if (v === "None") cur = cur.includes("None") ? [] : ["None"];
        else {
          cur = cur.filter(x => x !== "None");
          cur = cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v];
        }
        state.answers[q.id] = cur;
      } else {
        state.answers[q.id] = v;
      }
    } else if (b.dataset.act === "refine") {
      if (!c.draft.trim()) { b.closest(".qcard").querySelector(".custom-inp").focus(); return; }
      c.busy = true; c.refined = null;
      later(() => { c.busy = false; c.refined = refineAnswer(q, c.draft); updateCard(q); }, 700);
    } else if (b.dataset.act === "use-refined" || b.dataset.act === "use-typed") {
      const vals = b.dataset.act === "use-refined"
        ? c.refined.values
        : (q.type === "multi" ? c.draft.split(/[,;]/) : [c.draft]).map(v => tidy(v, false)).filter(Boolean);
      applyCustom(q, vals);
      c.draft = ""; c.refined = null;
    } else if (b.dataset.act === "discard") {
      c.refined = null;
    } else if (b.dataset.act === "rm-custom") {
      const v = b.dataset.v;
      state.answers[q.id] = q.type === "multi" ? state.answers[q.id].filter(x => x !== v) : q.suggested;
    }
    updateCard(q);
  });
  list.addEventListener("input", e => {
    if (!e.target.classList.contains("custom-inp")) return;
    const c = customOf(e.target.closest(".qcard").dataset.qid);
    c.draft = e.target.value;
  });
  list.addEventListener("keydown", e => {
    if (e.key === "Enter" && e.target.classList.contains("custom-inp")) {
      e.preventDefault();
      e.target.closest(".qcard").querySelector('[data-act="refine"]').click();
    }
  });
}

/* ---------- Quick Questions: describe flowchart changes to the AI ---------- */
function fqCard() {
  const fq = state.fq;
  const added = state.flows.map((f, i) => `
    <div class="fc-mini">
      <div class="fc-mini-head"><b>12.1.${i + 1} ${esc(f.title)}</b><span>${f.steps.length} steps${f.swim ? " · swim lanes" : ""}</span></div>
      <div class="fc-svg">${flowSvg(f, "q" + i)}</div>
    </div>`).join("");
  return `
    <div class="qcard fq-card ${state.flows.length ? "filled" : ""}" id="fq">
      <div class="qcard-top">
        <span class="q-sec">Feeds: Annexure 12.1 Process Flowcharts</span>
        <span class="conf-chip ${state.flows.length ? "H" : "M"}">${state.flows.length ? `${state.flows.length} added` : "Optional"}</span>
      </div>
      <div class="q-text">Add a process flowchart</div>
      <div class="why-line">Give the process a name and describe it in plain words: who does what, any checks (if… otherwise…), and which systems are involved.</div>
      <div class="custom-ans" style="border-top:none;padding-top:4px;">
        <input type="text" id="fq-title" class="fq-title" placeholder="Process name" value="${esc(fq.title || "")}" ${fq.busy ? "disabled" : ""}/>
        <div class="ai-instr fq-instr">
          <textarea id="fq-text" rows="3" ${fq.busy ? "disabled" : ""} placeholder="Describe the process.">${esc(fq.text)}</textarea>
          <button class="btn primary" data-fqact="send" ${fq.busy ? "disabled" : ""}>${fq.busy ? '<span class="mini-spin"></span> Generating…' : "✨ Generate"}</button>
        </div>
        ${fq.log.map(l => `<div class="ai-applied-note">✨ <b>${esc(l.flow)}:</b> ${esc(l.text)}</div>`).join("")}
      </div>
      ${added}
    </div>`;
}

function wireFq() {
  const wrap = $("#fq-wrap");
  const redraw = () => { wrap.innerHTML = fqCard(); };
  wrap.addEventListener("input", e => {
    if (e.target.id === "fq-text") state.fq.text = e.target.value;
    if (e.target.id === "fq-title") state.fq.title = e.target.value;
  });
  wrap.addEventListener("keydown", e => {
    if (e.target.id === "fq-text" && e.key === "Enter" && !e.shiftKey) { e.preventDefault(); wrap.querySelector('[data-fqact="send"]').click(); }
  });
  wrap.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b || b.disabled || b.dataset.fqact !== "send") return;
    const fq = state.fq;
    const txt = fq.text.trim();
    if (!txt) { wrap.querySelector("#fq-text").focus(); return; }
    fq.busy = true; state.busy = true; redraw();
    later(() => {
      fq.busy = false; state.busy = false;
      const steps = stepsFromText(txt);
      const title = (fq.title || "").trim() || "New process";
      const swim = new Set(steps.map(s => s.lane)).size > 1;
      state.flows.push({ title, swim, open: false, steps, hints: null });
      fq.log.unshift({ flow: title, text: `drew a new flowchart with ${steps.length} steps${swim ? " in swim lanes" : ""}` });
      fq.title = ""; fq.text = "";
      if (state.conf.flows !== "H") { state.conf.flows = "H"; state.upgrades++; }
      redraw();
      showToast("✨ Flowchart added");
    }, 900);
  });
}

function customOf(qid) {
  state.custom = state.custom || {};
  return (state.custom[qid] = state.custom[qid] || { draft: "", refined: null, busy: false });
}

function updateCard(q) {
  const old = document.querySelector(`.qcard[data-qid="${q.id}"]`);
  if (!old) return;
  old.outerHTML = qCard(q);
}

/* Accepted custom answers: text matching a preset option selects it; anything else becomes a custom pill. */
function applyCustom(q, vals) {
  const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const mapped = vals.map(v => q.options.find(o => norm(o) === norm(v)) || v);
  if (q.type === "multi") {
    let cur = state.answers[q.id].filter(x => x !== "None");
    mapped.forEach(v => { if (v === "None") cur = ["None"]; else if (!cur.includes(v)) cur.push(v); });
    state.answers[q.id] = cur;
  } else {
    state.answers[q.id] = mapped[0];
  }
}

/* ---------- Simulated "AI refine": rule-based, no LLM ---------- */
function tidy(t, period = true) {
  let s = String(t).replace(/\s+/g, " ").trim()
    .replace(/\bapprox\.?(?=\s|$)/gi, "approximately").replace(/\bw\/\s?/gi, "with ")
    .replace(/\s&\s/g, " and ").replace(/\bi\b/g, "I").replace(/\bppl\b/gi, "people")
    .replace(/\bmgr(s?)\b/gi, "manager$1").replace(/\bhq\b/gi, "HQ").replace(/\bsap\b/gi, "SAP");
  if (!s) return s;
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (period && !/[.!?)]$/.test(s)) s += ".";
  return s;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const REFINERS = {
  users(t) {
    const nums = (t.match(/\d[\d,]*/g) || []).map(x => +x.replace(/,/g, "")).filter(n => n > 0);
    if (!nums.length) return null;
    const lo = Math.min(...nums), hi = Math.max(...nums);
    const perStore = /per\s*store|each\s*store|\/\s*store|a\s*store/i.test(t);
    const peak = perStore ? lo * 40 + 40 : hi;
    let s = `Approximately ${peak.toLocaleString("en-IN")} concurrent users at peak`;
    if (perStore) s += ` (${lo} per store × 40 stores, plus ~40 HQ users)`;
    else if (nums.length > 1) s += ` (normal load ~${lo.toLocaleString("en-IN")})`;
    return s + "; sized for 2× load in the festive season";
  },
  deployment(t) {
    const l = t.toLowerCase();
    const cloud = /cloud|aws|azure|gcp|google|saas/.test(l);
    const onprem = /on.?prem|data ?cent|own server|in.?house/.test(l);
    const kind = cloud && onprem ? "Hybrid" : cloud ? "Cloud" : onprem ? "On-prem" : null;
    if (!kind) return null;
    const prov = /aws|amazon/.test(l) ? "AWS" : /azure|microsoft/.test(l) ? "Microsoft Azure" : /gcp|google/.test(l) ? "Google Cloud" : "";
    let s = kind;
    if (kind === "Hybrid") s += ` – cloud application layer${prov ? " on " + prov : ""}, SAP MM stays on-prem`;
    else if (prov) s += ` – ${prov}`;
    if (/india|local|residency|mumbai|hyderabad|pune|chennai|delhi/.test(l)) s += ", India region (data residency)";
    return s;
  },
  regs(t) {
    const KNOWN = [[/dpdp|data protection|privacy/i, "DPDP Act 2023"], [/gst|e-?way/i, "GST"], [/pci/i, "PCI-DSS"],
      [/rbi/i, "RBI guidelines"], [/sebi/i, "SEBI regulations"], [/iso/i, "ISO 27001"], [/gdpr/i, "GDPR"],
      [/it act/i, "IT Act 2000"], [/fssai|food/i, "FSSAI"], [/trai/i, "TRAI regulations"],
      [/legal metrology|weights/i, "Legal Metrology Act 2009"], [/^none$|^no$|^nil$/i, "None"]];
    const parts = t.split(/,|;|\/|\band\b|\+/i).map(s => s.trim()).filter(Boolean);
    const out = [];
    parts.forEach(p => {
      const k = KNOWN.find(([re]) => re.test(p));
      const v = k ? k[1] : tidy(p, false);
      if (!out.includes(v)) out.push(v);
    });
    return out.length ? out : null;
  },
  golive(t) {
    const l = t.toLowerCase();
    let s = null;
    const m = l.match(/(\d+)\s*(months?|mon|mths?|weeks?|wks?)\b/);
    if (m) {
      const n = +m[1], weeks = /^w/.test(m[2]);
      const d = new Date();
      if (weeks) d.setDate(d.getDate() + n * 7); else d.setMonth(d.getMonth() + n);
      s = `Go-live in ${n} ${weeks ? "weeks" : "months"} (target: ${MONTHS[d.getMonth()]} ${d.getFullYear()})`;
    } else if (/diwali|festive|festival/.test(l)) {
      s = "Go-live before the festive season (target: September, ahead of Diwali)";
    } else {
      const q = l.match(/q([1-4])/), fy = l.match(/fy\s?'?(\d{2,4})/);
      if (q) s = `Go-live in Q${q[1]}${fy ? " FY" + fy[1].slice(-2) : ""}`;
    }
    if (/pilot|phase|wave/.test(l)) {
      const city = (t.match(/\b(mumbai|delhi|pune|bangalore|bengaluru|hyderabad|chennai|kolkata)\b/i) || [])[1];
      s = (s || "Phased go-live") + `; pilot in 5 ${city ? city.charAt(0).toUpperCase() + city.slice(1).toLowerCase() + " " : ""}stores first, then roll out in waves`;
    }
    return s;
  },
};

function refineAnswer(q, text) {
  const r = REFINERS[q.id] ? REFINERS[q.id](text) : null;
  if (Array.isArray(r)) return { values: r, display: r.join(" · ") };
  const v = r || tidy(text, false);
  return { values: [v], display: v };
}

/* Rebuild section text from the answers only if they changed, so manual edits survive Back/Continue. */
function toReview() {
  const snap = JSON.stringify(state.answers);
  if (snap !== state.answersUsed) { state.content = {}; state.notes = {}; state.answersUsed = snap; }
  goTo(3);
}

function qCard(q) {
  const a = state.answers[q.id];
  const c = customOf(q.id);
  const isSel = v => (Array.isArray(a) ? a.includes(v) : a === v);
  const isSug = v => (Array.isArray(q.suggested) ? q.suggested.includes(v) : q.suggested === v);
  const answered = Array.isArray(a) ? a.length > 0 : !!a;
  const customs = (Array.isArray(a) ? a : [a]).filter(v => v && !q.options.includes(v));
  return `
    <div class="qcard ${answered ? "filled" : ""}" data-qid="${q.id}">
      <div class="qcard-top">
        <span class="q-sec">Feeds: ${esc(q.section)}</span>
        <span class="conf-chip ${customs.length ? "H" : "L"}">${customs.length ? "Your answer" : "Low confidence"}</span>
      </div>
      <div class="q-text">${esc(q.text)}</div>
      <div class="why-line"><b>Why asking:</b> ${esc(q.why)}</div>
      <div class="opt-pills" role="${q.type === "multi" ? "group" : "radiogroup"}">
        ${q.options.map(o => `
          <button class="opt-pill ${isSel(o) ? "selected" : ""}" data-v="${esc(o)}" aria-pressed="${isSel(o)}">
            ${isSug(o) ? '<span class="sparkle">✨</span>' : ""}${esc(o)}${isSug(o) ? '<span class="ai-pick">AI pick</span>' : ""}
          </button>`).join("")}
        ${customs.map(v => `
          <span class="opt-pill selected custom-pill">✍ ${esc(v)}
            <button class="custom-x" data-act="rm-custom" data-v="${esc(v)}" title="Remove your answer" aria-label="Remove your answer">✕</button>
          </span>`).join("")}
      </div>
      ${q.type === "multi" ? '<div class="multi-note">Select all that apply, or type others below (comma-separated).</div>' : ""}

      <div class="custom-ans">
        <div class="ai-instr">
          <input type="text" class="custom-inp" value="${esc(c.draft)}" ${c.busy ? "disabled" : ""}
                 placeholder="${esc(q.placeholder || "Or type your own answer…")}" aria-label="Type your own answer" />
          <button class="btn" data-act="refine" ${c.busy ? "disabled" : ""}>${c.busy ? '<span class="mini-spin"></span> Refining…' : "✨ Refine with AI"}</button>
        </div>
        ${c.refined ? `
          <div class="refine-box">
            <div class="refine-row"><span class="refine-tag you">You typed</span><span class="refine-txt muted">${esc(c.draft)}</span></div>
            <div class="refine-row"><span class="refine-tag ai">✨ AI refined</span><span class="refine-txt">${esc(c.refined.display)}</span></div>
            <div class="refine-actions">
              <button class="btn small primary" data-act="use-refined">✓ Use refined</button>
              <button class="btn small" data-act="use-typed">Use as typed</button>
              <button class="btn small ghost" data-act="discard">Discard</button>
            </div>
          </div>` : ""}
      </div>
    </div>`;
}

/* ---------------------------------------------------------------------
   STEP 4 — Review & Export
   --------------------------------------------------------------------- */
function score() { return Math.min(98, MOCK.baseScore + state.upgrades * 2); }

function renderReview(main) {
  main.innerHTML = `
    ${pageHead(4, "Review & Export")}
    <div class="readiness" id="readiness"></div>
    <div class="review-grid">
      <aside class="sec-list" id="sec-list"></aside>
      <section class="sec-pane" id="sec-pane"></section>
    </div>
    <div class="export-bar">
      <button class="btn" id="back">← Back</button>
      <div class="btns">
        <span class="export-meta" id="export-meta"></span>
        <button class="btn primary lg" id="exp-open">Preview &amp; Export →</button>
      </div>
    </div>`;

  $("#back").addEventListener("click", () => goTo(2));
  $("#exp-open").addEventListener("click", openExport);

  renderSecList();
  renderGapHints();
  renderSecPane();
}

/* Readiness strip: score ring, confidence mix, open gaps. */
function renderGapHints() {
  const el = $("#readiness");
  if (!el) return;
  const s = score();
  const n = { H: 0, M: 0, L: 0 };
  MOCK.sections.forEach(x => n[state.conf[x.id]]++);
  el.innerHTML = `
    <div class="rd-score">
      <div class="score-ring" style="--p:${s}"><span>${s}</span></div>
      <div>
        <div class="rd-title">BRD quality score</div>
        <div class="rd-mix">
          <span class="rd-dot H"></span>${n.H} high
          <span class="rd-dot M"></span>${n.M} medium
          <span class="rd-dot L"></span>${n.L} low
        </div>
      </div>
    </div>
`;
  const meta = $("#export-meta");
  if (meta) meta.textContent = `${MOCK.sections.length} sections · ${state.flows.length} flowchart${state.flows.length === 1 ? "" : "s"}`;
}

function renderSecList() {
  const el = $("#sec-list");
  el.innerHTML = `<div class="sec-list-head">House template sections</div>` +
    MOCK.sections.map(s => `
      <button class="sec-item ${s.id === state.activeSec ? "active" : ""}" data-sec="${s.id}">
        <span class="sec-no">${esc(s.no)}</span>
        <span class="sec-name">${esc(s.name)}</span>
        <span class="conf-chip compact ${state.conf[s.id]}" title="${CONF_LABEL[state.conf[s.id]]} confidence">${state.conf[s.id]}</span>
      </button>`).join("");
  el.querySelectorAll("[data-sec]").forEach(b => b.addEventListener("click", () => selectSec(b.dataset.sec)));
}

function selectSec(id) {
  if (state.busy) return;
  state.activeSec = id;
  renderSecList();
  renderSecPane();
}

function renderSecPane() {
  const sec = MOCK.sections.find(s => s.id === state.activeSec);
  if (sec.flow) return renderFlowSummary(sec);
  const c = state.conf[sec.id];
  const notes = state.notes[sec.id] || [];
  $("#sec-pane").innerHTML = `
    <div class="sec-pane-head">
      <h2>${esc(sec.no)} ${esc(sec.name)}</h2>
      <span class="conf-chip ${c}" id="pane-conf">${CONF_LABEL[c]} confidence</span>
    </div>
    <div class="sec-body" id="sec-body" contenteditable="true" spellcheck="true" aria-label="${esc(sec.name)} content">${sectionHtml(sec)}</div>
    ${incoming(sec.id).map(l => linkedBlock(l, true)).join("")}
    <div id="notes">${notes.map(n => `<div class="ai-applied-note">✨ AI applied: ${esc(n)}</div>`).join("")}</div>
    <div class="ai-bar-wrap">
      <div class="ai-instr">
        <input type="text" id="ai-input" placeholder="Tell the AI what to change in this section…" />
        <button class="btn primary" id="ai-apply">✨ Apply</button>
      </div>
    </div>
    ${reusePanel(sec)}`;

  const body = $("#sec-body");
  body.addEventListener("input", () => { state.content[sec.id] = body.innerHTML; });

  const pane = $("#sec-pane");
  pane.querySelectorAll("[data-unlink]").forEach(b => b.addEventListener("click", () => {
    const [src, i] = b.dataset.unlink.split(":");
    placesOf(src).splice(+i, 1);
    renderSecPane(); showToast("Removed from this section");
  }));
  pane.querySelectorAll("[data-unplace]").forEach(b => b.addEventListener("click", () => {
    placesOf(sec.id).splice(+b.dataset.unplace, 1);
    renderSecPane(); showToast("Placement removed");
  }));
  $("#reuse-add").addEventListener("click", () => {
    const as = "table", to = $("#reuse-to").value;
    const t = secById(to);
    showToast(addPlace(sec.id, as, to) ? `▦ Added as a table in ${t.no} ${t.name}` : "Already placed there");
    renderSecPane();
  });

  const input = $("#ai-input");
  const applyFree = () => {
    const txt = input.value.trim();
    if (!txt) { input.focus(); return; }
    const reuse = parseReuse(txt, sec);
    if (reuse.places.length || reuse.self) {
      const added = reuse.places.filter(p => addPlace(sec.id, p.as, p.to))
        .map(p => `${p.as === "table" ? "table" : "paragraph"} in ${secById(p.to).no} ${secById(p.to).name}`);
      if (reuse.self) return applyAI(sec, reuse.self, txt);   // its note quotes the whole request
      if (added.length) (state.notes[sec.id] = state.notes[sec.id] || []).push(`reused as ${added.join(" and ")}`);
      renderSecPane();
      showToast(added.length ? `↪ Added as ${added.join(" and ")}` : "Already placed there");
      return;
    }
    const t = txt.toLowerCase();
    const act = /short|concise|trim/.test(t) ? "shorter"
      : /table/.test(t) ? "table"
      : /detail|expand|elaborate|more/.test(t) ? "more"
      : "custom";
    applyAI(sec, act, txt);
  };
  $("#ai-apply").addEventListener("click", applyFree);
  input.addEventListener("keydown", e => { if (e.key === "Enter") applyFree(); });
}

/* Simulated AI edit: fade out → 700 ms → transform → note → confidence High */
function applyAI(sec, act, label) {
  if (state.busy) return;
  state.busy = true;
  const body = $("#sec-body");
  $("#sec-pane").querySelectorAll("button, input").forEach(b => (b.disabled = true));
  body.classList.add("fading");

  later(() => {
    const tmp = document.createElement("div");
    tmp.innerHTML = act === "regen" ? originalHtml(sec) : body.innerHTML;

    if (act === "shorter") {
      tmp.querySelectorAll("ul").forEach(ul => [...ul.children].slice(3).forEach(li => li.remove()));
      tmp.querySelectorAll("tbody").forEach(tb => [...tb.children].slice(5).forEach(tr => tr.remove()));
      const ps = tmp.querySelectorAll(":scope > p"); [...ps].slice(1).forEach(p => p.remove());
    } else if (act === "more") {
      if (sec.table) {
        const tb = tmp.querySelector("tbody");
        if (tb) tb.insertAdjacentHTML("beforeend", frTable(sec.moreRows).match(/<tbody>([\s\S]*)<\/tbody>/)[1]);
      } else {
        tmp.insertAdjacentHTML("beforeend", fill(sec.more));
      }
    } else if (act === "table" && !tmp.querySelector("table")) {
      tmp.innerHTML = asTable(tmp.innerHTML, sec.name);
    } else if (act === "para") {
      tmp.innerHTML = asPara(tmp.innerHTML);
    } else if (act === "custom") {
      tmp.insertAdjacentHTML("beforeend", `<p><i>[AI draft]</i> ${esc(label)}. This change has been added to the section.</p>`);
    }

    state.content[sec.id] = tmp.innerHTML;
    const noteText = act === "custom" || label.length > 20 ? `"${label}"` : label;
    (state.notes[sec.id] = state.notes[sec.id] || []).push(noteText);
    if (state.conf[sec.id] !== "H") { state.conf[sec.id] = "H"; state.upgrades++; }

    state.busy = false;
    renderSecList();
    renderGapHints();
    renderSecPane();
    showToast(`✨ ${sec.name} updated`);
  }, 700);
}

/* ---------------------------------------------------------------------
   FLOWCHARTS: Annexure 12.1 (simulated AI + live SVG preview)
   Step model matches brd_agent/flowchart.py:
   { type: process|decision|data|subprocess|start_end, text, no_text?, lane? }
   --------------------------------------------------------------------- */
// Same palette as brd_agent/flowchart.py, so the preview matches the Word output.
const FC_STYLE = {
  process:    { fill: "#EAF1FB", stroke: "#1F4E79", text: "#1F3864" },
  decision:   { fill: "#FFF5E0", stroke: "#C47F0A", text: "#7A4D00" },
  data:       { fill: "#E6F9F1", stroke: "#0D9B6D", text: "#065E42" },
  subprocess: { fill: "#F0E6FB", stroke: "#6B3FA0", text: "#3D2066" },
  start_end:  { fill: "#1F4E79", stroke: "#1F4E79", text: "#FFFFFF" },
};

function wrapText(t, max) {
  const words = String(t || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  words.forEach(w => {
    if ((cur + " " + w).trim().length > max && cur) { lines.push(cur); cur = w; }
    else cur = (cur + " " + w).trim();
  });
  if (cur) lines.push(cur);
  if (lines.length > 3) { lines.length = 3; lines[2] = lines[2].replace(/.{0,2}$/, "…"); }
  return lines.length ? lines : [""];
}

function svgText(lines, cx, cy, color, size) {
  const lh = size + 3, y0 = cy - ((lines.length - 1) * lh) / 2;
  return `<text x="${cx}" text-anchor="middle" font-family="Arial, sans-serif" font-size="${size}" fill="${color}">` +
    lines.map((l, i) => `<tspan x="${cx}" y="${(y0 + i * lh + size / 3).toFixed(1)}">${esc(l)}</tspan>`).join("") + `</text>`;
}

function flowSvg(f, fi) {
  const steps = f.steps.filter(s => (s.text || "").trim());
  if (!steps.length) return `<div class="fc-empty">Add steps below to see the diagram.</div>`;
  const laneOf = s => ((s.lane || "").trim() || "General");
  const lanes = f.swim ? [...new Set(steps.map(laneOf))] : [null];
  const colW = f.swim ? 152 : 250, headH = f.swim ? 34 : 0;
  const nodeW = f.swim ? 136 : 200, decW = f.swim ? 132 : 176, noW = f.swim ? 124 : 150, noGap = f.swim ? 28 : 40;
  // Only widen the canvas as far as the right-most NO box actually needs.
  let W = Math.max(lanes.length * colW, 320);
  steps.forEach(s => {
    if (s.type !== "decision" || !(s.no_text || "").trim()) return;
    const li = f.swim ? lanes.indexOf(laneOf(s)) : 0;
    W = Math.max(W, li * colW + colW / 2 + decW / 2 + noGap + noW + 8);
  });

  let y = headH + 22;
  const nodes = steps.map(s => {
    const h = s.type === "decision" ? 80 : s.type === "start_end" ? 40 : 52;
    const li = f.swim ? lanes.indexOf(laneOf(s)) : 0;
    const n = { s, cx: li * colW + colW / 2, y, h };
    y += h + 30;
    return n;
  });
  const H = y - 30 + 22;
  const mk = `fc-arr-${fi}`;
  let out = `<svg viewBox="0 0 ${W} ${H}" width="100%" style="max-width:${W}px;min-width:${Math.round(W * 0.75)}px" role="img" aria-label="${esc(f.title)} flowchart" xmlns="http://www.w3.org/2000/svg">
    <defs><marker id="${mk}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#1F4E79"/></marker></defs>
    <rect x="0" y="0" width="${W}" height="${H}" fill="#fff"/>`;

  if (f.swim) {
    lanes.forEach((ln, i) => {
      out += `<rect x="${i * colW}" y="0" width="${colW}" height="${H}" fill="${i % 2 ? "#F5F7FC" : "#FFFFFF"}" stroke="#DDE3EE"/>
        <rect x="${i * colW}" y="0" width="${colW}" height="${headH}" fill="#00338D" stroke="#002A73"/>` +
        svgText([ln.length > 20 ? ln.slice(0, 19) + "…" : ln], i * colW + colW / 2, headH / 2, "#FFFFFF", 11.5);
    });
  }

  // connectors
  nodes.forEach((n, i) => {
    const nx = nodes[i + 1];
    if (!nx) return;
    const x1 = n.cx, y1 = n.y + n.h, x2 = nx.cx, y2 = nx.y;
    const mid = y1 + (y2 - y1) / 2;
    const d = x1 === x2 ? `M${x1},${y1} V${y2}` : `M${x1},${y1} V${mid} H${x2} V${y2}`;
    out += `<path d="${d}" fill="none" stroke="#1F4E79" stroke-width="1.4" marker-end="url(#${mk})"/>`;
    if (n.s.type === "decision") out += `<text x="${x1 + 6}" y="${y1 + 13}" font-family="Arial" font-size="10.5" font-weight="700" fill="#0D9B6D">Yes</text>`;
  });

  // shapes
  nodes.forEach(n => {
    const st = FC_STYLE[n.s.type] || FC_STYLE.process;
    const cy = n.y + n.h / 2;
    if (n.s.type === "decision") {
      const hw = decW / 2, hh = n.h / 2;
      out += `<polygon points="${n.cx},${n.y} ${n.cx + hw},${cy} ${n.cx},${n.y + n.h} ${n.cx - hw},${cy}" fill="${st.fill}" stroke="${st.stroke}" stroke-width="1.5"/>`;
      out += svgText(wrapText(n.s.text, 20).slice(0, 3), n.cx, cy, st.text, 10.5);
      const no = (n.s.no_text || "").trim();
      if (no) {
        const bx = n.cx + hw + noGap, bh = 44;
        out += `<path d="M${n.cx + hw},${cy} H${bx}" fill="none" stroke="#C47F0A" stroke-width="1.4" marker-end="url(#${mk})"/>
          <text x="${n.cx + hw + 8}" y="${cy - 6}" font-family="Arial" font-size="10.5" font-weight="700" fill="#BC204B">No</text>
          <rect x="${bx}" y="${cy - bh / 2}" width="${noW}" height="${bh}" rx="6" fill="#FFF9EC" stroke="#C47F0A" stroke-dasharray="4 3"/>` +
          svgText(wrapText(no, f.swim ? 20 : 24).slice(0, 2), bx + noW / 2, cy, "#7A4D00", 10.5);
      }
      return;
    }
    const x = n.cx - nodeW / 2, lines = wrapText(n.s.text, f.swim ? 21 : 30);
    if (n.s.type === "data") {
      const k = 12;
      out += `<polygon points="${x + k},${n.y} ${x + nodeW},${n.y} ${x + nodeW - k},${n.y + n.h} ${x},${n.y + n.h}" fill="${st.fill}" stroke="${st.stroke}" stroke-width="1.5"/>`;
    } else if (n.s.type === "start_end") {
      out += `<rect x="${x}" y="${n.y}" width="${nodeW}" height="${n.h}" rx="${n.h / 2}" fill="${st.fill}" stroke="${st.stroke}"/>`;
    } else {
      out += `<rect x="${x}" y="${n.y}" width="${nodeW}" height="${n.h}" rx="6" fill="${st.fill}" stroke="${st.stroke}" stroke-width="1.5"/>`;
      if (n.s.type === "subprocess") out += `<path d="M${x + 9},${n.y} V${n.y + n.h} M${x + nodeW - 9},${n.y} V${n.y + n.h}" stroke="${st.stroke}" stroke-width="1.2"/>`;
    }
    out += svgText(lines, n.cx, cy, st.text, f.swim ? 11 : 11.5);
  });
  return out + `</svg>`;
}

/* ---------- Simulated "AI": plain-text process description -> steps ---------- */
const LANE_RULES = [
  [/\bstore staff|\bstaff\b|cashier|associate/i, "Store Staff"], [/manager/i, "Store Manager"],
  [/planner/i, "Category Planner"], [/\bsap\b|\bmm\b/i, "SAP MM"], [/supplier|vendor/i, "Supplier"],
  [/\bhq\b|head office/i, "HQ Ops"], [/system|app\b|handheld|automatically/i, "System"],
];
function stepsFromText(text) {
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const clean = s => cap(s.replace(/^\s*(\d+[.)]|[-•*]|step\s*\d+:?|then|and then|next|finally)\s*/i, "").replace(/[.!]+$/, "").trim());
  const parts = text.split(/(?<=[.!?])\s+|\n+|;\s*/).map(s => s.trim()).filter(s => s.length > 2);
  const steps = [];
  let lane = "General";
  const laneFor = s => {
    const subject = s.split(/\s+/).slice(0, 4).join(" ");   // "Store manager approves…", not "…to the supplier bin"
    const r = LANE_RULES.find(([re]) => re.test(subject)); if (r) lane = r[1]; return lane;
  };
  const question = c => {
    const m = c.match(/^(the |a |an )?(.+?)\s+(is|are|has|have)\s+(.+)$/i);
    return cap(m ? `${m[3].toLowerCase()} ${(m[1] || "").toLowerCase()}${m[2]} ${m[4]}` : c).replace(/[?.]*$/, "?");
  };
  parts.forEach(p => {
    let m;
    if ((m = p.match(/^(otherwise|else|if not|if no)[,:]?\s+(.+)/i))) {
      const d = [...steps].reverse().find(s => s.type === "decision");
      if (d) { d.no_text = clean(m[2]); return; }
    }
    if ((m = p.match(/\b(?:checks?|verif(?:y|ies)|validates?|confirms?)\s+(?:if|whether)\s+(.+)/i))) {
      steps.push({ type: "decision", text: question(m[1].replace(/[.!]+$/, "")), no_text: "", lane: laneFor(p) });
      return;
    }
    if ((m = p.match(/^(?:if|when)\s+(.+?),\s*(.+)$/i))) {
      const last = steps[steps.length - 1];
      if (!last || last.type !== "decision") steps.push({ type: "decision", text: question(m[1]), no_text: "", lane: laneFor(p) });
      steps.push({ type: "process", text: clean(m[2]), lane: laneFor(m[2]) });
      return;
    }
    const type = /\b(sap|posts?|syncs?|interface|integration)\b/i.test(p) ? "subprocess"
      : /\b(scans?|enters?|uploads?|records?|prints?|exports?|reports?)\b/i.test(p) ? "data" : "process";
    steps.push({ type, text: clean(p), lane: laneFor(p) });
  });
  if (!steps.length) return [];
  steps.unshift({ type: "start_end", text: "Start", lane: steps[0].lane });
  steps.push({ type: "start_end", text: "End", lane: steps[steps.length - 1].lane });
  return steps.slice(0, 14);
}

/* ---------- Review step: read-only preview of Annexure 12.1 ---------- */
function renderFlowSummary(sec) {
  const c = state.conf[sec.id], n = state.flows.length;
  $("#sec-pane").innerHTML = `
    <div class="sec-pane-head">
      <h2>${esc(sec.no)} ${esc(sec.name)}</h2>
      <span class="conf-chip ${c}" id="pane-conf">${CONF_LABEL[c]} confidence</span>
    </div>
    <p class="fc-intro">${n ? `${n} flowchart${n > 1 ? "s" : ""} will be placed in Annexure 12.1 of the exported BRD.` : "No flowcharts yet."} Add a flowchart in Quick Questions.</p>
    ${state.flows.map((f, fi) => `
      <div class="fc-mini">
        <div class="fc-mini-head"><b>12.1.${fi + 1} ${esc(f.title)}</b><span>${f.steps.length} steps${f.swim ? " · swim lanes" : ""}</span></div>
        <div class="fc-svg">${flowSvg(f, "r" + fi)}</div>
      </div>`).join("")}
    <div class="fc-mini-cta">
      <span>Add a process flowchart by describing it.</span>
      <button class="btn primary" id="edit-flows">＋ Add flowchart</button>
    </div>`;
  $("#edit-flows").addEventListener("click", () => {
    goTo(2);
    const fq = $("#fq"); if (fq) fq.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

/* ---------------------------------------------------------------------
   REUSE: show a section's content as a paragraph or a table, and place
   copies of it in other sections or in Annexure 12.2.
   state.place = { [sourceSecId]: [{ as: "para"|"table", to: secId|"annex" }] }
   --------------------------------------------------------------------- */
const ANNEX = { id: "annex", no: "12.2", name: "Supporting Tables" };
const strip = h => { const d = document.createElement("div"); d.innerHTML = h; return d.textContent.replace(/\s+/g, " ").trim(); };
const sentence = s => { s = s.trim(); return s && !/[.!?:]$/.test(s) ? s + "." : s; };

function asPara(html) {
  const d = document.createElement("div");
  d.innerHTML = html;
  const out = [];
  [...d.children].forEach(n => {
    const tag = n.tagName;
    if (tag === "UL" || tag === "OL") {
      out.push(`<p>${[...n.children].map(li => esc(sentence(strip(li.innerHTML)))).join(" ")}</p>`);
    } else if (tag === "TABLE") {
      const rows = [...n.querySelectorAll("tbody tr")].map(tr => {
        const c = [...tr.children].map(td => strip(td.innerHTML)).filter(Boolean);
        return sentence(c.length > 1 ? `${c[0]}: ${c.slice(1).join(", ")}` : c[0] || "");
      });
      out.push(`<p>${rows.map(esc).join(" ")}</p>`);
    } else if (/^H\d$/.test(tag)) {
      out.push(`<p><b>${esc(strip(n.innerHTML))}</b></p>`);
    } else if (strip(n.innerHTML)) {
      out.push(`<p>${n.innerHTML}</p>`);
    }
  });
  return out.join("") || `<p>${esc(strip(html))}</p>`;
}

function asTable(html, name) {
  const d = document.createElement("div");
  d.innerHTML = html;
  if (d.querySelector("table")) return d.querySelector("table").outerHTML;
  const items = [...d.querySelectorAll("li")];
  const rows = (items.length ? items : [...d.querySelectorAll("p")]).map(n => n.innerHTML);
  return `<table class="builder"><thead><tr><th style="width:50px">#</th><th>${esc(name)}</th></tr></thead><tbody>` +
    rows.map((r, i) => `<tr><td><b>${i + 1}</b></td><td>${r}</td></tr>`).join("") + `</tbody></table>`;
}

const secById = id => (id === "annex" ? ANNEX : MOCK.sections.find(s => s.id === id));
const placesOf = id => (state.place[id] = state.place[id] || []);
function incoming(targetId) {
  const out = [];
  Object.entries(state.place).forEach(([src, list]) => list.forEach((p, i) => { if (p.to === targetId) out.push({ src, as: p.as, i }); }));
  return out;
}
function addPlace(srcId, as, to) {
  const list = placesOf(srcId);
  if (to === srcId || list.some(p => p.as === as && p.to === to)) return false;
  list.push({ as, to });
  return true;
}
function linkedContent(srcId, as) {
  const s = secById(srcId);
  const h = sectionHtml(s);
  return as === "table" ? asTable(h, s.name) : asPara(h);
}
function linkedBlock(l, editable) {
  const s = secById(l.src);
  return `<div class="linked-block">
      <div class="linked-head">↪ From <b>${esc(s.no)} ${esc(s.name)}</b> · as ${l.as === "table" ? "a table" : "a paragraph"}
        ${editable ? `<button class="linked-x" data-unlink="${l.src}:${l.i}" title="Remove from this section">✕</button>` : ""}</div>
      <div class="linked-body">${linkedContent(l.src, l.as)}</div>
    </div>`;
}

/* Parse plain-language reuse requests, e.g.
   "use this as a paragraph and add it as a table in the annexure"
   "add as table under integrations" */
function parseReuse(txt, sec) {
  const parts = txt.toLowerCase().split(/\s*(?:,|;|\band then\b|\bthen\b|\band also\b|\balso\b|\band\b)\s*/);
  const res = { self: null, places: [] };
  parts.forEach(p => {
    const as = /\btab(le|ular)\b|\bgrid\b/.test(p) ? "table" : /\bpara(graph)?s?\b|\bprose\b|\bnarrative\b/.test(p) ? "para" : null;
    if (!as) return;
    const m = p.match(/\b(?:in|into|under|to|within|inside|at)\s+(?:the\s+|a\s+|an\s+)?(.+)$/);
    let to = null;
    if (m) {
      const t = m[1].replace(/\b(section|part|chapter|please)\b/g, "").trim();
      if (/annex|appendix|end|back|separate/.test(t)) to = "annex";
      else if (!/^(this|here|same|current|it)?$/.test(t)) {
        const num = t.match(/^\d+(\.\d+)?/);
        const words = t.split(/\W+/).filter(w => w.length > 3);
        const hit = MOCK.sections.find(s => num ? s.no === num[0] : words.some(w => s.name.toLowerCase().includes(w)));
        if (hit) to = hit.id;
      }
    } else if (/somewhere|elsewhere|separately|as well/.test(p)) to = "annex";
    if (to && to !== sec.id) res.places.push({ as, to });
    else res.self = as;
  });
  return res;
}

function reusePanel(sec) {
  const list = placesOf(sec.id);
  const targets = MOCK.sections.filter(s => s.id !== sec.id && !s.flow);
  return `
    <div class="reuse">
      <div class="reuse-head"><b>▦ Reuse as a table</b><span>Add this content as a table in another section, or in Annexure 12.2.</span></div>
      ${list.length ? `<div class="reuse-chips">${list.map((p, i) => {
        const t = secById(p.to);
        return `<span class="reuse-chip">▦ ${p.as === "table" ? "Table" : "Paragraph"} in ${esc(t.no)} ${esc(t.name)}
          <button data-unplace="${i}" title="Remove" aria-label="Remove placement">✕</button></span>`;
      }).join("")}</div>` : ""}
      <div class="reuse-row">
        <span>Add as a table in</span>
        <select id="reuse-to" aria-label="Target section">
          <option value="annex">12.2 Supporting Tables (annexure)</option>
          ${targets.map(s => `<option value="${s.id}">${esc(s.no)} ${esc(s.name)}</option>`).join("")}
        </select>
        <button class="btn small" id="reuse-add">+ Add</button>
      </div>
    </div>`;
}

/* ---------------------------------------------------------------------
   EXPORT: live document preview + real downloads
   Word: MHTML saved as .doc (opens in Word, flowcharts embedded as PNG).
   PDF:  the same document in a print window -> "Save as PDF".
   --------------------------------------------------------------------- */
const fileBase = o => `BRD_${MOCK.projectName.replace(/\W+/g, "_")}_v${o.version === "final" ? "1_0" : "0_9"}`;

function docCss(mode) {
  const base = `
    body{font-family:Arial,Helvetica,sans-serif;font-size:10.5pt;line-height:1.5;color:#101A33;margin:0}
    h2{font-size:14pt;color:#00338D;border-bottom:1.5pt solid #00338D;padding-bottom:3pt;margin:22pt 0 8pt;page-break-after:avoid}
    h2.first{margin-top:0}
    h3{font-size:11.5pt;color:#005EB8;margin:16pt 0 6pt;page-break-after:avoid}
    h4{font-size:10.5pt;color:#00338D;margin:10pt 0 3pt}
    p{margin:0 0 7pt} ul{margin:0 0 8pt;padding-left:18pt} li{margin-bottom:2pt}
    table{border-collapse:collapse;width:100%;margin:4pt 0 10pt}
    th{background:#00338D;color:#ffffff;text-align:left;padding:5pt 7pt;font-size:9.5pt;border:1px solid #00338D}
    td{border:1px solid #B8C3D8;padding:5pt 7pt;font-size:9.5pt;vertical-align:top}
    .verify{background:#FFF5E0;color:#C47F0A;font-size:8pt;font-weight:bold;padding:0 3pt}
    .prio{font-weight:bold}
    .flag{background:#FFF9EC;border-left:3pt solid #C47F0A;color:#7A4D00;font-size:9pt;padding:4pt 8pt}
    .src{font-size:8.5pt;color:#5E6A82;font-style:italic}
    .linked-cap{font-size:9pt;font-weight:bold;color:#005EB8;margin:8pt 0 3pt}
    .toc{margin:0 0 3pt} .toc-no{display:inline-block;width:44pt;font-weight:bold;color:#005EB8}
    .fig{text-align:center;margin:6pt 0 4pt} .fig svg{max-width:100%;height:auto;min-width:0 !important}
    .cap{text-align:center;font-size:8.5pt;color:#5E6A82;margin-bottom:14pt}
    .cv-logo{font-size:30pt;font-weight:bold;color:#00338D;letter-spacing:1pt;margin:0}
    .cv-kicker{font-size:11pt;font-weight:bold;color:#0091DA;text-transform:uppercase;letter-spacing:1.5pt;margin:120pt 0 6pt}
    .cv-title{font-size:28pt;font-weight:bold;color:#00338D;line-height:1.15;margin:0 0 8pt}
    .cv-sub{font-size:12pt;color:#5E6A82;margin:0 0 48pt}
    td.k{width:120pt;font-weight:bold;color:#5E6A82;border:none;border-bottom:1px solid #DDE3EE}
    td.v{border:none;border-bottom:1px solid #DDE3EE}`;
  if (mode === "preview") return base + `
    html{background:#E4E8F0} body{padding:28px 0}
    .page{background:#fff;width:794px;min-height:1123px;margin:0 auto 28px;padding:76px 80px;box-sizing:border-box;
      box-shadow:0 2px 6px rgba(16,26,51,.08),0 12px 32px rgba(16,26,51,.12);position:relative;overflow:hidden}
    .page.flow{min-height:0}
    .pno{position:absolute;bottom:30px;left:80px;right:80px;display:flex;justify-content:space-between;font-size:8pt;color:#8A94A8;border-top:1px solid #DDE3EE;padding-top:6px}
    .draft .page::after{content:"DRAFT";position:absolute;top:42%;left:50%;transform:translate(-50%,-50%) rotate(-32deg);
      font-size:120px;font-weight:bold;color:rgba(0,51,141,.05);letter-spacing:12px;pointer-events:none}`;
  if (mode === "print") return base + `
    @page{size:A4;margin:18mm 17mm 20mm}
    .page{page-break-after:always;position:relative} .page:last-child{page-break-after:auto}
    .pno{display:none}
    .draft .page::after{content:"DRAFT";position:absolute;top:40%;left:50%;transform:translate(-50%,-50%) rotate(-32deg);
      font-size:110px;font-weight:bold;color:rgba(0,51,141,.06);letter-spacing:12px}
    -webkit-print-color-adjust:exact; *{-webkit-print-color-adjust:exact;print-color-adjust:exact}`;
  return base + `@page Section1{size:595.3pt 841.9pt;margin:62pt 56pt 62pt 56pt} div.Section1{page:Section1}`;
}

function buildDocHtml(o, mode, imgs) {
  const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const ver = o.version === "final" ? "1.0" : "0.9";
  const src = state.file || "Project brief";
  const secs = MOCK.sections.filter(s => !s.flow);
  const annexItems = incoming("annex");
  const domain = state.domain === "Auto-detect" ? MOCK.detectedDomain : state.domain;
  const pages = [];
  let pg = 0;
  const foot = () => mode === "preview" ? `<div class="pno"><span>${esc(MOCK.projectName)} · BRD v${ver}</span><span>${++pg}</span></div>` : "";

  pages.push(`<div class="page cover">
    <p class="cv-logo">KPMG</p>
    <p class="cv-kicker">Business Requirements Document</p>
    <p class="cv-title">${esc(MOCK.projectName)}</p>
    <p class="cv-sub">${esc(domain)} · prepared from ${esc(src)}</p>
    <table>
      <tr><td class="k">Version</td><td class="v">${ver}${o.version === "final" ? "" : " (Draft)"}</td></tr>
      <tr><td class="k">Date</td><td class="v">${date}</td></tr>
      <tr><td class="k">Status</td><td class="v">${o.version === "final" ? "Final for sign-off" : "Draft for review"}</td></tr>
      <tr><td class="k">Prepared by</td><td class="v">KPMG · BRD Studio (AI-assisted)</td></tr>
    </table>${foot()}</div>`);

  const tocRow = (no, name) => `<p class="toc"><span class="toc-no">${esc(no)}</span>&emsp;${esc(name)}</p>`;
  const toc = secs.map(s => tocRow(s.no, s.name)).join("") +
    (o.flows && state.flows.length ? tocRow("12.1", "Process Flowcharts") : "") +
    (annexItems.length ? tocRow("12.2", "Supporting Tables") : "");
  pages.push(`<div class="page">
    <h2 class="first">Document Control</h2>
    <table><thead><tr><th>Version</th><th>Date</th><th>Author</th><th>Change</th></tr></thead>
      <tbody><tr><td>${ver}</td><td>${date}</td><td>BRD Studio (AI-assisted)</td><td>${o.version === "final" ? "Final version for sign-off" : "Initial draft generated from " + esc(src)}</td></tr></tbody></table>
    <h2>Distribution List</h2>
    <table><thead><tr><th>Role</th><th>Purpose</th></tr></thead><tbody>
      <tr><td>Head of Retail Operations</td><td>Business sponsor, approval</td></tr>
      <tr><td>Supply Chain Manager</td><td>Product owner, review</td></tr>
      <tr><td>IT / SAP Team</td><td>Integration review</td></tr>
      <tr><td>KPMG engagement team</td><td>Author</td></tr></tbody></table>
    <h2>Contents</h2>${toc}${foot()}</div>`);

  const body = secs.map((s, i) => {
    const c = state.conf[s.id];
    let h = sectionHtml(s);
    if (!o.highlight) h = h.replace(/<span class="verify">[^<]*<\/span>/g, "");
    const linked = incoming(s.id).map(l => {
      const ls = secById(l.src);
      return `<p class="linked-cap">${l.as === "table" ? "Table" : "Summary"}: ${esc(ls.name)} (see ${esc(ls.no)})</p>${linkedContent(l.src, l.as)}`;
    }).join("");
    return `<h2 class="${i ? "" : "first"}">${esc(s.no)} ${esc(s.name)}</h2>` +
      (o.highlight && c !== "H" ? `<p class="flag">⚠ ${CONF_LABEL[c]} AI confidence. Verify with the business before sign-off.</p>` : "") +
      h + linked +
      (o.sources ? `<p class="src">Source: ${esc(src)}, ${esc(s.source.loc)}</p>` : "");
  }).join("");
  pages.push(`<div class="page">${body}${foot()}</div>`);

  if (o.flows && state.flows.length) {
    pages.push(`<div class="page"><h2 class="first">12.1 Process Flowcharts</h2>` + state.flows.map((f, i) => {
      let fig;
      if (mode === "word") {
        const im = imgs[i], w = Math.min(im.W, 480), h = Math.round(im.H * w / im.W);
        fig = `<img src="fc${i}.png" width="${w}" height="${h}" alt="${esc(f.title)}">`;
      } else fig = flowSvg(f, "d" + i);
      return `<h3>12.1.${i + 1} ${esc(f.title)}</h3><div class="fig">${fig}</div><p class="cap">Figure ${i + 1}: ${esc(f.title)}</p>`;
    }).join("") + foot() + `</div>`);
  }
  if (annexItems.length) {
    pages.push(`<div class="page"><h2 class="first">12.2 Supporting Tables</h2>` + annexItems.map((l, i) => {
      const ls = secById(l.src);
      return `<h3>12.2.${i + 1} ${esc(ls.name)}</h3>${linkedContent(l.src, l.as)}<p class="src">Reused from section ${esc(ls.no)}.</p>`;
    }).join("") + foot() + `</div>`);
  }

  const css = docCss(mode);
  const title = esc(fileBase(o));
  if (mode === "word") {
    return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>${title}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>${css}</style></head><body><div class="Section1">${pages.join('<br clear="all" style="page-break-before:always">')}</div></body></html>`;
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title><style>${css}</style></head>
<body class="${o.version === "final" ? "" : "draft"}">${pages.join("")}</body></html>`;
}

function svgToPng(svg) {
  return new Promise((resolve, reject) => {
    const m = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    const W = +m[1], H = +m[2];
    const s = svg.replace(/width="100%" style="[^"]*"/, `width="${W}" height="${H}"`);
    const url = URL.createObjectURL(new Blob([s], { type: "image/svg+xml;charset=utf-8" }));
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = W * 2; c.height = H * 2;
      const ctx = c.getContext("2d");
      ctx.scale(2, 2); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, W, H); ctx.drawImage(img, 0, 0, W, H);
      URL.revokeObjectURL(url);
      resolve({ data: c.toDataURL("image/png").split(",")[1], W, H });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("flowchart render failed")); };
    img.src = url;
  });
}
const utf8b64 = s => {
  const b = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(bin);
};
const b64lines = s => s.replace(/.{76}/g, "$&\r\n");
function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

async function exportWord(o) {
  const imgs = o.flows ? await Promise.all(state.flows.map((f, i) => svgToPng(flowSvg(f, "x" + i)))) : [];
  const html = buildDocHtml(o, "word", imgs);
  const B = "----=_BRDStudio_" + Date.now(), loc = "file:///C:/BRDStudio/";
  let mht = `MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="${B}"; type="text/html"\r\n\r\n` +
    `--${B}\r\nContent-Type: text/html; charset="utf-8"\r\nContent-Transfer-Encoding: base64\r\nContent-Location: ${loc}brd.htm\r\n\r\n${b64lines(utf8b64(html))}\r\n`;
  imgs.forEach((im, i) => {
    mht += `--${B}\r\nContent-Type: image/png\r\nContent-Transfer-Encoding: base64\r\nContent-Location: ${loc}fc${i}.png\r\n\r\n${b64lines(im.data)}\r\n`;
  });
  mht += `--${B}--\r\n`;
  const name = fileBase(o) + ".doc";
  download(new Blob([mht], { type: "application/msword" }), name);
  return name;
}
function exportPdf(o) {
  const w = window.open("", "_blank");
  if (!w) { showToast("Allow pop-ups for this page to export a PDF"); return null; }
  w.document.open(); w.document.write(buildDocHtml(o, "print")); w.document.close();
  setTimeout(() => { w.focus(); w.print(); }, 400);
  return fileBase(o) + ".pdf";
}

function openExport() {
  if ($("#xp")) return;
  const ov = document.createElement("div");
  ov.className = "xp-overlay"; ov.id = "xp";
  ov.innerHTML = `
    <div class="xp" role="dialog" aria-modal="true" aria-labelledby="xp-title">
      <header class="xp-head">
        <div><h2 id="xp-title">Preview &amp; Export</h2><div class="xp-sub" id="xp-sub"></div></div>
        <button class="xp-close" data-x="close" aria-label="Close preview">✕</button>
      </header>
      <div class="xp-body">
        <div class="xp-preview"><iframe id="xp-frame" title="BRD document preview"></iframe></div>
        <aside class="xp-side" id="xp-side"></aside>
      </div>
    </div>`;
  document.body.appendChild(ov);
  document.body.classList.add("xp-open");
  renderXpSide(); renderXpPreview();

  ov.addEventListener("click", async e => {
    if (e.target === ov) return closeExport();
    const b = e.target.closest("[data-x]");
    if (!b) return;
    if (b.dataset.x === "close") closeExport();
    else if (b.dataset.x === "fix") { closeExport(); selectSec(b.dataset.sec); }
    else if (b.dataset.x === "go") {
      b.disabled = true;
      b.innerHTML = '<span class="mini-spin"></span> Preparing…';
      try {
        const name = state.xp.format === "word" ? await exportWord(state.xp) : exportPdf(state.xp);
        if (name) showToast(state.xp.format === "word" ? `⬇ Downloaded ${name}` : "Print dialog opened. Choose “Save as PDF”.");
      } catch (err) { showToast("Export failed: " + err.message); }
      renderXpSide();
    }
  });
  ov.addEventListener("change", e => {
    const k = e.target.dataset.opt;
    if (!k) return;
    state.xp[k] = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    renderXpSide(); renderXpPreview();
  });
  document.addEventListener("keydown", xpKey);
  ov.querySelector(".xp-close").focus();
}
function xpKey(e) { if (e.key === "Escape") closeExport(); }
function closeExport() {
  const ov = $("#xp");
  if (ov) ov.remove();
  document.body.classList.remove("xp-open");
  document.removeEventListener("keydown", xpKey);
  const btn = $("#exp-open"); if (btn) btn.focus();
}

function renderXpPreview() {
  const fr = $("#xp-frame");
  let y = 0;
  try { y = fr.contentWindow.scrollY || 0; } catch (_) {}
  fr.onload = () => {
    const d = fr.contentDocument;
    d.body.style.zoom = Math.min(1, (fr.clientWidth - 40) / 794).toFixed(3);
    fr.contentWindow.scrollTo(0, y);
  };
  fr.srcdoc = buildDocHtml(state.xp, "preview");
}

function renderXpSide() {
  const o = state.xp;
  const low = MOCK.sections.filter(s => state.conf[s.id] === "L");
  const med = MOCK.sections.filter(s => state.conf[s.id] === "M");
  const reused = Object.values(state.place).reduce((n, l) => n + l.length, 0);
  $("#xp-sub").textContent = `${MOCK.projectName} · v${o.version === "final" ? "1.0 Final" : "0.9 Draft"} · ${MOCK.sections.length} sections · ${state.flows.length} flowcharts${reused ? ` · ${reused} reused block${reused > 1 ? "s" : ""}` : ""}`;
  const radio = (name, val, title, sub, ic) => `
    <label class="xp-opt ${o[name] === val ? "on" : ""}">
      <input type="radio" name="xp-${name}" value="${val}" data-opt="${name}" ${o[name] === val ? "checked" : ""}>
      ${ic ? `<span class="xp-ic ${val}">${ic}</span>` : ""}
      <span class="xp-opt-txt"><b>${title}</b><small>${sub}</small></span>
    </label>`;
  const check = (k, title, sub) => `
    <label class="xp-check"><input type="checkbox" data-opt="${k}" ${o[k] ? "checked" : ""}>
      <span><b>${title}</b><small>${sub}</small></span></label>`;
  const issues = [...low, ...med];
  $("#xp-side").innerHTML = `
    <div class="xp-group">
      <div class="xp-label">Format</div>
      ${radio("format", "word", "Word document", "Editable .doc · opens in Microsoft Word", "W")}
      ${radio("format", "pdf", "PDF", "Print-ready · via your browser’s Save as PDF", "PDF")}
    </div>
    <div class="xp-group">
      <div class="xp-label">Version</div>
      <div class="xp-seg">
        ${radio("version", "draft", "Draft v0.9", "Watermarked")}
        ${radio("version", "final", "Final v1.0", "For sign-off")}
      </div>
    </div>
    <div class="xp-group">
      <div class="xp-label">Include</div>
      ${check("flows", "Process flowcharts", `Annexure 12.1 · ${state.flows.length} diagram${state.flows.length === 1 ? "" : "s"}`)}
      ${check("highlight", "Flag items to verify", "Marks medium and low confidence sections")}
      ${check("sources", "Source references", "Cites the RFP page under each section")}
    </div>
    <div class="xp-ready ${issues.length ? "warn" : "ok"}">
      ${issues.length
        ? `<b>${issues.length} section${issues.length > 1 ? "s" : ""} below high confidence</b>
           <div class="xp-ready-list">${issues.map(s => `<button data-x="fix" data-sec="${s.id}"><span class="rd-dot ${state.conf[s.id]}"></span>${esc(s.no)} ${esc(s.name)}</button>`).join("")}</div>
           ${o.version === "final" ? `<small>Exporting as Final will still flag these.</small>` : ""}`
        : `<b>✓ Every section is high confidence</b><small>Ready for sign-off.</small>`}
    </div>
    <div class="xp-foot">
      <button class="btn primary lg xp-go" data-x="go">${o.format === "word" ? "⬇ Download Word document" : "🖨 Export PDF"}</button>
      <div class="xp-file">${esc(fileBase(o))}.${o.format === "word" ? "doc" : "pdf"}</div>
    </div>`;
}

/* ---------------------------------------------------------------------
   BOOT
   --------------------------------------------------------------------- */
function boot() {
  clearTimers();
  state = freshState();
  render();
}
document.getElementById("proto-reset").addEventListener("click", boot);
boot();

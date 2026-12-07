/* =====================================================================
   BRD Studio — AI chat
   One conversation: describe or attach -> AI drafts the BRD -> every
   change is requested in plain words. Drafting, edits and flowcharts
   are done by the FastAPI backend (BMad agents on Gemini):
     POST /api/brd/draft   Mary (BMad Analyst) drafts the BRD
     POST /api/brd/revise  Mary applies a change request
     POST /api/brd/flow    Winston (BMad Architect) draws / edits a flowchart
     POST /api/brd/handoff BRD -> BMad pipeline (brief, PRD, UX, architecture, epics)
   interpret() only handles UI commands (help, export, version, flags).
   MOCK holds the BRD on screen: applyBrd() fills it from the backend.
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
        "<p>This BRD defines a <b>{{project}}</b> solution that gives store staff handheld barcode scanning, raises automatic reorder alerts based on min/max levels, and synchronises stock positions with SAP MM in near real time. Delivery approach: <b>{{golive}}</b>.</p>",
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
  flows: [],
  distribution: [["Head of Retail Operations", "Business sponsor, approval"], ["Supply Chain Manager", "Product owner, review"],
    ["IT / SAP Team", "Integration review"]],
};

/* The sample above only backs BRDs saved before the backend drafted them. */
const SAMPLE_BRD = JSON.parse(JSON.stringify(MOCK));
const BRD_KEYS = ["projectName", "detectedDomain", "summary", "draftSteps", "stats", "questions", "baseScore", "gapHints",
  "sections", "flows", "distribution"];
/* Put a BRD drafted by the backend (or a saved one) behind every MOCK.* reader. */
function applyBrd(b) {
  const src = b || SAMPLE_BRD;
  BRD_KEYS.forEach(k => { if (src[k] !== undefined) MOCK[k] = JSON.parse(JSON.stringify(src[k])); });
  if (!MOCK.distribution || !MOCK.distribution.length) MOCK.distribution = [["Business sponsor", "Approval"], ["Product owner", "Review"]];
}

/* ---------------------------------------------------------------------
   BACKEND
   --------------------------------------------------------------------- */
async function apiCall(url, body, method = "POST") {
  const isForm = body instanceof FormData;
  let r;
  try {
    r = await fetch(url, method === "GET" ? {} : {
      method, body: isForm ? body : JSON.stringify(body),
      headers: isForm ? {} : { "Content-Type": "application/json" },
    });
  } catch (e) {
    throw new Error("The backend is not reachable. Is the server running (uvicorn app.main:app --port 8000)?");
  }
  let d = null;
  try { d = await r.json(); } catch (e) { /* not JSON */ }
  if (!r.ok) {
    let m = d && (d.detail || d.error);
    if (Array.isArray(m)) m = m.map(x => x.msg || String(x)).join("; ");
    if (r.status === 404 && !m) m = "This server has no BRD backend. Open the page from the FastAPI server (port 8000).";
    throw new Error(m || `Request failed (${r.status})`);
  }
  return d;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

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

/* ---------- Simulated "AI": plain-language change request -> edited flowchart ----------
   aiEditFlow() is the single hook for a real LLM: send { flow JSON, instruction },
   receive the new steps + a change log. Here it is rule-based so the demo runs offline. */
function aiEditFlow(f, text) {
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const trimEnd = s => s.replace(/^["'“]+|["'”.!]+$/g, "").trim();
  const words = s => s.toLowerCase().split(/\W+/).filter(w => w.length > 3);
  const find = phrase => {
    const ws = words(phrase); let best = -1, top = 0;
    f.steps.forEach((s, i) => {
      const sc = ws.filter(w => (s.text + " " + (s.no_text || "")).toLowerCase().includes(w)).length;
      if (sc > top) { top = sc; best = i; }
    });
    return best;
  };
  const laneGuess = (s, near) => { const r = LANE_RULES.find(([re]) => re.test(s)); return r ? r[1] : (near && near.lane) || ""; };
  const kind = s => /\b(check|approv\w*|decision|whether|verify|validate|confirm if)\b/i.test(s) ? "decision"
    : /\b(sap|posts?|sync\w*|interface)\b/i.test(s) ? "subprocess"
    : /\b(scans?|enters?|uploads?|records?|prints?)\b/i.test(s) ? "data" : "process";
  const asQuestion = w => {
    const a = w.match(/^(?:an?\s+|the\s+)?(.*?)\s*approv\w*\s*(?:by|from)?\s*(?:the\s+)?(.*)$/i);
    if (a) { const who = (a[2] || a[1]).trim(); return who ? `${cap(who)} approves?` : "Approved?"; }
    const q = w.replace(/^(a |an |the )?(check|decision|validation)\s*(for|on|of|that|whether|if)?\s*/i, "").replace(/^(whether|if)\s+/i, "");
    const m = q.match(/^(the |a |an )?(.+?)\s+(is|are|has|have)\s+(.+)$/i);
    return cap(m ? `${m[3].toLowerCase()} ${(m[1] || "").toLowerCase()}${m[2]} ${m[4]}` : q).replace(/[?.]*$/, "?");
  };
  const log = [];
  const clauses = text.split(/(?<=[.!?])\s+|;\s*|\s+and then\s+|\s+also\s+|\n+/i).map(s => s.trim()).filter(Boolean);
  clauses.forEach(c => {
    let m;
    if (/\bswim|\blanes?\b/i.test(c)) {
      const on = !/\b(remove|hide|turn off|no|without|disable|drop)\b/i.test(c);
      if (f.swim !== on) { f.swim = on; log.push(`swim lanes ${on ? "on" : "off"}`); }
      return;
    }
    if ((m = c.match(/\b(?:remove|delete|drop|skip)\s+(?:the\s+)?(?:step\s+)?(.+)$/i))) {
      const i = find(m[1]);
      if (i > 0 && i < f.steps.length - 1) { log.push(`removed “${f.steps[i].text}”`); f.steps.splice(i, 1); }
      return;
    }
    if ((m = c.match(/\b(?:rename|change|reword|replace)\s+(.+?)\s+(?:to|with)\s+(.+)$/i))) {
      const i = find(m[1]);
      if (i >= 0) { const nt = cap(trimEnd(m[2])); log.push(`renamed “${f.steps[i].text}” to “${nt}”`); f.steps[i].text = nt; }
      return;
    }
    if ((m = c.match(/^(?:if\s+(?:not|no|rejected|declined|it fails)|otherwise|else)\b[,:]?\s*(?:then\s+)?(.+)$/i))) {
      const d = [...f.steps].reverse().find(s => s.type === "decision");
      if (d) { d.no_text = cap(trimEnd(m[1])); log.push(`No branch of “${d.text}”: ${d.no_text}`); }
      return;
    }
    if ((m = c.match(/\b(?:add|insert|include|need|put|show)\s+(?:a|an|another)?\s*(?:new\s+)?(.+?)(?:\s+(after|before|once)\s+(.+))?$/i))) {
      const what = trimEnd(m[1].replace(/^(step|stage)\s*(for|to|where|that|:)?\s*/i, ""));
      const type = kind(what);
      const txt = type === "decision" ? asQuestion(what) : cap(what.replace(/^(a |an )/i, ""));
      let at = f.steps.length - (f.steps[f.steps.length - 1]?.type === "start_end" ? 1 : 0);
      let where = "before the end";
      if (m[2]) {
        const i = find(m[3]);
        if (i >= 0) { at = m[2].toLowerCase() === "before" ? i : i + 1; where = `${m[2].toLowerCase() === "before" ? "before" : "after"} “${f.steps[i].text}”`; }
      }
      at = Math.max(1, Math.min(at, f.steps.length));
      const step = { type, text: txt, lane: laneGuess(what, f.steps[at - 1]) };
      if (type === "decision") step.no_text = "Return for correction";
      f.steps.splice(at, 0, step);
      log.push(`added ${type === "decision" ? "decision" : "step"} “${txt}” ${where}`);
    }
  });
  return log;
}

/* Pick the flowchart a free-text request is about (used when "All flowcharts" is selected). */
function bestFlowFor(text) {
  const ws = text.toLowerCase().split(/\W+/).filter(w => w.length > 3);
  let best = 0, top = -1;
  state.flows.forEach((f, i) => {
    const hay = (f.title + " " + f.steps.map(s => s.text + " " + (s.no_text || "")).join(" ")).toLowerCase();
    const sc = ws.filter(w => hay.includes(w)).length;
    if (sc > top) { top = sc; best = i; }
  });
  return best;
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

/* ---------------------------------------------------------------------
   EXPORT: live document preview + real downloads
   Word: MHTML saved as .doc (opens in Word, flowcharts embedded as PNG).
   PDF:  the same document in a print window -> "Save as PDF".
   --------------------------------------------------------------------- */
const fileBase = o => `BRD_${state.projectName.replace(/\W+/g, "_")}_v${o.version === "final" ? "1_0" : "0_9"}`;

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
  const domain = domainName();
  const pages = [];
  let pg = 0;
  const foot = () => mode === "preview" ? `<div class="pno"><span>${esc(state.projectName)} · BRD v${ver}</span><span>${++pg}</span></div>` : "";

  pages.push(`<div class="page cover">
    <p class="cv-logo">KPMG</p>
    <p class="cv-kicker">Business Requirements Document</p>
    <p class="cv-title">${esc(state.projectName)}</p>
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
      ${(MOCK.distribution || []).map(([r, p]) => `<tr><td>${esc(r)}</td><td>${esc(p)}</td></tr>`).join("")}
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
  return { name, data: mht };
}
/* Opens printable HTML in a new tab and starts the print dialog. */
function printHtml(html) {
  const w = window.open("", "_blank");
  if (!w) { showToast("Allow pop-ups for this page to export a PDF"); return false; }
  w.document.open(); w.document.write(html); w.document.close();
  setTimeout(() => { w.focus(); w.print(); }, 400);
  return true;
}
function exportPdf(o) {
  const html = buildDocHtml(o, "print");
  return printHtml(html) ? { name: fileBase(o) + ".pdf", data: html } : null;
}

/* ---------------------------------------------------------------------
   STATE
   --------------------------------------------------------------------- */
const DOMAINS = [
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
const DOMAIN_HINTS = [
  [/telecom|telco|mobile network|broadband|subscriber/i, "Telecom"],
  [/\bbank|banking|loan|lending|bfsi|credit card|payments?\b/i, "BFSI"],
  [/insurance|insurer|claims?\b|policyholder/i, "Insurance"],
  [/hospital|patient|clinic|healthcare|medical/i, "Healthcare & Life Sciences"],
  [/pharma|drug|clinical trial/i, "Pharmaceuticals"],
  [/factory|manufactur|production line|plant\b/i, "Manufacturing"],
  [/school|university|college|student|learning/i, "Education"],
  [/logistic|warehouse|shipment|fleet|freight|supply chain/i, "Logistics & Supply Chain"],
  [/government|citizen|ministry|municipal|public service/i, "Public Sector"],
  [/energy|utility|utilities|electricity|power grid/i, "Energy & Utilities"],
  [/hotel|travel|booking|hospitality/i, "Hospitality & Travel"],
  [/retail|stores?\b|shop|e-?commerce|inventory|pos\b/i, "Retail"],
];
const GAP_SECTION = { users: "nfr", deployment: "nfr", regs: "assumptions", golive: "assumptions" };
const GAP_LABEL = { users: "Concurrent users", deployment: "Deployment", regs: "Regulations", golive: "Go-live timeline" };
const REG_KNOWN = [[/dpdp|data protection|privacy/i, "DPDP Act 2023"], [/\bgst\b|e-?way/i, "GST"], [/pci/i, "PCI-DSS"],
  [/\brbi\b/i, "RBI guidelines"], [/sebi/i, "SEBI regulations"], [/iso ?27001|\biso\b/i, "ISO 27001"], [/gdpr/i, "GDPR"],
  [/it act/i, "IT Act 2000"], [/fssai/i, "FSSAI"], [/trai/i, "TRAI regulations"], [/hipaa/i, "HIPAA"],
  [/legal metrology/i, "Legal Metrology Act 2009"]];
const REG_RE = /\b(regulat\w*|complian\w*|dpdp|gst|pci(-dss)?|gdpr|rbi|sebi|iso ?27001|hipaa|fssai|trai|legal metrology|data protection)\b/i;

let state;
let timers = [];

function freshState() {
  const answers = {};
  MOCK.questions.forEach(q => { answers[q.id] = Array.isArray(q.suggested) ? [...q.suggested] : q.suggested; });
  return {
    file: null, attach: null, brief: "", domain: "Auto-detect", detected: MOCK.detectedDomain,
    projectName: MOCK.projectName,
    drafted: false, busy: false, pending: null,
    answers, confirmed: {},
    content: {},            // per-section edited HTML (raw: {{placeholders}} are kept and filled at render)
    expanded: {},
    fr: MOCK.sections.find(s => s.table).rows.map(r => [...r]),
    frNext: 13,             // next FR number; IDs are never reused after a delete
    conf: Object.fromEntries(MOCK.sections.map(s => [s.id, s.conf])),
    flows: (MOCK.flows || []).map(f => JSON.parse(JSON.stringify(f))),   // Annexure 12.1 flowcharts
    brd: null,              // the BRD as the backend drafted it (restores MOCK when reopened)
    place: {},              // reuse: section content placed elsewhere as para/table
    upgrades: 0,
    xp: { version: "draft", flows: true, sources: false, highlight: true },  // export options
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
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const titleCase = s => s.split(/\s+/).map((w, i) => (i && /^(and|or|of|the|to|for|in|on|a|an)$/i.test(w)) ? w.toLowerCase() : cap(w)).join(" ");
const domainName = () => (state.domain === "Auto-detect" ? state.detected : state.domain);

function showToast(msg) {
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
  el._timer = setTimeout(() => el.classList.remove("show"), 2600);
}

function dispAnswer(id) {
  const v = state.answers[id];
  return Array.isArray(v) ? (v.length ? v.join(", ") : "None identified") : v;
}

function fill(html) {
  const a = state.answers;
  return html
    .replace(/\{\{project\}\}/g, esc(state.projectName))
    .replace(/\{\{users\}\}/g, esc(dispAnswer("users")))
    .replace(/\{\{deployment\}\}/g, esc(a.deployment))
    .replace(/\{\{regs\}\}/g, esc(dispAnswer("regs")))
    .replace(/\{\{golive\}\}/g, esc(a.golive))
    .replace(/\{\{domain\}\}/g, esc(state.domain === "Auto-detect" ? state.detected + " (auto-detected)" : state.domain));
}

function frTable(rows) {
  return `<table class="builder"><thead><tr><th style="width:70px">ID</th><th>Requirement</th><th style="width:140px">Actor</th><th style="width:80px">Priority</th></tr></thead><tbody>` +
    rows.map(r => `<tr><td><b>${esc(r[0])}</b></td><td>${esc(r[1])}</td><td>${esc(r[2])}</td><td><span class="prio ${esc(r[3])}">${esc(r[3])}</span></td></tr>`).join("") +
    `</tbody></table>`;
}
function rawHtml(sec) {
  if (state.content[sec.id] != null) return state.content[sec.id];
  return sec.table ? frTable(state.fr) : (sec.html || "");
}
function sectionHtml(sec) { return fill(rawHtml(sec)); }
function score() { return Math.min(98, MOCK.baseScore + state.upgrades * 2); }
function upConf(id) { if (state.conf[id] !== "H") { state.conf[id] = "H"; state.upgrades++; } }

/* ---------------------------------------------------------------------
   CHAT UI
   --------------------------------------------------------------------- */
function scrollDown() {
  requestAnimationFrame(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "smooth" }));
}
/* box: "#chat" (BRD chat) or PLAN_BOX (Build plan chat). */
function addMsg(who, html, wide, box = "#chat") {
  const el = document.createElement("div");
  el.className = `msg ${who}`;
  el.innerHTML = `<div class="avatar">${who === "bot" ? "AI" : "You"}</div><div class="bubble ${wide ? "wide-bubble" : ""}">${html}</div>`;
  $(box).appendChild(el);
  scrollDown();
  saveSessionSoon();
  return el.querySelector(".bubble");
}
function setBusy(v) {
  state.busy = v;
  $("#send").disabled = v;
  $("#plan-send").disabled = v;
}
/* Show a typing indicator, then replace it with fn(bubble)'s content. */
function botReply(ms, fn, box = "#chat") {
  const b = addMsg("bot", '<span class="typing" aria-label="AI is typing"><i></i><i></i><i></i></span>', false, box);
  setBusy(true);
  later(() => { setBusy(false); fn(b); renderDocBar(); scrollDown(); saveSessionSoon(); }, ms);
}

function docButtons() {
  return `<button class="btn small" data-doc="open">⤢ Open</button>
    <button class="btn small" data-doc="word">⬇ Word</button>
    <button class="btn small" data-doc="pdf">⬇ PDF</button>`;
}

function renderDocBar() {
  renderPlanBar();
  const bar = $("#doc-bar");
  if (!state.drafted) { bar.hidden = true; return; }
  const n = { H: 0, M: 0, L: 0 };
  MOCK.sections.forEach(x => n[state.conf[x.id]]++);
  const s = score();
  bar.hidden = false;
  bar.innerHTML = `
    <span class="db-ic" aria-hidden="true">📄</span>
    <div class="db-main"><b>${esc(state.projectName)}</b>
      <span>BRD v${state.xp.version === "final" ? "1.0 Final" : "0.9 Draft"} · ${esc(domainName())} · ${MOCK.sections.length} sections · ${state.flows.length} flowchart${state.flows.length === 1 ? "" : "s"}</span></div>
    <div class="db-score" title="BRD quality score">
      <div class="score-ring" style="--p:${s}"><span>${s}</span></div>
      <span class="rd-dot H"></span>${n.H} <span class="rd-dot M"></span>${n.M} <span class="rd-dot L"></span>${n.L}
    </div>
    <div class="db-actions">${docButtons()}
      <button class="btn small" data-doc="bmad" title="Brief, PRD, UX, architecture, epics and stories by the BMad agents">🤖 BMad agents</button>
      <button class="btn small primary" data-doc="${BP.plan ? "buildshow" : "build"}" title="Phases, tech stack, architecture and a clickable prototype">🛠 Build plan</button></div>`;
}

function snipHtml(sec) {
  if (sec.id === "annex") {
    return `<div class="snip"><div class="snip-head"><h3>12.2 Supporting Tables</h3></div><div class="snip-body">` +
      incoming("annex").map(l => `<p class="linked-cap">${esc(secById(l.src).name)}</p>${linkedContent(l.src, l.as)}`).join("") + `</div></div>`;
  }
  const c = state.conf[sec.id];
  let body;
  if (sec.flow) {
    body = state.flows.length
      ? state.flows.map((f, i) => `<div class="fc-title">12.1.${i + 1} ${esc(f.title)}</div><div class="fc-svg">${flowSvg(f, "s" + i + "_" + Math.random().toString(36).slice(2, 7))}</div>`).join("")
      : `<p style="color:var(--ink-soft)">No flowcharts yet. Describe a process and I'll draw it.</p>`;
  } else {
    body = sectionHtml(sec) + incoming(sec.id).map(l => {
      const ls = secById(l.src);
      return `<p class="linked-cap">${l.as === "table" ? "Table" : "Summary"}: ${esc(ls.name)} (see ${esc(ls.no)})</p>${linkedContent(l.src, l.as)}`;
    }).join("");
  }
  return `<div class="snip"><div class="snip-head"><h3>${esc(sec.no)} ${esc(sec.name)}</h3>
    <span class="conf-chip ${c}">${CONF_LABEL[c]}</span></div><div class="snip-body">${body}</div></div>`;
}
function docCardHtml() {
  const secs = [...MOCK.sections];
  const annex = incoming("annex").length ? [ANNEX] : [];
  return `<div class="doc-card"><div class="doc-card-head"><b>📄 ${esc(state.projectName)} · BRD</b><span class="db-actions">${docButtons()}</span></div>
    <div class="doc-card-body">${[...secs, ...annex].map(snipHtml).join("")}</div></div>`;
}
function snipsCard(ids) {
  return `<div class="doc-card"><div class="doc-card-head"><b>Updated section${ids.length > 1 ? "s" : ""}</b><span class="db-actions">${docButtons()}</span></div>
    <div class="doc-card-body short">${ids.map(id => snipHtml(secById(id))).join("")}</div></div>`;
}

function assumptionsHtml(intro) {
  const open = MOCK.questions.filter(q => !state.confirmed[q.id]).length;
  return (intro
      ? `<p>The ${state.file ? "document" : "brief"} didn't settle ${MOCK.questions.length} points, so I made these assumptions in the draft:</p>`
      : `<p>${open ? `${open} of ${MOCK.questions.length} assumptions still need confirming:` : "All assumptions are confirmed:"}</p>`) +
    `<ul class="assume">${MOCK.questions.map(q => `
      <li class="${state.confirmed[q.id] ? "ok" : ""}"><b>${GAP_LABEL[q.id]}:</b> ${esc(dispAnswer(q.id))}
        <small>${state.confirmed[q.id] ? "Confirmed by you." : esc(q.why)}</small></li>`).join("")}</ul>` +
    (intro ? `<p>If any of these are wrong, or you want anything else changed, just tell me in your own words. When you're happy, ask me for the Word or PDF file.</p>` : "");
}

function helpHtml() {
  return `<p>I draft and edit the BRD from your messages. You can ask me, in your own words, to:</p>
    <ul>
      <li>correct an assumption (users, deployment, regulations, go-live)</li>
      <li>add, remove or reword content in any section</li>
      <li>add, remove or reprioritise functional requirements (e.g. by ID)</li>
      <li>make a section shorter or more detailed, or turn it into a table or paragraph</li>
      <li>reuse a section as a table in another section or the annexure</li>
      <li>draw a process flowchart from your description, or change one</li>
      <li>rename the project or change the domain</li>
      <li>mark the BRD as final, include source references, and download it as Word or PDF</li>
      <li>create a build plan (phases, team, tech stack, architecture, clickable prototype), then ask questions about it or change it</li>
      <li>run the BMad agents on the BRD: product brief, PRD, UX design, architecture, epics and stories</li>
    </ul>`;
}

/* ---------------------------------------------------------------------
   COMPOSER
   --------------------------------------------------------------------- */
function renderAttach() {
  $("#attach-slot").innerHTML = state.attach
    ? `<span class="file-chip">📄 ${esc(state.attach)} <button id="att-clear" aria-label="Remove attachment" title="Remove">✕</button></span>` : "";
  const x = $("#att-clear");
  if (x) x.addEventListener("click", () => { state.attach = null; renderAttach(); });
}
function autoGrow(el) {
  const ta = el instanceof HTMLTextAreaElement ? el : $("#msg");
  ta.style.height = "auto";
  ta.style.height = Math.min(ta.scrollHeight, 180) + "px";
}

function send() {
  if (state.busy) return;
  const ta = $("#msg");
  const text = ta.value.trim();
  const att = state.attach;
  if (!text && !att) { ta.focus(); return; }
  addMsg("user", (att ? `<span class="att-chip">📄 ${esc(att)}</span>${text ? "\n" : ""}` : "") + esc(text));
  ta.value = ""; autoGrow();
  const file = att ? ATTACH_FILE : null;
  state.attach = null; ATTACH_FILE = null; renderAttach();
  handle(text, att, file);
}

/* The File behind state.attach (state only keeps its name), and the last one drafted from (for "redraft"). */
let ATTACH_FILE = null, LAST_FILE = null;

/* Show a typing bubble, run the async work(bubble), show any error in the bubble. */
function aiReply(work, box = "#chat") {
  const b = addMsg("bot", '<span class="typing" aria-label="AI is working"><i></i><i></i><i></i></span>', false, box);
  setBusy(true);
  return Promise.resolve().then(() => work(b))
    .catch(e => { b.innerHTML = `<p>⚠ ${esc(e.message || String(e))}</p>`; })
    .finally(() => { setBusy(false); renderDocBar(); scrollDown(); saveSessionSoon(); });
}

/* Messages the page answers itself: help, small talk, confirmations, showing things, export and version flags.
   Everything else is a change request for the backend. */
function isLocalCommand(text) {
  const t = text.toLowerCase().trim().replace(/\s+/g, " ");
  if (/^(help|\?|what can you do|how does this work|what can i (say|do|ask))/.test(t)) return true;
  if (/^(thanks|thank you|thx|ty)\b/.test(t) && t.length < 30) return true;
  if (/^(hi|hello|hey)\b/.test(t) && t.length < 20) return true;
  if (/^(looks good|all good|ok(ay)?|confirm(ed)?( all)?|approved?|yes|fine|correct|lgtm|accept( all)?|perfect|go ahead)[.! ]*$/.test(t)) return true;
  if (/\b(assumptions?|gaps?|open questions?)\b/.test(t) && /\b(show|list|what|which|see|remind)\b/.test(t) && !/\b(add|change|remove|update|set|correct)\b/.test(t)) return true;
  if (/\b(show|view|see|display|preview)\b/.test(t) && /\b(brd|document|draft|doc|whole|full|everything)\b/.test(t) && !/\b(add|change|remove|delete|rename)\b/.test(t)) return true;
  if ((/\b(download|export|save|give me|send|get)\b/.test(t) && /\b(word|docx?|pdf|file|document|brd|it)\b/.test(t)) || /^(word|pdf|docx?)$/.test(t)) return true;
  if (/\bfinal\b/.test(t) && /\b(version|mark|make|set|as|sign-?off)\b/.test(t)) return true;
  if (/\b(back to draft|mark as draft|draft version|make it (a )?draft)\b/.test(t)) return true;
  if (/\b(sources?|references?|citations?)\b/.test(t) && /\b(include|add|show|with|remove|hide|without|exclude|cite)\b/.test(t) && t.length < 80) return true;
  if (/\b(flags?|verify|warnings?|highlights?|confidence markers?)\b/.test(t) && /\b(include|add|show|remove|hide|without|exclude|turn)\b/.test(t) && t.length < 80) return true;
  return false;
}

function handle(text, att, file) {
  const t = text.toLowerCase();
  if (/^(start over|new chat|restart|reset)\b/.test(t)) return boot();
  if (state.drafted && !att && /\bbmad\b|\b(prd|epics?|user stories)\b/.test(t) && /\b(run|start|create|generate|make|hand)\b/.test(t)) {
    $("#chat").lastElementChild?.remove();     // startBmad posts its own request line
    return startBmad();
  }
  // Build plan: create it, ask about it, or change it. Its conversation lives on the
  // Build plan page, so move the question there and answer it there.
  const act = !att && !state.pending && planAction(text);
  if (act) {
    const q = $("#chat").lastElementChild;
    if (q && q.classList.contains("user")) $(PLAN_BOX).appendChild(q);
    showView("plan", true);
    return act();
  }

  if (!state.drafted || att || /\b(re-?draft|regenerate|re-?generate)\b/.test(t)) {
    if (!state.drafted && !att && /^(hi|hello|hey|help|\?)\b/.test(t) && t.length < 20) {
      return botReply(500, b => { b.innerHTML = `<p>Hi! Describe your project in a few lines or attach an RFP or meeting notes with 📎, and I'll draft the BRD.</p>`; });
    }
    const redraft = /\b(re-?draft|regenerate|re-?generate)\b/.test(t);
    if (att) { state.file = att; LAST_FILE = file || null; }
    else if (!redraft) { state.file = null; LAST_FILE = null; }
    if (text && !redraft) state.brief = text;
    else if (att && !text) state.brief = "";
    return startDraft(att ? file : LAST_FILE);
  }

  if (state.pending && state.pending.type === "flow") {
    const p = state.pending;
    state.pending = null;
    if (/^(cancel|never ?mind|skip|stop)\b/.test(t)) return botReply(400, b => { b.innerHTML = "<p>OK, no flowchart added.</p>"; });
    return aiReply(b => aiFlow(b, text, p.title, null));
  }

  // Flowcharts: Winston (BMad Architect) draws and edits them.
  const fi = flowIntent(t);
  if (fi === "add") {
    const { title, desc } = parseFlowRequest(text);
    if (desc && desc.split(/\s+/).length >= 6) return aiReply(b => aiFlow(b, desc, title, null));
  } else if (fi === "edit") {
    const all = /\bswim|\blanes?\b/.test(t) && /\b(all|every)\b/.test(t);
    const targets = all ? state.flows.map((_, i) => i) : [bestFlowFor(t)];
    return aiReply(async b => {
      let html = "";
      for (const i of targets) html += await aiFlow(null, text, null, i);
      b.innerHTML = html; b.classList.add("wide-bubble");
    });
  }

  // Change requests go to the backend; UI commands (and flowchart add/remove prompts) stay local.
  if (!fi && !isLocalCommand(text)) return aiReply(b => aiRevise(b, text));

  botReply(800, b => {
    const out = interpret(text);
    b.innerHTML = out.html;
    if (BP.plan && /<p>Done\./.test(out.html)) {
      b.insertAdjacentHTML("beforeend", `<p class="bp-src">The build plan was made from the earlier BRD. Say “update the build plan” to refresh it.</p>`);
    }
    if (out.wide) b.classList.add("wide-bubble");
    if (out.after) out.after();
    saveBrdSnapshot();   // keep the library copy in step with edits
  });
}

/* ---------------------------------------------------------------------
   DRAFTING: Mary (BMad Analyst) on Gemini, through POST /api/brd/draft
   --------------------------------------------------------------------- */
const DRAFT_STAGES = [
  ["Reader", "reading the source"],
  ["Analyst agent", "extracting problem, objectives, users, systems"],
  ["Requirements agent", "writing scope, functional requirements, NFRs"],
  ["Architect agent", "mapping integrations and process flows"],
  ["Checklist agent", "validating sections against the house template"],
  ["Gap finder", "generating gap questions"],
];
async function startDraft(file) {
  const keep = { file: state.file, brief: state.brief, domain: state.domain };
  const prev = state;                  // restored if drafting fails, so a failed redraft loses nothing
  state = Object.assign(freshState(), keep, { drafted: false });
  state.brdId = uid();                 // id in the BRD library
  renderDocBar();
  const src = state.file || "your brief";
  const b = addMsg("bot", `<p class="draft-head">Mary (BMad Analyst) is drafting a KPMG-format BRD from <b>${esc(src)}</b>…</p>
    <div class="ai-bar"><div class="ai-bar-fill"></div></div><ul class="ai-log"></ul>`, true);
  setBusy(true);
  const log = b.querySelector(".ai-log"), bar = b.querySelector(".ai-bar-fill");
  const line = (s, st) => `<li class="${st}"><span class="log-ic">${st === "done" ? "✓" : ""}</span>
    <span><span class="log-agent">${esc(s.agent)}:</span> ${esc(s.text)}${st === "done" && s.detail ? `<span class="log-detail">${fill(esc(s.detail))}</span>` : ""}</span></li>`;
  // The stages run inside one model call: show them advancing while it works, then the real results.
  let i = 0, timer = null;
  const tick = () => {
    if (i > 0) log.children[i - 1].outerHTML = line({ agent: DRAFT_STAGES[i - 1][0], text: DRAFT_STAGES[i - 1][1] }, "done");
    log.insertAdjacentHTML("beforeend", line({ agent: DRAFT_STAGES[i][0], text: DRAFT_STAGES[i][1] }, "running"));
    bar.style.width = Math.round((i + .5) / (DRAFT_STAGES.length + 1) * 100) + "%";
    i++; scrollDown();
    if (i < DRAFT_STAGES.length) timer = setTimeout(tick, 2200);
  };
  tick();

  const fd = new FormData();
  fd.append("brief", state.brief || "");
  fd.append("domain", state.domain || "");
  if (file) fd.append("file", file);
  let brd;
  try {
    brd = await apiCall("/api/brd/draft", fd);
  } catch (e) {
    clearTimeout(timer);
    setBusy(false);
    bar.style.width = "0";
    b.querySelector(".draft-head").innerHTML = `⚠ I couldn't draft the BRD: ${esc(e.message)}`;
    if (state.file && !file) b.insertAdjacentHTML("beforeend", "<p>Attach the file again with 📎 so I can read it.</p>");
    if (prev.drafted) { state = prev; b.insertAdjacentHTML("beforeend", "<p>Your previous draft is unchanged.</p>"); }
    renderDocBar();
    return;
  }
  clearTimeout(timer);
  BP.plan = null; BP.over = { provider: null, layers: {} };
  $(PLAN_BOX).innerHTML = "";          // a new BRD starts a new build plan conversation

  applyBrd(brd);
  const keep2 = { file: state.file, brief: state.brief, domain: state.domain, brdId: state.brdId };
  state = Object.assign(freshState(), keep2, { brd, detected: brd.detectedDomain });
  log.innerHTML = MOCK.draftSteps.map(s => line(s, "done")).join("");
  bar.style.width = "100%";
  state.drafted = true;
  b.querySelector(".draft-head").innerHTML = `✨ Draft complete from <b>${esc(src)}</b>: ${MOCK.stats.autoFilled} fields filled
    <span class="log-detail">by Mary (BMad Analyst) · ${esc(brd.model || "Gemini")}</span>`;
  renderDocBar();
  setBusy(false);
  addMsg("bot", assumptionsHtml(true) + docCardHtml() +
    `<div class="bp-next"><b>Next step:</b> plan how to build it, or hand the BRD to the BMad agents
      (brief → PRD → UX → architecture → epics &amp; stories).
      <button class="btn small primary" data-doc="build">🛠 Create build plan</button>
      <button class="btn small" data-doc="bmad">🤖 Run BMad agents</button></div>`, true);
  saveBrdSnapshot();
  saveSessionSoon();
  if (BP.afterDraft) { BP.afterDraft = false; later(startBuildPlan, 700); }   // started from the Build plan page
}

/* ---------------------------------------------------------------------
   EDITS: Mary applies plain-language change requests (POST /api/brd/revise)
   --------------------------------------------------------------------- */
function setDomain(v) {
  const hit = DOMAINS.slice(1).find(d => d.toLowerCase() === v.toLowerCase());
  state.domain = hit || v;
  const sel = $("#domain");
  if (![...sel.options].some(o => o.value === state.domain)) sel.insertAdjacentHTML("beforeend", `<option>${esc(state.domain)}</option>`);
  sel.value = state.domain;
}
async function aiRevise(b, text) {
  const secs = MOCK.sections.filter(s => !s.flow && !s.table).map(s => ({ id: s.id, no: s.no, name: s.name, html: rawHtml(s) }));
  const out = await apiCall("/api/brd/revise", {
    instruction: text, projectName: state.projectName, domain: domainName(), sections: secs, fr: state.fr,
    answers: state.answers, questions: MOCK.questions.map(q => ({ id: q.id, text: q.text })),
  });
  const touched = new Set();
  Object.entries(out.sections || {}).forEach(([id, html]) => {
    if (MOCK.sections.some(s => s.id === id)) { state.content[id] = html; upConf(id); touched.add(id); }
  });
  if (out.fr) { state.fr = out.fr; delete state.content.fr; upConf("fr"); touched.add("fr"); }
  let gap = false;
  Object.entries(out.answers || {}).forEach(([id, v]) => {
    if (!(id in GAP_LABEL)) return;
    state.answers[id] = v; state.confirmed[id] = true; upConf(GAP_SECTION[id]); gap = true;
    MOCK.sections.filter(x => !x.flow && rawHtml(x).includes(`{{${id}}}`)).forEach(x => touched.add(x.id));
  });
  if (out.projectName) { state.projectName = out.projectName; touched.add("exec"); }
  if (out.domain) setDomain(out.domain);

  const changed = touched.size || gap || out.projectName || out.domain;
  let html = out.reply ? `<p>${esc(out.reply)}</p>` : `<p>${changed ? "Done." : "Nothing changed."}</p>`;
  if (out.changes && out.changes.length) html += `<ul class="changes">${out.changes.map(c => `<li>${esc(c)}</li>`).join("")}</ul>`;
  if (touched.size) html += snipsCard([...touched]);
  if (gap && MOCK.questions.every(q => state.confirmed[q.id])) html += `<p>All assumptions are now confirmed.</p>`;
  if (BP.plan && changed) html += `<p class="bp-src">The build plan was made from the earlier BRD. Say “update the build plan” to refresh it.</p>`;
  b.innerHTML = html;
  if (touched.size) b.classList.add("wide-bubble");
  saveBrdSnapshot();
}

/* Flowcharts: Winston (BMad Architect) draws a new one (idx null) or changes state.flows[idx].
   With b, writes the result into the bubble; always returns the result HTML. */
async function aiFlow(b, text, title, idx) {
  const f0 = idx == null ? null : state.flows[idx];
  const ctx = typeof brdText === "function" && state.drafted ? brdText().slice(0, 20000) : "";
  const out = await apiCall("/api/brd/flow", {
    instruction: text, title: title || null, context: ctx,
    flow: f0 ? { title: f0.title, swim: f0.swim, steps: f0.steps } : null,
  });
  const f = { title: out.title, swim: out.swim, open: false, steps: out.steps };
  let html;
  if (f0) {
    state.flows[idx] = f;
    html = `<p><b>${esc(f.title)}</b> updated:</p>` +
      (out.changes && out.changes.length ? `<ul class="changes">${out.changes.map(c => `<li>${esc(c)}</li>`).join("")}</ul>` : "") +
      `<div class="fc-svg">${flowSvg(f, "e" + Date.now() + idx)}</div>`;
  } else {
    state.flows.push(f);
    upConf("flows");
    html = flowAddedHtml(f);
  }
  if (b) { b.innerHTML = html; b.classList.add("wide-bubble"); }
  saveBrdSnapshot();
  return html;
}

/* ---------------------------------------------------------------------
   BMAD AGENTS: the BRD becomes a BMad project; the pipeline runs on Gemini
   --------------------------------------------------------------------- */
const BMAD_STAGES = {
  brief: ["📊", "Mary", "Analyst", "Product brief"], prd: ["📋", "John", "Product Manager", "PRD"],
  ux: ["🎨", "Sally", "UX Designer", "UX design"], architecture: ["🏗️", "Winston", "Architect", "Architecture"],
  epics: ["🎯", "Sofia", "Product Owner", "Epics & stories"],
};
const RUN_ICON = { done: "✓", running: "", failed: "✕", blocked: "!", skipped: "–", pending: "" };
function bmadRunHtml(run, pid) {
  const rows = run.stages.map(st => {
    const [ic, who, role, what] = BMAD_STAGES[st] || ["•", st, "", st];
    const s = run.stage_status[st] || "pending";
    const cls = s === "done" ? "done" : s === "running" ? "running" : "";
    return `<li class="${cls}"><span class="log-ic">${RUN_ICON[s] || ""}</span><span><span class="log-agent">${ic} ${esc(who)} (${esc(role)}):</span>
      ${esc(what)} <span class="log-detail">${esc(s)}</span></span></li>`;
  }).join("");
  const done = run.stages.filter(st => run.stage_status[st] === "done").length;
  const live = ["queued", "running"].includes(run.status);
  return `<p class="draft-head">${live ? "🤖 The BMad agents are working on" : run.status === "completed" ? "✨ The BMad agents finished" : "⚠ The BMad run stopped on"}
      <b>${esc(state.projectName)}</b> (${done}/${run.stages.length})</p>
    <div class="ai-bar"><div class="ai-bar-fill" style="width:${Math.round(done / run.stages.length * 100)}%"></div></div>
    <ul class="ai-log">${rows}</ul>${run.error ? `<p>⚠ ${esc(run.error)}</p>` : ""}`;
}
/* Small, safe markdown -> HTML for the agents' documents (everything is escaped first). */
function mdHtml(md) {
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>");
  const out = [];
  let list = null, table = null;
  const flush = () => {
    if (list) { out.push(`<ul>${list.join("")}</ul>`); list = null; }
    if (table) { out.push(`<table class="builder">${table.join("")}</table>`); table = null; }
  };
  String(md || "").split(/\r?\n/).forEach(l => {
    let m;
    if ((m = l.match(/^\s*\|(.+)\|\s*$/))) {
      if (/^[\s|:-]+$/.test(m[1])) return;
      if (list) flush();
      const cells = m[1].split("|").map(c => c.trim());
      (table = table || []).push(`<tr>${cells.map(c => `<td>${inline(c)}</td>`).join("")}</tr>`);
      return;
    }
    if ((m = l.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/))) { if (table) flush(); (list = list || []).push(`<li>${inline(m[1])}</li>`); return; }
    flush();
    if ((m = l.match(/^(#{1,6})\s+(.*)$/))) out.push(`<h4>${inline(m[2])}</h4>`);
    else if (l.trim()) out.push(`<p>${inline(l)}</p>`);
  });
  flush();
  return out.join("");
}
function bmadArtifactsHtml(arts, pid) {
  const order = Object.keys(BMAD_STAGES);
  arts = arts.filter(a => order.includes(a.stage)).sort((a, b) => order.indexOf(a.stage) - order.indexOf(b.stage));
  if (!arts.length) return "";
  return `<div class="bmad-docs">` + arts.map(a => {
    const [ic, who, , what] = BMAD_STAGES[a.stage];
    return Object.entries(a.documents).map(([fname, body]) => `<details class="bmad-doc">
        <summary>${ic} <b>${esc(what)}</b> · ${esc(fname)} <span class="log-detail">by ${esc(who)} · v${a.version} · ${esc(a.status)}</span></summary>
        <div class="bmad-body">${mdHtml(body)}
          ${a.open_questions && a.open_questions.length ? `<h4>Open questions</h4><ul>${a.open_questions.map(q => `<li>${esc(q)}</li>`).join("")}</ul>` : ""}</div>
      </details>`).join("");
  }).join("") + `</div>
    <p><a class="btn small primary" href="/api/projects/${encodeURIComponent(pid)}/export">⬇ Download all (zip)</a>
      <a class="btn small" href="/docs" target="_blank" rel="noopener">API: chat with an agent, implement a story</a></p>`;
}
async function pollBmadRun(b, pid, rid) {
  let run = null, fails = 0;
  for (;;) {
    try { run = await apiCall(`/api/runs/${encodeURIComponent(rid)}`, null, "GET"); fails = 0; }
    catch (e) { if (++fails > 5) { b.insertAdjacentHTML("beforeend", `<p>⚠ Lost track of the run: ${esc(e.message)}</p>`); return; } }
    if (run) b.innerHTML = bmadRunHtml(run, pid);
    if (run && !["queued", "running"].includes(run.status)) break;
    await sleep(3000);
  }
  try {
    const arts = await apiCall(`/api/projects/${encodeURIComponent(pid)}/artifacts`, null, "GET");
    b.insertAdjacentHTML("beforeend", bmadArtifactsHtml(arts, pid));
  } catch (e) { b.insertAdjacentHTML("beforeend", `<p>⚠ ${esc(e.message)}</p>`); }
  scrollDown(); saveSessionSoon();
}
function startBmad() {
  if (!state.drafted || state.busy) return;
  showView("chat");
  addMsg("user", "Run the BMad agents on this BRD.");
  aiReply(async b => {
    const out = await apiCall("/api/brd/handoff", { name: state.projectName, brd_text: brdText() });
    state.bmad = { project: out.project_id, run: out.run && out.run.id };
    b.classList.add("wide-bubble");
    b.innerHTML = bmadRunHtml({ ...out.run, stage_status: Object.fromEntries(out.run.stages.map(s => [s, "pending"])), error: null }, out.project_id);
    pollBmadRun(b, out.project_id, out.run.id);   // runs on in the background; the chat stays usable
  });
}

/* ---------------------------------------------------------------------
   INTERPRETER: plain-language request -> document changes (rule-based
   stand-in for the LLM; interpret() is the single hook to replace).
   --------------------------------------------------------------------- */
const SEC_KEYS = [
  ["nfr", /non-?functional|\bnfrs?\b|performance|availability|uptime|\bsecurity\b|retention/],
  ["fr", /\bfunctional req\w*|\bfrs?\b|\bfr-?\s?\d+|\brequirements?\b/],
  ["exec", /\bexec\w*|\bsummary\b|\boverview\b/],
  ["objectives", /objectives?|\bgoals?\b|\bkpis?\b|success measures?/],
  ["scope", /\bscope\b/],
  ["asis", /as-?is|to-?be|current process|future process/],
  ["risks", /\brisks?\b|open items?|mitigation/],
  ["integrations", /integrations?|interfaces?|\bedi\b|\bmdm\b/],
  ["stakeholders", /stakeholders?|\broles?\b|sponsor|\braci\b/],
  ["assumptions", /assumptions?|constraints?|dependenc\w*/],
];
function findSec(t) {
  const num = t.match(/\bsection\s+(\d+(?:\.\d+)?)/);
  if (num) { const s = MOCK.sections.find(x => x.no === num[1]); if (s && !s.flow) return s; }
  const hit = SEC_KEYS.find(([, re]) => re.test(t));
  return hit ? MOCK.sections.find(s => s.id === hit[0]) : null;
}

function interpret(text) {
  const t = text.toLowerCase().trim().replace(/\s+/g, " ");
  if (/^(help|\?|what can you do|how does this work|what can i (say|do|ask))/.test(t)) return { html: helpHtml() };
  if (/^(thanks|thank you|thx|ty)\b/.test(t)) return { html: "<p>You're welcome.</p>" };
  if (/^(hi|hello|hey)\b/.test(t) && t.length < 20) return { html: "<p>Hi! Tell me what you'd like to change in the BRD.</p>" };

  if (/^(looks good|all good|ok(ay)?|confirm(ed)?( all)?|approved?|yes|fine|correct|lgtm|accept( all)?|perfect|go ahead)[.! ]*$/.test(t)) {
    MOCK.questions.forEach(q => { state.confirmed[q.id] = true; upConf(GAP_SECTION[q.id]); });
    return { html: `<p>Great, I've marked all assumptions as confirmed. The BRD is ready to download whenever you are.</p>` };
  }
  if (/\b(assumptions?|gaps?|open questions?)\b/.test(t) && /\b(show|list|what|which|see|remind)\b/.test(t)) return { html: assumptionsHtml(false) };
  if (/\b(show|view|see|display|preview)\b/.test(t) && /\b(brd|document|draft|doc|whole|full|everything)\b/.test(t) && !/\b(add|change|remove|delete|rename)\b/.test(t)) {
    return { html: `<p>Here's the current draft.</p>${docCardHtml()}`, wide: true };
  }

  const fi = flowIntent(t);
  if (fi === "add") {
    const { title, desc } = parseFlowRequest(text);
    if (!desc || desc.split(/\s+/).length < 6) {
      state.pending = { type: "flow", title };
      return { html: `<p>Sure. Describe the ${title ? `<b>${esc(title)}</b> ` : ""}process in plain words: who does what, any checks (if… otherwise…), and which systems are involved.</p>` };
    }
    return { html: "", after: null, flowNow: true, ...flowNowResult(title, desc) };
  }
  if (fi === "remove") return removeFlow(t);
  if (fi === "edit") return editFlow(text, t);

  const ctx = { changes: [], secs: new Set() };
  const special = applyOptions(t, ctx) | applyRename(text, ctx) | applyDomain(text, ctx);
  const exp = (/\b(download|export|save|give me|send|get)\b/.test(t) && /\b(word|docx?|pdf|file|document|brd|it)\b/.test(t))
    || /^(word|pdf|docx?)$/.test(t) ? (/\bpdf\b/.test(t) ? "pdf" : "word") : null;

  const unknown = [];
  if (!special && !exp) {
    text.split(/\s*(?:;|\n+|(?<=[a-z0-9)%])\.\s+|\band also\b|\balso\b|\band then\b)\s*/i)
      .map(c => c.trim()).filter(c => c.length > 1)
      .forEach(c => { if (!interpretClause(c, ctx)) unknown.push(c); });
  }

  let html = "";
  if (ctx.changes.length) {
    html += `<p>Done. Here's what changed:</p><ul class="changes">${ctx.changes.map(c => `<li>${c}</li>`).join("")}</ul>`;
    if (ctx.secs.size) html += snipsCard([...ctx.secs]);
    if (ctx.gap && MOCK.questions.every(q => state.confirmed[q.id])) html += `<p>All assumptions are now confirmed.</p>`;
  }
  if (unknown.length) {
    html += `<p>I couldn't tell what to change from “${esc(unknown.join("; "))}”. Mention the part of the BRD it's about (a section, a requirement ID like FR-05, or a flowchart) and what should change.</p>`;
  }
  let after = null;
  if (exp) {
    if (exp === "word") {
      html += `<p>Preparing the Word document (${state.xp.version === "final" ? "Final v1.0" : "Draft v0.9"})… your download should start now.</p><p>${docButtons()}</p>`;
      after = () => doExport("word");
    } else {
      html += `<p>Your PDF is ready. Click below to open it, then choose “Save as PDF”.</p><p><button class="btn primary small" data-doc="pdf">🖨 Open PDF</button></p>`;
    }
  }
  if (!html) html = `<p>I couldn't tell what to change from that. Mention the part of the BRD it's about (a section, a requirement ID like FR-05, or a flowchart) and what should change.</p>`;
  return { html, wide: ctx.secs.size > 0, after };
}

/* ---------- One instruction ---------- */
function interpretClause(c, ctx) {
  const t = c.toLowerCase();
  let m;

  // Functional requirement rows
  const frIds = [...t.matchAll(/\bfr-?\s?(\d{1,2})\b/g)].map(x => +x[1]);
  if (frIds.length && /\b(remove|delete|drop)\b/.test(t)) {
    const gone = state.fr.filter(r => frIds.includes(+r[0].slice(3)));
    if (!gone.length) { ctx.changes.push(`No requirement ${frIds.map(n => "FR-" + String(n).padStart(2, "0")).join(", ")} found`); return true; }
    state.fr = state.fr.filter(r => !frIds.includes(+r[0].slice(3)));
    delete state.content.fr;
    gone.forEach(r => ctx.changes.push(`Removed ${r[0]}: ${esc(r[1])}`));
    upConf("fr"); ctx.secs.add("fr");
    return true;
  }
  if (frIds.length && (m = t.match(/\b(must|should|could)\b/))) {
    const p = cap(m[1]);
    state.fr.forEach(r => { if (frIds.includes(+r[0].slice(3))) { r[3] = p; ctx.changes.push(`${r[0]} priority → ${p}`); } });
    delete state.content.fr;
    upConf("fr"); ctx.secs.add("fr");
    return true;
  }
  if (/\b(add|include|new)\b/.test(t) && /\b(requirement|fr)\b/.test(t) && !/non-?functional|\bnfr/.test(t)) {
    const txt = extractAddText(c);
    if (txt) {
      const nextNo = Math.max(state.frNext, ...state.fr.map(r => +r[0].slice(3) + 1));
      state.frNext = nextNo + 1;
      const id = "FR-" + String(nextNo).padStart(2, "0");
      const prio = (t.match(/\b(must|should|could)\b/) || [, "should"])[1];
      const actor = (t.match(/\b(store staff|store manager|category planner|hq ops|hq|planner|manager|staff)\b/) || [, "TBC"])[1];
      const ACT = { hq: "HQ Ops", "hq ops": "HQ Ops", planner: "Category Planner", manager: "Store Manager", staff: "Store Staff" };
      const clean = txt.replace(/\s*\((must|should|could)[^)]*\)\s*/i, " ").replace(/[,;]?\s*\b(priority\s+)?(must|should|could)( have)?\b\.?$/i, "").replace(/\.$/, "").trim();
      state.fr.push([id, cap(clean), ACT[actor] || titleCase(actor), cap(prio)]);
      delete state.content.fr;
      ctx.changes.push(`Added ${id}: ${esc(cap(clean))} (${cap(prio)})`);
      upConf("fr"); ctx.secs.add("fr");
      return true;
    }
  }

  const sec = findSec(t);

  // Reuse elsewhere, or change this section's format
  if (sec && /\b(table|tabular|paragraph|prose|narrative)\b/.test(t)) {
    const r = parseReuse(t, sec);
    r.places.forEach(p => {
      if (addPlace(sec.id, p.as, p.to)) {
        const tg = secById(p.to);
        ctx.changes.push(`${esc(sec.name)} reused as a ${p.as === "table" ? "table" : "paragraph"} in ${esc(tg.no)} ${esc(tg.name)}`);
        ctx.secs.add(p.to);
      }
    });
    if (r.self) {
      const raw = rawHtml(sec);
      state.content[sec.id] = r.self === "table" ? asTable(raw, sec.name) : asPara(raw);
      ctx.changes.push(`${esc(sec.no)} ${esc(sec.name)} rewritten as a ${r.self === "table" ? "table" : "paragraph"}`);
      upConf(sec.id); ctx.secs.add(sec.id);
    }
    if (r.places.length || r.self) return true;
  }
  if (sec && /\b(shorter|shorten|concise|trim|condense|brief(er)?|cut down)\b/.test(t)) {
    editRaw(sec, d => {
      d.querySelectorAll("ul").forEach(ul => [...ul.children].slice(3).forEach(li => li.remove()));
      d.querySelectorAll("tbody").forEach(tb => [...tb.children].slice(5).forEach(tr => tr.remove()));
      [...d.querySelectorAll(":scope > p")].slice(1).forEach(p => p.remove());
    });
    ctx.changes.push(`${esc(sec.no)} ${esc(sec.name)} made shorter`);
    upConf(sec.id); ctx.secs.add(sec.id);
    return true;
  }
  if (sec && /\b(expand|elaborate|more detail\w*|detailed|add more|longer|in depth)\b/.test(t)) {
    if (sec.table && state.content.fr == null) {
      (sec.moreRows || []).forEach(r => { if (!state.fr.some(x => x[0] === r[0]) && !state.expanded.fr) state.fr.push([...r]); });
      state.expanded.fr = true;
    } else if (!state.expanded[sec.id] && sec.more) {
      state.content[sec.id] = rawHtml(sec) + sec.more;
      state.expanded[sec.id] = true;
    }
    ctx.changes.push(`${esc(sec.no)} ${esc(sec.name)} expanded with more detail`);
    upConf(sec.id); ctx.secs.add(sec.id);
    return true;
  }

  // Add / remove items in a section
  if (sec && /^(please\s+)?(add|include|insert|put|mention|list)\b/.test(t)) {
    const txt = extractAddText(c);
    if (txt) {
      let html = esc(txt);
      if (sec.id === "risks") html = /^open item/i.test(t.replace(/^(please\s+)?(add|include|insert|put|mention)\s+(an?\s+)?/, "")) ? `<b>Open item:</b> ${html}` : `<b>Risk:</b> ${html}`;
      addItem(sec, html, /out[- ]of[- ]scope/.test(t) ? "out" : "first");
      ctx.changes.push(`Added to ${esc(sec.no)} ${esc(sec.name)}: ${esc(txt)}`);
      upConf(sec.id); ctx.secs.add(sec.id);
      return true;
    }
  }
  if ((m = c.match(/\b(?:remove|delete|drop|take out)\s+(?:the\s+)?(.+?)(?:\s+(?:from|in|under)\s+(?:the\s+)?(.+))?$/i))) {
    const targets = sec ? [sec] : MOCK.sections.filter(s => !s.flow);
    for (const s of targets) {
      const gone = removeItem(s, m[1]);
      if (gone) {
        ctx.changes.push(`Removed from ${esc(s.no)} ${esc(s.name)}: ${esc(gone)}`);
        upConf(s.id); ctx.secs.add(s.id);
        return true;
      }
    }
  }

  // Assumptions (users, deployment, regulations, go-live)
  if (applyGaps(c, ctx)) return true;

  // "change X to Y" / "replace X with Y"
  if ((m = c.match(/\b(?:change|set|update|make|replace|switch)\s+(?:the\s+)?(.+?)\s+(?:to|with|into|=)\s+(.+?)\.?$/i))) {
    const from = m[1].replace(/^["“']|["”']$/g, "").replace(/\s+(in|of|under)\s+(the\s+)?[\w\s&/-]+$/i, "").trim();
    const to = m[2].replace(/^["“']|["”']$/g, "").replace(/\s+in\s+(the\s+)?[\w\s&/-]+section$/i, "").trim();
    const targets = sec ? [sec] : MOCK.sections.filter(s => !s.flow);
    for (const s of targets) {
      const lab = setLabel(s, from, to);
      if (lab || replaceText(s, from, to)) {
        ctx.changes.push(lab ? `${esc(s.no)} ${esc(s.name)}: ${esc(cap(from))} → ${esc(tidy(to))}` : `${esc(s.no)} ${esc(s.name)}: “${esc(from)}” replaced with “${esc(to)}”`);
        upConf(s.id); ctx.secs.add(s.id);
        return true;
      }
    }
  }

  // Section named but no specific edit recognised: record the instruction on the section
  if (sec) {
    editRaw(sec, d => d.insertAdjacentHTML("beforeend", `<p><i>[AI revision]</i> ${esc(cap(c.replace(/[.!]+$/, "")))}.</p>`));
    ctx.changes.push(`Applied to ${esc(sec.no)} ${esc(sec.name)}: “${esc(c)}”`);
    upConf(sec.id); ctx.secs.add(sec.id);
    return true;
  }
  return false;
}

/* ---------- Section editing primitives (on raw HTML) ---------- */
function editRaw(sec, fn) {
  const d = document.createElement("div");
  d.innerHTML = rawHtml(sec);
  fn(d);
  state.content[sec.id] = d.innerHTML;
}
function extractAddText(c) {
  const ci = c.indexOf(":");
  if (ci > -1 && ci < c.length - 2) return tidy(c.slice(ci + 1), false);
  let s = c.replace(/^(please\s+)?(add|include|insert|put|mention|list)\s+/i, "");
  s = s.replace(/\s+(to|in|into|under|on)\s+(the\s+)?[\w\s&/-]{0,40}?\b(section|list|part|table)\b\.?$/i, "");
  s = s.replace(/\s+(to|in|into|under)\s+(the\s+)?(scope|in[- ]scope|out[- ]of[- ]scope|risks?|objectives?|assumptions?|constraints?|stakeholders?|integrations?|nfrs?|non-?functional( requirements)?|functional requirements|requirements|executive summary|summary)\.?$/i, "");
  s = s.replace(/^(a|an|another|new|the|one more)\s+/i, "");
  s = s.replace(/^(new\s+)?(functional\s+)?(requirement|risk|objective|goal|assumption|constraint|point|bullet|item|stakeholder|integration|line|note|open item|fr)s?\s*(about|that|saying|for|of|on|to|:|-)?\s*/i, "");
  s = s.replace(/^(that|saying|about)\s+/i, "");
  s = s.trim();
  return s.length > 2 ? tidy(s, false) : null;
}
function addItem(sec, html, where) {
  if (sec.table) {
    editRaw(sec, d => {
      const tb = d.querySelector("tbody");
      if (tb) tb.insertAdjacentHTML("beforeend", `<tr><td></td><td colspan="3">${html}</td></tr>`);
      else d.insertAdjacentHTML("beforeend", `<p>${html}</p>`);
    });
    return;
  }
  editRaw(sec, d => {
    const uls = [...d.querySelectorAll("ul")];
    const ul = where === "out" ? (uls[1] || uls[uls.length - 1]) : (sec.id === "scope" ? uls[0] : uls[uls.length - 1]);
    if (ul) ul.insertAdjacentHTML("beforeend", `<li>${html}</li>`);
    else d.insertAdjacentHTML("beforeend", `<p>${html}</p>`);
  });
}
const STOP = new Set(["the", "and", "from", "with", "that", "this", "item", "point", "line", "bullet", "section", "about", "into", "under", "please"]);
const keyWords = s => s.toLowerCase().split(/[^a-z0-9%-]+/).filter(w => w.length > 2 && !STOP.has(w));
function removeItem(sec, phrase) {
  const ws = keyWords(phrase);
  if (!ws.length) return null;
  const d = document.createElement("div");
  d.innerHTML = rawHtml(sec);
  let best = null, top = 0;
  d.querySelectorAll("li, tbody tr, :scope > p").forEach(n => {
    const txt = n.textContent.toLowerCase();
    const sc = ws.filter(w => txt.includes(w)).length;
    if (sc > top) { top = sc; best = n; }
  });
  if (!best || top < Math.min(2, ws.length)) return null;
  const gone = best.textContent.replace(/\s+/g, " ").trim();
  best.remove();
  state.content[sec.id] = d.innerHTML;
  return gone.length > 90 ? gone.slice(0, 88) + "…" : gone;
}
function setLabel(sec, label, value) {
  const d = document.createElement("div");
  d.innerHTML = rawHtml(sec);
  const l = label.toLowerCase().replace(/[:.]+$/, "");
  const li = [...d.querySelectorAll("li")].find(n => {
    const b = n.querySelector("b");
    return b && b.textContent.toLowerCase().replace(/[:\s]+$/, "") === l;
  });
  if (!li) return false;
  const b = li.querySelector("b").outerHTML;
  li.innerHTML = `${b} ${esc(tidy(value))}`;
  state.content[sec.id] = d.innerHTML;
  return true;
}
function replaceText(sec, from, to) {
  if (from.length < 2) return false;
  const d = document.createElement("div");
  d.innerHTML = rawHtml(sec);
  const re = new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  let hit = false;
  const walk = n => {
    n.childNodes.forEach(ch => {
      if (ch.nodeType === 3 && re.test(ch.nodeValue)) { re.lastIndex = 0; ch.nodeValue = ch.nodeValue.replace(re, to); hit = true; }
      else if (ch.nodeType === 1) walk(ch);
      re.lastIndex = 0;
    });
  };
  walk(d);
  if (hit) state.content[sec.id] = d.innerHTML;
  return hit;
}

/* ---------- Assumptions ---------- */
function applyGaps(c, ctx) {
  const t = c.toLowerCase();
  let hit = false;
  const set = (id, val) => {
    state.answers[id] = val;
    state.confirmed[id] = true;
    upConf(GAP_SECTION[id]);
    MOCK.sections.filter(x => (x.html || "").includes(`{{${id}}}`)).forEach(x => ctx.secs.add(x.id));
    ctx.changes.push(`${GAP_LABEL[id]} → ${esc(dispAnswer(id))}`);
    ctx.gap = hit = true;
  };
  if (/\b(users?|concurrent|headcount|staff count)\b/.test(t) && /\d/.test(t) && !/user (role|stor)/.test(t)) {
    const v = REFINERS.users(c); if (v) set("users", v);
  }
  if (/\b(deploy\w*|host\w*|cloud|on-?prem\w*|hybrid|aws|azure|gcp|data ?cent\w*)\b/.test(t)) {
    const v = REFINERS.deployment(c); if (v) set("deployment", v);
  }
  if (REG_RE.test(t) || /\bno regulations\b/.test(t)) {
    const known = REG_KNOWN.filter(([re]) => re.test(c)).map(x => x[1]);
    let cur = state.answers.regs.filter(x => x !== "None");
    if (!known.length && /\b(none|no regulations|not applicable)\b/.test(t)) cur = ["None"];
    else if (/\b(remove|drop|exclude|delete|not applicable|doesn'?t apply|no longer)\b/.test(t)) cur = cur.filter(x => !known.includes(x));
    else if (/\b(add|also|include|plus)\b/.test(t)) known.forEach(k => { if (!cur.includes(k)) cur.push(k); });
    else if (known.length) cur = known;
    if (known.length || cur[0] === "None") set("regs", cur.length ? cur : ["None"]);
  }
  if (/\b(go-?live|golive|launch|timeline|deadline|roll-?out|pilot|phased?)\b/.test(t) || /\b\d+\s*(months?|weeks?)\b/.test(t)) {
    let v = REFINERS.golive(c);
    if (!v) {
      const m = c.match(/(?:go-?live|launch|timeline|deadline)\s*(?:date\s*)?(?:is|to|by|in|on|at|:|should be|will be|=)?\s*(.+)$/i);
      if (m && m[1].trim()) v = "Go-live " + (/^(by|in|on|before|after)\b/i.test(m[1]) ? "" : "by ") + m[1].replace(/[.!]+$/, "");
    }
    if (v) set("golive", v);
  }
  return hit;
}

/* ---------- Whole-document options ---------- */
function applyOptions(t, ctx) {
  let hit = false;
  const neg = /\b(remove|hide|without|no|exclude|drop|turn off|don'?t)\b/.test(t);
  if (/\bfinal\b/.test(t) && /\b(version|mark|make|set|as|sign-?off)\b/.test(t)) { state.xp.version = "final"; ctx.changes.push("Version → Final v1.0 (for sign-off)"); hit = true; }
  else if (/\b(back to draft|mark as draft|draft version|make it (a )?draft)\b/.test(t)) { state.xp.version = "draft"; ctx.changes.push("Version → Draft v0.9"); hit = true; }
  if (/\b(sources?|references?|citations?)\b/.test(t) && /\b(include|add|show|with|remove|hide|without|no|exclude|cite)\b/.test(t)) {
    state.xp.sources = !neg; ctx.changes.push(`Source references ${neg ? "removed from" : "added to"} the document`); hit = true;
  }
  if (/\b(flags?|verify|warnings?|highlights?|confidence markers?)\b/.test(t) && /\b(include|add|show|remove|hide|without|no|exclude|turn)\b/.test(t)) {
    state.xp.highlight = !neg; ctx.changes.push(`“Verify” flags ${neg ? "hidden" : "shown"} in the document`); hit = true;
  }
  if (/\b(flow ?charts?|annexure)\b/.test(t) && /\b(export|download|document)\b/.test(t) && /\b(without|exclude|no|include|with)\b/.test(t)) {
    state.xp.flows = !/\b(without|exclude|no)\b/.test(t); ctx.changes.push(`Flowcharts ${state.xp.flows ? "included in" : "left out of"} the export`); hit = true;
  }
  return hit;
}
function applyRename(text, ctx) {
  const m = text.match(/\b(?:rename|call|name)\s+(?:the\s+)?(?:project|brd|document)\s+(?:to\s+|as\s+)?["“']?(.+?)["”']?\.?$/i)
    || text.match(/\bproject\s+name\s+(?:is|to|should be|=|:)\s*["“']?(.+?)["”']?\.?$/i)
    || text.match(/\bchange\s+(?:the\s+)?project(?:\s+name)?\s+to\s+["“']?(.+?)["”']?\.?$/i);
  if (!m) return false;
  state.projectName = m[1].trim();
  ctx.changes.push(`Project renamed to <b>${esc(state.projectName)}</b>`);
  ctx.secs.add("exec");
  return true;
}
function applyDomain(text, ctx) {
  const m = text.match(/\b(?:domain|sector|industry)\s+(?:is|to|as|should be|=|:)?\s*(.+?)\.?$/i);
  if (!m || /\b(add|remove|delete)\b/i.test(text)) return false;
  const v = m[1].replace(/^(the|a)\s+/i, "").trim();
  if (!v) return false;
  const ws = keyWords(v);
  const hit = DOMAINS.slice(1).find(d => d.toLowerCase() === v.toLowerCase()) ||
    DOMAINS.slice(1).find(d => ws.some(w => d.toLowerCase().includes(w)));
  state.domain = hit || titleCase(v);
  const sel = $("#domain");
  if (hit) sel.value = hit;
  else { sel.insertAdjacentHTML("beforeend", `<option>${esc(state.domain)}</option>`); sel.value = state.domain; }
  ctx.changes.push(`Domain → ${esc(state.domain)}`);
  return true;
}

/* ---------- Flowcharts ---------- */
function flowIntent(t) {
  if (!/\b(flow ?charts?|process flows?|flow diagrams?|process maps?|diagrams?|swim ?lanes?)\b/.test(t)) return null;
  if (/\b(remove|delete|drop)\b/.test(t) && /\b(flow ?charts?|diagrams?)\b/.test(t) && !/\b(step|box|check|decision|branch)\b/.test(t)) return "remove";
  if (/\b(add|create|draw|make|generate|build|need|want|prepare)\b\s+(?:me\s+)?(?:a|an|another|one more|new|the)?\s*(?:new\s+)?(?:process\s+)?(flow ?chart|process flow|flow diagram|diagram|process map)\b/.test(t)
    || /^(flow ?chart|process flow)\b/.test(t)) return "add";
  return state.flows.length ? "edit" : "add";
}
function parseFlowRequest(text) {
  let title = "", desc = "";
  const ci = text.indexOf(":");
  if (ci > -1) {
    desc = text.slice(ci + 1).trim();
    const m = text.slice(0, ci).match(/\b(?:for|of|called|named|titled|showing)\s+(?:the\s+|a\s+|an\s+|our\s+)?(.+?)(?:\s+process)?\s*$/i);
    if (m) title = m[1];
  } else {
    const m = text.match(/\b(?:for|of|called|named|titled)\s+(?:the\s+|a\s+|an\s+|our\s+)?(.+?)(?:\s+process)?(?:\s*(?:[.\n]|\s[–-])\s+|\s*$)([\s\S]*)$/i);
    if (m) { title = m[1]; desc = (m[2] || "").trim(); }
  }
  title = title.replace(/[.]+$/, "").trim();
  return { title: title ? titleCase(title) : "", desc };
}
function flowNowResult(title, desc) {
  return { html: flowAddedHtml(createFlow(title, desc)), wide: true };
}
function createFlow(title, desc) {
  const steps = stepsFromText(desc);
  const swim = new Set(steps.map(s => s.lane)).size > 1;
  const f = { title: title || `Process ${state.flows.length + 1}`, swim, open: false, steps };
  state.flows.push(f);
  upConf("flows");
  return f;
}
function flowAddedHtml(f) {
  const i = state.flows.indexOf(f);
  return `<p>Added flowchart <b>12.1.${i + 1} ${esc(f.title)}</b> (${f.steps.length} steps${f.swim ? ", in swim lanes" : ""}) to Annexure 12.1.</p>
    <div class="fc-svg">${flowSvg(f, "m" + Date.now())}</div>`;
}
function addFlow(b, title, desc) {
  const f = createFlow(title, desc);
  b.innerHTML = flowAddedHtml(f);
  b.classList.add("wide-bubble");
}
function removeFlow(t) {
  if (!state.flows.length) return { html: "<p>There are no flowcharts to remove.</p>" };
  if (/\ball\b/.test(t)) {
    const n = state.flows.length; state.flows = [];
    return { html: `<p>Removed all ${n} flowchart${n > 1 ? "s" : ""} from Annexure 12.1.</p>` };
  }
  const i = bestFlowFor(t);
  const [f] = state.flows.splice(i, 1);
  return { html: `<p>Removed the <b>${esc(f.title)}</b> flowchart from Annexure 12.1.</p>` };
}
function editFlow(text, t) {
  const all = /\bswim|\blanes?\b/.test(t) && /\b(all|every)\b/.test(t);
  const targets = all ? state.flows.map((_, i) => i) : [bestFlowFor(t)];
  const logs = [];
  targets.forEach(i => { const l = aiEditFlow(state.flows[i], text); if (l.length) logs.push({ f: state.flows[i], l }); });
  if (!logs.length) {
    return { html: `<p>I couldn't work out the change to the flowchart. Say what to add, remove or rename and where, for example after which step.</p>` };
  }
  return {
    html: logs.map(({ f, l }) => `<p><b>${esc(f.title)}</b> updated:</p><ul class="changes">${l.map(x => `<li>${esc(x)}</li>`).join("")}</ul>
      <div class="fc-svg">${flowSvg(f, "e" + Date.now() + state.flows.indexOf(f))}</div>`).join(""),
    wide: true,
  };
}

/* ---------------------------------------------------------------------
   DOCUMENT PREVIEW + EXPORT TRIGGERS
   --------------------------------------------------------------------- */
async function doExport(fmt) {
  if (!state.drafted) return;
  try {
    if (fmt === "word") {
      const r = await exportWord(state.xp);
      recordDownload("word", r);
      showToast(`⬇ Downloaded ${r.name}`);
    } else {
      const r = exportPdf(state.xp);
      if (r) { recordDownload("pdf", r); showToast("Print dialog opened. Choose “Save as PDF”."); }
    }
  } catch (err) { showToast("Export failed: " + err.message); }
}
function openPreview() {
  if ($("#xp") || !state.drafted) return;
  const ov = document.createElement("div");
  ov.className = "xp-overlay"; ov.id = "xp";
  ov.innerHTML = `
    <div class="xp" role="dialog" aria-modal="true" aria-labelledby="xp-title">
      <header class="xp-head">
        <h2 id="xp-title">${esc(state.projectName)} · BRD v${state.xp.version === "final" ? "1.0" : "0.9"}</h2>
        <span class="db-actions"><button class="btn small" data-doc="word">⬇ Word</button><button class="btn small" data-doc="pdf">⬇ PDF</button></span>
        <button class="xp-close" aria-label="Close preview">✕</button>
      </header>
      <div class="xp-frame"><iframe id="xp-frame" title="BRD document preview"></iframe></div>
    </div>`;
  document.body.appendChild(ov);
  document.body.classList.add("xp-open");
  const fr = $("#xp-frame");
  fr.onload = () => { fr.contentDocument.body.style.zoom = Math.min(1, (fr.clientWidth - 40) / 794).toFixed(3); };
  fr.srcdoc = buildDocHtml(state.xp, "preview");
  const close = () => { ov.remove(); document.body.classList.remove("xp-open"); document.removeEventListener("keydown", onKey); };
  const onKey = e => { if (e.key === "Escape") close(); };
  ov.addEventListener("click", e => { if (e.target === ov || e.target.closest(".xp-close")) close(); });
  document.addEventListener("keydown", onKey);
  ov.querySelector(".xp-close").focus();
}

/* ---------------------------------------------------------------------
   SIDEBAR VIEWS: BRD Chat · Build plan · History
   --------------------------------------------------------------------- */
const VIEWS = ["chat", "plan", "history"];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/* planWork: on the Build plan page, show the plan chat even if it is still empty (a plan is starting). */
function showView(v, planWork) {
  if (!VIEWS.includes(v)) v = "chat";
  VIEWS.forEach(x => { $("#view-" + x).hidden = x !== v; });
  document.querySelectorAll(".side-item").forEach(b => {
    const on = b.dataset.view === v;
    b.classList.toggle("active", on);
    if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  if (v === "history") renderHistory();
  if (v === "plan") renderPlanView(planWork ? "work" : null);
  const chatLike = v === "chat" || (v === "plan" && !$("#plan-work").hidden);
  window.scrollTo(0, chatLike ? document.body.scrollHeight : 0);
  if (v === "chat") $("#msg").focus();
  else if (chatLike) $("#plan-msg").focus();
}

/* ---------- Build plan page: launcher, or the plan with its own chat ---------- */
const planHasContent = () => !!BP.plan || $(PLAN_BOX).children.length > 0;
/* mode: "work" = plan chat, "launch" = launcher, null = plan chat if there is one */
function renderPlanView(mode) {
  const work = mode === "work" || (mode !== "launch" && planHasContent());
  $("#plan-work").hidden = !work;
  $("#plan-launch").hidden = work;
  $("#plan-back").hidden = !planHasContent();
  if (work) renderPlanBar(); else renderBrdLibrary();
}
function renderPlanBar() {
  const bar = $("#plan-bar");
  if (!bar) return;
  const p = BP.plan;
  const weeks = p ? p.phases.reduce((s, x) => s + x.weeks, 0) : 0;
  bar.innerHTML = `<span class="db-ic" aria-hidden="true">🛠</span>
    <div class="db-main"><b>${esc(state.drafted ? state.projectName : "No BRD yet")} · Build plan</b>
      <span>${p ? `${p.phases.length} phases · about ${weeks} weeks · ${esc(p.source || "")}` : state.drafted ? "Planning…" : "Choose or describe a project to plan"}</span></div>
    <div class="db-actions">
      ${state.drafted ? `<button class="btn small" data-doc="open" title="Open the BRD this plan is based on">📄 BRD</button>` : ""}
      ${p ? `<button class="btn small" data-doc="buildword" title="Download the build plan as a Word document">⬇ Plan (Word)</button>
             <button class="btn small" data-doc="buildproto" title="Save the clickable prototype as one HTML file">⬇ Prototype (HTML)</button>` : ""}
      <button class="btn small primary" data-plan-new>＋ Plan another project</button></div>`;
}

/* Browser storage can be missing or full (private mode, quota): never let it break the app. */
function loadList(key) {
  try { const v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v : []; }
  catch (e) { return []; }
}
function saveList(key, list) {
  try { localStorage.setItem(key, JSON.stringify(list)); return true; }
  catch (e) { return false; }
}

/* ---------- Files: every export is kept (linked to its conversation) ---------- */
const DL_KEY = "brdstudio.proto.downloads";
const DL_MAX = 40;
function recordDownload(fmt, r) {
  const rec = {
    id: uid(), session: SESSION && SESSION.id,
    fmt, name: r.name, project: state.projectName, domain: domainName(),
    version: state.xp.version === "final" ? "Final v1.0" : "Draft v0.9",
    flows: state.flows.length, ts: Date.now(), size: r.data.length, data: r.data,
  };
  let list = [rec, ...loadList(DL_KEY)].slice(0, DL_MAX);
  // Large files can overflow storage: drop the oldest copies until it fits,
  // and as a last resort keep the entry without its file.
  while (!saveList(DL_KEY, list)) {
    if (list.length > 1) list.pop();
    else { delete rec.data; saveList(DL_KEY, [rec]); break; }
  }
  saveSession();
}
const fmtSize = n => n > 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
const fmtWhen = ts => new Date(ts).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const FILE_KIND = { word: ["DOC", ""], pdf: ["PDF", "pdf"], html: ["HTML", "html"] };
/* Save one stored file again. PDFs are kept as printable HTML: alone they open the print
   dialog; in a bulk download they are saved as .html (print to PDF from the browser). */
function downloadFile(d, bulk) {
  if (!d.data) return false;
  if (d.fmt === "pdf" && !bulk) return printHtml(d.data);
  const name = d.fmt === "pdf" ? d.name.replace(/\.pdf$/i, "") + "_printable.html" : d.name;
  const type = d.fmt === "word" ? "application/msword" : "text/html;charset=utf-8";
  download(new Blob([d.data], { type }), name);
  return true;
}

/* ---------- History: every conversation (BRD chat + build plan chat) ---------- */
const HIST_KEY = "brdstudio.proto.history";
const HIST_MAX = 25;
let SESSION = null;     // the conversation on screen: { id, ts }
let histTimer = null;
function saveSessionSoon() { clearTimeout(histTimer); histTimer = setTimeout(saveSession, 600); }
/* A static copy of a chat: no typing dots, buttons or live iframes. */
function transcriptHtml(sel) {
  const box = $(sel).cloneNode(true);
  box.querySelectorAll(".typing").forEach(t => { const m = t.closest(".msg"); if (m) m.remove(); });
  box.querySelectorAll("iframe").forEach(f => {
    const p = document.createElement("p");
    p.className = "bp-src";
    p.textContent = "Clickable prototype: download it as an HTML file from this conversation's files.";
    f.replaceWith(p);
  });
  box.querySelectorAll("button, .ask-chips, .bp-tabs").forEach(b => b.remove());
  return box.innerHTML;
}
function saveSession() {
  clearTimeout(histTimer);
  if (!SESSION || !state) return;
  const userMsgs = document.querySelectorAll("#chat .msg.user, #plan-chat .msg.user").length;
  if (!userMsgs && !state.drafted) return;          // nothing worth keeping yet
  const first = $("#chat .msg.user .bubble") || $("#plan-chat .msg.user .bubble");
  const rec = {
    id: SESSION.id, ts: SESSION.ts, updated: Date.now(),
    title: state.drafted ? state.projectName : (first ? first.textContent.trim().slice(0, 70) : "Untitled chat"),
    domain: state.drafted ? domainName() : "", brdId: state.brdId || null,
    msgs: document.querySelectorAll("#chat .msg, #plan-chat .msg").length,
    brdChat: transcriptHtml("#chat"), planChat: transcriptHtml(PLAN_BOX),
    plan: BP.plan ? JSON.parse(JSON.stringify(BP.plan)) : null, over: BP.over,
  };
  const list = [rec, ...loadList(HIST_KEY).filter(x => x.id !== rec.id)].slice(0, HIST_MAX);
  while (!saveList(HIST_KEY, list) && list.length > 1) list.pop();   // storage full: drop the oldest chats
  updateHistCount();
  if (!$("#view-history").hidden) renderHistory();
}
function updateHistCount() {
  const n = loadList(HIST_KEY).length, el = $("#hist-count");
  el.hidden = !n; el.textContent = n;
}
function fileRowHtml(d) {
  const [label, cls] = FILE_KIND[d.fmt] || FILE_KIND.word;
  return `<div class="dl-row" data-id="${esc(d.id)}">
      <span class="dl-type ${cls}" aria-hidden="true">${label}</span>
      <div class="dl-main"><b>${esc(d.name)}</b>
        <span>${esc(d.version)} · ${esc(d.domain)} · ${esc(fmtWhen(d.ts))}${d.data ? " · " + fmtSize(d.size) : " · file not cached (too large)"}</span></div>
      <div class="dl-actions">
        ${d.data ? `<button class="btn small primary" data-dl="again">${d.fmt === "pdf" ? "🖨 Open PDF" : "⬇ Download"}</button>` : ""}
        <button class="btn small" data-dl="delete" aria-label="Remove ${esc(d.name)}">Remove</button>
      </div>
    </div>`;
}
function renderHistory() {
  const hist = loadList(HIST_KEY), files = loadList(DL_KEY);
  const lib = new Set(loadList(BRD_KEY).map(b => b.id));
  const filesOf = id => files.filter(f => f.session === id);
  $("#hist-clear").hidden = !hist.length && !files.length;
  let html = hist.map(h => {
    const fs = filesOf(h.id), current = SESSION && SESSION.id === h.id;
    const kind = h.planChat ? "BRD chat + build plan chat" : "BRD chat";
    return `<div class="hist-card" data-sid="${esc(h.id)}">
      <div class="hist-head hist-open" tabindex="0" role="button" aria-label="Open the chat: ${esc(h.title)}" title="Click to see the whole chat">
        <span class="hist-ic" aria-hidden="true">${h.plan ? "🛠" : "💬"}</span>
        <div class="hist-main"><b>${esc(h.title)}${current ? ` <span class="hist-tag">Current</span>` : ""}</b>
          <span>${h.domain ? esc(h.domain) + " · " : ""}${kind} · ${h.msgs} messages · ${fs.length} file${fs.length === 1 ? "" : "s"}</span>
          <span>Started ${esc(fmtWhen(h.ts))} · updated ${esc(fmtWhen(h.updated))}</span></div>
        <div class="hist-actions">
          <button class="btn small" data-h="view">💬 Open chat</button>
          ${current ? "" : `<button class="btn small" data-h="continue">↺ Continue</button>`}
          <button class="btn small" data-h="chat" title="The whole conversation as one HTML page">⬇ Chat</button>
          <button class="btn small primary" data-h="all" title="The chat and every file from this conversation">⬇ Everything</button>
          <button class="btn small ghost-x" data-h="delete" aria-label="Delete this conversation and its files">✕</button>
        </div>
      </div>
      <div class="hist-files">${fs.length ? fs.map(fileRowHtml).join("") : `<p class="hist-none">No files exported in this conversation yet.</p>`}</div>
    </div>`;
  }).join("");
  const known = new Set(hist.map(h => h.id));
  const other = files.filter(f => !known.has(f.session));
  if (other.length) {
    html += `<div class="hist-card" data-sid="">
      <div class="hist-head"><span class="hist-ic" aria-hidden="true">📁</span>
        <div class="hist-main"><b>Other files</b><span>Exports from earlier sessions or deleted chats</span></div>
        <div class="hist-actions"><button class="btn small primary" data-h="all">⬇ All files</button></div></div>
      <div class="hist-files">${other.map(fileRowHtml).join("")}</div></div>`;
  }
  $("#hist-list").innerHTML = html || `<div class="empty-card"><span class="empty-ic" aria-hidden="true">🕘</span>
    No conversations yet. Start one in <b>BRD Chat</b>. Every chat, build plan and exported file is kept here.</div>`;
}
async function downloadTranscript(h) {
  let css = "";
  for (const f of ["../static/style.css", "../static/prototype.css"]) {
    try { const r = await fetch(f); if (r.ok) css += await r.text(); } catch (e) { /* offline: basic styling only */ }
  }
  const sec = (title, body) => body && body.trim() ? `<h2 class="hx-h">${title}</h2><div class="chat">${body}</div>` : "";
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(h.title)} · Chat</title><style>${css}
body{background:#F4F6FA;font-family:Arial,Helvetica,sans-serif;color:#101A33;margin:0}
.hx{max-width:920px;margin:0 auto;padding:24px 0}.hx h1{color:#00338D;font-size:22px;margin:0 16px}
.hx-meta{margin:4px 16px 0;color:#5E6A82;font-size:13px}.hx-h{color:#00338D;font-size:17px;margin:28px 16px 0;border-bottom:2px solid #00338D;padding-bottom:6px}
.msg{animation:none!important}</style></head><body><div class="hx">
<h1>${esc(h.title)}</h1><p class="hx-meta">BRD Studio conversation · started ${esc(fmtWhen(h.ts))} · updated ${esc(fmtWhen(h.updated))}</p>
${sec("💬 BRD chat", h.brdChat)}${sec("🛠 Build plan chat", h.planChat)}</div></body></html>`;
  const name = `Chat_${h.title.replace(/\W+/g, "_").slice(0, 40)}_${new Date(h.updated).toISOString().slice(0, 10)}.html`;
  download(new Blob([html], { type: "text/html;charset=utf-8" }), name);
  return name;
}
function viewTranscript(h) {
  if ($("#hv")) return;
  const ov = document.createElement("div");
  ov.className = "xp-overlay"; ov.id = "hv";
  const sec = (title, body) => body && body.trim() ? `<h3 class="hv-h">${title}</h3><div class="chat hv-chat" inert>${body}</div>` : "";
  ov.innerHTML = `<div class="xp hv" role="dialog" aria-modal="true" aria-labelledby="hv-title">
      <header class="xp-head"><h2 id="hv-title">${esc(h.title)}</h2>
        <span class="db-actions"><button class="btn small" data-hv="chat">⬇ Chat</button>
          <button class="btn small primary" data-hv="all">⬇ Everything</button></span>
        <button class="xp-close" aria-label="Close">✕</button></header>
      <div class="hv-body">${sec("💬 BRD chat", h.brdChat)}${sec("🛠 Build plan chat", h.planChat)}</div>
    </div>`;
  document.body.appendChild(ov);
  document.body.classList.add("xp-open");
  const close = () => { ov.remove(); document.body.classList.remove("xp-open"); document.removeEventListener("keydown", onKey); };
  const onKey = e => { if (e.key === "Escape") close(); };
  ov.addEventListener("click", e => {
    const a = e.target.closest("[data-hv]");
    if (a) return a.dataset.hv === "chat" ? downloadTranscript(h) : downloadEverything(h.id);
    if (e.target === ov || e.target.closest(".xp-close")) close();
  });
  document.addEventListener("keydown", onKey);
  ov.querySelector(".xp-close").focus();
}
/* The chat plus every file of the conversation (sid "" = files without a saved chat). */
async function downloadEverything(sid) {
  const h = sid && loadList(HIST_KEY).find(x => x.id === sid);
  const known = new Set(loadList(HIST_KEY).map(x => x.id));
  const fs = loadList(DL_KEY).filter(f => (sid ? f.session === sid : !known.has(f.session)) && f.data);
  let n = 0;
  if (h) { await downloadTranscript(h); n++; }
  for (const f of fs) {
    await new Promise(r => setTimeout(r, 350));    // spaced out so the browser doesn't drop any
    if (downloadFile(f, true)) n++;
  }
  showToast(`⬇ Downloaded ${n} file${n === 1 ? "" : "s"}. If some are missing, allow multiple downloads for this page.`);
}
/* Bring a saved conversation back on screen and keep working in it. */
function continueSession(h) {
  const d = h.brdId && loadList(BRD_KEY).find(x => x.id === h.brdId);
  boot();
  SESSION = { id: h.id, ts: h.ts };
  if (d) {
    applyBrd(d.state.brd);
    state = Object.assign(freshState(), d.state, { drafted: true });
    const sel = $("#domain");
    if (![...sel.options].some(o => o.value === state.domain)) sel.insertAdjacentHTML("beforeend", `<option>${esc(state.domain)}</option>`);
    sel.value = state.domain;
  }
  $("#chat").innerHTML = h.brdChat || "";
  $(PLAN_BOX).innerHTML = h.planChat || "";
  if (h.plan && d) { BP.plan = h.plan; BP.over = h.over || { provider: null, layers: {} }; }
  addMsg("bot", d ? `<p>Continuing <b>${esc(state.projectName)}</b>. Earlier messages are shown read-only; tell me what to change next.</p>`
    : `<p>Continuing this conversation. ${h.brdId ? "Its BRD is no longer in this browser, so describe the project again to redraft it." : "Describe your project or attach an RFP to draft the BRD."}</p>`);
  renderDocBar();
  showView("chat");
}
function onHistoryClick(e) {
  const card = e.target.closest(".hist-card");
  if (!card) return;
  const fileBtn = e.target.closest("[data-dl]");
  if (fileBtn) {
    const id = fileBtn.closest(".dl-row").dataset.id;
    const list = loadList(DL_KEY), d = list.find(x => x.id === id);
    if (d && fileBtn.dataset.dl === "again") { if (downloadFile(d) && d.fmt !== "pdf") showToast(`⬇ Downloaded ${d.name}`); return; }
    saveList(DL_KEY, list.filter(x => x.id !== id));
    return renderHistory();
  }
  const b = e.target.closest("[data-h]");
  const sid = card.dataset.sid, h = loadList(HIST_KEY).find(x => x.id === sid);
  if (!b) {   // a click anywhere else on the conversation's header opens the whole chat
    if (h && e.target.closest(".hist-open")) viewTranscript(h);
    return;
  }
  if (b.dataset.h === "all") return downloadEverything(sid);
  if (!h) return renderHistory();
  if (b.dataset.h === "view") viewTranscript(h);
  else if (b.dataset.h === "chat") downloadTranscript(h).then(n => showToast(`⬇ Downloaded ${n}`));
  else if (b.dataset.h === "continue") continueSession(h);
  else if (b.dataset.h === "delete") {
    if (!confirm(`Delete “${h.title}” and its files from History?`)) return;
    saveList(HIST_KEY, loadList(HIST_KEY).filter(x => x.id !== sid));
    saveList(DL_KEY, loadList(DL_KEY).filter(x => x.session !== sid));
    if (SESSION && SESSION.id === sid) SESSION = { id: uid(), ts: Date.now() };   // keep working, as a new entry
    updateHistCount(); renderHistory();
  }
}

/* ---------- BRD library: every drafted BRD is saved so it can be reused ---------- */
const BRD_KEY = "brdstudio.proto.brds";
const BRD_MAX = 15;
const SNAP_FIELDS = ["brdId", "file", "brief", "domain", "detected", "projectName", "answers", "confirmed", "content",
  "expanded", "fr", "frNext", "conf", "flows", "place", "upgrades", "xp", "brd", "bmad"];
/* Save (or update) the current BRD in the library. Called after drafting and after each change. */
function saveBrdSnapshot() {
  if (!state.drafted || !state.brdId) return;
  const snap = { id: state.brdId, name: state.projectName, domain: domainName(), frs: state.fr.length,
    version: state.xp.version === "final" ? "Final v1.0" : "Draft v0.9", source: state.file || "Typed brief",
    hasPlan: !!BP.plan, ts: Date.now(), state: {} };
  SNAP_FIELDS.forEach(k => { snap.state[k] = state[k]; });
  const list = [snap, ...loadList(BRD_KEY).filter(x => x.id !== snap.id)].slice(0, BRD_MAX);
  saveList(BRD_KEY, JSON.parse(JSON.stringify(list)));
}
function renderBrdLibrary() {
  const list = loadList(BRD_KEY);
  $("#brd-lib").innerHTML = list.length ? `<ul class="brd-list">${list.map(d => `
      <li data-brd="${esc(d.id)}">
        <div class="brd-main"><b>${esc(d.name)}</b>
          <span>${esc(d.domain)} · ${esc(d.version)} · ${d.frs} requirements${d.hasPlan ? " · has a plan" : ""}</span>
          <span>${esc(d.source)} · ${esc(fmtWhen(d.ts))}</span></div>
        <div class="brd-actions">
          <button class="btn small primary" data-brd-act="plan">🛠 Build plan</button>
          <button class="btn small" data-brd-act="open">Open BRD</button>
          <button class="btn small ghost-x" data-brd-act="delete" aria-label="Remove ${esc(d.name)} from the library">✕</button>
        </div>
      </li>`).join("")}</ul>`
    : `<div class="empty-card small-empty">No saved BRDs yet. Create one in <b>BRD Chat</b>, or use one of the other two options.</div>`;
}
/* Reopen a saved BRD in the chat (optionally building its plan straight away). */
function reopenBrd(id, withPlan) {
  const d = loadList(BRD_KEY).find(x => x.id === id);
  if (!d) return renderBrdLibrary();
  boot();
  applyBrd(d.state.brd);
  state = Object.assign(freshState(), d.state, { drafted: true });
  const sel = $("#domain");
  if (![...sel.options].some(o => o.value === state.domain)) sel.insertAdjacentHTML("beforeend", `<option>${esc(state.domain)}</option>`);
  sel.value = state.domain;
  $("#chat").innerHTML = "";
  addMsg("bot", `<p>Reopened <b>${esc(state.projectName)}</b> (${esc(d.version)}, saved ${esc(fmtWhen(d.ts))}). You can keep editing it in your own words.</p>` + docCardHtml(), true);
  renderDocBar();
  if (withPlan) startBuildPlan();      // opens the Build plan page with the plan and its chat
  else showView("chat");
}
/* Start a fresh BRD from a brief or a file, then build its plan once the draft is done. */
function draftThenPlan(text, fileName, file) {
  showView("chat");
  boot();
  BP.afterDraft = true;
  if (fileName) { state.attach = fileName; ATTACH_FILE = file || null; renderAttach(); }
  $("#msg").value = text || ""; autoGrow();
  send();
}
function onPlanViewClick(e) {
  const btn = e.target.closest("[data-brd-act]");
  if (!btn) return;
  const id = btn.closest("[data-brd]").dataset.brd;
  if (btn.dataset.brdAct === "plan") reopenBrd(id, true);
  else if (btn.dataset.brdAct === "open") reopenBrd(id, false);
  else { saveList(BRD_KEY, loadList(BRD_KEY).filter(x => x.id !== id)); renderBrdLibrary(); }
}

/* ---------------------------------------------------------------------
   BOOT
   --------------------------------------------------------------------- */
function boot() {
  clearTimers();
  if (SESSION) saveSession();          // keep the conversation being left
  SESSION = { id: uid(), ts: Date.now() };
  state = freshState();
  BP.plan = null; BP.over = { provider: null, layers: {} };
  $("#chat").innerHTML = "";
  $(PLAN_BOX).innerHTML = "";
  $("#msg").value = ""; autoGrow();
  renderAttach();
  setBusy(false);
  $("#domain").innerHTML = DOMAINS.map(d => `<option>${esc(d)}</option>`).join("");
  renderDocBar();
  addMsg("bot", `<p>Hi, I'm the BRD Studio assistant.</p>
    <p>Describe your project in a few lines, or attach an RFP or meeting notes with 📎 (Word, PDF, Excel or text). I'll draft a complete KPMG-format BRD, then you can tell me in your own words anything you want changed.</p>`);
  $("#msg").focus();
}

function wire() {
  const ta = $("#msg");
  ta.addEventListener("input", autoGrow);
  ta.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } });
  $("#send").addEventListener("click", send);
  $("#proto-reset").addEventListener("click", () => { showView("chat"); boot(); });

  // Sidebar + the Build plan and History views
  document.querySelectorAll(".side-item").forEach(b => b.addEventListener("click", () => showView(b.dataset.view)));
  $("#hist-list").addEventListener("click", onHistoryClick);
  $("#hist-list").addEventListener("keydown", e => {   // keyboard: Enter / Space on a conversation opens it
    if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("hist-open")) { e.preventDefault(); e.target.click(); }
  });
  $("#hist-clear").addEventListener("click", () => {
    if (!confirm("Delete every saved conversation and file from this browser?")) return;
    saveList(HIST_KEY, []); saveList(DL_KEY, []);
    SESSION = { id: uid(), ts: Date.now() };
    updateHistCount(); renderHistory();
  });
  window.addEventListener("beforeunload", () => saveSession());
  // Build plan chat
  const pta = $("#plan-msg");
  pta.addEventListener("input", () => autoGrow(pta));
  pta.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendPlan(); } });
  $("#plan-send").addEventListener("click", sendPlan);
  $("#plan-back").addEventListener("click", () => renderPlanView("work"));
  // Build plan launcher: reuse a saved BRD, upload one, or describe the project
  $("#brd-lib").addEventListener("click", onPlanViewClick);
  $("#plan-describe").addEventListener("submit", e => {
    e.preventDefault();
    const t = $("#plan-brief").value.trim();
    if (!t) { $("#plan-brief").focus(); return; }
    $("#plan-brief").value = "";
    draftThenPlan(t);
  });
  $("#plan-sample").addEventListener("click", () => { $("#plan-brief").value = MOCK.dictation; $("#plan-brief").focus(); });
  $("#plan-file").addEventListener("change", e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (f) draftThenPlan("", f.name, f);
  });
  updateHistCount();
  $("#domain").addEventListener("change", e => { state.domain = e.target.value; renderDocBar(); });

  const fi = $("#file-input");
  $("#attach").addEventListener("click", () => fi.click());
  fi.addEventListener("change", () => {               // sent to the backend with the next message
    if (fi.files && fi.files[0]) { state.attach = fi.files[0].name; ATTACH_FILE = fi.files[0]; renderAttach(); ta.focus(); }
    fi.value = "";
  });
  const dz = $("#drop-zone");
  dz.addEventListener("dragover", e => { e.preventDefault(); dz.classList.add("drag"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("drag"));
  dz.addEventListener("drop", e => {
    e.preventDefault(); dz.classList.remove("drag");
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) { state.attach = f.name; ATTACH_FILE = f; renderAttach(); }
  });

  // Dictation: the browser's own speech recognition (Chrome / Edge), typed into the message box.
  let rec = null;
  $("#dictate").addEventListener("click", function () {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { showToast("Voice input needs Chrome or Edge."); return; }
    if (rec) { rec.stop(); return; }
    if (state.busy) return;
    rec = new SR();
    rec.lang = navigator.language || "en-US";
    rec.continuous = true; rec.interimResults = true;
    const base = ta.value ? ta.value.replace(/\s*$/, " ") : "";
    rec.onresult = e => {
      ta.value = base + [...e.results].map(r => r[0].transcript).join(" ").replace(/\s+/g, " ").trim();
      autoGrow();
    };
    rec.onerror = e => showToast(e.error === "not-allowed" ? "Allow microphone access to dictate." : "Voice input error: " + e.error);
    rec.onend = () => { this.classList.remove("recording"); rec = null; ta.focus(); };
    this.classList.add("recording");
    rec.start();
  });

  document.addEventListener("click", e => {
    const tab = e.target.closest(".bp-card [data-bptab]");
    if (tab) return switchCardTab(tab.closest(".bp-card"), tab.dataset.bptab);
    const chip = e.target.closest("[data-ask]");
    if (chip) {
      if (state.busy) return;
      $("#plan-msg").value = chip.dataset.ask; sendPlan();   // plan questions belong to the Build plan chat
      return;
    }
    const go = e.target.closest("[data-view-go]");
    if (go) return showView(go.dataset.viewGo);
    if (e.target.closest("[data-plan-new]")) return renderPlanView("launch");
    const b = e.target.closest("[data-doc]");
    if (!b) return;
    const cardId = b.dataset.card || (b.closest(".bp-card") || {}).dataset?.bpcard;
    const snap = cardId && BP.cards[cardId];
    if (b.dataset.doc === "open") openPreview();
    else if (b.dataset.doc === "build") startBuildPlan();
    else if (b.dataset.doc === "bmad") startBmad();
    else if (b.dataset.doc === "buildshow") showView("plan");
    else if (b.dataset.doc === "buildopen") openBuildPlan(snap || BP.plan);
    else if (b.dataset.doc === "buildword") exportBuildPlan(snap || BP.plan);
    else if (b.dataset.doc === "buildproto") exportPrototype(snap || BP.plan);
    else doExport(b.dataset.doc);
  });
}

wire();
boot();

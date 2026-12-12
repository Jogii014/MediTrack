/* MediTrack – front-end app. Storage is isolated in load()/save() so you can swap in your REST API. */
const $ = (s, e = document) => e.querySelector(s);
const DAY = 864e5,
  LEAD = 7; // LEAD = days a refill order takes to arrive (edit to suit)
const CATS = [
  "Analgesics and pain relievers",
  "Antibiotics",
  "Antacids",
  "Antihistamines",
  "Vitamins and supplements",
  "Diabetes medicines",
  "Cardiac medicines",
  "First aid",
  "Other medicines",
];
const REASONS = {
  in: ["Purchase", "Return", "Adjustment"],
  out: ["Dispensed", "Disposed (expired/damaged)", "Adjustment"],
};
const KEY = "meditrack-v1";

const midnight = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};
const iso = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};
const parse = (s) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const inDays = (n) => {
  const d = midnight(new Date());
  d.setDate(d.getDate() + n);
  return iso(d);
};
const fmt = (s) =>
  parse(s).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const uid = () => Math.random().toString(36).slice(2, 10);

/* ---------- data ---------- */
function seed() {
  const mk = (
    name,
    generic,
    category,
    batch,
    qty,
    unit,
    reorder,
    expDays,
    maker,
    loc,
    perDay,
  ) => ({
    id: uid(),
    name,
    generic,
    category,
    batch,
    qty,
    unit,
    reorder,
    mfg: "",
    expiry: inDays(expDays),
    maker,
    location: loc,
    notes: "",
    perDay,
    updated: new Date().toISOString(),
  });
  const meds = [
    mk(
      "Paracetamol 500",
      "Paracetamol",
      CATS[0],
      "PCM-2231",
      140,
      "strips",
      40,
      200,
      "Sun Pharma",
      "Shelf A1",
      3,
    ),
    mk(
      "Amoxicillin 250",
      "Amoxicillin",
      CATS[1],
      "AMX-0987",
      60,
      "strips",
      30,
      24,
      "Cipla",
      "Shelf B2",
      2,
    ),
    mk(
      "Cetirizine 10",
      "Cetirizine",
      CATS[3],
      "CTZ-5521",
      90,
      "strips",
      25,
      5,
      "Dr. Reddy’s",
      "Shelf C1",
      1,
    ),
    mk(
      "Metformin 500",
      "Metformin",
      CATS[5],
      "MET-7710",
      45,
      "strips",
      30,
      120,
      "USV",
      "Fridge-free rack D",
      4,
    ),
    mk(
      "Digene Gel",
      "Antacid gel",
      CATS[2],
      "DIG-1180",
      12,
      "bottles",
      10,
      -6,
      "Abbott",
      "Shelf A3",
      0.5,
    ),
    mk(
      "Vitamin C 500",
      "Ascorbic acid",
      CATS[4],
      "VTC-3304",
      200,
      "strips",
      50,
      60,
      "Himalaya",
      "Shelf E1",
      1,
    ),
  ];
  const moves = [];
  meds.forEach((m) => {
    moves.push({
      id: uid(),
      medId: m.id,
      name: m.name,
      type: "in",
      qty: m.qty,
      reason: "Purchase",
      date: new Date(Date.now() - 25 * DAY).toISOString(),
    });
    for (let d = 1; d <= 20; d += 2)
      moves.push({
        id: uid(),
        medId: m.id,
        name: m.name,
        type: "out",
        qty: Math.max(1, Math.round(m.perDay * 2)),
        reason: "Dispensed",
        date: new Date(Date.now() - d * DAY).toISOString(),
      });
    delete m.perDay;
  });
  return { meds, moves };
}
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && Array.isArray(d.meds)) {
      d.moves = Array.isArray(d.moves) ? d.moves : [];
      return d;
    }
  } catch (e) {}
  return seed();
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch (e) {
    toast("Could not save – browser storage is unavailable.");
  }
}
let db = load();
save();

/* ---------- smart analysis ---------- */
function analyze(m) {
  const days = Math.round((parse(m.expiry) - midnight(new Date())) / DAY);
  const status =
    days < 0 ? "expired" : days <= 7 ? "week" : days <= 30 ? "month" : "safe";
  const usable = status === "expired" ? 0 : m.qty; // expired stock is never usable
  // average daily use from "Dispensed" stock-outs in the last 30 days
  const outs = db.moves.filter(
    (x) =>
      x.medId === m.id &&
      x.type === "out" &&
      x.reason === "Dispensed" &&
      Date.now() - new Date(x.date) <= 30 * DAY,
  );
  let rate = 0;
  if (outs.length) {
    const first = Math.min(...outs.map((x) => +new Date(x.date)));
    const span = Math.min(
      30,
      Math.max(7, Math.ceil((Date.now() - first) / DAY)),
    );
    rate = outs.reduce((s, x) => s + x.qty, 0) / span;
  }
  const left =
    status === "expired" ? null : rate > 0 ? Math.floor(usable / rate) : null; // days of stock left
  const runout = left !== null ? inDays(left) : null;
  const low = status !== "expired" && m.qty <= m.reorder;
  const refill =
    status !== "expired" && (low || (left !== null && left <= LEAD + 7));
  const orderBy = left !== null ? inDays(Math.max(0, left - LEAD)) : null;
  const need =
    rate > 0
      ? Math.max(0, Math.ceil(rate * 30 - usable))
      : Math.max(0, m.reorder * 2 - m.qty);
  // expiry prediction: stock that probably cannot be used up before it expires
  const sellable = rate > 0 ? Math.floor(rate * Math.max(days, 0)) : usable;
  const atRisk =
    status === "expired" || rate === 0 ? 0 : Math.max(0, usable - sellable);
  return {
    days,
    status,
    usable,
    rate,
    left,
    runout,
    low,
    refill,
    orderBy,
    need,
    atRisk,
  };
}
const label = (a) =>
  a.status === "expired"
    ? `Expired ${-a.days} day${a.days === -1 ? "" : "s"} ago`
    : a.status === "week"
      ? `Expires in ${a.days} day${a.days === 1 ? "" : "s"}`
      : a.status === "month"
        ? `Expires in ${a.days} days`
        : "Safe";
const badge = (a) =>
  `<span class="badge b-${a.status}">${a.status === "expired" ? "Expired" : a.status === "week" ? "≤ 7 days" : a.status === "month" ? "≤ 30 days" : "Safe"}</span>`;

function buildAlerts() {
  const out = { expired: [], week: [], month: [], refill: [], risk: [] };
  db.meds.forEach((m) => {
    const a = analyze(m),
      u = m.unit;
    if (a.status === "expired")
      out.expired.push({
        m,
        text: `${m.qty} ${u} expired on ${fmt(m.expiry)}. Remove from dispensing and dispose safely.`,
      });
    else if (a.status === "week")
      out.week.push({
        m,
        text: `Expires in ${a.days} day${a.days === 1 ? "" : "s"} (${fmt(m.expiry)}). Dispense first or return to supplier.`,
      });
    else if (a.status === "month")
      out.month.push({
        m,
        text: `Expires in ${a.days} days (${fmt(m.expiry)}).`,
      });
    if (a.refill)
      out.refill.push({
        m,
        text:
          a.left !== null
            ? `About ${a.left} day${a.left === 1 ? "" : "s"} of stock left (~${a.rate.toFixed(1)} ${u}/day). Order ~${a.need} ${u}${a.left <= LEAD ? " now" : " by " + fmt(a.orderBy)}.`
            : `Low stock: ${m.qty} ${u} (reorder level ${m.reorder}). Suggested order ~${a.need} ${u}.`,
      });
    if (a.atRisk > 0 && a.days <= 90)
      out.risk.push({
        m,
        text: `At the current pace, about ${a.atRisk} ${u} may expire unused. Avoid reordering until this clears.`,
      });
  });
  return out;
}

/* ---------- UI helpers ---------- */
const view = $("#view");
let current = "dashboard",
  editId = null,
  stockId = null,
  delId = null;
const filters = { q: "", cat: "", stock: "", exp: "", sort: "expiry" };

function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove("show"), 2600);
}
function item(cls, m, text, extra = "") {
  return `<div class="item ${cls}"><div><strong>${esc(m.name)}</strong> <small style="display:inline">· batch ${esc(m.batch)}</small><small>${esc(text)}</small></div>${extra}</div>`;
}

function renderBell() {
  const al = buildAlerts();
  const n =
    al.expired.length + al.week.length + al.month.length + al.refill.length;
  const c = $("#bellCount");
  c.textContent = n;
  c.dataset.n = n;
  const sec = (title, cls, arr) =>
    arr.length
      ? `<h3>${title} (${arr.length})</h3>` +
        arr.map((x) => item(cls, x.m, x.text)).join("")
      : "";
  const recent = [...db.moves]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 3)
    .map(
      (x) =>
        `<div class="item info"><div><strong>${esc(x.name)}</strong><small>${x.type === "in" ? "Stock in" : "Stock out"} ${x.qty} · ${esc(x.reason)}</small></div></div>`,
    )
    .join("");
  $("#panel").innerHTML =
    (sec("Expired", "expired", al.expired) +
      sec("Expires within 7 days", "week", al.week) +
      sec("Expires within 30 days", "month", al.month) +
      sec("Refill reminders", "refill", al.refill) ||
      '<div class="empty">No alerts. Everything looks fine.</div>') +
    (recent ? "<h3>Recent updates</h3>" + recent : "");
}

function renderDashboard() {
  const all = db.meds.map((m) => ({ m, a: analyze(m) }));
  const al = buildAlerts();
  const usable = all.reduce((s, x) => s + x.a.usable, 0);
  const cats = {};
  all.forEach(
    (x) => (cats[x.m.category] = (cats[x.m.category] || 0) + x.a.usable),
  );
  const max = Math.max(1, ...Object.values(cats));
  const tier = (title, cls, arr, none) =>
    `<div class="tier"><h3><span class="badge b-${cls === "expired" ? "expired" : cls}">${arr.length}</span>${title}</h3>${arr.length ? arr.map((x) => item(cls, x.m, x.text)).join("") : `<small style="color:var(--mute)">${none}</small>`}</div>`;
  view.innerHTML = `
  <div class="stats">
    <div class="stat"><b>${db.meds.length}</b><span>Medicine types</span></div>
    <div class="stat"><b>${usable}</b><span>Usable units in stock</span></div>
    <div class="stat ${all.filter((x) => x.a.low).length ? "warn" : ""}"><b>${all.filter((x) => x.a.low).length}</b><span>Low / Out of stock</span></div>
    <div class="stat ${al.expired.length ? "bad" : ""}"><b>${al.expired.length}</b><span>Expired</span></div>
    <div class="stat ${al.week.length ? "warn" : ""}"><b>${al.week.length}</b><span>Expire within 7 days</span></div>
    <div class="stat"><b>${al.week.length + al.month.length}</b><span>Expire within 30 days</span></div>
  </div>
  <div class="cols">
    <section class="card"><h2>Expiry alerts</h2>
      ${tier("Expired", "expired", al.expired, "Nothing has expired.")}
      ${tier("Expires within 7 days", "week", al.week, "Nothing expires this week.")}
      ${tier("Expires in 8 to 30 days", "month", al.month, "Nothing else expires this month.")}
      <div class="tier"><h3><span class="badge b-low">${al.risk.length}</span>Expiry prediction</h3>
      ${al.risk.length ? al.risk.map((x) => item("risk", x.m, x.text)).join("") : '<small style="color:var(--mute)">Current stock should be used before it expires.</small>'}</div>
    </section>
    <div style="display:grid;gap:24px;align-content:start">
      <section class="card"><h2>Smart refill reminders</h2>
        ${al.refill.length ? al.refill.map((x) => item("refill", x.m, x.text, `<button class="btn sm" data-stock="${x.m.id}">Stock in</button>`)).join("") : '<small style="color:var(--mute)">No refills needed right now.</small>'}
        <p class="hint">Estimates use the last 30 days of “Dispensed” stock-outs and a ${LEAD}-day delivery time. They are approximate.</p>
      </section>
      <section class="card"><h2>Usable stock by category</h2>
        ${
          Object.entries(cats)
            .map(
              ([c, n]) =>
                `<div class="row"><span>${esc(c)}</span><b>${n}</b></div><div class="bar"><i style="width:${(n / max) * 100}%"></i></div>`,
            )
            .join("") || '<div class="empty">No medicines yet.</div>'
        }
      </section>
    </div>
  </div>`;
}

function renderInventoryTable() {
  const f = filters;
  let rows = db.meds
    .map((m) => ({ m, a: analyze(m) }))
    .filter(({ m, a }) => {
      const q = f.q.trim().toLowerCase();
      if (
        q &&
        ![m.name, m.generic, m.batch, m.category].some((v) =>
          (v || "").toLowerCase().includes(q),
        )
      )
        return false;
      if (f.cat && m.category !== f.cat) return false;
      if (f.exp && a.status !== f.exp) return false;
      if (f.stock === "low" && !a.low) return false;
      if (f.stock === "refill" && !a.refill) return false;
      return true;
    });
  rows.sort((x, y) =>
    f.sort === "name"
      ? x.m.name.localeCompare(y.m.name)
      : f.sort === "qty"
        ? x.m.qty - y.m.qty
        : x.m.expiry.localeCompare(y.m.expiry),
  );

  const wrap = $("#invWrap");
  if (!wrap) return;
  wrap.innerHTML = `<table>
    <thead><tr><th>Medicine</th><th>Category</th><th>Stock</th><th>Expiry</th><th>Estimated run-out</th><th>Actions</th></tr></thead>
    <tbody>${rows
      .map(
        ({ m, a }) => `<tr>
      <td><strong>${esc(m.name)}</strong><small>${esc(m.generic)} · batch ${esc(m.batch)}</small></td>
      <td>${esc(m.category)}</td>
      <td>${a.status === "expired" ? `<s>${m.qty}</s> 0 usable` : m.qty} ${esc(m.unit)}${a.low ? (m.qty === 0 ? ' <span class="badge b-expired">Out of stock</span>' : ' <span class="badge b-low">Low</span>') : ""}<small>Reorder at ${m.reorder}</small></td>
      <td>${fmt(m.expiry)}<small>${badge(a)} ${label(a)}</small></td>
      <td>${a.status === "expired" ? '<small style="color:var(--red)">Expired · not dispensable</small>' : a.left !== null ? `${a.left} day${a.left === 1 ? "" : "s"} (${fmt(a.runout)})<small>~${a.rate.toFixed(1)} ${esc(m.unit)}/day${a.refill ? " · refill suggested: ~" + a.need : ""}</small>` : "<small>Not enough usage data</small>"}</td>
      <td><div class="acts"><button class="btn sm" data-stock="${m.id}">Stock</button><button class="btn sm" data-edit="${m.id}">Edit</button><button class="btn sm" data-del="${m.id}">Delete</button></div></td>
    </tr>`,
      )
      .join("")}</tbody></table>
    ${rows.length ? "" : '<div class="empty">No medicines match. Clear a filter or add a medicine.</div>'}`;

  const csvBtn = $("#csvInv");
  if (csvBtn) {
    csvBtn.onclick = () =>
      csv(
        "meditrack-inventory.csv",
        [
          "Name",
          "Generic",
          "Category",
          "Batch",
          "Quantity",
          "Unit",
          "Reorder level",
          "Expiry",
          "Status",
          "Days left",
          "Est. run-out",
        ],
        rows.map(({ m, a }) => [
          m.name,
          m.generic,
          m.category,
          m.batch,
          m.qty,
          m.unit,
          m.reorder,
          m.expiry,
          a.status,
          a.days,
          a.runout || "",
        ]),
      );
  }
}

function renderInventory() {
  const f = filters;
  const opt = (v, t, cur) =>
    `<option value="${v}" ${cur === v ? "selected" : ""}>${t}</option>`;
  view.innerHTML = `
  <div class="tools">
    <input id="fq" type="search" placeholder="Search name, batch or category" aria-label="Search medicines" value="${esc(f.q)}">
    <select id="fcat" aria-label="Category">${opt("", "All categories", f.cat)}${CATS.map((c) => opt(c, c, f.cat)).join("")}</select>
    <select id="fstock" aria-label="Stock level">${opt("", "Any stock level", f.stock)}${opt("low", "Low / Out of stock", f.stock)}${opt("refill", "Needs refill", f.stock)}</select>
    <select id="fexp" aria-label="Expiry status">${opt("", "Any expiry", f.exp)}${opt("expired", "Expired", f.exp)}${opt("week", "Within 7 days", f.exp)}${opt("month", "Within 30 days", f.exp)}${opt("safe", "Safe", f.exp)}</select>
    <select id="fsort" aria-label="Sort by">${opt("expiry", "Sort: expiry date", f.sort)}${opt("name", "Sort: name", f.sort)}${opt("qty", "Sort: quantity", f.sort)}</select>
    <button class="btn" id="csvInv">Export CSV</button>
  </div>
  <div class="wrap" id="invWrap"></div>`;

  const bind = (id, k, ev = "change") =>
    $(id).addEventListener(ev, (e) => {
      f[k] = e.target.value;
      renderInventoryTable();
    });
  bind("#fq", "q", "input");
  bind("#fcat", "cat");
  bind("#fstock", "stock");
  bind("#fexp", "exp");
  bind("#fsort", "sort");

  renderInventoryTable();
}

function renderHistory() {
  const rows = [...db.moves].sort((a, b) => b.date.localeCompare(a.date));
  view.innerHTML = `<div class="tools"><button class="btn" id="csvMv">Export CSV</button></div>
  <div class="wrap"><table style="min-width:600px"><thead><tr><th>Date</th><th>Medicine</th><th>Type</th><th>Quantity</th><th>Reason</th></tr></thead>
  <tbody>${rows.map((x) => `<tr><td>${new Date(x.date).toLocaleString()}</td><td>${esc(x.name)}</td><td>${x.type === "in" ? "Stock in" : "Stock out"}</td><td>${x.qty}</td><td>${esc(x.reason)}</td></tr>`).join("")}</tbody></table>
  ${rows.length ? "" : '<div class="empty">No stock movements yet.</div>'}</div>`;
  $("#csvMv").onclick = () =>
    csv(
      "meditrack-stock-history.csv",
      ["Date", "Medicine", "Type", "Quantity", "Reason"],
      rows.map((x) => [x.date, x.name, x.type, x.qty, x.reason]),
    );
}

function csv(name, head, rows) {
  const cell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const content =
    "\uFEFF" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const a = Object.assign(document.createElement("a"), {
    href: URL.createObjectURL(blob),
    download: name,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function render() {
  $("#title").textContent = {
    dashboard: "Dashboard",
    inventory: "Inventory",
    history: "Stock history",
  }[current];
  document
    .querySelectorAll(".nav")
    .forEach((b) => b.classList.toggle("on", b.dataset.view === current));
  ({
    dashboard: renderDashboard,
    inventory: renderInventory,
    history: renderHistory,
  })[current]();
  renderBell();
}

/* ---------- actions ---------- */
function openMed(id) {
  editId = id;
  const f = $("#medForm"),
    m = db.meds.find((x) => x.id === id);
  $("#medTitle").textContent = m ? "Edit medicine" : "Add medicine";
  f.reset();
  $("#medErr").textContent = "";
  if (m)
    Object.entries({
      name: m.name,
      generic: m.generic,
      category: m.category,
      batch: m.batch,
      qty: m.qty,
      unit: m.unit,
      reorder: m.reorder,
      maker: m.maker,
      mfg: m.mfg,
      expiry: m.expiry,
      location: m.location,
      notes: m.notes,
    }).forEach(([k, v]) => (f.elements[k].value = v ?? ""));
  $("#medDlg").showModal();
}
function openStock(id) {
  stockId = id;
  const m = db.meds.find((x) => x.id === id);
  if (!m) return;
  $("#stockTitle").textContent = `Update stock: ${m.name}`;
  $("#stockForm").reset();
  $("#stErr").textContent = "";
  fillReasons();
  $("#stockDlg").showModal();
}
function fillReasons() {
  $("#stReason").innerHTML = REASONS[$("#stType").value]
    .map((r) => `<option>${r}</option>`)
    .join("");
}
function addMove(m, type, qty, reason) {
  db.moves.push({
    id: uid(),
    medId: m.id,
    name: m.name,
    type,
    qty,
    reason,
    date: new Date().toISOString(),
  });
  m.updated = new Date().toISOString();
}

$("#medForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target,
    v = Object.fromEntries(new FormData(f)),
    err = $("#medErr");
  const qty = Number(v.qty),
    reorder = Number(v.reorder);
  if (!v.name.trim() || !v.batch.trim() || !v.expiry)
    return (err.textContent =
      "Enter the medicine name, batch number and expiry date.");
  if (
    !Number.isInteger(qty) ||
    qty < 0 ||
    !Number.isInteger(reorder) ||
    reorder < 0
  )
    return (err.textContent =
      "Quantity and reorder level must be whole numbers of 0 or more.");
  if (v.mfg && v.mfg >= v.expiry)
    return (err.textContent =
      "Manufacturing date must be before the expiry date.");
  const data = {
    name: v.name.trim(),
    generic: v.generic.trim(),
    category: v.category,
    batch: v.batch.trim(),
    qty,
    unit: v.unit,
    reorder,
    maker: v.maker.trim(),
    mfg: v.mfg,
    expiry: v.expiry,
    location: v.location.trim(),
    notes: v.notes.trim(),
    updated: new Date().toISOString(),
  };
  const old = db.meds.find((x) => x.id === editId);
  if (old) {
    if (qty !== old.qty)
      addMove(
        old,
        qty > old.qty ? "in" : "out",
        Math.abs(qty - old.qty),
        "Adjustment",
      );
    Object.assign(old, data);
  } else {
    const m = { id: uid(), ...data };
    db.meds.push(m);
    if (qty > 0)
      db.moves.push({
        id: uid(),
        medId: m.id,
        name: m.name,
        type: "in",
        qty,
        reason: "Purchase",
        date: new Date().toISOString(),
      });
  }
  save();
  $("#medDlg").close();
  render();
  toast(old ? "Medicine updated." : "Medicine added.");
});

$("#stType").addEventListener("change", fillReasons);
$("#stockForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target)),
    qty = Number(v.qty),
    m = db.meds.find((x) => x.id === stockId),
    err = $("#stErr");
  if (!m) return;
  if (!Number.isInteger(qty) || qty < 1)
    return (err.textContent = "Enter a whole number of 1 or more.");
  if (v.type === "out" && qty > m.qty)
    return (err.textContent = `Only ${m.qty} ${m.unit} in stock. Stock cannot go below zero.`);
  if (
    v.type === "out" &&
    v.reason === "Dispensed" &&
    analyze(m).status === "expired"
  )
    return (err.textContent =
      "This batch is expired and must not be dispensed. Choose “Disposed” instead.");
  m.qty += v.type === "in" ? qty : -qty;
  addMove(m, v.type, qty, v.reason);
  save();
  $("#stockDlg").close();
  render();
  toast("Stock updated.");
});

$("#delDlg").addEventListener("close", (e) => {
  if (e.target.returnValue === "del") {
    db.meds = db.meds.filter((x) => x.id !== delId);
    save();
    render();
    toast("Medicine deleted.");
  }
  e.target.returnValue = "";
});

document.addEventListener("click", (e) => {
  const t = e.target.closest("button, a");
  const panel = $("#panel");
  if (!e.target.closest(".bell-wrap")) {
    panel.hidden = true;
    $("#bellBtn").setAttribute("aria-expanded", "false");
  }
  if (
    $("#side").classList.contains("open") &&
    !e.target.closest("#side") &&
    !e.target.closest("#menuBtn")
  ) {
    $("#side").classList.remove("open");
  }
  if (!t) return;
  if (t.dataset.close !== undefined) t.closest("dialog").close();
  if (t.dataset.edit) openMed(t.dataset.edit);
  if (t.dataset.stock) openStock(t.dataset.stock);
  if (t.dataset.del) {
    delId = t.dataset.del;
    const m = db.meds.find((x) => x.id === delId);
    if (!m) return;
    $("#delText").textContent =
      `${m.name} (batch ${m.batch}) and its record will be removed. Stock history is kept.`;
    $("#delDlg").showModal();
  }
  if (t.dataset.view) {
    current = t.dataset.view;
    $("#side").classList.remove("open");
    render();
    view.focus();
  }
});
$("#addBtn").onclick = () => openMed(null);
$("#menuBtn").onclick = () => $("#side").classList.toggle("open");
$("#bellBtn").onclick = (e) => {
  e.stopPropagation();
  const p = $("#panel");
  p.hidden = !p.hidden;
  e.currentTarget.setAttribute("aria-expanded", String(!p.hidden));
};
$("#catSel").innerHTML = CATS.map((c) => `<option>${c}</option>`).join("");
const resetBtn = $("#resetDemoBtn");
if (resetBtn) {
  resetBtn.onclick = () => {
    if (confirm("Reset to initial sample medicines and stock history?")) {
      db = seed();
      save();
      render();
      toast("Sample data restored.");
    }
  };
}
render();
setInterval(render, 60 * 60 * 1000); // refresh statuses hourly in case the date rolls over

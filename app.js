"use strict";
/* UAE Property Tracker: a static site; all data comes from data/*.json, built nightly. */

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cache = {};
const get = name => (cache[name] ??= fetch(`data/${name}.json`, { cache: "no-cache" }).then(r => {
  if (!r.ok) throw new Error(`${name}.json: ${r.status}`);
  return r.json();
}));

/* ---------- formatting ---------- */
const fmtAED = v => v == null || !isFinite(v) ? "—" : v >= 1e6 ? (v / 1e6).toFixed(2).replace(/\.?0+$/, "") + "M" : v >= 1e3 ? Math.round(v / 1e3) + "K" : String(Math.round(v));
const fmtN = v => v == null || !isFinite(v) ? "—" : Math.round(v).toLocaleString("en-US");
const fmtPct = (v, d = 1) => v == null || !isFinite(v) ? "—" : v.toFixed(d) + "%";
const fmtSigned = (v, d = 1) => v == null || !isFinite(v) ? "—" : `<span class="${v > 0 ? "pos" : v < 0 ? "neg" : ""}">${v > 0 ? "+" : ""}${v.toFixed(d)}%</span>`;
const bedsLabel = b => b === 0 ? "Studio" : `${b}BR`;
const fmtDate = d => d ? new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—";
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
const info = text => `<span class="info" title="${esc(text)}">i</span>`;
const median = arr => { const s = arr.filter(v => v != null && isFinite(v)).sort((a, b) => a - b); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const GROUPS = { Apartment: ["Apartment", "Penthouse", "Duplex", "Hotel Apartment"], Villa: ["Villa"], Townhouse: ["Townhouse"] };
const groupOf = ptype => (ptype === "Villa" || ptype === "Townhouse") ? "Villa/Townhouse" : "Apartment";

/* ---------- colour coding: always from a buyer's point of view ---------- */
const pill = (text, tone) => `<span class="pill ${tone || ""}">${text}</span>`;
function band(v, [a, b, c, d], highIsGood = true) {
  const t = v < a ? "bad2" : v < b ? "bad" : v < c ? "mid" : v < d ? "good" : "good2";
  return highIsGood ? t : { bad2: "good2", bad: "good", mid: "mid", good: "bad", good2: "bad2" }[t];
}
const ok = v => v != null && isFinite(v);
const netPill = v => ok(v) ? pill(fmtPct(v), band(v, [3, 4.5, 6, 7.5])) : "—";
const grossPill = v => ok(v) ? pill(fmtPct(v), band(v, [4.5, 6, 7.5, 9])) : "—";
const vsPill = v => ok(v) ? pill(`${v > 0 ? "+" : ""}${v.toFixed(0)}%`, band(v, [-15, -5, 5, 15], false)) : "—";
const cutPill = v => ok(v) ? pill(fmtPct(v, 0), band(v, [5, 10, 20, 35])) : "—";
const dropPill = v => v > 0 ? pill(`▼ ${v.toFixed(1)}%`, v >= 10 ? "good2" : "good") : "—";
const tierChip = t => t ? `<span class="tier t-${t.replace(/[^a-z]/gi, "")}">${esc(t)}</span>` : "";
const KEY = `<div class="key"><span class="pill good2">Good for a buyer</span><span class="pill mid">Neutral</span><span class="pill bad2">Bad for a buyer</span></div>`;
const pageHead = (title, sub, extra = "") => `<div class="page-head"><div><h1>${title}</h1>${sub ? `<p class="lede">${sub}</p>` : ""}</div>${extra}</div>`;

/* ---------- settings (assumptions) ---------- */
const DEFAULT_SETTINGS = { vacancy: 5, management: 5, maintenance: 0.3, purchase: "cash", ltv: 80, rate: 4.5, years: 25 };
let settings = Object.assign({}, DEFAULT_SETTINGS, JSON.parse(localStorage.getItem("uae.settings") || "{}"));
const saveSettings = () => localStorage.setItem("uae.settings", JSON.stringify(settings));

/* ---------- watchlist ---------- */
const watch = () => JSON.parse(localStorage.getItem("uae.watch") || "[]");
const isWatched = (kind, id) => watch().some(w => w.kind === kind && w.id === id);
function toggleWatch(kind, l) {
  let w = watch();
  if (w.some(x => x.kind === kind && x.id === l.id)) w = w.filter(x => !(x.kind === kind && x.id === l.id));
  else w.push({ kind, id: l.id, addedPrice: l.price, addedAt: new Date().toISOString().slice(0, 10) });
  localStorage.setItem("uae.watch", JSON.stringify(w));
}
const starHtml = (kind, l) => `<span class="star ${isWatched(kind, l.id) ? "on" : ""}" data-star="${kind}|${l.id}" title="Watch">★</span>`;

/* ---------- listing links: the name opens the listing's page here, "View" its Property Finder page ---------- */
const nameLink = (kind, id, name) => `<a class="nm" href="#/listing/${kind}/${id}">${esc(name)}</a>`;
const linkCol = (of = l => l) => ({ key: "url", label: "Link", val: () => 0, fmt: r => { const l = of(r); return l ? `<a class="pf" href="${esc(l.url)}" target="_blank" rel="noopener" title="Open on Property Finder">View</a>` : "—"; } });

/* ---------- data ---------- */
let META;
const decoded = {};
async function listings(kind) {
  if (decoded[kind]) return decoded[kind];
  const raw = await get(kind === "sale" ? "sales" : "rents");
  const f = Object.fromEntries(raw.fields.map((k, i) => [k, i]));
  const latest = META.snapshots[META.snapshots.length - 1];
  decoded[kind] = raw.rows.map(r => {
    const l = {
      kind, id: r[f.id], city: r[f.city] ? "Abu Dhabi" : "Dubai", community: raw.communities[r[f.community]],
      building: raw.buildings[r[f.building]], ptype: raw.ptypes[r[f.ptype]], beds: r[f.beds], sqft: r[f.sqft],
      furnished: ["Unfurnished", "Furnished", "Part furnished"][r[f.furnished]], offplan: !!r[f.offplan],
      price: r[f.price], firstPrice: r[f.first_price], cuts: r[f.cuts], raises: r[f.raises], firstSeen: r[f.first_seen],
      lastChange: r[f.last_change], removed: r[f.removed], url: "https://www.propertyfinder.ae/en/plp/" + r[f.slug],
      estRent: r[f.est_rent], rentBasis: r[f.rent_basis], rentN: r[f.rent_n], sc: r[f.sc_psf], dupes: r[f.dupes],
      reposts: r[f.reposts], lastSeen: r[f.last_seen], flag: !!r[f.flag],
    };
    l.group = groupOf(l.ptype);
    l.psf = l.sqft ? l.price / l.sqft : null;
    l.drop = l.firstPrice - l.price;
    l.dropPct = l.firstPrice ? 100 * l.drop / l.firstPrice : 0;
    l.dom = daysBetween(l.firstSeen, l.removed || latest);
    return l;
  });
  return decoded[kind];
}
let AREA_IDX;
async function areaIndex() {
  if (AREA_IDX) return AREA_IDX;
  const areas = await get("areas");
  AREA_IDX = new Map(areas.map(a => [`${a.city}|${a.community}|${a.group}|${a.beds}`, a]));
  return AREA_IDX;
}
const areaOf = (l, idx) => idx.get(`${l.city}|${l.community}|${l.group}|${l.beds}`);

/* ---------- money: buying costs and yields ---------- */
function buyingCosts(price, city, offplan) {
  const f = META.fees[city][offplan ? "offplan" : "ready"], m = META.fees[city].mortgage;
  const items = [
    ["Transfer / registration fee", price * f.transfer_pct / 100],
    ["Admin and title deed", f.admin_fixed],
    ["Registration trustee", price >= 500000 ? f.trustee_fixed : f.trustee_fixed_low],
    ["Agent commission (incl. VAT)", price * f.agent_pct / 100],
    ["Developer NOC", f.noc_fixed],
  ];
  if (settings.purchase === "mortgage") {
    const loan = price * settings.ltv / 100;
    items.push(["Mortgage registration", loan * m.registration_pct / 100 + m.registration_fixed],
               ["Bank valuation", m.valuation_fixed], ["Bank arrangement fee", loan * m.arrangement_pct / 100]);
  }
  const list = items.filter(i => i[1] > 0);
  return { items: list, total: list.reduce((s, i) => s + i[1], 0) };
}
function yields(price, rent, sqft, sc, city, offplan) {
  if (!price || !rent) return {};
  const costs = buyingCosts(price, city, offplan).total;
  const running = (sc || 0) * (sqft || 0) + rent * settings.management / 100 + price * settings.maintenance / 100;
  const income = rent * (1 - settings.vacancy / 100) - running;
  const out = { gross: 100 * rent / price, net: 100 * income / (price + costs), income, running, costs };
  if (settings.purchase === "mortgage") {
    const loan = price * settings.ltv / 100, r = settings.rate / 1200, n = settings.years * 12;
    const pay = r ? loan * r / (1 - Math.pow(1 + r, -n)) * 12 : loan / settings.years;
    out.debt = pay;
    out.cash = price - loan + costs;
    out.coc = 100 * (income - pay) / out.cash;
  }
  return out;
}
const yOf = l => yields(l.price, l.estRent, l.sqft, l.sc, l.city, l.offplan);

/* ---------- table ---------- */
function table(host, { cols, rows, sortKey, asc = false, pageSize = 50, onRow, empty = "Nothing matches these filters." }) {
  let page = 0;
  const render = () => {
    const col = cols.find(c => c.key === sortKey);
    const sorted = col ? [...rows].sort((a, b) => {
      const va = col.val ? col.val(a) : a[col.key], vb = col.val ? col.val(b) : b[col.key];
      if (va == null) return 1; if (vb == null) return -1;
      return (va < vb ? -1 : va > vb ? 1 : 0) * (asc ? 1 : -1);
    }) : rows;
    const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
    page = Math.min(page, pages - 1);
    const slice = sorted.slice(page * pageSize, page * pageSize + pageSize);
    host.innerHTML = !rows.length ? `<div class="empty">${empty}</div>` : `
      <div class="tbl-wrap"><table><thead><tr>${cols.map(c => `<th data-k="${c.key}" class="${c.l ? "l" : ""} ${c.key === sortKey ? "sorted" + (asc ? " asc" : "") : ""}">${c.label}${c.info ? info(c.info) : ""}</th>`).join("")}</tr></thead>
      <tbody>${slice.map((r, i) => `<tr class="${onRow ? "click" : ""}" data-i="${i}">${cols.map(c => `<td class="${c.l ? "l" : ""}">${c.fmt ? c.fmt(r) : esc(r[c.key])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
      <div class="pager">${fmtN(sorted.length)} rows ${pages > 1 ? `· page ${page + 1} of ${pages} <button class="ghost" data-p="-1">Previous</button><button class="ghost" data-p="1">Next</button>` : ""}</div>`;
    host.querySelectorAll("th").forEach(th => th.onclick = () => {
      const k = th.dataset.k; if (k === sortKey) asc = !asc; else { sortKey = k; asc = false; } render();
    });
    host.querySelectorAll("[data-p]").forEach(b => b.onclick = () => { page = Math.max(0, Math.min(pages - 1, page + +b.dataset.p)); render(); });
    host.querySelectorAll("tbody tr").forEach(tr => tr.onclick = e => {
      const r = slice[+tr.dataset.i];
      const star = e.target.closest("[data-star]");
      if (star) { const [kind] = star.dataset.star.split("|"); toggleWatch(kind, r); star.classList.toggle("on"); return; }
      if (e.target.closest("a")) return;
      onRow && onRow(r);
    });
  };
  render();
}

/* ---------- chart (plain SVG) ---------- */
const COLORS = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)"];
function lineChart(series, { height = 200, yfmt = v => v.toFixed(0), monthly = false, min = 1 } = {}) {
  series = series.filter(s => s.points.length);
  if (!series.length || Math.max(...series.map(s => s.points.length)) < min)
    return `<div class="empty">The line starts once there are ${min} snapshots. ${series.length ? `Now: ${series.map(s => `${esc(s.name)} ${yfmt(s.points[s.points.length - 1][1])}`).join(", ")}.` : ""}</div>`;
  const W = 640, H = height, L = 52, R = 12, T = 10, B = 24;
  const tx = d => new Date(monthly ? d + "-01" : d).getTime();
  const xs = series.flatMap(s => s.points.map(p => tx(p[0]))), ys = series.flatMap(s => s.points.map(p => p[1]));
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  if (x0 === x1) { x0 -= 864e5 * 3; x1 += 864e5 * 3; }
  const pad = (y1 - y0) * 0.1 || Math.abs(y1) * 0.05 || 1; y0 -= pad; y1 += pad;
  const X = t => L + (W - L - R) * (t - x0) / (x1 - x0), Y = v => T + (H - T - B) * (1 - (v - y0) / (y1 - y0));
  const yt = [0, 1, 2, 3].map(i => y0 + (y1 - y0) * i / 3);
  const xt = [x0, (x0 + x1) / 2, x1];
  const lab = t => new Date(t).toLocaleDateString("en-GB", monthly ? { month: "short", year: "2-digit" } : { day: "numeric", month: "short" });
  const paths = series.map((s, i) => {
    const pts = s.points.map(p => `${X(tx(p[0])).toFixed(1)},${Y(p[1]).toFixed(1)}`);
    const dots = s.points.length < 30 ? s.points.map(p => `<circle cx="${X(tx(p[0])).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="2.5" fill="${COLORS[i % 5]}"><title>${esc(s.name)} ${p[0]}: ${yfmt(p[1])}</title></circle>`).join("") : "";
    const fill = series.length === 1 ? `<polygon fill="${COLORS[i % 5]}" opacity=".08" points="${X(tx(s.points[0][0])).toFixed(1)},${H - B} ${pts.join(" ")} ${X(tx(s.points[s.points.length - 1][0])).toFixed(1)},${H - B}"/>` : "";
    return `${fill}<polyline fill="none" stroke="${COLORS[i % 5]}" stroke-width="2.2" stroke-linejoin="round" points="${pts.join(" ")}"/>${dots}`;
  }).join("");
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img">
    ${yt.map(v => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" font-size="11" fill="var(--muted)">${yfmt(v)}</text>`).join("")}
    ${xt.map(t => `<text x="${X(t)}" y="${H - 6}" text-anchor="middle" font-size="11" fill="var(--muted)">${lab(t)}</text>`).join("")}
    ${paths}</svg>
    <div class="legend">${series.map((s, i) => `<span><i style="background:${COLORS[i % 5]}"></i>${esc(s.name)}</span>`).join("")}</div></div>`;
}

/* ---------- shared filter bar ---------- */
function filterBar(host, fields, state, onChange) {
  host.innerHTML = fields.map(f => {
    if (f.type === "seg") return `<label>${f.label}<span class="seg" data-f="${f.key}">${f.options.map(([v, t]) => `<button data-v="${v}" class="${String(state[f.key]) === String(v) ? "on" : ""}">${t}</button>`).join("")}</span></label>`;
    if (f.type === "select") return `<label>${f.label}<select data-f="${f.key}">${f.options.map(([v, t]) => `<option value="${esc(v)}" ${String(state[f.key]) === String(v) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
    if (f.type === "check") return `<label>${f.label}<input type="checkbox" data-f="${f.key}" ${state[f.key] ? "checked" : ""}></label>`;
    return `<label>${f.label}<input type="number" data-f="${f.key}" value="${state[f.key] ?? ""}" step="${f.step || 1}"></label>`;
  }).join("");
  host.querySelectorAll(".seg").forEach(seg => seg.querySelectorAll("button").forEach(b => b.onclick = () => {
    state[seg.dataset.f] = b.dataset.v; seg.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); onChange();
  }));
  host.querySelectorAll("select,input").forEach(el => el.onchange = () => {
    const k = el.dataset.f;
    state[k] = el.type === "checkbox" ? el.checked : el.type === "number" ? (el.value === "" ? null : +el.value) : el.value;
    onChange();
  });
}
const CITY_OPTS = [["Dubai", "Dubai"], ["Abu Dhabi", "Abu Dhabi"]];
const GROUP_OPTS = [["All", "All homes"], ["Apartment", "Apartments"], ["Villa", "Villas"], ["Townhouse", "Townhouses"]];
const BEDS_OPTS = [["All", "Any"], ["0", "Studio"], ["1", "1BR"], ["2", "2BR"], ["3", "3BR"], ["4", "4BR"]];
const matchGroup = (l, g) => g === "All" || GROUPS[g].includes(l.ptype);
const TIER_OPTS = [["All", "All types"], ["Prime", "Prime"], ["Established", "Established"], ["Mid-Tier", "Mid-Tier"], ["Peripheral", "Peripheral"]];
const communityOpts = (rows, city, keep = () => true) => [["All", "All areas"], ...[...new Set(rows.filter(l => l.city === city && keep(l)).map(l => l.community))].sort().map(c => [c, c])];

/* ---------- views ---------- */
const views = {};

function gauge(v, label) {
  if (!v) return `<div class="gauge off"><div class="g-head"><span>${label}</span><b>Waiting for data</b></div>
    <div class="g-bar"><span class="g-mark" style="left:50%"></span></div>
    <div class="g-ends"><span>Buyers</span><span>Sellers</span></div>
    <p class="g-note">Shows once two listing snapshots can be compared.</p></div>`;
  const counted = v.votes.filter(x => x.favours);
  const score = counted.length ? (counted.filter(x => x.favours === "sellers").length - counted.filter(x => x.favours === "buyers").length) / v.votes.length : 0;
  const pos = 50 + 45 * score;
  const tone = v.side === "Buyers" ? "good" : v.side === "Sellers" ? "bad" : "mid";
  return `<div class="gauge"><div class="g-head"><span>${label}</span><b class="${tone}">${v.side === "Balanced" ? "Balanced" : v.side + " in control"}</b></div>
    <div class="g-bar"><span class="g-mark" style="left:${pos}%"></span></div>
    <div class="g-ends"><span>Buyers</span><span>Sellers</span></div>
    <details><summary>Why</summary><ul class="votes">${v.votes.map(x => `<li><span>${x.signal}</span><span>${esc(x.value)} ${x.favours ? pill(x.favours === "buyers" ? "buyers" : "sellers", x.favours === "buyers" ? "good" : "bad") : pill("neutral", "mid")}</span></li>`).join("")}</ul>
    <p class="g-note">Change between ${fmtDate(META.snapshots[META.snapshots.length - 2])} and ${fmtDate(v.date)}.</p></details></div>`;
}

views.pulse = async main => {
  const [pulse, areas, txns] = await Promise.all([get("pulse"), get("areas"), get("transactions")]);
  const all = city => areas.find(x => x.city === city && x.community === "All" && x.group === "All" && x.beds === "All") || {};
  const stat = (k, v, s = "", tone = "") => `<div class="stat"><div class="k">${k}</div><div class="v ${tone}">${v}</div>${s ? `<div class="s">${s}</div>` : ""}</div>`;
  const city = c => {
    const a = all(c);
    return `<section class="city-panel">
      <h2 class="city-name">${c}</h2>
      <div class="gauges">${gauge(pulse.verdicts[`sale|${c}|All`], "Sales")}${gauge(pulse.verdicts[`rent|${c}|All`], "Rentals")}</div>
      <div class="stats">
        ${stat("Homes for sale", fmtN(a.n_sale))}
        ${stat("Median price", `<small>AED</small>${fmtAED(a.sale_med)}`, `${fmtN(a.psf_med)} per sqft`)}
        ${stat("Median rent", `<small>AED</small>${fmtAED(a.rent_med)}`, `a year, ${fmtN(a.n_rent)} listed`)}
        ${stat("Net yield", fmtPct(a.ny_med), `median, gross ${fmtPct(a.gy_med)}`)}
      </div>
      <a class="more" href="#/areas" onclick="(views.areas.state ??= {city:'Dubai',group:'All',beds:'All'}).city='${c}'">Compare ${c} areas</a>
    </section>`;
  };
  const ser = (key, field, name) => ({ name, points: (pulse.series[key] || []).filter(p => p[field] != null).map(p => [p.date, p[field]]) });
  const tx = (key, i, name) => ({ name, points: (txns[key] || []).filter(r => r[i] != null).map(r => [r[0], r[i]]) });
  main.innerHTML = `${pageHead("Market Pulse", "Who has the upper hand in Dubai and Abu Dhabi, from asking prices, price cuts and how fast listings go.")}
    <div class="cities">${city("Dubai")}${city("Abu Dhabi")}</div>
    <h2 class="section">Trends</h2>
    <div class="grid g2">
      <div class="panel"><h3>Asking prices ${info("The same listings compared from one snapshot to the next (median change), chained. 100 = first snapshot, so the mix of homes on offer doesn't move it.")}</h3>
        ${lineChart([ser("sale|Dubai|All", "index", "Dubai sales"), ser("sale|Abu Dhabi|All", "index", "Abu Dhabi sales"), ser("rent|Dubai|All", "index", "Dubai rents"), ser("rent|Abu Dhabi|All", "index", "Abu Dhabi rents")], { yfmt: v => v.toFixed(1), min: 2 })}</div>
      <div class="panel"><h3>Listings on the market</h3>
        ${lineChart([ser("sale|Dubai|All", "n", "Dubai for sale"), ser("rent|Dubai|All", "n", "Dubai for rent"), ser("sale|Abu Dhabi|All", "n", "Abu Dhabi for sale"), ser("rent|Abu Dhabi|All", "n", "Abu Dhabi for rent")], { yfmt: fmtN, min: 2 })}</div>
      <div class="panel"><h3>Share of listings cut ${info("Of the listings in both snapshots, the share whose price went down.")}</h3>
        ${lineChart([ser("sale|Dubai|All", "cut_share", "Dubai sales"), ser("sale|Abu Dhabi|All", "cut_share", "Abu Dhabi sales"), ser("rent|Dubai|All", "cut_share", "Dubai rents")], { yfmt: v => v.toFixed(1) + "%", min: 2 })}</div>
      <div class="panel"><h3>Dubai actual sale prices ${info("Registered sales from the Dubai Land Department: median AED per sqft by month.")}</h3>
        ${META.transactions.sale ? lineChart([tx("sale|Dubai|All|Apartment", 3, "Apartments"), tx("sale|Dubai|All|Villa/Townhouse", 3, "Villas and townhouses")], { yfmt: fmtN, monthly: true }) : `<div class="empty">Save a Dubai Land Department export in the inbox to add actual sale prices.</div>`}</div>
    </div>`;
};

views.areas = async (main, st = views.areas.state ??= { city: "Dubai", group: "All", beds: "All" }) => {
  const areas = await get("areas");
  main.innerHTML = `${pageHead("Areas", "Asking prices, rents and yields by community. Pick an area to see its buildings.", KEY)}<div class="filters" id="f"></div><div class="panel flush" id="t"></div>`;
  const groupKey = g => g === "All" ? "All" : g === "Apartment" ? "Apartment" : "Villa/Townhouse";
  const draw = () => {
    const rows = areas.filter(a => a.city === st.city && a.community !== "All" && a.group === groupKey(st.group)
      && String(a.beds) === st.beds && (a.n_sale + a.n_rent >= 5 || a.txn_n >= 5));
    rows.forEach(a => a.gap = a.psf_med && a.txn_psf_med ? 100 * (a.psf_med / a.txn_psf_med - 1) : null);
    table($("#t"), {
      rows, sortKey: "n_sale", onRow: a => location.hash = `#/area/${encodeURIComponent(a.city)}/${encodeURIComponent(a.community)}`,
      cols: [
        { key: "community", label: "Area", l: true, fmt: a => `<b>${esc(a.community)}</b> ${tierChip(a.tier)}` },
        { key: "n_sale", label: "For sale", fmt: a => fmtN(a.n_sale) },
        { key: "sale_med", label: "Median price", fmt: a => `${fmtAED(a.sale_med)}<span class="sub">${fmtAED(a.sale_p25)}–${fmtAED(a.sale_p75)}</span>`, info: "Middle asking price; below it, the range of the middle half of listings." },
        { key: "psf_med", label: "AED/sqft", fmt: a => `${fmtN(a.psf_med)}<span class="sub">${fmtN(a.psf_p25)}–${fmtN(a.psf_p75)}</span>` },
        { key: "n_rent", label: "For rent", fmt: a => fmtN(a.n_rent) },
        { key: "rent_med", label: "Median rent", fmt: a => `${fmtAED(a.rent_med)}<span class="sub">${fmtAED(a.rent_p25)}–${fmtAED(a.rent_p75)}</span>` },
        { key: "gy_med", label: "Gross yield", fmt: a => grossPill(a.gy_med) },
        { key: "ny_med", label: "Net yield", fmt: a => netPill(a.ny_med), info: "After service charge, vacancy, management, maintenance and buying costs (default assumptions)." },
        { key: "sc_psf", label: "Service chg", fmt: a => a.sc_psf ? a.sc_psf + "/sqft" : "—", info: "Estimated AED per sqft per year." },
        { key: "cut_share", label: "Cut", fmt: a => cutPill(a.cut_share), info: "Share of listings priced below their first asking price." },
        { key: "dom_med", label: "Days listed", fmt: a => fmtN(a.dom_med) },
        { key: "txn_psf_med", label: "Sold AED/sqft", fmt: a => a.txn_n ? `${fmtN(a.txn_psf_med)}<span class="sub">${a.txn_n} sales</span>` : "—", info: "Median of actual registered sales in the last 3 months (Dubai Land Department)." },
        { key: "gap", label: "Asking vs sold", fmt: a => vsPill(a.gap), info: "How far asking prices sit above actual sale prices. A wide gap means sellers are asking more than buyers pay." },
      ],
    });
  };
  filterBar($("#f"), [
    { type: "seg", key: "city", label: "City", options: CITY_OPTS },
    { type: "select", key: "group", label: "Type", options: GROUP_OPTS },
    { type: "select", key: "beds", label: "Bedrooms", options: BEDS_OPTS },
  ], st, draw);
  draw();
};

views.area = async (main, city, community) => {
  city = decodeURIComponent(city); community = decodeURIComponent(community);
  const [sales, rents, idx] = await Promise.all([listings("sale"), listings("rent"), areaIndex()]);
  const st = { group: "All", beds: "All" };
  main.innerHTML = `<a class="back" href="#/areas">Back to areas</a>${pageHead(`${esc(community)} <span class="muted">${esc(city)}</span>`, "", KEY)}
    <div class="filters" id="f"></div>
    <div class="stats boxed" id="stats"></div>
    <div class="panel"><h2>Buildings</h2><div id="b"></div></div>
    <div class="panel"><h2>Listings for Sale</h2><div id="l"></div></div>`;
  const draw = () => {
    const ok = l => l.city === city && l.community === community && !l.removed && !l.flag && matchGroup(l, st.group) && (st.beds === "All" || l.beds === +st.beds);
    const S = sales.filter(ok), Rn = rents.filter(ok);
    const a = idx.get(`${city}|${community}|${st.group === "All" ? "All" : st.group === "Apartment" ? "Apartment" : "Villa/Townhouse"}|${st.beds}`) || {};
    $("#stats").innerHTML = [["For sale", fmtN(S.length)], ["Median price", fmtAED(median(S.map(l => l.price)))], ["Median AED/sqft", fmtN(median(S.map(l => l.psf)))],
      ["For rent", fmtN(Rn.length)], ["Median rent", fmtAED(median(Rn.map(l => l.price)))], ["Median net yield", fmtPct(median(S.map(l => yOf(l).net)))],
      ["Actual sales (3 mo)", a.txn_n ? `${fmtN(a.txn_psf_med)}/sqft` : "—"]]
      .map(([k, v]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div></div>`).join("");
    const by = new Map();
    for (const l of S) { const k = l.building || "(no building)"; (by.get(k) || by.set(k, { s: [], r: [] }).get(k)).s.push(l); }
    for (const l of Rn) { const k = l.building || "(no building)"; (by.get(k) || by.set(k, { s: [], r: [] }).get(k)).r.push(l); }
    const rows = [...by].map(([b, v]) => {
      const mp = median(v.s.map(l => l.price)), mr = median(v.r.filter(l => l.price).map(l => l.price));
      return { building: b, ns: v.s.length, nr: v.r.length, price: mp, psf: median(v.s.map(l => l.psf)), rent: mr,
        gy: mp && mr && v.r.length >= 2 ? 100 * mr / mp : null, cut: v.s.length ? 100 * v.s.filter(l => l.dropPct > 0).length / v.s.length : null };
    });
    table($("#b"), { rows, sortKey: "ns", pageSize: 15, cols: [
      { key: "building", label: "Building", l: true }, { key: "ns", label: "For sale" },
      { key: "price", label: "Median price", fmt: r => fmtAED(r.price) }, { key: "psf", label: "AED/sqft", fmt: r => fmtN(r.psf) },
      { key: "nr", label: "For rent" }, { key: "rent", label: "Median rent", fmt: r => fmtAED(r.rent) },
      { key: "gy", label: "Gross yield", fmt: r => grossPill(r.gy), info: "Median rent ÷ median price in this building, same filters. Mixes unit sizes: use as a guide." },
      { key: "cut", label: "Cut", fmt: r => cutPill(r.cut) }] });
    listingTable($("#l"), S, "sale", "invest", idx, "dropPct");
  };
  filterBar($("#f"), [{ type: "select", key: "group", label: "Type", options: GROUP_OPTS }, { type: "select", key: "beds", label: "Bedrooms", options: BEDS_OPTS }], st, draw);
  draw();
};

function listingTable(host, rows, kind, mode, idx, sortKey = "price", empty) {
  const vsArea = l => { const a = areaOf(l, idx); return a && a.psf_med && l.psf ? 100 * (l.psf / a.psf_med - 1) : null; };
  const vsRent = l => { const a = areaOf(l, idx); return a && a.rent_med ? 100 * (l.price / a.rent_med - 1) : null; };
  const cols = [
    { key: "star", label: "", fmt: l => starHtml(kind, l), val: () => 0 },
    { key: "building", label: "Building", l: true, fmt: l => `${nameLink(kind, l.id, l.building || l.community)}${l.offplan ? ' <span class="tag off">Off-plan</span>' : ""}${l.removed ? ' <span class="tag gone">Taken down</span>' : ""}<span class="sub">${esc(l.community)}, ${esc(l.ptype.toLowerCase())}, ${l.furnished.toLowerCase()}</span>` },
    linkCol(),
    { key: "beds", label: "Beds", fmt: l => bedsLabel(l.beds) },
    { key: "sqft", label: "Sqft", fmt: l => fmtN(l.sqft) },
    { key: "price", label: kind === "sale" ? "Price" : "Rent / yr", fmt: l => fmtAED(l.price) },
    { key: "psf", label: "AED/sqft", fmt: l => fmtN(l.psf) },
    kind === "sale" ? { key: "vs", label: "vs area", val: vsArea, fmt: l => vsPill(vsArea(l)), info: "AED/sqft compared with the median for this area, type and bedrooms. Negative = cheaper." }
      : { key: "vs", label: "vs area", val: vsRent, fmt: l => vsPill(vsRent(l)), info: "Rent compared with the area median for the same type and bedrooms." },
  ];
  if (kind === "sale" && mode === "invest") cols.push(
    { key: "estRent", label: "Est. rent", fmt: l => l.estRent ? `${fmtAED(l.estRent)}<span class="sub">${l.rentBasis === "b" ? "building" : "area"}, ${l.rentN}</span>` : "—", info: "Median asking rent for the same bedrooms in the same building (3+ listings), else in the same area from homes of a similar size. Left blank when it would mean a gross yield over 12%, which points to a bad match." },
    { key: "gross", label: "Gross", val: l => yOf(l).gross, fmt: l => grossPill(yOf(l).gross) },
    { key: "net", label: "Net", val: l => yOf(l).net, fmt: l => netPill(yOf(l).net), info: "Your assumptions apply (see Assumptions)." });
  cols.push(
    { key: "dropPct", label: "Drop", fmt: l => l.dropPct > 0 ? `${dropPill(l.dropPct)}<span class="sub">${l.cuts} cut${l.cuts === 1 ? "" : "s"}</span>` : "—" },
    { key: "dom", label: "Days listed", fmt: l => fmtN(l.dom) });
  table(host, { rows, cols, sortKey, empty, onRow: l => location.hash = `#/listing/${kind}/${l.id}` });
}

views.find = async (main, st = views.find.state ??= { mode: "invest", kind: "sale", city: "Dubai", community: "All", group: "All", beds: "All", status: "all", min: null, max: null, minNet: null, furnished: "any" }) => {
  const idx = await areaIndex();
  main.innerHTML = `${pageHead("Find a Property", "Every listing, with how its price compares with the area and what it could earn.", KEY)}<div class="filters" id="f"></div><div class="panel flush" id="t"><p class="empty">Loading listings…</p></div>`;
  const draw = async () => {
    const rows = await listings(st.kind);
    const fields = [
      { type: "seg", key: "mode", label: "For", options: [["invest", "Investment"], ["live", "Living in"]] },
      { type: "seg", key: "kind", label: "Listings", options: [["sale", "For sale"], ["rent", "For rent"]] },
      { type: "seg", key: "city", label: "City", options: CITY_OPTS },
      { type: "select", key: "community", label: "Area", options: communityOpts(rows, st.city) },
      { type: "select", key: "group", label: "Type", options: GROUP_OPTS },
      { type: "select", key: "beds", label: "Bedrooms", options: BEDS_OPTS },
      { type: "select", key: "status", label: "Status", options: [["all", "Ready and off-plan"], ["ready", "Ready"], ["offplan", "Off-plan"]] },
      { type: "select", key: "furnished", label: "Furnishing", options: [["any", "Any"], ["Unfurnished", "Unfurnished"], ["Furnished", "Furnished"]] },
      { type: "num", key: "min", label: "Min price" }, { type: "num", key: "max", label: "Max price" },
    ];
    if (st.mode === "invest" && st.kind === "sale") fields.push({ type: "num", key: "minNet", label: "Min net yield %", step: 0.5 });
    filterBar($("#f"), fields, st, draw);
    const out = rows.filter(l => !l.removed && !l.flag && l.city === st.city && (st.community === "All" || l.community === st.community)
      && matchGroup(l, st.group) && (st.beds === "All" || l.beds === +st.beds)
      && (st.status === "all" || (st.status === "offplan") === l.offplan) && (st.furnished === "any" || l.furnished === st.furnished)
      && (st.min == null || l.price >= st.min) && (st.max == null || l.price <= st.max)
      && (st.minNet == null || st.mode !== "invest" || st.kind !== "sale" || (yOf(l).net ?? -99) >= st.minNet));
    listingTable($("#t"), out, st.kind, st.mode, idx, st.mode === "invest" && st.kind === "sale" ? "net" : "price");
  };
  draw();
};

views.deals = async (main, st = views.deals.state ??= { kind: "sale", city: "Dubai", community: "All", group: "All", beds: "All", tier: "All", min: null, max: null, minDrop: 5, minCuts: 1, gone: false }) => {
  const idx = await areaIndex();
  const tiers = new Map([...idx.values()].map(a => [`${a.city}|${a.community}`, a.tier]));
  const inTier = l => st.tier === "All" || (tiers.get(`${l.city}|${l.community}`) ?? "Mid-Tier") === st.tier;
  main.innerHTML = `${pageHead("Deals", "Listings whose asking price has come down since they were first seen, including the same unit reposted for less.", KEY)}<div class="filters" id="f"></div><div class="panel flush" id="t"></div>`;
  const draw = async () => {
    const rows = await listings(st.kind);
    const areaOpts = communityOpts(rows, st.city, inTier);
    if (!areaOpts.some(([v]) => v === st.community)) st.community = "All";     // the area chosen isn't in this city or type
    filterBar($("#f"), [
      { type: "seg", key: "kind", label: "Listings", options: [["sale", "For sale"], ["rent", "For rent"]] },
      { type: "seg", key: "city", label: "City", options: CITY_OPTS },
      { type: "select", key: "community", label: "Area", options: areaOpts },
      { type: "select", key: "tier", label: "Area type", options: TIER_OPTS },
      { type: "select", key: "group", label: "Type", options: GROUP_OPTS },
      { type: "select", key: "beds", label: "Bedrooms", options: BEDS_OPTS },
      { type: "num", key: "min", label: "Min price" }, { type: "num", key: "max", label: "Max price" },
      { type: "num", key: "minDrop", label: "Min drop %", step: 1 },
      { type: "num", key: "minCuts", label: "Min cuts" },
      { type: "check", key: "gone", label: "Include taken down" },
    ], st, draw);
    const out = rows.filter(l => !l.flag && l.city === st.city && (st.community === "All" || l.community === st.community) && inTier(l) && matchGroup(l, st.group)
      && (st.min == null || l.price >= st.min) && (st.max == null || l.price <= st.max)
      && (st.beds === "All" || l.beds === +st.beds) && l.dropPct >= (st.minDrop || 0.01) && l.cuts >= (st.minCuts || 0) && (st.gone || !l.removed));
    const best = new Map();     // one row per unit when several agents list it: the cheapest
    for (const l of out) {
      const k = l.building ? `${l.building}|${l.beds}|${Math.round(l.sqft || 0)}|${l.firstPrice}` : l.id;
      if (!best.has(k) || l.price < best.get(k).price) best.set(k, l);
    }
    const vsArea = l => { const a = areaOf(l, idx); return a && a.psf_med && l.psf ? 100 * (l.psf / a.psf_med - 1) : null; };
    table($("#t"), {
      rows: [...best.values()], sortKey: "dropPct", onRow: l => location.hash = `#/listing/${st.kind}/${l.id}`,
      empty: META.snapshots.length < 2 ? "Price drops appear once there are two listing snapshots to compare." : "No listings match these filters.",
      cols: [
        { key: "star", label: "", fmt: l => starHtml(st.kind, l), val: () => 0 },
        { key: "building", label: "Building", l: true, fmt: l => `${nameLink(st.kind, l.id, l.building || l.community)}${l.removed ? ' <span class="tag gone">Taken down</span>' : ""}<span class="sub">${esc(l.community)}, ${esc(l.ptype)}</span>` },
        linkCol(),
        { key: "beds", label: "Beds", fmt: l => bedsLabel(l.beds) },
        { key: "sqft", label: "Sqft", fmt: l => fmtN(l.sqft) },
        { key: "firstPrice", label: "First asked", fmt: l => fmtAED(l.firstPrice) },
        { key: "price", label: "Now", fmt: l => fmtAED(l.price) },
        { key: "drop", label: "Drop AED", fmt: l => fmtAED(l.drop) },
        { key: "dropPct", label: "Drop %", fmt: l => dropPill(l.dropPct) },
        { key: "cuts", label: "Cuts", info: "Number of price reductions, counting a repost at a lower price as one." },
        { key: "reposts", label: "Reposts", info: "Times the same unit was taken down and listed again." },
        { key: "dom", label: "Days listed", fmt: l => fmtN(l.dom) },
        { key: "lastChange", label: "Last cut", fmt: l => fmtDate(l.lastChange) },
        ...(st.kind === "sale" ? [{ key: "vs", label: "vs area", val: vsArea, fmt: l => vsPill(vsArea(l)), info: "AED/sqft vs the area median for the same type and bedrooms." },
          { key: "net", label: "Net yield", val: l => yOf(l).net, fmt: l => netPill(yOf(l).net) }] : []),
      ],
    });
  };
  draw();
};

views.listing = async (main, kind, id) => {
  const [rows, idx, hist] = await Promise.all([listings(kind), areaIndex(), get("history")]);
  const l = rows.find(x => x.id === id);
  if (!l) { main.innerHTML = `<div class="empty">This listing is no longer in the data.</div>`; return; }
  const a = areaOf(l, idx) || {};
  const h = hist[id] || [[l.firstSeen, l.firstPrice], ...(l.firstPrice !== l.price ? [[l.lastChange || l.lastSeen, l.price]] : [])];
  const rents = kind === "sale" ? (await listings("rent")).filter(r => !r.removed && !r.flag && r.city === l.city && r.beds === l.beds && r.group === l.group
    && (l.building ? r.building === l.building : r.community === l.community)) : [];
  const same = rows.filter(r => r !== l && !r.removed && !r.flag && r.city === l.city && r.building && r.building === l.building && r.beds === l.beds);
  main.innerHTML = `<a class="back" href="javascript:history.back()">Back</a>
    <div class="page-head"><div><h1>${esc(l.building || l.community)} ${starHtml(kind, l)}</h1>
      <p class="lede">${bedsLabel(l.beds)} ${esc(l.ptype.toLowerCase())} ${kind === "sale" ? "for sale" : "for rent"} in ${esc(l.community)}, ${l.city} ${tierChip(a.tier)}</p></div>
      <div class="price-tag"><div class="v">AED ${fmtN(l.price)}</div><div class="s">${kind === "rent" ? "a year" : `${fmtN(l.psf)} per sqft`} ${l.dropPct > 0 ? dropPill(l.dropPct) : ""}</div>
      <a class="btn" href="${esc(l.url)}" target="_blank" rel="noopener">View on Property Finder</a></div></div>
    ${l.flag ? `<div class="panel warn">This price looks wrong for its area and size (a typo or a rent posted as a sale), so it is left out of averages, yields and deals.</div>` : ""}
    <div class="grid g2">
      <div class="panel"><h2>Details</h2><div class="kv">
        <div>${kind === "sale" ? "Asking price" : "Asking rent"}</div><div><b>AED ${fmtN(l.price)}</b>${kind === "rent" ? " a year" : ""}</div>
        <div>First asked</div><div>AED ${fmtN(l.firstPrice)} on ${fmtDate(l.firstSeen)}${l.dropPct > 0 ? ` <span class="neg">(−${l.dropPct.toFixed(1)}%, ${l.cuts} cut${l.cuts === 1 ? "" : "s"})</span>` : ""}</div>
        <div>Area</div><div><a href="#/area/${encodeURIComponent(l.city)}/${encodeURIComponent(l.community)}">${esc(l.community)}</a>, ${l.city}</div>
        <div>Size</div><div>${fmtN(l.sqft)} sqft · AED ${fmtN(l.psf)}/sqft ${a.psf_med && kind === "sale" ? `(area median ${fmtN(a.psf_med)})` : ""}</div>
        <div>Status</div><div>${l.offplan ? "Off-plan" : "Ready"} · ${l.furnished}${l.removed ? ` · <span class="tag gone">Taken down ${fmtDate(l.removed)}</span>` : ""}</div>
        <div>On the market</div><div>${fmtN(l.dom)} days${l.reposts ? ` · reposted ${l.reposts}×` : ""}${l.dupes ? ` · also listed ${l.dupes} more time${l.dupes > 1 ? "s" : ""} by other agents` : ""}</div>
        <div>Last seen</div><div>${fmtDate(l.lastSeen)}</div>
      </div></div>
      <div class="panel"><h2>Price History</h2>${h.length > 1 ? lineChart([{ name: kind === "sale" ? "Asking price" : "Asking rent", points: h }], { yfmt: fmtAED }) : `<div class="empty">No price changes since first seen on ${fmtDate(l.firstSeen)}. Each refresh adds a point.</div>`}</div>
    </div>
    ${kind === "sale" ? `<div class="grid g2"><div class="panel calc" id="calc"></div>
      <div class="panel"><h2>Rentals ${l.building ? "in This Building" : "in This Area"} (${bedsLabel(l.beds)})</h2><div id="rents"></div></div></div>` : ""}
    <div class="panel"><h2>Other ${bedsLabel(l.beds)} Listings in ${esc(l.building || "the Building")}</h2><div id="same"></div></div>`;
  if (kind === "sale") {
    const c = { price: l.price, rent: l.estRent || 0, sc: l.sc };
    const drawCalc = () => {
      const y = yields(c.price, c.rent, l.sqft, c.sc, l.city, l.offplan), bc = buyingCosts(c.price, l.city, l.offplan);
      $("#calc").innerHTML = `<h2>Yield Calculator ${info("Assumptions for vacancy, management, maintenance and mortgage are on the Assumptions page.")}</h2>
        <label>Price (AED)<input type="number" id="c-price" value="${c.price}"></label>
        <label>Annual rent (AED)<input type="number" id="c-rent" value="${c.rent}"></label>
        <label>Service charge (AED/sqft/yr)<input type="number" id="c-sc" value="${c.sc}" step="0.5"></label>
        ${bc.items.map(([k, v]) => `<label><span class="muted">${k}</span><span>${fmtN(v)}</span></label>`).join("")}
        <label class="tot">Buying costs<span>AED ${fmtN(bc.total)} (${fmtPct(100 * bc.total / c.price)})</span></label>
        <label><span class="muted">Running costs a year</span><span>${fmtN(y.running)}</span></label>
        <label class="tot">Gross yield<span>${grossPill(y.gross)}</span></label>
        <label class="tot">Net yield<span>${netPill(y.net)}</span></label>
        ${y.coc != null ? `<label><span class="muted">Cash invested</span><span>AED ${fmtN(y.cash)}</span></label><label><span class="muted">Mortgage payments a year</span><span>${fmtN(y.debt)}</span></label><label class="tot">Cash-on-cash return<span>${fmtPct(y.coc, 2)}</span></label>` : ""}`;
      ["price", "rent", "sc"].forEach(k => $(`#c-${k}`).onchange = e => { c[k] = +e.target.value; drawCalc(); });
    };
    drawCalc();
    listingTable($("#rents"), rents, "rent", "live", idx, "price", `No ${bedsLabel(l.beds)} rentals listed ${l.building ? "in this building" : "in this area"}.`);
  }
  listingTable($("#same"), same, kind, "invest", idx, "price", "No other listings for the same size in this building.");
  main.querySelector("h1 .star").onclick = e => { toggleWatch(kind, l); e.target.classList.toggle("on"); };
};

views.watchlist = async main => {
  const w = watch();
  main.innerHTML = `${pageHead("Watchlist", "Listings you starred, and how their price has moved since.")}<div class="panel flush" id="t"></div>`;
  if (!w.length) { $("#t").innerHTML = `<div class="empty">Star any listing to follow its price here. Your watchlist is saved in this browser.</div>`; return; }
  const all = { sale: await listings("sale"), rent: w.some(x => x.kind === "rent") ? await listings("rent") : [] };
  const rows = w.map(x => {
    const l = all[x.kind].find(r => r.id === x.id);
    return { ...x, l, building: l ? l.building || l.community : "(no longer in data)", now: l?.price, chg: l ? 100 * (l.price / x.addedPrice - 1) : null };
  });
  table($("#t"), { rows, sortKey: "addedAt", onRow: r => r.l && (location.hash = `#/listing/${r.kind}/${r.id}`), cols: [
    { key: "building", label: "Listing", l: true, fmt: r => `${r.l ? nameLink(r.kind, r.id, r.building) : esc(r.building)}${r.l?.removed ? ' <span class="tag gone">Taken down</span>' : ""}<span class="sub">${r.l ? `${esc(r.l.community)} · ${bedsLabel(r.l.beds)} ${esc(r.l.ptype)}` : ""}</span>` },
    linkCol(r => r.l),
    { key: "kind", label: "For", fmt: r => r.kind === "sale" ? "Sale" : "Rent" },
    { key: "addedAt", label: "Watched since", fmt: r => fmtDate(r.addedAt) },
    { key: "addedPrice", label: "Price then", fmt: r => fmtAED(r.addedPrice) },
    { key: "now", label: "Now", fmt: r => fmtAED(r.now) },
    { key: "chg", label: "Change", fmt: r => r.chg ? vsPill(r.chg) : "—" },
    { key: "rm", label: "", fmt: r => `<button class="ghost" data-rm="${r.kind}|${r.id}">Remove</button>`, val: () => 0 },
  ] });
  $("#t").addEventListener("click", e => {
    const b = e.target.closest("[data-rm]"); if (!b) return;
    e.stopPropagation();
    const [kind, id] = b.dataset.rm.split("|");
    localStorage.setItem("uae.watch", JSON.stringify(watch().filter(x => !(x.kind === kind && x.id === id))));
    views.watchlist(main);
  }, true);
};

views.settings = async main => {
  const fees = META.fees;
  const row = (k, label, step, tip) => `<label>${label}${tip ? info(tip) : ""}<input type="number" step="${step}" data-s="${k}" value="${settings[k]}"></label>`;
  const feeRows = city => Object.entries({ "Transfer / registration": ["transfer_pct", "%"], "Agent (incl. VAT)": ["agent_pct", "%"], "Admin and title deed": ["admin_fixed", "AED"], "Trustee": ["trustee_fixed", "AED"], "Developer NOC": ["noc_fixed", "AED"] })
    .map(([n, [k, u]]) => `<tr><td class="l">${n}</td><td>${fmtN(fees[city].ready[k]) === "0" ? "—" : (u === "%" ? fees[city].ready[k] + "%" : fmtN(fees[city].ready[k]))}</td><td>${fees[city].offplan[k] ? (u === "%" ? fees[city].offplan[k] + "%" : fmtN(fees[city].offplan[k])) : "—"}</td></tr>`).join("");
  main.innerHTML = `${pageHead("Assumptions", "The costs behind every net yield on the site. Changes are saved in this browser.")}
    <div class="grid g2">
      <div class="panel calc"><h2>Running Costs ${info("Used for every net yield on the site. Saved in this browser only.")}</h2>
        ${row("vacancy", "Vacancy, % of rent", 0.5, "Time empty between tenants.")}
        ${row("management", "Management / letting, % of rent", 0.5)}
        ${row("maintenance", "Maintenance, % of price a year", 0.1)}
        <p class="muted">Service charge per sqft is estimated by area; change it per listing in its calculator.</p></div>
      <div class="panel calc"><h2>Financing</h2>
        <label>Purchase<select data-s="purchase"><option value="cash" ${settings.purchase === "cash" ? "selected" : ""}>Cash</option><option value="mortgage" ${settings.purchase === "mortgage" ? "selected" : ""}>Mortgage</option></select></label>
        ${row("ltv", "Loan, % of price", 5)}${row("rate", "Interest rate, %", 0.1)}${row("years", "Term, years", 1)}
        <p><button class="ghost" id="reset">Reset to defaults</button></p></div>
    </div>
    <div class="grid g2">${["Dubai", "Abu Dhabi"].map(city => `<div class="panel"><h2>${city} Buying Costs ${info("Estimates. Check with your agent, bank and the land department before buying.")}</h2>
      <table><thead><tr><th class="l">Fee</th><th>Ready</th><th>Off-plan</th></tr></thead><tbody>${feeRows(city)}</tbody></table></div>`).join("")}</div>`;
  main.querySelectorAll("[data-s]").forEach(el => el.onchange = () => { settings[el.dataset.s] = el.tagName === "SELECT" ? el.value : +el.value; saveSettings(); });
  $("#reset").onclick = () => { settings = { ...DEFAULT_SETTINGS }; saveSettings(); views.settings(main); };
};

/* ---------- router ---------- */
async function route() {
  const [view = "pulse", ...args] = location.hash.replace(/^#\/?/, "").split("/");
  document.querySelectorAll("#nav a").forEach(a => a.classList.toggle("on", a.dataset.v === view || (view === "area" && a.dataset.v === "areas")));
  const main = $("#main");
  try {
    await (views[view] || views.pulse)(main, ...args);
  } catch (e) {
    main.innerHTML = `<div class="panel">Could not load this page: ${esc(e.message)}</div>`;
    console.error(e);
  }
  if (!args.length) window.scrollTo(0, 0);
}

(async () => {
  try { META = await get("meta"); }
  catch (e) { $("#main").innerHTML = `<div class="panel">Data files are missing: ${esc(e.message)}</div>`; return; }
  const last = META.snapshots[META.snapshots.length - 1];
  const t = META.transactions.sale;
  const age = daysBetween(last, new Date().toISOString().slice(0, 10));
  $("#stamp").innerHTML = `<span class="dot ${age > 14 ? "stale" : ""}"></span>Listings as of ${fmtDate(last)}`
    + (age > 14 ? `, <b>${fmtN(age)} days old</b>` : "") + ` (${META.snapshots.length} snapshot${META.snapshots.length === 1 ? "" : "s"})`
    + (t ? `. Dubai actual sales to ${fmtDate(t.to)}.` : "");
  addEventListener("hashchange", route);
  route();
})();

// Sapling exit page. Everything is built with text nodes (el), never innerHTML: row data stays text.
"use strict";
const LABEL = { yes: "Can move out", partial: "Partly", unknown: "Not confirmed", no: "Can't move out" };
const CSS = { yes: "fixed", partial: "in-review", unknown: "unknown", no: "broken" };
const GLYPH = { yes: "✓", partial: "◐", unknown: "?", no: "✗" };
const MEANS = {
  yes: "Its current source can spend Sapling funds and build transactions for NU8, so it can move them to Ironwood or a transparent address.",
  partial: "It can move Sapling funds only in some cases, or only in a build that isn't in the app stores yet. See what we found.",
  unknown: "We couldn't confirm it from public source. That is not a no: check with the wallet's publisher.",
  no: "Its current source can't spend Sapling funds, or can't build transactions since NU8.",
};
const ANSWER = { yes: "Yes", no: "No", partial: "Partly", unknown: "Not confirmed" };
const ORDER = ["yes", "partial", "unknown", "no"];
// The restore column: the guide to restoring from the seed phrase, and whether it says Ironwood funds come back.
const GUIDE = {
  ironwood: { glyph: "✓", css: "fixed", short: "Covers Ironwood", long: "Its restore guide says Ironwood funds come back from the seed phrase." },
  general: { glyph: "◐", css: "in-review", short: "Doesn't mention Ironwood", long: "It has a guide to restoring from the seed phrase, but the guide doesn't mention Ironwood." },
  none: { glyph: "–", css: "unknown", short: "None found", long: "We found no guide to restoring this wallet from its seed phrase." },
  unchecked: { glyph: "?", css: "unknown", short: "Not checked", long: "Not checked yet." },
};
let data = null;
let filter = "all";
let query = "";

function $(id) { return document.getElementById(id); }
function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
  for (const k of kids) if (k != null) n.append(k);
  return n;
}
function cell(v) {
  return el("span", { class: `cell c-${CSS[v] || "unknown"}`, title: `${LABEL[v] || v}: ${MEANS[v] || ""}`, "aria-hidden": "true" }, GLYPH[v] || "?");
}
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function short(d) { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(d || ""); return m ? `${+m[3]} ${MON[+m[2] - 1]} ${m[1]}` : d || ""; }

function evidenceItem(e) {
  return el("li", {}, el("span", { class: "kind" }, "Read"),
    el("span", {}, el("a", { href: e.url, rel: "noopener" }, e.label), el("span", { class: "what pin" }, "pinned commit, tag or release")),
    el("span", { class: "d" }, `checked ${short(e.checked)}`));
}
function fact(label, v) {
  return el("span", { class: "pq", title: `${label}: ${ANSWER[v] || v}` },
    el("span", { class: `cell c-${CSS[v] || "unknown"}`, "aria-hidden": "true" }, GLYPH[v] || "?"),
    el("span", { class: "pq-l" }, el("span", { class: "pq-k" }, `${label}: `), ANSWER[v] || v));
}

function guideFact(r) {
  const g = GUIDE[SAPLING.restore(r)];
  return el("span", { class: "pq", title: `Restore guide: ${g.long}` },
    el("span", { class: `cell c-${g.css}`, "aria-hidden": "true" }, g.glyph),
    el("span", { class: "pq-l" }, el("span", { class: "pq-k" }, "Restore guide: "), g.short));
}
function guideItem(r) {
  const g = r.restore_guide;
  const linked = g && g.status !== "none";
  const what = [linked ? `${GUIDE[g.status].short}.` : GUIDE[SAPLING.restore(r)].long, g && g.note].filter(Boolean).join(" ");
  if (!linked) return el("li", {}, el("span", { class: "kind" }, "Restore"), el("span", {}, what), el("span", { class: "d" }, g ? `checked ${short(g.checked)}` : ""));
  return el("li", {}, el("span", { class: "kind" }, "Restore"),
    el("span", {}, el("a", { href: g.url, rel: "noopener" }, g.label), el("span", { class: "what" }, `${g.by === "community" ? "A community guide" : "The publisher's guide"}. ${what}`)),
    el("span", { class: "d" }, `checked ${short(g.checked)}`));
}

function render() {
  const q = query.trim().toLowerCase();
  const list = SAPLING.sorted(data.rows)
    .filter((r) => filter === "all" || SAPLING.verdict(r) === filter)
    .filter((r) => !q || `${r.name} ${r.kind} ${r.notes} ${r.migration_flow || ""}`.toLowerCase().includes(q));
  $("rows").replaceChildren(...list.map((r) => {
    const v = SAPLING.verdict(r);
    const found = [r.migration_flow ? `How: ${r.migration_flow}.` : "", r.notes].filter(Boolean).join(" ");
    const extra = el("li", {}, el("span", { class: "kind" }, "Imports"), el("span", {}, (r.import || []).join(", ") || "not confirmed"), el("span", { class: "d" }, ""));
    return el("details", { class: "r", id: r.id },
      el("summary", {},
        el("span", { class: "name" }, r.name, el("small", {}, r.kind)),
        el("span", { class: "st" }, cell(v), LABEL[v]),
        el("span", { class: "facts2" }, fact("Shows Sapling", r.sapling_balance), fact("Raw key import", r.raw_sapling_key_import), guideFact(r)),
        el("span", { class: "note" }, found),
        el("span", { class: "when" }, el("span", { class: "more" }, `${r.evidence.length} source${r.evidence.length === 1 ? "" : "s"}`))),
      el("ul", { class: "ev" }, extra, guideItem(r), ...r.evidence.map(evidenceItem)));
  }));
  if (!list.length) $("rows").append(el("p", { class: "empty" }, q ? `Nothing matches "${query.trim()}".` : "Nothing in this group."));
  for (const b of document.querySelectorAll("#filters button")) b.setAttribute("aria-pressed", String(b.dataset.f === filter));
}

function controls() {
  const t = SAPLING.tally(data.rows);
  $("legend").replaceChildren(...ORDER.map((s) => el("span", { title: MEANS[s] }, cell(s), `${LABEL[s]}: ${MEANS[s]}`)));
  const all = el("button", { type: "button", class: "chip all", "data-f": "all", "aria-pressed": "true" }, `All ${data.rows.length}`);
  const chips = ORDER.map((s) => el("button", { type: "button", class: "chip", "data-f": s, "aria-pressed": "false" }, cell(s), `${LABEL[s]} ${t[s]}`));
  for (const b of [all, ...chips]) b.addEventListener("click", () => { filter = b.dataset.f; render(); });
  $("filters").replaceChildren(all, ...chips);
  $("q").addEventListener("input", (e) => { query = e.target.value; render(); });
  $("live-text").textContent = `${t.yes} of ${data.rows.length} wallets can move Sapling funds out in their current source; ${t.unknown} not confirmed`;
  $("top-checked").textContent = `checked ${short(data.checked)}`;
  $("checked").textContent = `Rows read by hand from public source; last checked ${short(data.checked)}.`;
}

function openFromHash() {
  const d = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (d && d.tagName === "DETAILS") { d.open = true; d.scrollIntoView(); }
}

fetch("../data/sapling.json", { cache: "no-store" })
  .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
  .then((d) => { data = d; controls(); render(); openFromHash(); })
  .catch((e) => {
    $("live-text").textContent = "The wallet list could not be loaded";
    $("rows").replaceChildren(el("p", { class: "empty error" }, `The wallet list could not be loaded (${e.message}).`));
  });

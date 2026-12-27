// FROST exit page. Everything is built with text nodes (el), never innerHTML: row data stays text.
"use strict";
const LABEL = { yes: "Can move out", partial: "Partly", unknown: "Not confirmed", no: "Can't move out" };
const CSS = { yes: "fixed", partial: "in-review", unknown: "unknown", no: "broken" };
const GLYPH = { yes: "✓", partial: "◐", unknown: "?", no: "✗" };
const MEANS = {
  yes: "Its current release still spends from an existing FROST group and signs transactions for NU8, so the group can move its funds out.",
  partial: "The group can move funds out only in some cases, or only with a build that isn't released yet. See what we found.",
  unknown: "We couldn't confirm it from public source. That is not a no: check with the publisher.",
  no: "Its current release can't spend from a FROST group, or can't sign transactions since NU8.",
};
const ANSWER = { yes: "Yes", no: "No", partial: "Partly", unknown: "Not confirmed" };
const ORDER = ["yes", "partial", "unknown", "no"];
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
    el("span", {}, el("a", { href: e.url, rel: "noopener" }, e.label), el("span", { class: "what pin" }, "pinned commit, tag, release or post")),
    el("span", { class: "d" }, `checked ${short(e.checked)}`));
}
function fact(label, v) {
  return el("span", { class: "pq", title: `${label}: ${ANSWER[v] || v}` },
    el("span", { class: `cell c-${CSS[v] || "unknown"}`, "aria-hidden": "true" }, GLYPH[v] || "?"),
    el("span", { class: "pq-l" }, el("span", { class: "pq-k" }, `${label}: `), ANSWER[v] || v));
}

function render() {
  const q = query.trim().toLowerCase();
  const list = FROST.sorted(data.rows)
    .filter((r) => filter === "all" || FROST.verdict(r) === filter)
    .filter((r) => !q || `${r.name} ${r.kind} ${r.notes}`.toLowerCase().includes(q));
  $("rows").replaceChildren(...list.map((r) => {
    const v = FROST.verdict(r);
    const a = FROST.asks(r);
    const release = el("li", {}, el("span", { class: "kind" }, "Release"), el("span", {}, r.latest), el("span", { class: "d" }, ""));
    return el("details", { class: "r", id: r.id },
      el("summary", {},
        el("span", { class: "name" }, r.name, el("small", {}, r.kind)),
        el("span", { class: "st" }, cell(v), LABEL[v]),
        el("span", { class: "facts2" },
          fact("New groups closed", r.new_groups_closed), fact("Warns holders", r.warns_users), fact("Pays PQ multisig", r.pays_pq_multisig)),
        el("span", { class: "note" }, `${a.done} of ${a.of} asks met. ${r.notes}`),
        el("span", { class: "when" }, el("span", { class: "more" }, `${r.evidence.length} source${r.evidence.length === 1 ? "" : "s"}`))),
      el("ul", { class: "ev" }, release, ...r.evidence.map(evidenceItem)));
  }));
  if (!list.length) $("rows").append(el("p", { class: "empty" }, q ? `Nothing matches "${query.trim()}".` : "Nothing in this group."));
  for (const b of document.querySelectorAll("#filters button")) b.setAttribute("aria-pressed", String(b.dataset.f === filter));
}

function controls() {
  const t = FROST.tally(data.rows);
  const met = data.rows.filter((r) => FROST.asks(r).done === 3).length;
  $("legend").replaceChildren(...ORDER.map((s) => el("span", { title: MEANS[s] }, cell(s), `${LABEL[s]}: ${MEANS[s]}`)));
  const all = el("button", { type: "button", class: "chip all", "data-f": "all", "aria-pressed": "true" }, `All ${data.rows.length}`);
  const chips = ORDER.map((s) => el("button", { type: "button", class: "chip", "data-f": s, "aria-pressed": "false" }, cell(s), `${LABEL[s]} ${t[s]}`));
  for (const b of [all, ...chips]) b.addEventListener("click", () => { filter = b.dataset.f; render(); });
  $("filters").replaceChildren(all, ...chips);
  $("q").addEventListener("input", (e) => { query = e.target.value; render(); });
  $("live-text").textContent = `${t.yes} of ${data.rows.length} FROST releases let a group move its funds out today; ${met} meet all three asks`;
  $("top-checked").textContent = `checked ${short(data.checked)}`;
  $("checked").textContent = `Rows read by hand from public source; last checked ${short(data.checked)}.`;
}

function openFromHash() {
  const d = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (d && d.tagName === "DETAILS") { d.open = true; d.scrollIntoView(); }
}

fetch("../data/frost.json", { cache: "no-store" })
  .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
  .then((d) => { data = d; controls(); render(); openFromHash(); })
  .catch((e) => {
    $("live-text").textContent = "The list could not be loaded";
    $("rows").replaceChildren(el("p", { class: "empty error" }, `The list could not be loaded (${e.message}).`));
  });

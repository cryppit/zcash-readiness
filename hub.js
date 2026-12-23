// Zcash readiness hub. Built with text nodes (el), never innerHTML. Reads the Sapling board's data and, from the same
// site, the NU8 and NU7 boards' latest checks; a board that can't be read just shows no number.
"use strict";
const VLABEL = { yes: "Can move out", partial: "Partly", unknown: "Not confirmed", no: "Can't move out" };
const ORDER = ["yes", "partial", "unknown", "no"];

function $(id) { return document.getElementById(id); }
function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
  for (const k of kids) if (k != null) n.append(k);
  return n;
}
function getJSON(url) {
  return fetch(url, { cache: "no-store" }).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
}

function sapling(d) {
  const t = SAPLING.tally(d.rows);
  const n = d.rows.length;
  $("sap-yes").textContent = `${t.yes} of ${n}`;
  $("sap-bar").setAttribute("aria-label", ORDER.map((k) => `${VLABEL[k]} ${t[k]}`).join(", "));
  $("sap-bar").replaceChildren(...ORDER.filter((k) => t[k]).map((k) => {
    const s = el("span", { class: `b-${k}`, title: `${VLABEL[k]}: ${t[k]}` });
    s.style.width = `${(100 * t[k]) / n}%`;
    return s;
  }));
  $("sap-key").replaceChildren(...ORDER.map((k) => el("li", {}, el("i", { class: `b-${k}`, "aria-hidden": "true" }), `${VLABEL[k]} ${t[k]}`)));
  $("sap-stat").textContent = `${t.yes} of ${n} wallets can move Sapling funds out`;

  const input = $("sap-q");
  const show = () => {
    const hits = SAPLING.search(d.rows, input.value);
    if (!input.value.trim()) { $("sap-results").replaceChildren(); return; }
    if (!hits.length) {
      $("sap-results").replaceChildren(el("li", { class: "none" }, "Not on the board yet. That isn't a no: we haven't checked it."));
      return;
    }
    $("sap-results").replaceChildren(...hits.map((r) => {
      const v = SAPLING.verdict(r);
      const how = r.migration_flow || r.notes || "";
      return el("li", {}, el("a", { href: `sapling/#${r.id}` },
        el("span", {}, r.name, el("small", {}, how)),
        el("span", { class: `v v-${v}` }, VLABEL[v])));
    }));
  };
  input.addEventListener("input", show);
  show();
}

getJSON("data/sapling.json").then(sapling).catch(() => {
  $("sap-yes").textContent = "–";
  $("sap-of").textContent = "The wallet list could not be loaded. Open the board below.";
});
getJSON("../nu8-readiness/data/status.json")
  .then((d) => { $("nu8-stat").textContent = `${d.counts.ready || 0} of ${d.rows.length} projects NU8 compatible`; })
  .catch(() => {});
getJSON("../nu7-readiness/data/status.json")
  .then((d) => { $("nu7-stat").textContent = `${d.counts.fixed || 0} of ${d.rows.length} projects fixed`; })
  .catch(() => {});

// Pure logic for the Sapling exit page: checking each row's evidence, the overall verdict, ordering and the tally.
// No DOM, no network, no clock: sapling-app.js renders what these return (as text, never as HTML), and
// sapling.test.js tests them with `node --test sapling.test.js`.
"use strict";

const SAPLING = (() => {
  const ANSWERS = ["yes", "no", "partial", "unknown"];
  // The answers a row gives. Each one other than "unknown" must be backed by evidence that lists it in `supports`.
  const FIELDS = ["maintained", "sapling_balance", "move_out", "nu8_ready", "raw_sapling_key_import"];
  const BRANCHES = new Set(["main", "master", "dev", "develop", "HEAD", "trunk"]);
  const ORDER = ["yes", "partial", "unknown", "no"];

  /** Every problem with a row, as short text; empty when the row is fine. */
  function problems(row) {
    const out = [];
    for (const f of FIELDS) {
      const v = row[f];
      if (!ANSWERS.includes(v)) { out.push(`${f}: ${JSON.stringify(v)} is not yes, no, partial or unknown`); continue; }
      if (v !== "unknown" && !(row.evidence || []).some((e) => (e.supports || []).includes(f))) out.push(`${f}: no evidence`);
    }
    (row.evidence || []).forEach((e, i) => {
      const n = `evidence ${i + 1}`;
      let u;
      try { u = new URL(e.url); } catch { out.push(`${n}: not a URL`); return; }
      if (u.protocol !== "https:") out.push(`${n}: not https`);
      // A GitHub file or tree link names a ref; a branch moves, so the claim could stop being true without us noticing.
      const m = u.hostname === "github.com" && /^\/[^/]+\/[^/]+\/(?:blob|tree)\/([^/]+)\//.exec(u.pathname);
      if (m && BRANCHES.has(m[1])) out.push(`${n}: not pinned (${m[1]})`);
      if (!e.label) out.push(`${n}: no label`);
      if (!/^\d{4}-\d\d-\d\d$/.test(e.checked || "")) out.push(`${n}: checked is not YYYY-MM-DD`);
    });
    return out;
  }

  /** Can a holder move Sapling funds out with this wallet today? Building for NU8 is a precondition for any send. */
  function verdict(row) {
    if (row.nu8_ready === "no" || row.move_out === "no") return "no";
    if (row.move_out === "unknown" || row.nu8_ready === "unknown") return "unknown";
    if (row.move_out === "partial" || row.nu8_ready === "partial") return "partial";
    return "yes";
  }

  function sorted(rows) {
    return [...rows].sort((a, b) => ORDER.indexOf(verdict(a)) - ORDER.indexOf(verdict(b))
      || a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
  }

  function tally(rows) {
    const t = { yes: 0, partial: 0, unknown: 0, no: 0 };
    for (const r of rows) t[verdict(r)] += 1;
    return t;
  }

  /** Wallets whose name or id contains the query: names starting with it first, then by name; at most five. */
  function search(rows, query) {
    const q = String(query || "").trim().toLowerCase();
    if (!q) return [];
    const byName = (a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" });
    const hits = rows.filter((r) => r.name.toLowerCase().includes(q) || r.id.includes(q));
    const starts = hits.filter((r) => r.name.toLowerCase().startsWith(q)).sort(byName);
    const rest = hits.filter((r) => !r.name.toLowerCase().startsWith(q)).sort(byName);
    return [...starts, ...rest].slice(0, 5);
  }

  return { ANSWERS, FIELDS, problems, verdict, sorted, tally, search };
})();

if (typeof module !== "undefined") module.exports = SAPLING;

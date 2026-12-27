// Pure logic for the FROST exit page: checking each row's evidence, whether a group holder can move funds out,
// how many of the Zcash Foundation's three asks a release meets, ordering and the tally.
// No DOM, no network, no clock: frost-app.js renders what these return (as text, never as HTML), and
// frost.test.js tests them with `node --test frost.test.js`.
"use strict";

const FROST = (() => {
  const ANSWERS = ["yes", "no", "partial", "unknown"];
  // The answers a row gives. Each one other than "unknown" must be backed by evidence that lists it in `supports`.
  const FIELDS = ["new_groups_closed", "warns_users", "move_out", "nu8_ready", "pays_pq_multisig"];
  // The Foundation's asks of wallet teams (23 Dec 2026): stop new groups, warn holders, keep the way out.
  const ASKS = ["new_groups_closed", "warns_users", "move_out"];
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

  /** Can a group move its funds out with this release today? It has to spend from the group and sign for NU8. */
  function verdict(row) {
    if (row.move_out === "no" || row.nu8_ready === "no") return "no";
    if (row.move_out === "unknown" || row.nu8_ready === "unknown") return "unknown";
    if (row.move_out === "partial" || row.nu8_ready === "partial") return "partial";
    return "yes";
  }

  /** How many of the three asks the release meets in full. */
  function asks(row) {
    return { done: ASKS.filter((f) => row[f] === "yes").length, of: ASKS.length };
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

  return { ANSWERS, FIELDS, ASKS, problems, verdict, asks, sorted, tally };
})();

if (typeof module !== "undefined") module.exports = FROST;

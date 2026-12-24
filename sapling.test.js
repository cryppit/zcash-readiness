// Run: node --test sapling.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("./sapling.js");

const ok = {
  id: "w", name: "Wallet", kind: "wallet", maintained: "yes", latest: { version: "1.2.3", date: "2026-12-20" },
  sapling_balance: "yes", move_out: "yes", nu8_ready: "yes", raw_sapling_key_import: "no",
  migration_flow: "Settings > Move funds", import: ["BIP39 seed"], notes: "",
  evidence: [{ label: "send path", url: "https://github.com/o/r/blob/v1.2.3/src/send.rs#L10", checked: "2026-12-23",
    supports: ["maintained", "sapling_balance", "move_out", "nu8_ready", "raw_sapling_key_import"] }],
};

test("a complete row with pinned evidence for every answer has no problems", () => {
  assert.deepEqual(S.problems(ok), []);
});

test("an answer other than unknown needs evidence that supports it", () => {
  const r = structuredClone(ok);
  r.evidence[0].supports = ["maintained", "sapling_balance", "nu8_ready", "raw_sapling_key_import"];
  assert.deepEqual(S.problems(r), ["move_out: no evidence"]);
  r.move_out = "unknown";
  assert.deepEqual(S.problems(r), [], "unknown needs no evidence");
});

test("GitHub links must be pinned to a tag or commit, never a branch", () => {
  for (const branch of ["main", "master", "dev", "develop", "HEAD"]) {
    const r = structuredClone(ok);
    r.evidence[0].url = `https://github.com/o/r/blob/${branch}/src/send.rs#L10`;
    assert.deepEqual(S.problems(r), [`evidence 1: not pinned (${branch})`], branch);
  }
  for (const pinned of ["https://github.com/o/r/blob/0123abcd/src/a.rs#L1", "https://github.com/o/r/releases/tag/v9.1.0",
    "https://github.com/o/r/commit/0123456789abcdef", "https://github.com/o/r/blob/9.1.0/CHANGELOG.md#L10"]) {
    const r = structuredClone(ok);
    r.evidence[0].url = pinned;
    assert.deepEqual(S.problems(r), [], pinned);
  }
});

test("evidence needs an https URL, a label and a checked date", () => {
  const r = structuredClone(ok);
  Object.assign(r.evidence[0], { url: "http://x.example/a", label: "", checked: "23 Dec" });
  assert.deepEqual(S.problems(r), ["evidence 1: not https", "evidence 1: no label", "evidence 1: checked is not YYYY-MM-DD"]);
});

test("answers must be one of yes, no, partial, unknown", () => {
  const r = structuredClone(ok);
  r.move_out = "probably";
  assert.deepEqual(S.problems(r), ["move_out: \"probably\" is not yes, no, partial or unknown"]);
});

test("verdict: can move out now only when it can spend Sapling and build for NU8", () => {
  assert.equal(S.verdict(ok), "yes");
  assert.equal(S.verdict({ ...ok, nu8_ready: "no" }), "no", "an app that can't build NU8 transactions can't move anything");
  assert.equal(S.verdict({ ...ok, move_out: "no" }), "no");
  assert.equal(S.verdict({ ...ok, move_out: "unknown" }), "unknown");
  assert.equal(S.verdict({ ...ok, move_out: "partial" }), "partial");
  assert.equal(S.verdict({ ...ok, sapling_balance: "no", move_out: "no" }), "no");
});

test("rows sort with what holders can use first, then by name", () => {
  const rows = [{ ...ok, id: "c", name: "C", move_out: "no" }, { ...ok, id: "b", name: "b" }, { ...ok, id: "a", name: "A", move_out: "unknown" }, { ...ok, id: "d", name: "D", move_out: "partial" }];
  assert.deepEqual(S.sorted(rows).map((r) => r.id), ["b", "d", "a", "c"]);
});

test("tally counts each verdict", () => {
  assert.deepEqual(S.tally([ok, { ...ok, nu8_ready: "no" }, { ...ok, move_out: "unknown" }]), { yes: 1, partial: 0, unknown: 1, no: 1 });
});

test("search finds wallets by name or id, starting matches first, at most five", () => {
  const rows = ["Zodl (Android)", "Zodl (iOS)", "Zingo", "Ledger (Zcash app)", "Ledger (Zondax shielded app)", "Cake Wallet", "Brave Wallet", "Zkool", "Zafu", "Zallet", "Zapp"]
    .map((name, i) => ({ ...ok, id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, ""), name, n: i }));
  assert.deepEqual(S.search(rows, ""), [], "empty query shows nothing");
  assert.deepEqual(S.search(rows, "   "), []);
  assert.deepEqual(S.search(rows, "zodl").map((r) => r.name), ["Zodl (Android)", "Zodl (iOS)"]);
  assert.deepEqual(S.search(rows, "LEDGER").map((r) => r.name), ["Ledger (Zcash app)", "Ledger (Zondax shielded app)"]);
  assert.deepEqual(S.search(rows, "wallet").map((r) => r.name), ["Brave Wallet", "Cake Wallet"], "contains-matches sort by name");
  assert.deepEqual(S.search(rows, "zondax").map((r) => r.name), ["Ledger (Zondax shielded app)"], "matches inside the name");
  assert.equal(S.search(rows, "z").length, 5, "at most five");
  assert.deepEqual(S.search(rows, "z").slice(0, 2).map((r) => r.name), ["Zafu", "Zallet"], "names starting with the query come first, by name");
});

// The restore column: the wallet's own (or a community) guide to restoring from the seed phrase, and whether it
// mentions Ironwood. A forum reader asked where the Ironwood restore documentation is (t/60477, post 13).
const guide = { status: "general", url: "https://docs.example/restore", label: "Restore a wallet", by: "publisher", checked: "2026-12-24" };

test("a restore guide needs a status, an https link, a label, who wrote it and a checked date", () => {
  assert.deepEqual(S.problems({ ...ok, restore_guide: guide }), []);
  assert.deepEqual(S.problems({ ...ok, restore_guide: { ...guide, status: "ironwood" } }), []);
  assert.deepEqual(S.problems({ ...ok, restore_guide: { ...guide, status: "maybe" } }), ["restore_guide: \"maybe\" is not ironwood, general or none"]);
  assert.deepEqual(S.problems({ ...ok, restore_guide: { ...guide, url: "http://docs.example/restore", label: "", by: "someone", checked: "24 Dec" } }),
    ["restore_guide: not https", "restore_guide: no label", "restore_guide: by is not publisher or community", "restore_guide: checked is not YYYY-MM-DD"]);
});

test("no guide found is an answer too: it needs only the date it was checked, and no link", () => {
  assert.deepEqual(S.problems({ ...ok, restore_guide: { status: "none", checked: "2026-12-24" } }), []);
  assert.deepEqual(S.problems({ ...ok, restore_guide: { status: "none", url: "https://docs.example/x", checked: "2026-12-24" } }), ["restore_guide: none, but a link is given"]);
});

test("restore(): what the column shows for a row", () => {
  assert.equal(S.restore({ ...ok, restore_guide: { ...guide, status: "ironwood" } }), "ironwood");
  assert.equal(S.restore({ ...ok, restore_guide: guide }), "general");
  assert.equal(S.restore({ ...ok, restore_guide: { status: "none", checked: "2026-12-24" } }), "none");
  assert.equal(S.restore(ok), "unchecked");
});

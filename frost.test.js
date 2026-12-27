// FROST exit page logic. Run: node --test frost.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("./frost.js");

const ev = (supports, url = "https://github.com/o/r/blob/v1.0.0/README.md#L1") => ({ label: "README", url, checked: "2026-12-27", supports });
const row = (over = {}) => ({
  id: "w", name: "W", kind: "Wallet",
  new_groups_closed: "yes", warns_users: "yes", move_out: "yes", nu8_ready: "yes", pays_pq_multisig: "unknown",
  evidence: [ev(["new_groups_closed", "warns_users", "move_out", "nu8_ready"])],
  ...over,
});

test("a row with evidence for every answer has no problems", () => {
  assert.deepEqual(F.problems(row()), []);
});

test("an answer other than unknown needs evidence that supports it", () => {
  assert.deepEqual(F.problems(row({ pays_pq_multisig: "yes" })), ["pays_pq_multisig: no evidence"]);
});

test("an answer must be yes, no, partial or unknown", () => {
  assert.deepEqual(F.problems(row({ warns_users: "maybe" })), ['warns_users: "maybe" is not yes, no, partial or unknown']);
});

test("a GitHub link on a branch is refused, because a branch can change under the claim", () => {
  const r = row({ evidence: [ev(["new_groups_closed", "warns_users", "move_out", "nu8_ready"], "https://github.com/o/r/blob/main/src/a.rs#L3")] });
  assert.deepEqual(F.problems(r), ["evidence 1: not pinned (main)"]);
});

test("evidence must be https, labelled and dated", () => {
  const r = row({ evidence: [{ url: "http://example.com/x", supports: ["new_groups_closed", "warns_users", "move_out", "nu8_ready"] }] });
  assert.deepEqual(F.problems(r), ["evidence 1: not https", "evidence 1: no label", "evidence 1: checked is not YYYY-MM-DD"]);
});

test("a holder can move out only when the release still spends from the group and signs for NU8", () => {
  assert.equal(F.verdict(row()), "yes");
  assert.equal(F.verdict(row({ move_out: "no" })), "no");
  assert.equal(F.verdict(row({ nu8_ready: "no" })), "no");
  assert.equal(F.verdict(row({ move_out: "unknown" })), "unknown");
  assert.equal(F.verdict(row({ nu8_ready: "partial" })), "partial");
});

test("the verdict ignores whether new groups are closed or users warned: those are the team's asks, not the holder's exit", () => {
  assert.equal(F.verdict(row({ new_groups_closed: "no", warns_users: "no" })), "yes");
});

test("asks counts how many of the Foundation's three asks a row meets", () => {
  assert.deepEqual(F.asks(row()), { done: 3, of: 3 });
  assert.deepEqual(F.asks(row({ warns_users: "no", new_groups_closed: "partial" })), { done: 1, of: 3 });
});

test("rows sort by verdict (can move out first), then by name", () => {
  const rows = [row({ id: "b", name: "b", move_out: "no" }), row({ id: "c", name: "C" }), row({ id: "a", name: "a", move_out: "unknown" }), row({ id: "d", name: "D", nu8_ready: "partial" })];
  assert.deepEqual(F.sorted(rows).map((r) => r.id), ["c", "d", "a", "b"]);
});

test("the tally counts rows by verdict", () => {
  assert.deepEqual(F.tally([row(), row({ move_out: "no" }), row({ move_out: "unknown" })]), { yes: 1, partial: 0, unknown: 1, no: 1 });
});

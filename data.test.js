// The published data: every row passes the evidence check, ids are unique, and the file says when it was checked.
// Run: node --test data.test.js
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const S = require("./sapling.js");

const data = JSON.parse(fs.readFileSync(`${__dirname}/data/sapling.json`, "utf8"));

test("the data file says when it was checked", () => {
  assert.match(data.checked, /^\d{4}-\d\d-\d\d$/);
  assert.ok(Array.isArray(data.rows));
});

test("every row has pinned evidence for every answer it gives", () => {
  for (const r of data.rows) assert.deepEqual(S.problems(r), [], r.id);
});

test("row ids are unique and usable as page anchors", () => {
  const ids = data.rows.map((r) => r.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z0-9-]+$/, id);
});

test("every row says where its restore guide is, or that none was found", () => {
  for (const r of data.rows) assert.notEqual(S.restore(r), "unchecked", r.id);
});

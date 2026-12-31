// Run: node --test tx.test.mjs
// The transaction page: its examples give the answers the page describes, the height estimate from the Canary's
// status file, and a strict CSP with no inline script or style.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const here = (p) => new URL(p, import.meta.url);
const { checkTxAcceptance, explainSendError } = await import("./sendguard/index.js");
const { SAMPLES, SAMPLE_ERROR } = await import("./tx/samples.js");
const { estimateNextHeight, expiryTooCloseToCall, closeCallBlocks } = await import("./tx/height.js");
const { verdictOf } = await import("./tx/verdict.js");

const sha256d = (hex) => createHash("sha256").update(createHash("sha256").update(Buffer.from(hex, "hex")).digest()).digest();

test("the v4 example is the real transaction: its txid is the double SHA-256 of its bytes", () => {
  assert.equal(Buffer.from(sha256d(SAMPLES.v4.hex)).reverse().toString("hex"), SAMPLES.v4.txid);
});

test("the NU8 example passes the header checks at the block it was mined in", () => {
  const r = checkTxAcceptance(SAMPLES.nu8.hex, { network: "main", height: SAMPLES.nu8.minedAt });
  assert.equal(r.ok, true);
  assert.equal(r.txUpgrade, "NU8");
});

test("the NU7 example is refused today: signed for NU7, and expired", () => {
  const r = checkTxAcceptance(SAMPLES.nu7.hex, { network: "main", height: 3_715_000 });
  assert.equal(r.ok, false);
  assert.deepEqual(r.problems.map((p) => p.code), ["wrong_upgrade", "expired"]);
});

test("the v4 example is refused today: the old format", () => {
  const r = checkTxAcceptance(SAMPLES.v4.hex, { network: "main", height: 3_715_000 });
  assert.equal(r.ok, false);
  assert.deepEqual(r.problems.map((p) => p.code), ["format_not_accepted"]);
});

test("the example error is Zebra's v4 refusal, explained as an outdated app", () => {
  assert.equal(explainSendError({ error: SAMPLE_ERROR }).code, "outdated_app");
});

test("the NU8 example refused for its branch ID by a server still on an older upgrade: the server is behind, not the app", () => {
  const e = explainSendError({ error: "transaction did not pass consensus validation: transaction uses an incorrect consensus branch id", txHex: SAMPLES.nu8.hex, network: "main", height: SAMPLES.nu8.minedAt });
  assert.equal(e.code, "node_behind");
  assert.equal(e.appUpgrade, "NU8");
});

test("the explanation card has a title and a what-to-do line for every code explainSendError returns", () => {
  // Send Guard's SendErrorExplanation codes; "unknown" has a title but no what-to-do (the page says it won't guess).
  const app = readFileSync(here("./tx/app.js"), "utf8");
  const titles = app.slice(app.indexOf("const title = {"), app.indexOf("}[e.code]"));
  const todo = app.slice(app.indexOf("const TODO = {"), app.indexOf("};", app.indexOf("const TODO = {")));
  for (const code of ["outdated_app", "node_behind", "expired", "bad_transaction", "unknown"]) {
    assert.match(titles, new RegExp(`\\b${code}: "`), `title for ${code}`);
    if (code !== "unknown") assert.match(todo, new RegExp(`\\b${code}: `), `what to do for ${code}`);
  }
  assert.match(readFileSync(here("./sendguard/upgrade.js"), "utf8"), /"outdated_app" \| "node_behind" \| "expired" \| "bad_transaction" \| "unknown"|code: "bad_transaction"/);
});

const STATUS = { network: "main", tip: 3_714_605, checkedAt: "2026-12-25T17:03:33.338Z", verdict: "clean", errors: [], blocks: { scannedThisRun: 2_148 } };

test("height estimate: the Canary's tip plus one block per 25 seconds (since NU7), plus the next block", () => {
  const at = Date.parse(STATUS.checkedAt);
  assert.deepEqual(estimateNextHeight(STATUS, at), { nextHeight: 3_714_606, tip: 3_714_605, checkedAt: STATUS.checkedAt, blocksSince: 0 });
  assert.equal(estimateNextHeight(STATUS, at + 25_000 * 48 + 24_999).nextHeight, 3_714_605 + 48 + 1);
  assert.equal(estimateNextHeight(STATUS, at - 60_000).blocksSince, 0, "a clock behind the check never goes below the tip");
});

test("height estimate against the real chain: 3,715,146 was mined at 20:49:53 UTC; the estimate is within the close-call margin", () => {
  // Block times from api.blockchair.com, read 26 Dec 2026: 3,714,605 at 17:01:57 and 3,715,146 at 20:49:53 UTC.
  const e = estimateNextHeight(STATUS, Date.parse("2026-12-25T20:49:53Z"));
  assert.ok(Math.abs(e.tip - 3_715_146) <= closeCallBlocks(e.blocksSince), `estimate ${e.tip}`);
});

test("height estimate: nothing for Testnet, a missing tip or a bad date", () => {
  assert.equal(estimateNextHeight({ ...STATUS, network: "test" }, Date.now()), null);
  assert.equal(estimateNextHeight({ ...STATUS, tip: "3714605" }, Date.now()), null);
  assert.equal(estimateNextHeight({ ...STATUS, checkedAt: "yesterday" }, Date.now()), null);
  assert.equal(estimateNextHeight(null, Date.now()), null);
});

test("height estimate: none when the Canary couldn't reach its server (its tip is then the previous run's)", () => {
  // zcash-canary src/run.ts: if latestHeight() fails, tip stays the previous run's while checkedAt is new.
  const failed = { ...STATUS, verdict: "error", errors: ["zec.rocks:443: timed out"], blocks: { scannedThisRun: 0 } };
  assert.equal(estimateNextHeight(failed, Date.parse(STATUS.checkedAt)), null);
  assert.equal(estimateNextHeight({ ...STATUS, blocks: { scannedThisRun: 0 } }, Date.parse(STATUS.checkedAt)), null, "no blocks read this run");
  assert.equal(estimateNextHeight({ ...STATUS, blocks: undefined }, Date.parse(STATUS.checkedAt)), null);
  const mempoolOnly = { ...STATUS, verdict: "error", errors: ["mempool: timed out"] };
  assert.equal(estimateNextHeight(mempoolOnly, Date.parse(STATUS.checkedAt)).tip, 3_714_605, "a mempool error leaves the tip fresh");
});

test("verdict: a close call stays a close call even when every check passed", () => {
  const pass = { ok: true, problems: [], expiryHeight: 3_715_000 };
  assert.deepEqual(verdictOf(pass, false).stamp, ["s-ok", "Passes"]);
  const close = verdictOf(pass, true, 70);
  assert.deepEqual(close.stamp, ["s-warn", "Close call"]);
  assert.match(close.headline, /expiry, block 3,715,000, is within 70 blocks of the estimated height/);
  assert.equal(close.askExactHeight, true);
  const expiredClose = verdictOf({ ok: false, problems: [{ code: "expired" }], expiryHeight: 3_715_000 }, true, 40);
  assert.deepEqual(expiredClose.stamp, ["s-warn", "Close call"]);
  const refused = verdictOf({ ok: false, problems: [{ code: "wrong_upgrade" }, { code: "expired" }], expiryHeight: 3_715_000 }, true, 40);
  assert.deepEqual(refused.stamp, ["s-bad", "Refused"], "refused for another reason: the expiry doesn't matter");
  assert.equal(refused.askExactHeight, false);
  assert.deepEqual(verdictOf({ ok: null, problems: [], expiryHeight: null, message: "Can't tell" }, false).stamp, ["s-warn", "Can't tell"]);
});

test("an expiry too close to an estimated height is a close call; the margin grows with time since the check", () => {
  assert.equal(closeCallBlocks(0), 40);
  assert.equal(closeCallBlocks(100), 40);
  assert.equal(closeCallBlocks(1000), 95, "3 standard deviations of 1,000 random block arrivals");
  assert.equal(expiryTooCloseToCall(3_715_000, 3_715_040, true, 0), true);
  assert.equal(expiryTooCloseToCall(3_715_000, 3_715_041, true, 0), false);
  assert.equal(expiryTooCloseToCall(3_715_000, 3_715_090, true, 1000), true);
  assert.equal(expiryTooCloseToCall(3_715_000, 3_715_010, false, 1000), false, "an entered height always decides");
  assert.equal(expiryTooCloseToCall(0, 3_715_000, true, 0), false, "0 means no expiry");
});

test("the page loads only its own files: a strict CSP and no inline script or style", () => {
  const html = readFileSync(here("./tx/index.html"), "utf8");
  assert.match(html, /Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self';/);
  assert.doesNotMatch(html, /<script>|<script type="module">|<style|style="/);
  assert.match(html, /<script type="module" src="app\.js\?v=/);
});

test("the publish step copies every page folder, so no menu link lands on a 404", async () => {
  const { readdirSync, existsSync } = await import("node:fs");
  const yml = readFileSync(here("./.github/workflows/pages.yml"), "utf8");
  const cp = yml.split("\n").find((l) => l.includes("cp -r") && l.includes("_site/"));
  assert.ok(cp, "the workflow has a cp -r … _site/ step");
  const copied = new Set(cp.replace(/.*cp -r/, "").replace(/_site\/.*/, "").trim().split(/\s+/));
  const pages = readdirSync(here("./"), { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith(".") && d.name !== "node_modules" && existsSync(here(`./${d.name}/index.html`)))
    .map((d) => d.name);
  assert.ok(pages.includes("tx"));
  for (const p of pages) assert.ok(copied.has(p), `${p}/ has an index.html but the publish step doesn't copy it`);
});

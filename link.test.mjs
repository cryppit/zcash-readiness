// Run: node --test link.test.mjs
// The payment link page: its vendored Send Guard build is intact, and the examples it offers give the answers the page
// and its notes describe.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const here = (p) => new URL(p, import.meta.url);
const { checkPaymentRequest } = await import("./sendguard/index.js");
const { SAMPLES } = await import("./link/samples.js");

test("the vendored Send Guard files match SOURCE.json", () => {
  const src = JSON.parse(readFileSync(here("./sendguard/SOURCE.json"), "utf8"));
  assert.match(src.commit, /^[0-9a-f]{40}$/);
  for (const [f, sha] of Object.entries(src.files)) {
    assert.equal(createHash("sha256").update(readFileSync(here(`./sendguard/${f}`))).digest("hex"), sha, f);
  }
});

const MAIN = { network: "main", height: 3_685_100 };

test("the shop example is valid and payable from any funds, with its memo as text", () => {
  for (const funds of ["ironwood", "sapling", "transparent"]) {
    const r = checkPaymentRequest(SAMPLES.good, { ...MAIN, funds });
    assert.equal(r.payable, true, funds);
    assert.equal(r.payments[0].payment.memoText, "Order 1042");
    assert.equal(r.payments[0].payment.label, "Corner Shop");
    assert.equal(r.payments[0].memoLost, false);
  }
});

test("the old u1 example (Sapling + transparent) after NU8: Sapling funds pay its Sapling receiver, other funds its transparent one, in public (ZIP 316)", () => {
  for (const funds of ["ironwood", "transparent"]) {
    const v = checkPaymentRequest(SAMPLES.old, { ...MAIN, funds }).payments[0].verdict;
    assert.deepEqual([v.verdict, v.lands, v.fallback], ["pay_public", "transparent", true], funds);
  }
  const v = checkPaymentRequest(SAMPLES.old, { ...MAIN, funds: "sapling" }).payments[0].verdict;
  assert.deepEqual([v.verdict, v.lands], ["pay", "sapling"]);
});

test("the memo-to-TEX example is refused", () => {
  const r = checkPaymentRequest(SAMPLES.memo, { ...MAIN, funds: "transparent" });
  assert.equal(r.request.ok, false);
  assert.deepEqual(r.request.problems.map((p) => p.code), ["memo_to_transparent"]);
});

test("the two-payment example: one shielded, one public, 1.5 ZEC in total", () => {
  const r = checkPaymentRequest(SAMPLES.multi, { ...MAIN, funds: "ironwood" });
  assert.deepEqual(r.payments.map((p) => p.verdict.lands), ["ironwood", "transparent"]);
  assert.equal(r.totalZatoshis, 150_000_000n);
});

test("the page loads only its own files: a strict CSP and no inline script or style", () => {
  const html = readFileSync(here("./link/index.html"), "utf8");
  assert.match(html, /Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self';/);
  assert.doesNotMatch(html, /<script>|<script type="module">|<style|style="/);
  assert.match(html, /<script type="module" src="app\.js\?v=/);
});

const { tokenize, pointsAt } = await import("./link/xray.js");

test("X-ray: joining the tokens gives back the link exactly, for every example and odd inputs", () => {
  for (const uri of [...Object.values(SAMPLES), "zcash:", "zcash:?", "ZCASH:t1abc?amount=1", "bitcoin:1abc", "", "zcash:?a&&b=&c=1&address.0=x"]) {
    assert.equal(tokenize(uri).map((t) => t.text).join(""), uri, uri);
  }
});

test("X-ray: tokens carry the parameter and payment index Send Guard reports", () => {
  const t = tokenize("zcash:tAAA?amount=1&address.2=zBBB&memo.2=aGk&amount.0=3");
  const find = (text) => t.find((x) => x.text === text);
  assert.deepEqual([find("tAAA").kind, find("tAAA").param, find("tAAA").index], ["address", "address", 0]);
  assert.deepEqual([find("zBBB").kind, find("zBBB").param, find("zBBB").index], ["address", "address.2", 2]);
  assert.equal(find("aGk").index, 2);
  assert.equal(find(".0").index, null, "an invalid index isn't a payment");
});

test("X-ray: Send Guard's problems point at the right tokens", async () => {
  const { parsePaymentRequest } = await import("./sendguard/index.js");
  const uri = SAMPLES.memo;
  const r = parsePaymentRequest(uri);
  const hit = tokenize(uri).filter((t) => r.problems.some((p) => pointsAt(t, p)));
  assert.deepEqual(hit.map((t) => t.text), ["memo", "=", "aGk"]);
  const missing = parsePaymentRequest("zcash:?amount.3=1");
  const hit2 = tokenize("zcash:?amount.3=1").filter((t) => missing.problems.some((p) => pointsAt(t, p)));
  assert.ok(hit2.length >= 3, "a missing address lights up the whole payment");
});

// "Passed over": the receivers of a unified address Send Guard skipped before the one it pays, and why, in words.
const { skippedLines } = await import("./link/skipped.js");

test("passed over: the old u1 example paid from shielded funds after NU8 names its Sapling receiver and why", () => {
  const v = checkPaymentRequest(SAMPLES.old, { ...MAIN, funds: "ironwood" }).payments[0].verdict;
  assert.deepEqual(skippedLines(v.skipped), ["Sapling receiver: since NU8 it can only be paid from Sapling funds"]);
  const s = checkPaymentRequest(SAMPLES.old, { ...MAIN, funds: "sapling" }).payments[0].verdict;
  assert.deepEqual(skippedLines(s.skipped), [], "nothing passed over when the Sapling receiver is paid");
});

test("passed over: every reason Send Guard can give has words, in the order given", () => {
  const all = ["pool_frozen", "pool_closed", "sender_cannot_build", "funds_not_allowed", "coinbase_not_allowed"];
  const lines = skippedLines(all.map((reason) => ({ receiver: "orchard", reason })));
  assert.equal(lines.length, all.length);
  for (const l of lines) {
    assert.match(l, /^Orchard receiver: [a-z]/);
    assert.doesNotMatch(l, /_/, "no raw reason codes on the page");
  }
  assert.deepEqual(skippedLines(undefined), []);
});

test("passed over: the page shows the lines on each payment card and in the copied summary", () => {
  const app = readFileSync(here("./link/app.js"), "utf8");
  assert.match(app, /import \{ skippedLines \} from "\.\/skipped\.js";/);
  assert.match(app, /<dt>Passed over<\/dt>/);
  assert.match(app, /passed over: \$\{/);
});

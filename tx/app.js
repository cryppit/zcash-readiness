// Failed-send page: reads a signed transaction's header with Zcash Send Guard (vendored in ../sendguard) and says
// whether the network will accept it at the next block, and turns a node's error into a plain message. The height is
// estimated from the Zcash Canary's status file on this site unless the user enters one. Nothing leaves the page.
import { checkTxAcceptance, explainSendError } from "../sendguard/index.js";
import { SAMPLES, SAMPLE_ERROR } from "./samples.js";
import { estimateNextHeight, expiryTooCloseToCall, closeCallBlocks } from "./height.js";
import { verdictOf } from "./verdict.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (n) => n.toLocaleString("en-US");
const NU8_BOARD = "https://cryppit.github.io/nu8-readiness/";

let estimate = null;
/** Where the height in the box came from: "estimate", "user", or "example" (an example's own block). */
let heightSource = "estimate";

const UPDATE = `Update the app, and for a hardware wallet its firmware too, then send again. The <a href="${NU8_BOARD}">NU8 board</a> lists which wallets, signers and libraries are ready.`;
const TODO = {
  wrong_upgrade: UPDATE,
  format_not_accepted: UPDATE,
  outdated_app: UPDATE,
  expired: "Send again: the wallet builds and signs a new transaction. If the amount still shows as pending, wait until the wallet clears it.",
  node_behind: "Send through another server (many wallets let you change it in settings), or ask the server's operator to update or finish syncing.",
  wrong_version_group: "The app built a malformed transaction. Report it to the app's developers and include this check.",
  expiry_too_high: "The app built a malformed transaction. Report it to the app's developers and include this check.",
  bad_transaction: "The app built a malformed transaction. Report it to the app's developers and include this check.",
};

function status(text, err = false) {
  $("status").textContent = text;
  $("status").classList.toggle("err", err);
}

function note(text) { $("height-note").textContent = text; }

function scan() {
  const f = $("field");
  f.classList.remove("scanning");
  void f.offsetWidth; // restart the animation
  f.classList.add("scanning");
}

function utc(iso) {
  const d = new Date(iso);
  return `${d.toISOString().slice(11, 16)} UTC on ${d.getUTCDate()} ${d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" })}`;
}

function applyEstimate() {
  if (heightSource !== "estimate") return;
  if ($("net").value === "main" && estimate) {
    $("height").value = String(estimate.nextHeight);
    note(`Estimated: the Zcash Canary saw block ${fmt(estimate.tip - estimate.blocksSince)} at ${utc(estimate.checkedAt)}, plus one block per 25 seconds since. Enter the exact height (the tip + 1) if you know it.`);
  } else {
    $("height").value = "";
    note($("net").value === "test" ? "Enter the next block height (the Testnet tip + 1)." : "Enter the next block height: the tip + 1, from any block explorer.");
  }
}

async function loadEstimate() {
  try {
    const r = await fetch("/zcash-canary/data/status.json", { cache: "no-store" });
    if (!r.ok) throw new Error(String(r.status));
    estimate = estimateNextHeight(await r.json(), Date.now());
  } catch {
    estimate = null;
  }
  applyEstimate();
  run();
}

const hexOf = (raw) => raw.replace(/\s+/g, "").replace(/^0x/i, "");

function step(cls, mark, title, sub) {
  return `<li class="${cls}"><span class="ic" aria-hidden="true">${mark}</span><span><b>${esc(title)}</b><small>${esc(sub)}</small></span></li>`;
}

function pipeline(r) {
  const has = (c) => r.problems.some((p) => p.code === c);
  const fmtBad = has("format_not_accepted") || has("wrong_version_group");
  const up = r.txUpgrade === null ? ["", "?", "Right upgrade?", "v4 and older don't name one"] : has("wrong_upgrade") ? ["bad", "✕", "Wrong upgrade", `Signed for ${r.txUpgrade}`] : ["ok", "✓", "Right upgrade", `Signed for ${r.txUpgrade}`];
  const exp = r.expiryHeight === null ? ["", "?", "Expiry", "Not read for this format"]
    : has("expired") || has("expiry_too_high") ? ["bad", "✕", "Expired", `At block ${fmt(r.expiryHeight)}`]
    : ["ok", "✓", "Not expired", r.expiryHeight === 0 ? "No expiry set" : `Until block ${fmt(r.expiryHeight)}`];
  return [
    step(fmtBad ? "bad" : "ok", fmtBad ? "✕" : "✓", fmtBad ? "Format refused" : "Format accepted", `Version ${r.version}`),
    step(...up),
    step(...exp),
  ].join("");
}

function receipt(r, height, close) {
  const v = verdictOf(r, close, closeCallBlocks(estimate?.blocksSince ?? 0));
  const [stampCls, stampText] = v.stamp;
  const where = heightSource === "example" ? `the block this example was mined in` : heightSource === "estimate" ? `estimated` : `as entered`;
  const problems = r.problems.map((p) => `<li>${esc(p.message)}</li>`).join("");
  const firstCode = r.problems[0]?.code;
  const todo = v.askExactHeight ? "Enter the exact next block height (the tip + 1, from any block explorer) to be sure." : firstCode ? TODO[firstCode] : "";
  const rows = [
    ["Format", `version ${r.version}`],
    ["Signed for", r.txUpgrade ?? "not named (v4 and older)"],
    ["Network", r.networkUpgrade ? `${r.networkUpgrade} at block ${fmt(height)} (${where})` : `unknown at block ${fmt(height)}`],
    ["Expiry", r.expiryHeight === null ? "not read for this format" : r.expiryHeight === 0 ? "none" : `block ${fmt(r.expiryHeight)}`],
  ].map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
  return `<p class="rk">Network check</p>
    <p class="headline">${esc(v.headline)}</p>
    ${problems ? `<ul>${problems}</ul>` : ""}
    ${todo ? `<p class="tx-todo"><b>What to do:</b> ${todo}</p>` : ""}
    <dl class="tx-fields">${rows}</dl>
    <p class="unchecked">Not checked here: ${esc(r.unchecked.join("; "))}.</p>
    <span class="stamp2 ${stampCls}">${esc(stampText)}</span>`;
}

function explainCard(e, raw) {
  const tone = e.code === "unknown" ? "v-warn" : "v-bad";
  const title = { outdated_app: "The app needs an update", node_behind: "The server is behind", expired: "The transaction expired", bad_transaction: "The app built a transaction no node accepts", unknown: "Not an error we know" }[e.code];
  const msg = e.message ?? "We won't guess at it. Search for the exact text, or ask the app's support.";
  return `<p class="verdict2 ${tone}">${esc(title)}</p>
    <p class="msg">${esc(msg)}</p>
    ${TODO[e.code] ? `<p class="tx-todo"><b>What to do:</b> ${TODO[e.code]}</p>` : ""}
    <p class="rule">The error, as the app showed it: <span class="mono">${esc(raw)}</span></p>`;
}

function run() {
  const hex = hexOf($("tx").value);
  const err = $("err").value.trim();
  const net = $("net").value;
  const height = Number($("height").value);
  const report = $("report");
  if (!hex && !err) { report.hidden = true; status(""); return; }

  let r = null;
  if (hex) {
    if (!Number.isInteger(height) || height < 1) { report.hidden = true; status("Enter the next block height (the tip + 1) to check the transaction.", true); return; }
    try {
      r = checkTxAcceptance(hex, { network: net, height });
    } catch (e) {
      report.hidden = true;
      status(`That isn't a signed Zcash transaction: ${e.message.replace(/^not a Zcash transaction: /, "")}.`, true);
      return;
    }
  }
  const close = r !== null && expiryTooCloseToCall(r.expiryHeight ?? 0, height, heightSource === "estimate", estimate?.blocksSince ?? 0);
  status("");
  $("pipeline").hidden = r === null;
  $("receipt").hidden = r === null;
  if (r) {
    $("pipeline").innerHTML = pipeline(r);
    $("receipt").innerHTML = receipt(r, height, close);
  }
  const ex = $("explain");
  if (err) {
    const e = explainSendError(hex && Number.isInteger(height) ? { error: err, txHex: hex, network: net, height } : { error: err });
    ex.innerHTML = explainCard(e, err);
    ex.hidden = false;
  } else {
    ex.hidden = true;
  }
  report.hidden = false;
  report.classList.remove("show");
  void report.offsetWidth;
  report.classList.add("show");
}

let timer = 0;
const later = () => { clearTimeout(timer); timer = setTimeout(run, 150); };

$("tx").addEventListener("input", later);
$("err").addEventListener("input", later);
$("height").addEventListener("input", () => {
  heightSource = $("height").value === "" ? "estimate" : "user";
  if (heightSource === "estimate") applyEstimate();
  else note("Using the height you entered.");
  later();
});
$("net").addEventListener("change", () => { heightSource = "estimate"; applyEstimate(); run(); });

$("clear").addEventListener("click", () => {
  $("tx").value = ""; $("err").value = "";
  heightSource = "estimate"; applyEstimate(); run(); $("tx").focus();
});

$("paste").addEventListener("click", async () => {
  try {
    $("tx").value = await navigator.clipboard.readText();
    scan(); run();
  } catch {
    status("The browser didn't allow reading the clipboard: paste into the box instead.", true);
  }
});
if (!navigator.clipboard?.readText) $("paste").hidden = true;

document.querySelectorAll(".samples .chip").forEach((b) => b.addEventListener("click", () => {
  const s = b.dataset.s;
  $("net").value = "main";
  if (s === "err") {
    $("tx").value = ""; $("err").value = SAMPLE_ERROR;
    heightSource = "estimate"; applyEstimate();
  } else {
    $("tx").value = SAMPLES[s].hex; $("err").value = "";
    if (s === "nu8") {
      heightSource = "example";
      $("height").value = String(SAMPLES.nu8.minedAt);
      note(`Example: checked for block ${fmt(SAMPLES.nu8.minedAt)}, the block it was mined in. Today it would be expired. Clear the height to use today's.`);
    } else {
      heightSource = "estimate"; applyEstimate();
    }
  }
  scan(); run();
}));

applyEstimate();
loadEstimate();

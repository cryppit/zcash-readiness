// Payment link page: reads a zcash: link with Zcash Send Guard (vendored in ../sendguard) and shows it as an X-ray of
// its parts, a three-step check, a receipt and one route per payment. Nothing leaves the page: a QR image is read by
// the browser's own BarcodeDetector, on the device.
import { checkPaymentRequest } from "../sendguard/index.js";
import { SAMPLES } from "./samples.js";
import { tokenize, pointsAt } from "./xray.js";
import { skippedLines } from "./skipped.js";

const $ = (id) => document.getElementById(id);
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const PAYABLE = new Set(["pay", "pay_public", "pay_two_steps"]);
const WORDS = {
  pay: "Can pay: lands shielded", pay_public: "Can pay: lands public", pay_two_steps: "Can pay in two steps: lands public",
  cannot_pay_from_these_funds: "Can't pay from these funds", wallet_cannot_pay: "This wallet can't pay it", not_yet_payable: "Not payable yet",
  pool_frozen: "Pool frozen", pool_closed: "Pool closed", expired: "Expired", cannot_verify_expiry: "Can't check its expiry: enter the block height",
  wrong_network: "Wrong network", unsupported_address: "Unsupported address", invalid: "Invalid address",
};
const FUNDS = { ironwood: ["p-ironwood", "Your shielded funds", "Ironwood"], sapling: ["p-sapling", "Your Sapling funds", "old shielded"], transparent: ["p-transparent", "Your transparent funds", "public"] };
const LANDS = {
  ironwood: ["p-ironwood", "Shielded", "Ironwood"], orchard: ["p-ironwood", "Shielded", "Orchard"], sapling: ["p-sapling", "Shielded", "Sapling"],
  transparent: ["p-transparent", "Public", "transparent"], pq: ["p-pq", "Public", "post-quantum"],
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const zecOf = (z) => {
  const s = z.toString().padStart(9, "0");
  const f = s.slice(-8).replace(/0+$/, "");
  return f ? `${s.slice(0, -8)}.${f}` : s.slice(0, -8);
};
const node = ([cls, a, b]) => `<span class="node ${cls}"><i aria-hidden="true"></i>${esc(a)} <small>${esc(b)}</small></span>`;
const tone = (v) => (v === "pay" ? "ok" : PAYABLE.has(v) || v === "cannot_verify_expiry" ? "warn" : "bad");
const funds = () => document.querySelector('input[name="funds"]:checked').value;

function status(text, err = false) {
  const el = $("status");
  el.textContent = text;
  el.classList.toggle("err", err);
}

function scan() {
  const f = $("field");
  f.classList.remove("scanning");
  void f.offsetWidth; // restart the animation
  f.classList.add("scanning");
}

function countUp(el, z) {
  const target = zecOf(z);
  if (reduced || z === 0n) { el.textContent = target; return; }
  const end = Number(z) / 1e8;
  const decimals = (target.split(".")[1] ?? "").length;
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / 700);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = k < 1 ? (end * e).toFixed(decimals) : target;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

let last = "";
function run(fromInput = false) {
  const uri = $("uri").value.trim();
  const report = $("report");
  if (!uri) { report.hidden = true; last = ""; return; }
  if (fromInput && uri !== last) scan();
  const fresh = uri !== last;
  last = uri;

  const h = $("height").value.trim();
  const ctx = {
    network: $("net").value, funds: funds(), time: Math.floor(Date.now() / 1000),
    sender: { shielded: !$("c-sh").checked, tex: !$("c-tex").checked, revision2: !$("c-r2").checked, pq: !$("c-pq").checked },
  };
  if (h !== "") ctx.height = Number(h);
  let r;
  try {
    r = checkPaymentRequest(uri, ctx);
  } catch (e) {
    status(`Can't check with these settings: ${e.message}`, true);
    return;
  }
  status("");
  const problems = r.request.ok ? [] : r.request.problems;

  // X-ray
  const tokens = tokenize(uri);
  $("xray").innerHTML = tokens.map((t) => {
    const bad = t.kind === "junk" || problems.some((p) => pointsAt(t, p));
    const idx = t.index === undefined || t.index === null ? "" : ` data-i="${t.index}"`;
    return `<span class="t-${t.kind}${bad ? " bad" : ""}"${idx}>${esc(t.text)}</span>`;
  }).join("");

  // pipeline
  const n = r.request.ok ? r.payments.length : 0;
  const read = tokens.length > 0 && tokens[0].kind !== "junk";
  const steps = [
    read ? ["ok", "✓", "Read", `${tokens.filter((t) => t.kind === "name").length + (tokens[1]?.kind === "address" ? 1 : 0)} part${tokens.filter((t) => t.kind === "name").length + (tokens[1]?.kind === "address" ? 1 : 0) === 1 ? "" : "s"}`] : ["bad", "✕", "Read", "not a zcash: link"],
    !read ? ["", "·", "Valid", "skipped"] : r.request.ok ? ["ok", "✓", "Valid", "ZIP 321 and wallets"] : ["bad", "✕", "Valid", `${problems.length} problem${problems.length === 1 ? "" : "s"}`],
    !r.request.ok ? ["", "·", "Can you pay?", "skipped"] : r.payable ? ["ok", "✓", "Can you pay?", "from these funds"] : ["bad", "✕", "Can you pay?", n === 0 ? "nothing to pay" : "not from these funds"],
  ];
  $("pipeline").innerHTML = steps.map(([c, ic, b, s]) => `<li class="${c}"><span class="ic" aria-hidden="true">${ic}</span><span><b>${esc(b)}</b><small>${esc(s)}</small></span></li>`).join("");

  // receipt
  let stamp, headline, sub, list = "";
  if (!r.request.ok) {
    stamp = ["s-bad", "Invalid"];
    headline = "Wallets should refuse this link";
    sub = "Nothing to pay until it's fixed. What's wrong:";
    list = `<ul>${problems.map((p) => `<li>${esc(p.message)}</li>`).join("")}</ul>`;
  } else if (n === 0) {
    stamp = ["s-warn", "Empty"];
    headline = "Valid, but it asks for no payment";
    sub = "A bare zcash: link with no address.";
  } else {
    stamp = r.payable ? ["s-ok", "Payable"] : ["s-bad", "Can't pay"];
    const open = r.payments.some((p) => p.payment.zatoshis === null) ? ", plus amounts you choose" : "";
    headline = r.payable ? "Valid, and these funds can pay it" : n === 1 ? "Valid, but these funds can't pay it" : "Valid, but these funds can't pay all of it";
    sub = `${n} payment${n === 1 ? "" : "s"} in one transaction${open}.`;
    if (r.notes.length) list = `<ul>${r.notes.map((p) => `<li>${esc(p.message)}</li>`).join("")}</ul>`;
  }
  const total = r.request.ok ? r.totalZatoshis : null;
  $("receipt").innerHTML = `
    <p class="rk">${r.request.ok ? "Total requested" : "Payment link"}</p>
    ${total !== null ? `<p class="total"><span id="total">0</span><small>ZEC</small></p>` : ""}
    <p class="headline">${esc(headline)}</p>
    <p class="sub2">${esc(sub)}</p>
    ${list}
    <div class="tools"><button type="button" class="act ghost" id="copy">Copy summary</button></div>
    <span class="stamp2 ${stamp[0]}" aria-hidden="true">${esc(stamp[1])}</span>`;
  if (total !== null) countUp($("total"), total);
  $("copy").addEventListener("click", () => copySummary(r, headline));

  // payments
  const from = FUNDS[ctx.funds];
  $("payments").innerHTML = (r.request.ok ? r.payments : []).map(({ payment: p, verdict: v, memoLost }, i) => {
    const ok = PAYABLE.has(v.verdict);
    const to = ok && v.lands && LANDS[v.lands] ? LANDS[v.lands] : ["p-bad", "Blocked", WORDS[v.verdict] ?? v.verdict];
    return `
    <article class="pay d${Math.min(i + 1, 5)}" data-i="${p.index}">
      <div class="ph"><b>Payment${n > 1 ? ` ${p.index === 0 ? "(no index)" : p.index}` : ""}</b><span class="amt">${p.amount !== null ? `${esc(p.amount)} ZEC` : "Amount: you choose"}</span></div>
      <div class="route ${to[0]}">
        ${node(from)}
        <span class="wire${ok ? "" : " blocked"}" aria-hidden="true"><svg viewBox="0 0 200 18" preserveAspectRatio="none"><path class="track" d="M2 9 H198"/><path class="flow" d="M2 9 H198"/></svg>${ok ? "" : `<span class="x">✕</span>`}</span>
        ${node(to)}
      </div>
      <p class="verdict2 v-${tone(v.verdict)}">${esc(WORDS[v.verdict] ?? v.verdict)}</p>
      <dl>
        <dt>To</dt><dd class="addr">${esc(p.address)}</dd>
        ${v.skipped?.length ? `<dt>Passed over</dt><dd><ul class="skipped">${skippedLines(v.skipped).map((l) => `<li>${esc(l)}</li>`).join("")}</ul></dd>` : ""}
        ${p.label !== null ? `<dt>Label</dt><dd><span class="lbl">${esc(p.label)}</span> <span class="unchecked">written by the link's maker, not checked</span></dd>` : ""}
        ${p.memo !== null ? `<dt>Memo</dt><dd><span class="memo">${p.memoText !== null ? esc(p.memoText) || "(empty)" : `${p.memo.length} bytes, not text`}</span></dd>` : ""}
        ${p.message !== null ? `<dt>Message</dt><dd>${esc(p.message)}</dd>` : ""}
        ${p.other.length ? `<dt>Ignored</dt><dd>${p.other.map((o) => `<span class="mono">${esc(o.name)}=${esc(o.value)}</span>`).join(", ")}</dd>` : ""}
      </dl>
      <p class="msg">${esc(v.message)}</p>
      ${memoLost ? `<p class="lost">The memo can't be delivered: this payment goes to a receiver that can't carry one.</p>` : ""}
      ${v.rule ? `<p class="rule">${esc(v.rule)}</p>` : ""}
    </article>`;
  }).join("");

  report.hidden = false;
  if (fresh) {
    report.classList.remove("show");
    void report.offsetWidth;
    report.classList.add("show");
  }
}

function copySummary(r, headline) {
  const lines = [`Zcash payment link check: ${headline}.`];
  if (r.request.ok) {
    for (const { payment: p, verdict: v } of r.payments) {
      const over = v.skipped?.length ? ` (passed over: ${skippedLines(v.skipped).join("; ")})` : "";
      lines.push(`- ${p.amount ?? "any amount"} ZEC to ${p.address}: ${WORDS[v.verdict] ?? v.verdict}${over}`);
    }
    lines.push(`Total: ${zecOf(r.totalZatoshis)} ZEC. Checked as paid from ${FUNDS[funds()][1].replace("Your", "your")} (${FUNDS[funds()][2]}).`);
  } else {
    for (const p of r.request.problems) lines.push(`- ${p.message}`);
  }
  lines.push("Checked with https://cryppit.github.io/zcash-readiness/link/ (runs in the browser).");
  navigator.clipboard.writeText(lines.join("\n")).then(() => status("Summary copied."), () => status("Your browser didn't allow copying.", true));
}

// hover links the X-ray and the payment cards
function highlight(i, on) {
  document.querySelectorAll(`#xray [data-i="${i}"], #payments [data-i="${i}"]`).forEach((el) => el.classList.toggle("hl", on));
}
for (const id of ["xray", "payments"]) {
  $(id).addEventListener("mouseover", (e) => { const el = e.target.closest("[data-i]"); if (el) highlight(el.dataset.i, true); });
  $(id).addEventListener("mouseout", (e) => { const el = e.target.closest("[data-i]"); if (el) highlight(el.dataset.i, false); });
}

// QR images, read on the device by the browser's own barcode reader
const detector = "BarcodeDetector" in window ? (async () => {
  const formats = await window.BarcodeDetector.getSupportedFormats();
  return formats.includes("qr_code") ? new window.BarcodeDetector({ formats: ["qr_code"] }) : null;
})() : Promise.resolve(null);
detector.then((d) => { if (d) $("qr-label").hidden = false; });

async function readQr(file) {
  const d = await detector;
  if (!d) { status("This browser can't read QR images. Paste the link instead.", true); return; }
  if (!file || !file.type.startsWith("image/")) { status("That isn't an image.", true); return; }
  try {
    const codes = await d.detect(await createImageBitmap(file));
    const hit = codes.find((c) => /^zcash:/i.test(c.rawValue)) ?? codes[0];
    if (!hit) { status("No QR code found in that image.", true); return; }
    $("uri").value = hit.rawValue;
    last = "";
    run(true);
    status(/^zcash:/i.test(hit.rawValue) ? "Read from the QR image." : "Read from the QR image. It isn't a zcash: link.", !/^zcash:/i.test(hit.rawValue));
  } catch {
    status("Couldn't read that image.", true);
  }
}
$("qr").addEventListener("change", (e) => { readQr(e.target.files[0]); e.target.value = ""; });
const field = $("field");
field.addEventListener("dragover", (e) => { e.preventDefault(); field.classList.add("dragging"); });
field.addEventListener("dragleave", () => field.classList.remove("dragging"));
field.addEventListener("drop", (e) => {
  e.preventDefault();
  field.classList.remove("dragging");
  const file = e.dataTransfer.files[0];
  if (file) readQr(file);
});
$("uri").addEventListener("paste", (e) => {
  const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
  if (file) { e.preventDefault(); readQr(file); }
});

// buttons and inputs
$("paste").addEventListener("click", async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (!text.trim()) { status("The clipboard is empty.", true); return; }
    $("uri").value = text.trim();
    status("");
    run(true);
  } catch {
    status("Your browser didn't allow reading the clipboard. Paste with Ctrl+V or ⌘V instead.", true);
  }
});
$("clear").addEventListener("click", () => { $("uri").value = ""; status(""); run(); $("uri").focus(); });
document.querySelectorAll(".samples [data-s]").forEach((b) => b.addEventListener("click", () => {
  $("uri").value = SAMPLES[b.dataset.s];
  $("net").value = "main";
  status("");
  run(true);
}));
let timer;
$("uri").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => run(true), 150); });
for (const id of ["net", "height", "c-sh", "c-tex", "c-r2", "c-pq"]) $(id).addEventListener("input", () => run());
document.querySelectorAll('input[name="funds"]').forEach((el) => el.addEventListener("change", () => run()));

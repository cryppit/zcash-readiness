// Payment link page: reads a zcash: link with Zcash Send Guard (vendored in ../sendguard) and shows each payment.
// Nothing leaves the page.
import { checkPaymentRequest } from "../sendguard/index.js";
import { SAMPLES } from "./samples.js";

const $ = (id) => document.getElementById(id);
const OK = new Set(["pay"]);
const WARN = new Set(["pay_public", "pay_two_steps", "cannot_verify_expiry"]);
const WORDS = {
  pay: "Can pay: lands shielded", pay_public: "Can pay: lands public", pay_two_steps: "Can pay in two steps: lands public",
  cannot_pay_from_these_funds: "Can't pay from these funds", wallet_cannot_pay: "This wallet can't pay it", not_yet_payable: "Not payable yet",
  pool_frozen: "Pool frozen", pool_closed: "Pool closed", expired: "Expired", cannot_verify_expiry: "Can't check its expiry: enter the block height",
  wrong_network: "Wrong network", unsupported_address: "Unsupported address", invalid: "Invalid address",
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const zecOf = (z) => {
  const s = z.toString().padStart(9, "0");
  const f = s.slice(-8).replace(/0+$/, "");
  return f ? `${s.slice(0, -8)}.${f}` : s.slice(0, -8);
};
const list = (items) => `<ul>${items.map((p) => `<li>${esc(p.message)}</li>`).join("")}</ul>`;
const tone = (v) => (OK.has(v) ? "ok" : WARN.has(v) ? "warn" : "bad");

function run() {
  const uri = $("uri").value.trim();
  const out = $("out");
  if (!uri) { out.innerHTML = ""; return; }
  const h = $("height").value.trim();
  const ctx = {
    network: $("net").value,
    funds: $("funds").value,
    time: Math.floor(Date.now() / 1000),
    sender: { shielded: !$("c-sh").checked, tex: !$("c-tex").checked, revision2: !$("c-r2").checked, pq: !$("c-pq").checked },
  };
  if (h !== "") ctx.height = Number(h);
  let r;
  try {
    r = checkPaymentRequest(uri, ctx);
  } catch (e) {
    out.innerHTML = `<section class="res r-bad"><p class="v v-bad">Can't check with these settings</p><p>${esc(e.message)}</p></section>`;
    return;
  }
  if (!r.request.ok) {
    out.innerHTML = `<section class="res r-bad"><h3>The link</h3><p class="v v-bad">Invalid: wallets should refuse this link</p>${list(r.request.problems)}</section>`;
    return;
  }
  const n = r.payments.length;
  let head;
  if (n === 0) head = `<p class="v v-warn">Valid, but it asks for no payment</p>`;
  else {
    const words = r.payable ? "Valid, and these funds can pay it" : n === 1 ? "Valid, but these funds can't pay it" : "Valid, but these funds can't pay all of it";
    const open = r.payments.some((p) => p.payment.zatoshis === null) ? ", plus amounts the payer chooses" : "";
    head = `<p class="v ${r.payable ? "v-ok" : "v-bad"}">${words}</p><p>${n} payment${n === 1 ? "" : "s"}, ${esc(zecOf(r.totalZatoshis))} ZEC in total${open}.</p>`;
  }
  const notes = r.notes.length ? list(r.notes) : "";
  const linkTone = n === 0 ? "warn" : r.payable ? "ok" : "bad";
  out.innerHTML = `<section class="res r-${linkTone}"><h3>The link</h3>${head}${notes}</section>` + r.payments.map(({ payment: p, verdict: v, memoLost }) => `
    <section class="res r-${tone(v.verdict)}">
      <h3>Payment${n > 1 ? ` ${p.index === 0 ? "(no index)" : p.index}` : ""}</h3>
      <p class="v v-${tone(v.verdict)}">${esc(WORDS[v.verdict] ?? v.verdict)}</p>
      <dl>
        <dt>To</dt><dd class="addr">${esc(p.address)}</dd>
        ${p.label !== null ? `<dt>Label</dt><dd><span class="lbl">${esc(p.label)}</span> <span class="unchecked">written by the link's maker, not checked</span></dd>` : ""}
        <dt>Amount</dt><dd>${p.amount !== null ? `${esc(p.amount)} ZEC` : "Not set: the payer chooses"}</dd>
        ${p.memo !== null ? `<dt>Memo</dt><dd>${p.memoText !== null ? esc(p.memoText) || "(empty)" : `${p.memo.length} bytes, not text`}</dd>` : ""}
        ${p.message !== null ? `<dt>Message</dt><dd>${esc(p.message)}</dd>` : ""}
        ${p.other.length ? `<dt>Ignored</dt><dd>${p.other.map((o) => `<span class="mono">${esc(o.name)}=${esc(o.value)}</span>`).join(", ")}</dd>` : ""}
      </dl>
      <p>${esc(v.message)}</p>
      ${memoLost ? `<p class="v-warn">The memo can't be delivered: this payment goes to a receiver that can't carry one.</p>` : ""}
      ${v.rule ? `<p class="rule">${esc(v.rule)}</p>` : ""}
    </section>`).join("");
}

document.querySelectorAll(".samples [data-s]").forEach((b) => b.addEventListener("click", () => {
  $("uri").value = SAMPLES[b.dataset.s];
  $("net").value = "main";
  run();
}));
for (const id of ["uri", "funds", "net", "height", "c-sh", "c-tex", "c-r2", "c-pq"]) $(id).addEventListener("input", run);

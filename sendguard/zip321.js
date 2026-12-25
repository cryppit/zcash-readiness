// Payment links (ZIP 321): read a `zcash:` payment request URI, say exactly what it asks for, refuse it where ZIP 321
// or librustzcash's zip321 crate would, and give each payment Send Guard's payability verdict for the sender's funds.
//
// Sources: ZIP 321 (zcash/zips 7b9e678, 10 Feb 2026) and librustzcash components/zip321 (790911f7cc, 16 Dec 2026).
// A link is refused if either refuses it, and each problem says which. Where they differ, librustzcash is stricter:
// `zcash:` and parameter names are matched exactly (lowercase), every parameter needs `=`, empty query items are
// refused, every `req-` parameter is refused (including `req-asset`), and a zero amount to a transparent-only address
// is refused. Only ZIP 321 has the qchar rules, enforced here too: no `/` or `?` in a label or message, and `%` must
// start a two-digit hex escape.
import { decodeRecipient } from "./decode.js";
import { checkRecipient } from "./guard.js";
const MAX_ZATOSHIS = 2100000000000000n; // 21,000,000 ZEC
const KNOWN = new Set(["address", "amount", "memo", "label", "message"]);
const NAME = /^[A-Za-z][A-Za-z0-9+-]*$/;
const INDEX = /^[1-9][0-9]{0,3}$/;
const ADDRESS_CHARS = /^[A-Za-z0-9]+$/;
const AMOUNT = /^([0-9]+)(?:\.([0-9]{1,8}))?$/;
const BASE64URL = /^[A-Za-z0-9_-]*$/;
const QCHAR_SET = /^[A-Za-z0-9\-._~!$'()*+,;:@%]*$/;
const PCT_OK = /^(?:[^%]|%[0-9A-Fa-f]{2})*$/;
const utf8 = new TextDecoder("utf-8", { fatal: true });
const LIBRUSTZCASH = "Wallets built on librustzcash's zip321 crate refuse it.";
/** Why a qchar value can't be read: a broken %-escape (ZIP 321's grammar) or invalid UTF-8 (librustzcash). */
const textProblem = (name, value) => PCT_OK.test(value)
    ? `The value of "${name}" isn't valid UTF-8 once its %-escapes are decoded. ${LIBRUSTZCASH}`
    : `The value of "${name}" has a "%" that isn't followed by two hex digits (ZIP 321).`;
const QCHAR_MSG = (name) => `The value of "${name}" has a character a payment link can't contain (ZIP 321 allows letters, digits, -._~!$'()*+,;:@ and %-escapes).`;
function base64urlDecode(s) {
    if (s.length % 4 === 1)
        return null;
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const out = [];
    let acc = 0;
    let bits = 0;
    for (const ch of s) {
        acc = (acc << 6) | alphabet.indexOf(ch);
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            out.push((acc >> bits) & 0xff);
        }
    }
    if (bits > 0 && (acc & ((1 << bits) - 1)) !== 0)
        return null; // non-canonical trailing bits
    return Uint8Array.from(out);
}
/** Percent-decodes a qchar value as UTF-8; null when it isn't valid UTF-8. */
function decodeText(value) {
    const bytes = [];
    for (let i = 0; i < value.length; i++) {
        if (value[i] === "%") {
            bytes.push(parseInt(value.slice(i + 1, i + 3), 16));
            i += 2;
        }
        else {
            bytes.push(value.charCodeAt(i));
        }
    }
    try {
        return utf8.decode(Uint8Array.from(bytes));
    }
    catch {
        return null;
    }
}
function memoText(memo) {
    if (memo.length > 0 && memo[0] > 0xf4)
        return null;
    let end = memo.length;
    while (end > 0 && memo[end - 1] === 0)
        end--;
    try {
        return utf8.decode(memo.subarray(0, end));
    }
    catch {
        return null;
    }
}
function zec(whole, frac) {
    const w = whole.replace(/^0+(?=[0-9])/, "");
    const f = frac.replace(/0+$/, "");
    return f ? `${w}.${f}` : w;
}
/** Reads a ZIP 321 payment request URI. Refuses it, with every problem found, where ZIP 321 or librustzcash would. */
export function parsePaymentRequest(uri) {
    const problems = [];
    const notes = [];
    const fail = (p) => ({ ok: false, problems: [p] });
    if (!uri.startsWith("zcash:")) {
        if (uri.slice(0, 6).toLowerCase() === "zcash:") {
            return fail({ code: "scheme_case", message: `The link starts with "${uri.slice(0, 6)}". ${LIBRUSTZCASH} Only a lowercase "zcash:" is read.` });
        }
        return fail({ code: "not_a_zcash_uri", message: "This isn't a Zcash payment link: it must start with \"zcash:\"." });
    }
    const rest = uri.slice(6);
    if (rest.startsWith("//")) {
        return fail({ code: "authority", message: "A Zcash payment link has no \"//\" after \"zcash:\" (ZIP 321)." });
    }
    const q = rest.indexOf("?");
    const lead = q < 0 ? rest : rest.slice(0, q);
    const query = q < 0 ? null : rest.slice(q + 1);
    // Parameters grouped by payment index; the address after "zcash:" is address at index 0 (ZIP 321).
    const groups = new Map();
    const put = (index, key, raw) => {
        let g = groups.get(index);
        if (!g)
            groups.set(index, (g = new Map()));
        if (g.has(key)) {
            problems.push({ code: "duplicate", index, param: raw.name, message: `"${key}" appears twice for payment ${index} (ZIP 321).` });
            return;
        }
        g.set(key, raw);
    };
    if (lead !== "")
        put(0, "address", { name: "address", value: lead });
    if (query !== null && query !== "") {
        for (const item of query.split("&")) {
            if (item === "") {
                problems.push({ code: "syntax", message: `The link has an empty parameter ("&&" or a trailing "&"). ${LIBRUSTZCASH}` });
                continue;
            }
            const eq = item.indexOf("=");
            if (eq < 0) {
                problems.push({ code: "syntax", param: item, message: `"${item}" has no "=". ${LIBRUSTZCASH}` });
                continue;
            }
            const full = item.slice(0, eq);
            const value = item.slice(eq + 1);
            const dot = full.indexOf(".");
            const name = dot < 0 ? full : full.slice(0, dot);
            const idx = dot < 0 ? null : full.slice(dot + 1);
            if (!NAME.test(name)) {
                problems.push({ code: "bad_param_name", param: full, message: `"${full}" isn't a valid parameter name: a letter, then letters, digits, "+" or "-" (ZIP 321).` });
                continue;
            }
            if (idx !== null && !INDEX.test(idx)) {
                problems.push({ code: "bad_index", param: full, message: `"${full}" has an invalid payment index: 1 to 9999, no leading zero (ZIP 321).` });
                continue;
            }
            const index = idx === null ? 0 : Number(idx);
            if (name.startsWith("req-")) {
                if (name === "req-asset") {
                    problems.push({ code: "custom_asset_unsupported", index, param: full, message: "This asks for a Custom Asset payment (req-asset, ZIP 227). ZIP 321 defines it, but wallets built on librustzcash's zip321 crate refuse it, and this checker doesn't check Custom Asset payments." });
                }
                else {
                    problems.push({ code: "unknown_required", index, param: full, message: `"${name}" is a required parameter no wallet knows, so the whole link must be refused (ZIP 321).` });
                }
                continue;
            }
            put(index, name, { name: full, value });
        }
    }
    const payments = [];
    for (const [index, g] of [...groups].sort((a, b) => a[0] - b[0])) {
        const addr = g.get("address");
        let addressOk = true;
        let memoAllowed = true;
        if (!addr) {
            problems.push({ code: "missing_address", index, message: index === 0 ? "Parameters without an index need an address (after \"zcash:\" or as address=) (ZIP 321)." : `Payment ${index} has parameters but no address.${index} (ZIP 321).` });
            addressOk = false;
        }
        else if (!ADDRESS_CHARS.test(addr.value)) {
            problems.push({ code: "bad_address", index, param: addr.name, message: "The address has characters an address can't contain (no %-escapes allowed) (ZIP 321)." });
            addressOk = false;
        }
        else {
            const d = decodeRecipient(addr.value);
            if (!d.ok) {
                problems.push({ code: "bad_address", index, param: addr.name, message: `Not a valid Zcash address: ${d.error}` });
                addressOk = false;
            }
            else if (d.kind === "sprout") {
                problems.push({ code: "sprout", index, param: addr.name, message: "Sprout addresses can't be used in payment links (ZIP 321)." });
                addressOk = false;
            }
            else {
                memoAllowed = d.kind === "sapling" || (d.kind === "unified" && (!!d.receivers.sapling || !!d.receivers.orchard));
            }
        }
        let zatoshis = null;
        let amount = null;
        const a = g.get("amount");
        if (a) {
            const m = AMOUNT.exec(a.value);
            if (!m) {
                problems.push({ code: "bad_amount", index, param: a.name, message: `"${a.value}" isn't a valid amount: digits, optionally "." and 1 to 8 more digits, no commas or signs (ZIP 321).` });
            }
            else {
                const z = BigInt(m[1]) * 100000000n + BigInt((m[2] ?? "").padEnd(8, "0") || "0");
                if (z > MAX_ZATOSHIS) {
                    problems.push({ code: "amount_too_large", index, param: a.name, message: "The amount is over 21,000,000 ZEC (ZIP 321)." });
                }
                else if (z === 0n && addressOk && !memoAllowed) {
                    problems.push({ code: "zero_to_transparent", index, param: a.name, message: `A zero amount to a transparent address. ${LIBRUSTZCASH}` });
                }
                else {
                    zatoshis = z;
                    amount = zec(m[1], m[2] ?? "");
                }
            }
        }
        let memo = null;
        const mm = g.get("memo");
        if (mm) {
            const bytes = BASE64URL.test(mm.value) ? base64urlDecode(mm.value) : null;
            if (!bytes) {
                problems.push({ code: "bad_memo", index, param: mm.name, message: "The memo isn't base64url without padding (no +, / or =) (ZIP 321)." });
            }
            else if (bytes.length > 512) {
                problems.push({ code: "memo_too_long", index, param: mm.name, message: `The memo is ${bytes.length} bytes; at most 512 (ZIP 321).` });
            }
            else if (addressOk && !memoAllowed) {
                problems.push({ code: "memo_to_transparent", index, param: mm.name, message: "A memo for an address that can't receive one (transparent or TEX), so the whole link is invalid (ZIP 321)." });
            }
            else {
                memo = bytes;
            }
        }
        const text = (key) => {
            const r = g.get(key);
            if (!r)
                return null;
            if (!QCHAR_SET.test(r.value)) {
                problems.push({ code: "syntax", index, param: r.name, message: QCHAR_MSG(r.name) });
                return null;
            }
            const t = PCT_OK.test(r.value) ? decodeText(r.value) : null;
            if (t === null)
                problems.push({ code: "bad_text", index, param: r.name, message: textProblem(r.name, r.value) });
            return t;
        };
        const label = text("label");
        const message = text("message");
        const other = [];
        for (const [key, r] of g) {
            if (KNOWN.has(key))
                continue;
            if (!QCHAR_SET.test(r.value)) {
                problems.push({ code: "syntax", index, param: r.name, message: QCHAR_MSG(r.name) });
                continue;
            }
            const t = PCT_OK.test(r.value) ? decodeText(r.value) : null;
            if (t === null) {
                problems.push({ code: "bad_text", index, param: r.name, message: textProblem(r.name, r.value) });
                continue;
            }
            other.push({ name: r.name, value: t });
            if (KNOWN.has(key.toLowerCase())) {
                notes.push({ code: "name_case", index, param: r.name, message: `"${r.name}" isn't "${key.toLowerCase()}": wallets match parameter names exactly, so they ignore it.` });
            }
            else {
                notes.push({ code: "ignored_param", index, param: r.name, message: `"${r.name}" isn't a ZIP 321 parameter; wallets ignore it.` });
            }
        }
        if (!addr)
            continue;
        payments.push({ index, address: addr.value, zatoshis, amount, memo, memoText: memo ? memoText(memo) : null, label, message, other });
    }
    if (problems.length)
        return { ok: false, problems };
    return { ok: true, payments, notes };
}
const PAYABLE = new Set(["pay", "pay_public", "pay_two_steps"]);
/** Reads a payment link and checks each payment it asks for against the sender's funds and context. */
export function checkPaymentRequest(uri, ctx) {
    const request = parsePaymentRequest(uri);
    if (!request.ok)
        return { request, payments: [], totalZatoshis: null, payable: false, notes: [] };
    const notes = [...request.notes];
    const payments = request.payments.map((payment) => {
        const verdict = checkRecipient(payment.address, ctx);
        const memoLost = payment.memo !== null && PAYABLE.has(verdict.verdict) && verdict.memo !== true;
        if (payment.zatoshis === null)
            notes.push({ code: "no_amount", index: payment.index, message: "No amount: the wallet will ask the payer for one." });
        return { payment, verdict, memoLost };
    });
    const totalZatoshis = request.payments.reduce((s, p) => s + (p.zatoshis ?? 0n), 0n);
    const totalOk = totalZatoshis <= MAX_ZATOSHIS;
    if (!totalOk)
        notes.push({ code: "total_too_large", message: "The amounts add up to more than 21,000,000 ZEC, so no transaction can pay them all." });
    const payable = payments.length > 0 && totalOk && payments.every((p) => PAYABLE.has(p.verdict.verdict));
    return { request, payments, totalZatoshis, payable, notes };
}

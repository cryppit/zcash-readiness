// Splits a zcash: link into display tokens for the page's "X-ray" line. Display only: validity is decided by Zcash Send
// Guard, never here. Joining every token's text gives back the input exactly.

const INDEX = /^[1-9][0-9]{0,3}$/;

/**
 * @typedef {{ text: string, kind: "scheme"|"address"|"sep"|"name"|"index"|"value"|"junk",
 *             param?: string, index?: number|null }} Token
 * `param` is the full parameter name as Send Guard reports it ("amount.1"); the address after "zcash:" is "address" at
 * index 0. `index` is the payment index, or null when the index isn't valid.
 * @param {string} uri
 * @returns {Token[]}
 */
export function tokenize(uri) {
  const out = [];
  if (uri.slice(0, 6).toLowerCase() !== "zcash:") return uri ? [{ text: uri, kind: "junk" }] : [];
  out.push({ text: uri.slice(0, 6), kind: "scheme" });
  const rest = uri.slice(6);
  const q = rest.indexOf("?");
  const lead = q < 0 ? rest : rest.slice(0, q);
  if (lead) out.push({ text: lead, kind: "address", param: "address", index: 0 });
  if (q < 0) return out;
  out.push({ text: "?", kind: "sep" });
  const items = rest.slice(q + 1).split("&");
  items.forEach((item, i) => {
    if (i > 0) out.push({ text: "&", kind: "sep" });
    if (item === "") return;
    const eq = item.indexOf("=");
    const full = eq < 0 ? item : item.slice(0, eq);
    const dot = full.indexOf(".");
    const name = dot < 0 ? full : full.slice(0, dot);
    const idx = dot < 0 ? null : full.slice(dot + 1);
    const index = idx === null ? 0 : INDEX.test(idx) ? Number(idx) : null;
    const base = { param: full, index };
    out.push({ text: name, kind: "name", ...base });
    if (idx !== null) out.push({ text: `.${idx}`, kind: "index", ...base });
    if (eq >= 0) {
      out.push({ text: "=", kind: "sep", ...base });
      if (eq + 1 < item.length) out.push({ text: item.slice(eq + 1), kind: name === "address" ? "address" : "value", ...base });
    }
  });
  return out;
}

/**
 * Whether a token is what a Send Guard problem points at: its parameter, or, for a problem with only an index (a
 * missing address), every token of that payment.
 * @param {Token} t
 * @param {{ param?: string, index?: number }} p
 */
export function pointsAt(t, p) {
  if (t.param === undefined) return false;
  if (p.param !== undefined) return t.param === p.param && (p.index === undefined || t.index === p.index);
  return p.index !== undefined && t.index === p.index;
}

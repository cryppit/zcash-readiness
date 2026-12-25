// Strict decoding of Zcash recipient strings: transparent P2PKH/P2SH (Base58Check), TEX (ZIP 320), Sapling (Bech32),
// Sprout (Base58Check), and Unified Addresses (ZIP 316 Revision 0 `u`, Revision 2 `zu`/`tu`) including the ZIP 273
// post-quantum receiver (typecode 0x04, provisional) and the Revision 2 expiry metadata (0xE0, 0xE1).
import { base58CheckDecode, bech32Decode, bech32Encode, f4jumble, f4jumbleInv } from "./primitives.js";
import { orchardReceiverValid, saplingReceiverValid } from "./curves.js";
const TC = { P2PKH: 0x00, P2SH: 0x01, SAPLING: 0x02, ORCHARD: 0x03, PQ: 0x04, EXPIRY_HEIGHT: 0xe0, EXPIRY_TIME: 0xe1 };
const ITEM_LEN = { 0x00: 20, 0x01: 20, 0x02: 43, 0x03: 43, 0x04: 33, 0xe0: 4, 0xe1: 8 };
const MAX_FIELD = 0x2000000;
const isMetadata = (tc) => tc >= 0xc0 && tc <= 0xfc;
const isMustUnderstand = (tc) => tc >= 0xe0 && tc <= 0xfc;
const UNIFIED_HRP = {
    u: { prefix: "u", network: "main" },
    utest: { prefix: "u", network: "test" },
    zu: { prefix: "zu", network: "main" },
    zutest: { prefix: "zu", network: "test" },
    tu: { prefix: "tu", network: "main" },
    tutest: { prefix: "tu", network: "test" },
};
const BECH32_HRPS = new Set([...Object.keys(UNIFIED_HRP), "tex", "textest", "zs", "ztestsapling"]);
const BASE58_PREFIX = {
    "1cb8": { kind: "p2pkh", network: "main", length: 22 },
    "1cbd": { kind: "p2sh", network: "main", length: 22 },
    "1d25": { kind: "p2pkh", network: "test", length: 22 },
    "1cba": { kind: "p2sh", network: "test", length: 22 },
    "169a": { kind: "sprout", network: "main", length: 66 },
    "16b6": { kind: "sprout", network: "test", length: 66 },
};
export function decodeRecipient(input) {
    const s = input.trim();
    if (s === "")
        return { ok: false, error: "empty" };
    const sep = s.lastIndexOf("1");
    const hrpGuess = sep > 0 ? s.slice(0, sep).toLowerCase() : "";
    const looksBech32 = /^[a-z]+$/.test(hrpGuess) && (BECH32_HRPS.has(hrpGuess) || hrpGuess.endsWith("regtest"));
    const b58 = looksBech32 ? null : base58CheckDecode(s);
    if (looksBech32 || !b58) {
        const d = bech32Decode(s);
        if ("error" in d)
            return { ok: false, error: looksBech32 ? d.error : "not a Zcash address, or a bad checksum" };
        if (d.hrp.endsWith("regtest"))
            return { ok: false, regtest: true, error: "a Regtest address" };
        const unified = UNIFIED_HRP[d.hrp];
        if (unified)
            return decodeUnified(d.hrp, d.bytes, d.variant, unified.prefix, unified.network);
        if (d.hrp === "tex" || d.hrp === "textest") {
            const network = d.hrp === "tex" ? "main" : "test";
            if (d.variant !== "bech32m")
                return { ok: false, network, error: "a TEX address uses Bech32m (ZIP 320)" };
            if (d.bytes.length !== 20)
                return { ok: false, network, error: "a TEX address holds 20 bytes" };
            return { ok: true, kind: "tex", network, hash: d.bytes };
        }
        if (d.hrp === "zs" || d.hrp === "ztestsapling") {
            const network = d.hrp === "zs" ? "main" : "test";
            if (d.variant !== "bech32")
                return { ok: false, network, error: "a Sapling address uses Bech32" };
            if (d.bytes.length !== 43)
                return { ok: false, network, error: "a Sapling address holds 43 bytes" };
            if (!saplingReceiverValid(d.bytes))
                return { ok: false, network, error: "the Sapling key or diversifier is not valid" };
            return { ok: true, kind: "sapling", network };
        }
        return { ok: false, error: `not a Zcash address (prefix ${d.hrp})` };
    }
    const payload = b58;
    const p = BASE58_PREFIX[[...payload.subarray(0, 2)].map((b) => b.toString(16).padStart(2, "0")).join("")];
    if (!p || payload.length !== p.length)
        return { ok: false, error: "not a Zcash address" };
    if (p.kind === "sprout")
        return { ok: true, kind: "sprout", network: p.network };
    return { ok: true, kind: p.kind, network: p.network, hash: payload.slice(2) };
}
function compactSize(b, at) {
    const first = b[at];
    if (first === undefined)
        return null;
    if (first < 0xfd)
        return { value: first, next: at + 1 };
    const width = first === 0xfd ? 2 : first === 0xfe ? 4 : 8;
    if (at + 1 + width > b.length)
        return null;
    let v = 0;
    for (let i = width - 1; i >= 0; i--)
        v = v * 256 + (b[at + 1 + i] ?? 0);
    const min = width === 2 ? 0xfd : width === 4 ? 0x10000 : 0x100000000;
    if (v < min)
        return null; // non-canonical
    return { value: v, next: at + 1 + width };
}
function writeCompactSize(n) {
    if (n < 0xfd)
        return [n];
    if (n <= 0xffff)
        return [0xfd, n & 0xff, n >> 8];
    return [0xfe, n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff];
}
const hrpPadding = (hrp) => {
    const pad = new Uint8Array(16);
    pad.set(new TextEncoder().encode(hrp));
    return pad;
};
function decodeUnified(hrp, bytes, variant, prefix, network) {
    const fail = (error) => ({ ok: false, network, error });
    if (variant !== "bech32m")
        return fail("a unified address uses Bech32m");
    if (bytes.length < 38 || bytes.length > 4_194_368)
        return fail("wrong length for a unified address");
    const raw = f4jumbleInv(bytes);
    const pad = hrpPadding(hrp);
    if (!raw.subarray(raw.length - 16).every((b, i) => b === pad[i]))
        return fail("bad unified address padding");
    const body = raw.subarray(0, raw.length - 16);
    const items = [];
    for (let at = 0; at < body.length;) {
        const t = compactSize(body, at);
        const l = t && compactSize(body, t.next);
        if (!t || !l || t.value > MAX_FIELD || l.value > MAX_FIELD || l.next + l.value > body.length)
            return fail("malformed unified address item");
        const last = items[items.length - 1];
        if (last && last.typecode >= t.value)
            return fail("unified address items out of order");
        const want = ITEM_LEN[t.value];
        if (want !== undefined && want !== l.value)
            return fail(`wrong length for typecode 0x${t.value.toString(16).padStart(2, "0")}`);
        items.push({ typecode: t.value, data: body.slice(l.next, l.next + l.value) });
        at = l.next + l.value;
    }
    const has = (tc) => items.some((i) => i.typecode === tc);
    const get = (tc) => items.find((i) => i.typecode === tc)?.data;
    const revision = prefix === "u" ? 0 : 2;
    if (!items.some((i) => !isMetadata(i.typecode)))
        return fail("a unified address needs at least one receiver");
    if (has(TC.P2PKH) && has(TC.P2SH))
        return fail("a unified address cannot hold both P2PKH and P2SH");
    if (revision === 0) {
        if (!has(TC.SAPLING) && !has(TC.ORCHARD))
            return fail("a Revision 0 unified address needs a shielded receiver");
        if (items.some((i) => isMustUnderstand(i.typecode)))
            return fail("a Revision 0 unified address cannot carry MUST-understand metadata");
    }
    if (prefix === "zu" && (has(TC.P2PKH) || has(TC.P2SH) || has(TC.PQ)))
        return fail("a zu address cannot hold transparent receivers");
    if (has(TC.PQ) && (has(TC.P2PKH) || has(TC.P2SH) || has(TC.SAPLING))) {
        return fail("a post-quantum receiver can only be combined with Orchard (ZIP 273)");
    }
    // Every receiver must meet the validation rules of its encoding (ZIP 316; protocol spec § 5.6.3.1, § 5.6.4.2).
    if (has(TC.SAPLING) && !saplingReceiverValid(get(TC.SAPLING)))
        return fail("the Sapling receiver's key or diversifier is not valid");
    if (has(TC.ORCHARD) && !orchardReceiverValid(get(TC.ORCHARD)))
        return fail("the Orchard receiver's key is not valid");
    const receivers = {};
    const p2pkh = get(TC.P2PKH);
    const p2sh = get(TC.P2SH);
    const sapling = get(TC.SAPLING);
    const orchard = get(TC.ORCHARD);
    const pq = get(TC.PQ);
    if (p2pkh)
        receivers.p2pkh = p2pkh;
    if (p2sh)
        receivers.p2sh = p2sh;
    if (sapling)
        receivers.sapling = sapling;
    if (orchard)
        receivers.orchard = orchard;
    if (pq)
        receivers.pq = { scheme: pq[0] ?? 0, commitment: pq.slice(1) };
    const out = {
        ok: true,
        kind: "unified",
        network,
        prefix,
        revision,
        items,
        receivers,
        ignoredTypecodes: items.map((i) => i.typecode).filter((tc) => ITEM_LEN[tc] === undefined && !isMustUnderstand(tc)),
        unknownMustUnderstand: items.map((i) => i.typecode).filter((tc) => isMustUnderstand(tc) && ITEM_LEN[tc] === undefined),
    };
    const eh = get(TC.EXPIRY_HEIGHT);
    if (eh)
        out.expiryHeight = new DataView(eh.buffer, eh.byteOffset, 4).getUint32(0, true);
    const et = get(TC.EXPIRY_TIME);
    if (et)
        out.expiryTime = new DataView(et.buffer, et.byteOffset, 8).getBigUint64(0, true);
    return out;
}
/**
 * Encodes a unified address. Items are sorted by typecode unless `keepOrder` is set (for building invalid test cases).
 * Performs no validity checks: decode the result to check it.
 */
export function encodeUnified(prefix, network, items, opts = {}) {
    const hrp = network === "main" ? prefix : `${prefix}test`;
    const ordered = opts.keepOrder ? items : [...items].sort((a, b) => a.typecode - b.typecode);
    const raw = [];
    for (const it of ordered)
        raw.push(...writeCompactSize(it.typecode), ...writeCompactSize(it.data.length), ...it.data);
    raw.push(...hrpPadding(hrp));
    return bech32Encode(hrp, f4jumble(Uint8Array.from(raw)), "bech32m");
}

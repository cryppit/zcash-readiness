// Dependency-free primitives for Zcash address strings: BLAKE2b (RFC 7693), SHA-256 (FIPS 180-4), F4Jumble (ZIP 316),
// Bech32/Bech32m (BIP 173/350, without the 90-character limit, as ZIP 316 requires) and Base58Check.
// BLAKE2b, SHA-256, F4Jumble and the Bech32 decoder come from Cryppit's Where's My Swap address checker, which is
// tested against the zcash-test-vectors.
// ---------- BLAKE2b (RFC 7693), BigInt words: inputs here are a few hundred bytes ----------
const MASK64 = (1n << 64n) - 1n;
const IV = [
    0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n,
    0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n,
];
const SIGMA = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
    [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
    [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
    [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13],
    [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
    [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11],
    [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
    [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
    [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
];
const rotr64 = (x, n) => ((x >> n) | (x << (64n - n))) & MASK64;
const le64 = (b, at) => {
    let v = 0n;
    for (let i = 7; i >= 0; i--)
        v = (v << 8n) | BigInt(b[at + i] ?? 0);
    return v;
};
function compress(h, block, t, last) {
    const m = Array.from({ length: 16 }, (_, i) => le64(block, i * 8));
    const v = [...h, ...IV];
    v[12] = v[12] ^ (t & MASK64);
    v[13] = v[13] ^ (t >> 64n);
    if (last)
        v[14] = v[14] ^ MASK64;
    const g = (a, b, c, d, x, y) => {
        v[a] = (v[a] + v[b] + x) & MASK64;
        v[d] = rotr64(v[d] ^ v[a], 32n);
        v[c] = (v[c] + v[d]) & MASK64;
        v[b] = rotr64(v[b] ^ v[c], 24n);
        v[a] = (v[a] + v[b] + y) & MASK64;
        v[d] = rotr64(v[d] ^ v[a], 16n);
        v[c] = (v[c] + v[d]) & MASK64;
        v[b] = rotr64(v[b] ^ v[c], 63n);
    };
    for (let r = 0; r < 12; r++) {
        const s = SIGMA[r % 10];
        const mm = (i) => m[s[i]];
        g(0, 4, 8, 12, mm(0), mm(1));
        g(1, 5, 9, 13, mm(2), mm(3));
        g(2, 6, 10, 14, mm(4), mm(5));
        g(3, 7, 11, 15, mm(6), mm(7));
        g(0, 5, 10, 15, mm(8), mm(9));
        g(1, 6, 11, 12, mm(10), mm(11));
        g(2, 7, 8, 13, mm(12), mm(13));
        g(3, 4, 9, 14, mm(14), mm(15));
    }
    for (let i = 0; i < 8; i++)
        h[i] = h[i] ^ v[i] ^ v[i + 8];
}
/** Unkeyed BLAKE2b with an `outLen`-byte digest (1–64) and an optional 16-byte personalization. */
export function blake2b(msg, outLen, personal) {
    if (outLen < 1 || outLen > 64)
        throw new Error("BLAKE2b output length must be 1 to 64 bytes");
    const h = [...IV];
    h[0] = h[0] ^ BigInt(0x01010000 ^ outLen);
    if (personal) {
        const p = new Uint8Array(16);
        p.set(personal.subarray(0, 16));
        h[6] = h[6] ^ le64(p, 0);
        h[7] = h[7] ^ le64(p, 8);
    }
    const blocks = Math.max(1, Math.ceil(msg.length / 128));
    for (let i = 0; i < blocks; i++) {
        const block = new Uint8Array(128);
        block.set(msg.subarray(i * 128, i * 128 + 128));
        const last = i === blocks - 1;
        compress(h, block, BigInt(last ? msg.length : (i + 1) * 128), last);
    }
    const out = new Uint8Array(64);
    h.forEach((w, i) => {
        for (let j = 0; j < 8; j++)
            out[i * 8 + j] = Number((w >> BigInt(8 * j)) & 0xffn);
    });
    return out.slice(0, outLen);
}
// ---------- SHA-256 (FIPS 180-4), for Base58Check ----------
const K256 = Uint32Array.from([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
export function sha256(msg) {
    const len = msg.length;
    const padded = new Uint8Array(Math.ceil((len + 9) / 64) * 64);
    padded.set(msg);
    padded[len] = 0x80;
    const bitLen = BigInt(len) * 8n;
    for (let i = 0; i < 8; i++)
        padded[padded.length - 1 - i] = Number((bitLen >> BigInt(8 * i)) & 0xffn);
    const h = Uint32Array.from([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const w = new Uint32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));
    for (let off = 0; off < padded.length; off += 64) {
        for (let i = 0; i < 16; i++)
            w[i] = ((padded[off + 4 * i] ?? 0) << 24) | ((padded[off + 4 * i + 1] ?? 0) << 16) | ((padded[off + 4 * i + 2] ?? 0) << 8) | (padded[off + 4 * i + 3] ?? 0);
        for (let i = 16; i < 64; i++) {
            const a = w[i - 15] ?? 0;
            const b = w[i - 2] ?? 0;
            const s0 = rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3);
            const s1 = rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10);
            w[i] = ((w[i - 16] ?? 0) + s0 + (w[i - 7] ?? 0) + s1) >>> 0;
        }
        let [a, b, c, d, e, f, g, hh] = [h[0] ?? 0, h[1] ?? 0, h[2] ?? 0, h[3] ?? 0, h[4] ?? 0, h[5] ?? 0, h[6] ?? 0, h[7] ?? 0];
        for (let i = 0; i < 64; i++) {
            const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + (K256[i] ?? 0) + (w[i] ?? 0)) >>> 0;
            const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
            [hh, g, f, e, d, c, b, a] = [g, f, e, (d + t1) >>> 0, c, b, a, (t1 + t2) >>> 0];
        }
        [a, b, c, d, e, f, g, hh].forEach((x, i) => {
            h[i] = ((h[i] ?? 0) + x) >>> 0;
        });
    }
    const out = new Uint8Array(32);
    h.forEach((x, i) => {
        out[4 * i] = x >>> 24;
        out[4 * i + 1] = (x >>> 16) & 0xff;
        out[4 * i + 2] = (x >>> 8) & 0xff;
        out[4 * i + 3] = x & 0xff;
    });
    return out;
}
// ---------- F4Jumble (ZIP-316) ----------
const xor = (a, b) => a.map((x, i) => x ^ (b[i] ?? 0));
const PERSONAL_H = new TextEncoder().encode("UA_F4Jumble_H");
const PERSONAL_G = new TextEncoder().encode("UA_F4Jumble_G");
function f4H(i, u, lenL) {
    return blake2b(u, lenL, Uint8Array.from([...PERSONAL_H, i, 0, 0]));
}
function f4G(i, u, lenR) {
    const out = new Uint8Array(lenR);
    for (let j = 0; j * 64 < lenR; j++) {
        const block = blake2b(u, 64, Uint8Array.from([...PERSONAL_G, i, j & 0xff, j >> 8]));
        out.set(block.subarray(0, Math.min(64, lenR - j * 64)), j * 64);
    }
    return out;
}
// ZIP-316 (and librustzcash's VALID_LENGTH) take 38..4194368 bytes; 38 fits a transparent-only Revision 2 `tu` address.
const f4Split = (m) => {
    if (m.length < 38 || m.length > 4_194_368)
        throw new Error("F4Jumble input must be 38 to 4194368 bytes");
    return Math.min(64, Math.floor(m.length / 2));
};
export function f4jumble(m) {
    const lenL = f4Split(m);
    const lenR = m.length - lenL;
    const a = m.subarray(0, lenL);
    const b = m.subarray(lenL);
    const x = xor(b, f4G(0, a, lenR));
    const y = xor(a, f4H(0, x, lenL));
    const d = xor(x, f4G(1, y, lenR));
    const c = xor(y, f4H(1, d, lenL));
    return Uint8Array.from([...c, ...d]);
}
export function f4jumbleInv(m) {
    const lenL = f4Split(m);
    const lenR = m.length - lenL;
    const c = m.subarray(0, lenL);
    const d = m.subarray(lenL);
    const y = xor(c, f4H(1, d, lenL));
    const x = xor(d, f4G(1, y, lenR));
    const a = xor(y, f4H(0, x, lenL));
    const b = xor(x, f4G(0, a, lenR));
    return Uint8Array.from([...a, ...b]);
}
// ---------- Bech32 / Bech32m (BIP-173 / BIP-350), no length limit (ZIP-316) ----------
const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const BECH32_CONST = 1;
const BECH32M_CONST = 0x2bc830a3;
function polymod(values) {
    const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
    let chk = 1;
    for (const v of values) {
        const top = chk >>> 25;
        chk = ((chk & 0x1ffffff) << 5) ^ v;
        for (let i = 0; i < 5; i++)
            if ((top >>> i) & 1)
                chk ^= G[i] ?? 0;
    }
    return chk >>> 0;
}
export function bech32Decode(s) {
    if (s !== s.toLowerCase() && s !== s.toUpperCase())
        return { error: "mixed case" };
    const str = s.toLowerCase();
    const sep = str.lastIndexOf("1");
    if (sep < 1 || sep + 7 > str.length)
        return { error: "not Bech32" };
    const hrp = str.slice(0, sep);
    const words = [];
    for (const ch of str.slice(sep + 1)) {
        const w = CHARSET.indexOf(ch);
        if (w === -1)
            return { error: "not Bech32" };
        words.push(w);
    }
    const expand = [...hrp].map((c) => c.charCodeAt(0) >> 5).concat([0], [...hrp].map((c) => c.charCodeAt(0) & 31));
    const check = polymod([...expand, ...words]);
    const variant = check === BECH32M_CONST ? "bech32m" : check === BECH32_CONST ? "bech32" : null;
    if (!variant)
        return { error: "bad checksum" };
    const data = words.slice(0, -6);
    const out = [];
    let acc = 0;
    let bits = 0;
    for (const w of data) {
        acc = ((acc << 5) | w) & 0xfff;
        bits += 5;
        if (bits >= 8) {
            bits -= 8;
            out.push((acc >> bits) & 0xff);
        }
    }
    if (bits >= 5 || (acc & ((1 << bits) - 1)) !== 0)
        return { error: "bad padding" };
    return { hrp, bytes: Uint8Array.from(out), variant };
}
/** Bech32 (`bech32`) or Bech32m (`bech32m`) encoding of `bytes` under `hrp`, with no length limit. */
export function bech32Encode(hrp, bytes, variant) {
    const words = [];
    let acc = 0;
    let bits = 0;
    for (const b of bytes) {
        acc = ((acc << 8) | b) & 0xfff;
        bits += 8;
        while (bits >= 5) {
            bits -= 5;
            words.push((acc >> bits) & 31);
        }
    }
    if (bits > 0)
        words.push((acc << (5 - bits)) & 31);
    const expand = [...hrp].map((c) => c.charCodeAt(0) >> 5).concat([0], [...hrp].map((c) => c.charCodeAt(0) & 31));
    const pm = (polymod([...expand, ...words, 0, 0, 0, 0, 0, 0]) ^ (variant === "bech32m" ? BECH32M_CONST : BECH32_CONST)) >>> 0;
    const check = Array.from({ length: 6 }, (_, i) => (pm >>> (5 * (5 - i))) & 31);
    return `${hrp}1${[...words, ...check].map((w) => CHARSET[w]).join("")}`;
}
// ---------- Base58Check ----------
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function base58CheckEncode(payload) {
    const raw = Uint8Array.from([...payload, ...sha256(sha256(payload)).subarray(0, 4)]);
    let n = 0n;
    for (const b of raw)
        n = n * 256n + BigInt(b);
    let out = "";
    while (n > 0n) {
        out = `${B58[Number(n % 58n)] ?? ""}${out}`;
        n /= 58n;
    }
    for (const b of raw) {
        if (b !== 0)
            break;
        out = `1${out}`;
    }
    return out;
}
/** The payload of a Base58Check string, or null if a character or the checksum is wrong. */
export function base58CheckDecode(s) {
    let n = 0n;
    for (const ch of s) {
        const d = B58.indexOf(ch);
        if (d === -1)
            return null;
        n = n * 58n + BigInt(d);
    }
    const body = [];
    while (n > 0n) {
        body.unshift(Number(n & 0xffn));
        n >>= 8n;
    }
    for (const ch of s) {
        if (ch !== "1")
            break;
        body.unshift(0);
    }
    if (body.length < 5)
        return null;
    const raw = Uint8Array.from(body);
    const payload = raw.subarray(0, -4);
    const sum = sha256(sha256(payload));
    return raw.subarray(-4).every((b, i) => b === sum[i]) ? payload.slice() : null;
}
// ---------- hex ----------
export const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
export function unhex(s) {
    if (s.length % 2 !== 0 || /[^0-9a-f]/i.test(s))
        throw new Error("bad hex");
    return Uint8Array.from(s.match(/../g) ?? [], (h) => parseInt(h, 16));
}

// Receiver key validation, with no dependencies (BigInt arithmetic):
// - Sapling (protocol spec § 5.6.3.1): the address is invalid if abst_J(pk_d) is ⊥, the encoding is non-canonical,
//   or pk_d is not in J^(r)* (the prime-order subgroup without the identity). The diversifier must also be valid:
//   DiversifyHash^Sapling(d) = GroupHash^J(r)*_URS("Zcash_gd", d) ≠ ⊥ (§ 5.4.1.6, § 5.4.9.5), as sapling-crypto's
//   PaymentAddress::from_bytes checks.
// - Orchard (§ 5.6.4.2): the address is invalid if abst_P(pk_d) is ⊥ or the identity.
// These checks run only on receivers a sender is about to rely on; they are slow-ish (tens of ms) but need no WASM.
// ---------- BLAKE2s (RFC 7693) ----------
const IV32 = Uint32Array.from([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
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
/** Unkeyed BLAKE2s with an `outLen`-byte digest (1–32) and an optional 8-byte personalization. */
export function blake2s(msg, outLen, personal) {
    const h = Uint32Array.from(IV32);
    h[0] = h[0] ^ (0x01010000 ^ outLen);
    if (personal) {
        const p = new Uint8Array(8);
        p.set(personal.subarray(0, 8));
        const dv = new DataView(p.buffer);
        h[6] = h[6] ^ dv.getUint32(0, true);
        h[7] = h[7] ^ dv.getUint32(4, true);
    }
    const blocks = Math.max(1, Math.ceil(msg.length / 64));
    const v = new Uint32Array(16);
    const m = new Uint32Array(16);
    const rotr = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;
    for (let b = 0; b < blocks; b++) {
        const block = new Uint8Array(64);
        block.set(msg.subarray(b * 64, b * 64 + 64));
        const dv = new DataView(block.buffer);
        for (let i = 0; i < 16; i++)
            m[i] = dv.getUint32(i * 4, true);
        const last = b === blocks - 1;
        const t = last ? msg.length : (b + 1) * 64;
        for (let i = 0; i < 8; i++) {
            v[i] = h[i];
            v[i + 8] = IV32[i];
        }
        v[12] = v[12] ^ (t >>> 0);
        v[13] = v[13] ^ Math.floor(t / 2 ** 32);
        if (last)
            v[14] = ~v[14] >>> 0;
        const g = (a, bb, c, d, x, y) => {
            v[a] = (v[a] + v[bb] + x) >>> 0;
            v[d] = rotr(v[d] ^ v[a], 16);
            v[c] = (v[c] + v[d]) >>> 0;
            v[bb] = rotr(v[bb] ^ v[c], 12);
            v[a] = (v[a] + v[bb] + y) >>> 0;
            v[d] = rotr(v[d] ^ v[a], 8);
            v[c] = (v[c] + v[d]) >>> 0;
            v[bb] = rotr(v[bb] ^ v[c], 7);
        };
        for (let r = 0; r < 10; r++) {
            const s = SIGMA[r];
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
            h[i] = (h[i] ^ v[i] ^ v[i + 8]) >>> 0;
    }
    const out = new Uint8Array(32);
    const odv = new DataView(out.buffer);
    for (let i = 0; i < 8; i++)
        odv.setUint32(i * 4, h[i], true);
    return out.slice(0, outLen);
}
// ---------- field helpers ----------
const leInt = (b) => b.reduceRight((a, x) => (a << 8n) | BigInt(x), 0n);
function modPow(base, exp, m) {
    let r = 1n;
    let b = ((base % m) + m) % m;
    let e = exp;
    while (e > 0n) {
        if (e & 1n)
            r = (r * b) % m;
        b = (b * b) % m;
        e >>= 1n;
    }
    return r;
}
const isSquare = (x, m) => x % m === 0n || modPow(x, (m - 1n) / 2n, m) === 1n;
/** Square root mod a prime m (Tonelli–Shanks), or null if x is not a square. */
function sqrtMod(x, m) {
    const a = ((x % m) + m) % m;
    if (a === 0n)
        return 0n;
    if (!isSquare(a, m))
        return null;
    let s = 0n;
    let t = m - 1n;
    while ((t & 1n) === 0n) {
        t >>= 1n;
        s++;
    }
    let z = 2n;
    while (isSquare(z, m))
        z++;
    let c = modPow(z, t, m);
    let r = modPow(a, (t + 1n) / 2n, m);
    let tt = modPow(a, t, m);
    let k = s;
    while (tt !== 1n) {
        let i = 0n;
        let t2 = tt;
        while (t2 !== 1n) {
            t2 = (t2 * t2) % m;
            i++;
        }
        const b = modPow(c, 1n << (k - i - 1n), m);
        r = (r * b) % m;
        c = (b * b) % m;
        tt = (tt * c) % m;
        k = i;
    }
    return r;
}
// ---------- Jubjub (twisted Edwards, a = -1, over the BLS12-381 scalar field) ----------
const Q = 0x73eda753299d7d483339d80809a1d80553bda402fffe5bfeffffffff00000001n;
const R_J = 0x0e7db4ea6533afa906673b0101343b00a6682093ccc81082d0970e5ed6f72cb7n;
const modq = (x) => ((x % Q) + Q) % Q;
const invq = (x) => modPow(x, Q - 2n, Q);
const D_J = modq(-10240n * invq(10241n));
const J_IDENTITY = { u: 0n, v: 1n };
function jAdd(p, q) {
    const t = modq(D_J * p.u * q.u * p.v * q.v);
    return {
        u: modq((p.u * q.v + p.v * q.u) * invq(modq(1n + t))),
        v: modq((p.v * q.v + p.u * q.u) * invq(modq(1n - t))),
    };
}
function jMul(p, k) {
    let r = J_IDENTITY;
    let a = p;
    let e = k;
    while (e > 0n) {
        if (e & 1n)
            r = jAdd(r, a);
        a = jAdd(a, a);
        e >>= 1n;
    }
    return r;
}
const jIsIdentity = (p) => p.u === 0n && p.v === 1n;
/** abst_J: 32 bytes (v little-endian, sign of u in bit 255) to a point, or null for ⊥ or a non-canonical encoding. */
export function jubjubDecode(b) {
    if (b.length !== 32)
        return null;
    const sign = BigInt((b[31] ?? 0) >> 7);
    const v = leInt(b) & ((1n << 255n) - 1n);
    if (v >= Q)
        return null;
    const v2 = modq(v * v);
    const u = sqrtMod(modq((v2 - 1n) * invq(modq(D_J * v2 + 1n))), Q);
    if (u === null)
        return null;
    if (u === 0n && sign === 1n)
        return null;
    return { u: (u & 1n) === sign ? u : modq(-u), v };
}
const URS = new TextEncoder().encode("096b36a5804bfacef1691e173c366a47ff5ba84a44f26ddd7e8d9f79d5b42df0");
const GD_PERSONAL = new TextEncoder().encode("Zcash_gd");
/** DiversifyHash^Sapling(d): GroupHash^J(r)*_URS("Zcash_gd", d), or null for ⊥. */
export function saplingDiversifyHash(d) {
    const p = jubjubDecode(blake2s(Uint8Array.from([...URS, ...d]), 32, GD_PERSONAL));
    if (!p)
        return null;
    const q = jMul(p, 8n);
    return jIsIdentity(q) ? null : q;
}
/** A 43-byte Sapling raw address: a valid diversifier and pk_d in J^(r)*. */
export function saplingReceiverValid(raw) {
    if (raw.length !== 43)
        return false;
    const pk = jubjubDecode(raw.subarray(11));
    if (!pk || jIsIdentity(pk) || !jIsIdentity(jMul(pk, R_J)))
        return false;
    return saplingDiversifyHash(raw.subarray(0, 11)) !== null;
}
// ---------- Pallas (y^2 = x^3 + 5) ----------
const P = 0x40000000000000000000000000000000224698fc094cf91b992d30ed00000001n;
/** A 43-byte Orchard raw address: abst_P(pk_d) is neither ⊥ nor the identity. (Every Orchard diversifier is valid.) */
export function orchardReceiverValid(raw) {
    if (raw.length !== 43)
        return false;
    const b = raw.subarray(11);
    const sign = (b[31] ?? 0) >> 7;
    const x = leInt(b) & ((1n << 255n) - 1n);
    if (x >= P)
        return false;
    if (x === 0n && sign === 0)
        return false; // the identity
    const y2 = (((x * x) % P) * x + 5n) % P;
    if (y2 === 0n)
        return sign === 0;
    return isSquare(y2, P);
}

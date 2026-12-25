// Is a transaction built for the network upgrade it will be sent under, and what does a node's "incorrect consensus
// branch id" rejection mean for the user?
//
// From v5 on, a transaction names the upgrade it was built for (its consensus branch ID, bytes 8..11). A node rejects
// one built for any other upgrade. An app that missed an upgrade therefore fails every send, with errors like
// "incorrect consensus branch id" (an old Zkool build after NU7) or "transaction did not pass consensus validation:
// transaction uses an incorrect consensus branch id" (an SDK that predates NU8). Nothing is sent, so the funds are safe,
// but users can't tell that from the raw text.
import { ACTIVATION } from "./guard.js";
/** Consensus branch IDs and the upgrade each names (zcash_protocol 0.12.0 BranchId). */
export const BRANCH_IDS = new Map([
    [0x5ba8_1b19, "Overwinter"], [0x76b8_09bb, "Sapling"], [0x2bb4_0e60, "Blossom"], [0xf5b9_230b, "Heartwood"],
    [0xe9ff_75a6, "Canopy"], [0xc2d6_d0b4, "NU5"], [0xc8e7_1055, "NU6"], [0x4dec_4df0, "NU6.1"],
    [0x5437_f330, "NU6.2"], [0x37a5_165b, "NU6.3"], [0x7719_0ad9, "NU7"], [0x42e1_3092, "NU8"],
]);
/**
 * Upgrade activation heights this module knows, newest first. Mainnet NU6.3, NU7 and NU8 are the heights real blocks
 * switch branch ID at; Testnet NU7's height is not pinned, so between NU6.3 and NU8 on Testnet the upgrade is unknown.
 */
const EPOCHS = {
    main: [
        { height: ACTIVATION.nu8.main, name: "NU8", branchId: 0x42e1_3092 },
        { height: 3_543_405, name: "NU7", branchId: 0x7719_0ad9 },
        { height: ACTIVATION.nu6_3.main, name: "NU6.3", branchId: 0x37a5_165b },
    ],
    test: [{ height: ACTIVATION.nu8.test, name: "NU8", branchId: 0x42e1_3092 }],
};
/** The upgrade in effect for a block at `height`, or null when this module can't say. */
export function upgradeAt(network, height) {
    const list = EPOCHS[network];
    for (let i = 0; i < list.length; i++) {
        if (height >= list[i].height)
            return list[i];
    }
    return null;
}
const fmt = (n) => n.toLocaleString("en-US");
const nameOf = (id) => BRANCH_IDS.get(id) ?? `unknown branch ID 0x${id.toString(16).padStart(8, "0")}`;
/** The consensus branch ID a raw transaction (hex) was built for; null for v4 and older, which don't carry one. */
function txBranchId(txHex) {
    if (!/^(?:[0-9a-fA-F]{2})*$/.test(txHex))
        throw new Error("transaction is not hex");
    const b = Uint8Array.from((txHex.match(/../g) ?? []).map((h) => parseInt(h, 16)));
    if (b.length < 4)
        throw new Error("transaction is too short to have a header");
    const header = (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0;
    const version = header & 0x7fff_ffff;
    if (version < 5)
        return null;
    if (b.length < 12)
        throw new Error("transaction is too short to have a consensus branch ID");
    return (b[8] | (b[9] << 8) | (b[10] << 16) | (b[11] << 24)) >>> 0;
}
const NEEDS_UPDATE = "This app needs an update before it can send. Your ZEC is safe: the network refused the transaction, so nothing was sent.";
/**
 * Before sending: is `txHex` built for the upgrade in effect at the next block (`height`)? Catches an outdated app
 * before the node refuses the transaction, including a node or light-wallet server that drops it without an error.
 */
export function checkTxUpgrade(txHex, ctx) {
    const id = txBranchId(txHex);
    const current = upgradeAt(ctx.network, ctx.height);
    if (id === null)
        return { ok: null, txUpgrade: null, networkUpgrade: current?.name ?? null, message: "This transaction format (v4 or older) does not carry a consensus branch ID, so it can't be checked here." };
    const txUpgrade = nameOf(id);
    if (!current)
        return { ok: null, txUpgrade, networkUpgrade: null, message: `Can't tell which upgrade is in effect at block ${fmt(ctx.height)} on ${ctx.network === "main" ? "Mainnet" : "Testnet"}.` };
    if (id === current.branchId)
        return { ok: true, txUpgrade, networkUpgrade: current.name, message: null };
    const later = EPOCHS[ctx.network].find((e) => e.branchId === id && e.height > ctx.height);
    if (later)
        return { ok: false, txUpgrade, networkUpgrade: current.name, message: `The transaction is built for ${later.name}, which activates at block ${fmt(later.height)}. Until then the network is on ${current.name} and will refuse it.` };
    return { ok: false, txUpgrade, networkUpgrade: current.name, message: `${NEEDS_UPDATE} It built the transaction for ${txUpgrade}, but the network has been on ${current.name} since block ${fmt(current.height)}.` };
}
/**
 * Turns a node's or light-wallet server's error for a failed send into a plain message. Give the transaction and the
 * height too, and it says which upgrade the app is behind.
 */
export function explainSendError(input) {
    if (!/incorrect consensus branch id/i.test(input.error))
        return { code: "unknown", message: null };
    if (input.txHex && input.network && input.height !== undefined) {
        const c = checkTxUpgrade(input.txHex, { network: input.network, height: input.height });
        if (c.ok === false && c.txUpgrade && c.networkUpgrade) {
            return { code: "outdated_app", message: c.message, appUpgrade: c.txUpgrade, networkUpgrade: c.networkUpgrade };
        }
    }
    return { code: "outdated_app", message: NEEDS_UPDATE };
}

// Helpers for mining pools: miner usernames, and a per-recipient check before a batched payout, so one unpayable
// address is held back instead of making the wallet refuse the whole batch.
import { checkRecipient } from "./guard.js";
/** A Stratum username is "<address>[.<worker>]": returns the address part, trimmed. */
export function minerAddressFromUsername(username) {
    return username.trim().split(".")[0] ?? "";
}
const PAYABLE = new Set(["pay", "pay_public", "pay_two_steps"]);
/**
 * Splits a payout batch (address -> amount, as passed to z_sendmany) into what can be paid from `ctx.funds` at
 * `ctx.height` and what must be held back, with the reason. Amounts are passed through unchanged.
 *
 * `twoSteps` repeats the entries of `pay` that need two transactions: TEX addresses paid from shielded funds
 * (ZIP 320). A wallet that can't make both steps inside one batch should pay those separately.
 */
export function checkPayoutBatch(batch, ctx) {
    const pay = {};
    const twoSteps = {};
    const held = [];
    for (const [address, amount] of Object.entries(batch)) {
        const verdict = checkRecipient(address, ctx);
        if (PAYABLE.has(verdict.verdict)) {
            pay[address] = amount;
            if (verdict.verdict === "pay_two_steps")
                twoSteps[address] = amount;
        }
        else
            held.push({ address, amount, verdict });
    }
    return { pay, twoSteps, held };
}

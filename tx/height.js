// The height a transaction sent now would be mined at, estimated from the Zcash Canary's last check (same site,
// /zcash-canary/data/status.json): the tip it saw, plus one block per 25 seconds since (the target spacing since NU7;
// Zebra's POST_NU7_POW_TARGET_SPACING), plus one for the next block. Blocks arrive at random, so the estimate drifts
// further the older the check is; near an expiry the page asks for the exact height. A run that couldn't read the
// chain keeps the previous run's tip under a new checkedAt (zcash-canary src/run.ts), so such a run gives no estimate.

export const BLOCK_SECONDS = 25;
const MIN_CLOSE_CALL_BLOCKS = 40;

/** How many blocks either side of an estimate are too close to call: 3 standard deviations of the random arrivals since
 *  the check (about the square root of the count), and never fewer than 40. */
export function closeCallBlocks(blocksSince) {
  return Math.max(MIN_CLOSE_CALL_BLOCKS, Math.ceil(3 * Math.sqrt(blocksSince)));
}

/**
 * @param {unknown} status the Canary's status.json
 * @param {number} nowMs
 * @returns {{ nextHeight: number, tip: number, checkedAt: string, blocksSince: number } | null}
 */
export function estimateNextHeight(status, nowMs) {
  if (!status || typeof status !== "object") return null;
  const { network, tip, checkedAt, errors, blocks } = /** @type {{ network?: unknown, tip?: unknown, checkedAt?: unknown, errors?: unknown, blocks?: { scannedThisRun?: unknown } }} */ (status);
  if (network !== "main" || !Number.isInteger(tip) || typeof checkedAt !== "string") return null;
  // The tip is this run's only if the run read blocks and its only errors (if any) were the mempool's.
  if (!(Number.isInteger(blocks?.scannedThisRun) && /** @type {number} */ (blocks.scannedThisRun) > 0)) return null;
  if (Array.isArray(errors) && errors.some((e) => !String(e).startsWith("mempool:"))) return null;
  const at = Date.parse(checkedAt);
  if (!Number.isFinite(at)) return null;
  const blocksSince = Math.max(0, Math.floor((nowMs - at) / (BLOCK_SECONDS * 1000)));
  const now = /** @type {number} */ (tip) + blocksSince;
  return { nextHeight: now + 1, tip: now, checkedAt, blocksSince };
}

/** True when an estimated height is too close to the expiry height to say whether it has passed. */
export function expiryTooCloseToCall(expiryHeight, height, estimated, blocksSince = 0) {
  return estimated && expiryHeight > 0 && Math.abs(expiryHeight - height) <= closeCallBlocks(blocksSince);
}

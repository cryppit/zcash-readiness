// Words for Zcash Send Guard's Verdict.skipped: the receivers of a unified address passed over before the one the
// verdict pays, in preference order, and why. Display only: which receiver is paid is decided by Send Guard.

const NAMES = { orchard: "Orchard", sapling: "Sapling" };
const WHY = {
  pool_frozen: "its pool is frozen",
  pool_closed: "its pool is closed to new notes",
  sender_cannot_build: "this wallet can't send shielded payments",
  funds_not_allowed: "since NU8 it can only be paid from Sapling funds",
  coinbase_not_allowed: "since NU8 a block reward can't go to it",
};

/**
 * @param {{ receiver: string, reason: string }[] | undefined} skipped
 * @returns {string[]} one line per receiver passed over, e.g. "Sapling receiver: its pool is frozen"
 */
export function skippedLines(skipped) {
  return (skipped ?? []).map(({ receiver, reason }) => `${NAMES[receiver] ?? receiver} receiver: ${WHY[reason] ?? "passed over"}`);
}

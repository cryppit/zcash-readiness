// The stamp and headline for a checkTxAcceptance result. A "close call" is an expiry too near an estimated height to
// say whether it has passed; it decides the verdict only when nothing else refuses the transaction.
const fmt = (n) => n.toLocaleString("en-US");

/**
 * @param {{ ok: boolean | null, problems: Array<{ code: string }>, expiryHeight: number | null, message?: string | null }} r
 * @param {boolean} close
 * @param {number} [closeBlocks]
 */
export function verdictOf(r, close, closeBlocks = 0) {
  const onlyExpiry = r.problems.every((p) => p.code === "expired");
  if (close && r.ok !== null && onlyExpiry) {
    return {
      stamp: ["s-warn", "Close call"],
      headline: `Its expiry, block ${fmt(r.expiryHeight)}, is within ${fmt(closeBlocks)} blocks of the estimated height, so it may or may not have expired. Everything else passed.`,
      askExactHeight: true,
    };
  }
  if (r.ok === true) return { stamp: ["s-ok", "Passes"], headline: "The network will take this header: the right format, the right upgrade, and not expired.", askExactHeight: false };
  if (r.ok === false) return { stamp: ["s-bad", "Refused"], headline: "The network will refuse this transaction.", askExactHeight: false };
  return { stamp: ["s-warn", "Can't tell"], headline: r.message ?? "Can't tell.", askExactHeight: false };
}

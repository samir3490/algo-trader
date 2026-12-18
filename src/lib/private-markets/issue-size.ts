/**
 * NSE often publishes issueSize as share count, not ₹ crore.
 * Convert when the number looks like share count and a price is known.
 */
export function toIssueSizeCr(opts: {
  issueSize?: number;
  issueSizeCr?: number;
  priceHigh?: number;
  priceLow?: number;
}): number | undefined {
  if (opts.issueSizeCr != null && Number.isFinite(opts.issueSizeCr) && opts.issueSizeCr > 0) {
    return opts.issueSizeCr;
  }
  const size = opts.issueSize;
  if (size == null || !Number.isFinite(size) || size <= 0) return undefined;

  // Already looks like ₹ crore (typical IPO sizes)
  if (size < 50_000) return size;

  const px = opts.priceHigh ?? opts.priceLow;
  if (px != null && px > 0) {
    // shares × price / 1e7 = ₹ crore
    return Math.round((size * px) / 1e7 * 100) / 100;
  }
  return undefined;
}

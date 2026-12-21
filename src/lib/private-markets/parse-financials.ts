/** Parse UnlistedZone-style financial tables from HTML (never invents values). */

function cellNums(rowInnerHtml: string): number[] {
  const out: number[] = [];
  for (const m of rowInnerHtml.matchAll(
    /class="num[^"]*"[^>]*>\s*([-—]?[\d,.]+|—)/gi
  )) {
    const raw = m[1].replace(/,/g, "").replace(/—/g, "").trim();
    if (!raw) continue;
    const n = Number(raw);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

function rowInner(html: string, label: string): string | null {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = html.match(
    new RegExp(`<td[^>]*>\\s*${escaped}\\s*</td>([\\s\\S]*?)</tr>`, "i")
  );
  return m ? m[1] : null;
}

/** Latest YoY revenue growth % from a Revenue/Sales history row. */
export function parseRevenueGrowthPct(html: string): number | undefined {
  const inner =
    rowInner(html, "Revenue") ||
    rowInner(html, "Sales") ||
    rowInner(html, "Total Income");
  if (!inner) return undefined;
  const yoySpan = inner.match(
    /class="yoy\s+(up|down)"[^>]*>[\s\S]*?(?:▲|▼)?\s*(?:<!--\s*-->)?\s*(\d+)/i
  );
  if (yoySpan) {
    const n = Number(yoySpan[2]);
    if (!Number.isFinite(n)) return undefined;
    return yoySpan[1].toLowerCase() === "down" ? -n : n;
  }
  const yoyLoose = inner.match(/yoy[^>]*>[\s\S]*?(?:▲|▼)?\s*(\d+)\s*%?/i);
  if (yoyLoose) {
    const n = Number(yoyLoose[1]);
    if (!Number.isFinite(n)) return undefined;
    if (/▼|yoy\s*down/i.test(inner)) return -n;
    return n;
  }
  const nums = cellNums(inner);
  if (nums.length >= 2) {
    const prev = nums[nums.length - 2];
    const last = nums[nums.length - 1];
    if (prev > 0) return Math.round(((last - prev) / prev) * 1000) / 10;
  }
  return undefined;
}

/** Latest OPM (%) from financial table. */
export function parseOperatingMarginPct(html: string): number | undefined {
  const inner =
    rowInner(html, "OPM (%)") ||
    rowInner(html, "OPM%") ||
    rowInner(html, "EBITDA Margin") ||
    rowInner(html, "EBITDA Margin (%)");
  if (!inner) return undefined;
  const nums = cellNums(inner);
  if (!nums.length) return undefined;
  return nums[nums.length - 1];
}

/**
 * Peer comparison OPM gap in percentage points (company − peer average).
 * Expects UnlistedZone "Versus listed peers" table with OPM (%) row.
 */
export function parsePeerMarginGapPp(html: string): number | undefined {
  const m = html.match(
    /Versus listed peers[\s\S]*?<td[^>]*>\s*OPM\s*\(%\)\s*<\/td>([\s\S]*?)<\/tr>/i
  );
  if (!m) return undefined;
  const nums = cellNums(m[1]);
  // Sometimes peers include % sign in text — also catch those
  const pctTexts = [...m[1].matchAll(/>([\d.]+)\s*%?</g)].map((x) =>
    Number(x[1])
  );
  const vals = (nums.length >= 2 ? nums : pctTexts).filter((n) =>
    Number.isFinite(n)
  );
  if (vals.length < 2) return undefined;
  const company = vals[0];
  const peers = vals.slice(1);
  if (!peers.length) return undefined;
  const peerAvg = peers.reduce((a, b) => a + b, 0) / peers.length;
  return Math.round((company - peerAvg) * 10) / 10;
}

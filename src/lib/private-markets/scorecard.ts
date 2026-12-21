import type {
  DataConfidence,
  OpportunityAnalysis,
  PrivateMarketItem,
  Recommendation,
  RiskLevel,
  ScoredPrivateMarketItem,
  StrengthLabel,
  StrengthScore,
} from "@/lib/private-markets/types";
import {
  governanceFlagsForName,
  textualNegativeFlags,
} from "@/lib/private-markets/governance-flags";
import { toIssueSizeCr } from "@/lib/private-markets/issue-size";

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function labelFor(score: number): StrengthLabel {
  if (score >= 70) return "Strong";
  if (score >= 45) return "Watch";
  return "Weak";
}

function isOpenStatus(status?: string): boolean {
  return (status || "").toLowerCase() === "open";
}

function isSme(segment?: string): boolean {
  return (segment || "").toUpperCase().includes("SME");
}

function isMainboard(segment?: string): boolean {
  const s = (segment || "").toLowerCase();
  return s.includes("main") || s.includes("equity");
}

/** Prefer issueSizeCr; convert NSE share-count issueSize when needed. */
export function resolvedIssueSizeCr(item: PrivateMarketItem): number | undefined {
  return toIssueSizeCr({
    issueSizeCr: item.issueSizeCr,
    issueSize: item.issueSize,
    priceHigh: item.priceHigh,
    priceLow: item.priceLow,
  });
}

function estimateMinInvestment(item: PrivateMarketItem): number | undefined {
  if (item.minInvestment != null && item.minInvestment > 0) return item.minInvestment;
  const lot = item.lotSize;
  const px = item.priceHigh ?? item.priceLow;
  if (lot != null && lot > 0 && px != null && px > 0) {
    return Math.round(lot * px);
  }
  return undefined;
}

function countKnownFields(item: PrivateMarketItem): { known: number; relevant: number } {
  const byKind: Record<string, (keyof PrivateMarketItem)[]> = {
    ipo: [
      "gmp",
      "gmpPct",
      "subscriptionTimes",
      "pe",
      "fireRating",
      "segment",
      "status",
      "issueSizeCr",
      "lotSize",
      "openDate",
      "closeDate",
    ],
    unlisted: [
      "pe",
      "pb",
      "roe",
      "roce",
      "pat",
      "priceHigh",
      "priceLow",
      "priceText",
      "revenueGrowthPct",
      "operatingMarginPct",
    ],
    lvx: ["stage", "sector", "roe", "minInvestment", "notes", "priceText"],
    corporate_bond: ["creditRating", "yieldPct", "couponPct", "faceValue", "priceText"],
    govt_bond: ["yieldPct", "couponPct", "faceValue", "priceText"],
    ncd: ["creditRating", "yieldPct", "couponPct", "faceValue", "priceText"],
    reit: ["nav", "distributionYieldPct", "pe", "priceHigh", "priceText"],
    invit: ["nav", "distributionYieldPct", "pe", "priceHigh", "priceText"],
    rights: ["priceHigh", "priceLow", "subscriptionTimes", "openDate", "closeDate"],
    buyback: ["priceHigh", "openDate", "closeDate", "status", "notes"],
  };
  const fields = byKind[item.kind] || ["priceText", "notes", "status"];

  let known = 0;
  for (const key of fields) {
    const v = item[key];
    if (v != null && v !== "") known += 1;
  }
  // Count normalized issue size too
  if (resolvedIssueSizeCr(item) != null && !fields.includes("issueSizeCr")) {
    /* no-op for count */
  } else if (resolvedIssueSizeCr(item) != null && item.issueSizeCr == null) {
    known += 1;
  }
  return { known, relevant: fields.length };
}

function dataConfidenceFor(item: PrivateMarketItem): DataConfidence {
  const { known, relevant } = countKnownFields(item);
  const ratio = relevant > 0 ? known / relevant : 0;
  if (ratio >= 0.55) return "High";
  if (ratio >= 0.3) return "Medium";
  return "Low";
}

/** Mandatory red flags from available fields only — never invents facts. */
export function collectRedFlags(item: PrivateMarketItem): string[] {
  const flags: string[] = [
    ...governanceFlagsForName(item.name),
  ];

  if (item.kind === "ipo") {
    if (
      item.gmpPct != null &&
      item.gmpPct < 0 &&
      item.subscriptionTimes != null &&
      item.subscriptionTimes < 1
    ) {
      flags.push("Negative GMP and undersubscribed");
    }
    if (item.pe != null && item.pe > 80 && isSme(item.segment)) {
      flags.push("Very rich P/E on SME board");
    }
    if (isOpenStatus(item.status) && item.gmp == null && item.gmpPct == null) {
      flags.push("Open issue with no GMP reported");
    }
  }

  if (item.kind === "unlisted") {
    if (item.pat != null && item.pat < 0) {
      flags.push("Loss-making (negative PAT)");
    }
    if (item.roe != null && item.roe < 0 && item.roce != null && item.roce < 0) {
      flags.push("Negative ROE and ROCE");
    }
    if (item.pe != null && item.pe > 100) {
      flags.push("Extreme P/E (>100)");
    }
    // Severe quality hits: shrinking sales + thin margins together
    if (
      item.revenueGrowthPct != null &&
      item.revenueGrowthPct < 0 &&
      item.operatingMarginPct != null &&
      item.operatingMarginPct < 5
    ) {
      flags.push(
        `Shrinking sales (${item.revenueGrowthPct}%) with very low OPM (${item.operatingMarginPct}%)`
      );
    }
  }

  if (item.kind === "lvx") {
    const stage = (item.stage || "").toLowerCase();
    if (stage.includes("seed") || stage.includes("angel") || stage.includes("pre-seed")) {
      if (item.roe == null && item.pat == null) {
        flags.push("Early-stage deal with no published profitability metrics");
      }
    }
  }

  if (
    item.kind === "corporate_bond" ||
    item.kind === "ncd"
  ) {
    const rating = (item.creditRating || "").toUpperCase();
    if (rating && /BB|B\b|C\b|D\b|DEFAULT/.test(rating)) {
      flags.push(`Weak / speculative credit rating (${item.creditRating})`);
    }
  }

  // Serious textual negatives from notes become hard flags
  for (const t of textualNegativeFlags(item)) {
    if (/governance|fraud|insolvency|default/i.test(t)) flags.push(t);
  }

  return Array.from(new Set(flags));
}

export function collectCautionNotes(item: PrivateMarketItem): string[] {
  const notes: string[] = [];
  for (const t of textualNegativeFlags(item)) {
    if (!/governance|fraud|insolvency|default/i.test(t)) notes.push(t);
  }
  if (item.kind === "ipo" && isSme(item.segment)) {
    notes.push("SME board — higher volatility / disclosure risk");
  }
  if (item.fireRating != null && item.fireRating <= 2) {
    notes.push(`Low tracker rating ${item.fireRating}/5`);
  }
  if (item.kind === "unlisted" || item.kind === "ipo" || item.kind === "lvx") {
    if (item.revenueGrowthPct != null && item.revenueGrowthPct < 8) {
      notes.push(
        item.revenueGrowthPct <= 0
          ? `Flat/declining revenue (${item.revenueGrowthPct}% YoY)`
          : `Soft revenue growth (${item.revenueGrowthPct}% YoY)`
      );
    }
    if (item.operatingMarginPct != null && item.operatingMarginPct < 10) {
      notes.push(`Low operating margin (${item.operatingMarginPct}%)`);
    }
    if (item.peerMarginGapPp != null && item.peerMarginGapPp <= -5) {
      notes.push(
        `OPM lags listed peers by ${Math.abs(item.peerMarginGapPp)}pp`
      );
    }
  }
  return Array.from(new Set(notes));
}

function scoreIpoListingGain(item: PrivateMarketItem): number {
  let score = 30;
  if (item.gmpPct != null) {
    if (item.gmpPct >= 40) score += 35;
    else if (item.gmpPct >= 15) score += 22;
    else if (item.gmpPct > 0) score += 10;
    else if (item.gmpPct < 0) score -= 20;
  } else if (item.gmp != null) {
    if (item.gmp >= 50) score += 28;
    else if (item.gmp > 0) score += 12;
    else if (item.gmp < 0) score -= 16;
  }
  const sub = item.subscriptionTimes;
  if (sub != null && sub > 0) {
    if (sub >= 5) score += 25;
    else if (sub >= 1.5) score += 14;
    else if (sub >= 1) score += 6;
    else score -= 15;
  }
  if (item.fireRating != null && item.fireRating >= 4) score += 8;
  if (isSme(item.segment)) score -= 5;
  return clamp(Math.round(score), 0, 100);
}

function scoreIpoLongTerm(item: PrivateMarketItem): number {
  let score = 40;
  if (item.pe != null && item.pe > 0) {
    if (item.pe <= 25) score += 20;
    else if (item.pe <= 50) score += 8;
    else score -= 12;
  }
  if (isMainboard(item.segment)) score += 10;
  if (isSme(item.segment)) score -= 8;
  const size = resolvedIssueSizeCr(item);
  if (size != null && size >= 1000) score += 8;
  else if (size != null && size < 50) score -= 6;
  if (item.fireRating != null) {
    if (item.fireRating >= 4) score += 10;
    else if (item.fireRating <= 1) score -= 8;
  }
  if (item.roe != null) {
    if (item.roe >= 15) score += 12;
    else if (item.roe < 0) score -= 10;
  }
  return clamp(Math.round(score), 0, 100);
}

function scoreIpo(item: PrivateMarketItem): StrengthScore {
  let score = 35;
  const reasons: string[] = [];

  if (item.gmp != null && item.gmpPct != null) {
    if (item.gmpPct >= 40) {
      score += 22;
      reasons.push(`Hot GMP ₹${item.gmp} (${item.gmpPct.toFixed(1)}%)`);
    } else if (item.gmpPct >= 15) {
      score += 14;
      reasons.push(`Solid GMP ₹${item.gmp} (${item.gmpPct.toFixed(1)}%)`);
    } else if (item.gmpPct > 0) {
      score += 6;
      reasons.push(`Mild GMP ₹${item.gmp} (${item.gmpPct.toFixed(1)}%)`);
    } else if (item.gmpPct < 0) {
      score -= 14;
      reasons.push(`Negative GMP ₹${item.gmp} (${item.gmpPct.toFixed(1)}%)`);
    }
  } else if (item.gmp != null) {
    if (item.gmp >= 50) {
      score += 16;
      reasons.push(`High GMP ₹${item.gmp}`);
    } else if (item.gmp > 0) {
      score += 8;
      reasons.push(`Positive GMP ₹${item.gmp}`);
    } else if (item.gmp < 0) {
      score -= 12;
      reasons.push(`Negative GMP ₹${item.gmp}`);
    }
  } else {
    reasons.push("GMP not reported yet");
  }

  const sub = item.subscriptionTimes;
  if (sub != null && sub > 0) {
    if (sub >= 5) {
      score += 20;
      reasons.push(`Heavy demand ${sub.toFixed(2)}x`);
    } else if (sub >= 1.5) {
      score += 12;
      reasons.push(`Covered ${sub.toFixed(2)}x`);
    } else if (sub >= 1) {
      score += 5;
      reasons.push(`Barely covered ${sub.toFixed(2)}x`);
    } else {
      score -= 12;
      reasons.push(`Undersubscribed ${sub.toFixed(2)}x`);
    }
  }

  if (item.pe != null && item.pe > 0) {
    if (item.pe <= 25) {
      score += 12;
      reasons.push(`Reasonable P/E ${item.pe}`);
    } else if (item.pe <= 50) {
      score += 4;
      reasons.push(`Elevated P/E ${item.pe}`);
    } else {
      score -= 8;
      reasons.push(`Rich P/E ${item.pe}`);
    }
  }

  if (item.fireRating != null) {
    if (item.fireRating >= 4) {
      score += 8;
      reasons.push(`Tracker rating ${item.fireRating}/5`);
    } else if (item.fireRating <= 1) {
      score -= 4;
      reasons.push(`Low tracker rating ${item.fireRating}/5`);
    }
  }

  if (isSme(item.segment)) {
    score -= 4;
    reasons.push("SME board (higher risk)");
  } else if (isMainboard(item.segment)) {
    score += 4;
    reasons.push("Mainboard");
  }

  const size = resolvedIssueSizeCr(item);
  if (size != null && size >= 1000) {
    score += 4;
    reasons.push(`Large issue ₹${size.toFixed(0)} Cr`);
  }

  if (isOpenStatus(item.status)) {
    score += 4;
    reasons.push("Issue open now");
  }

  score = clamp(Math.round(score), 0, 100);
  return { score, label: labelFor(score), reasons: reasons.slice(0, 4) };
}

function scoreUnlisted(item: PrivateMarketItem): StrengthScore {
  let score = 40;
  const reasons: string[] = [];

  if (item.roe != null) {
    if (item.roe >= 20) {
      score += 18;
      reasons.push(`Strong ROE ${item.roe}%`);
    } else if (item.roe >= 10) {
      score += 10;
      reasons.push(`Healthy ROE ${item.roe}%`);
    } else if (item.roe > 0) {
      score += 2;
      reasons.push(`Low ROE ${item.roe}%`);
    } else {
      score -= 14;
      reasons.push(`Negative ROE ${item.roe}%`);
    }
  }

  if (item.roce != null) {
    if (item.roce >= 15) {
      score += 10;
      reasons.push(`Good ROCE ${item.roce}%`);
    } else if (item.roce < 0) {
      score -= 8;
      reasons.push(`Negative ROCE ${item.roce}%`);
    }
  }

  if (item.pe != null && item.pe > 0) {
    if (item.pe <= 25) {
      score += 10;
      reasons.push(`Attractive P/E ${item.pe}`);
    } else if (item.pe <= 60) {
      score += 2;
      reasons.push(`Fair/high P/E ${item.pe}`);
    } else {
      score -= 8;
      reasons.push(`Expensive P/E ${item.pe}`);
    }
  }

  if (item.pb != null && item.pb > 0) {
    if (item.pb <= 3) {
      score += 8;
      reasons.push(`Reasonable P/B ${item.pb}`);
    } else if (item.pb > 8) {
      score -= 6;
      reasons.push(`High P/B ${item.pb}`);
    }
  }

  if (item.pat != null) {
    if (item.pat > 0) {
      score += 8;
      reasons.push(`Profit PAT ${item.pat}`);
    } else {
      score -= 10;
      reasons.push(`Loss-making PAT ${item.pat}`);
    }
  }

  if (item.revenueGrowthPct != null) {
    if (item.revenueGrowthPct >= 20) {
      score += 8;
      reasons.push(`Strong rev growth ${item.revenueGrowthPct}%`);
    } else if (item.revenueGrowthPct >= 8) {
      score += 3;
      reasons.push(`Rev growth ${item.revenueGrowthPct}%`);
    } else if (item.revenueGrowthPct > 0) {
      score -= 8;
      reasons.push(`Soft rev growth ${item.revenueGrowthPct}%`);
    } else {
      score -= 12;
      reasons.push(`Flat/declining rev ${item.revenueGrowthPct}%`);
    }
  }

  if (item.operatingMarginPct != null) {
    if (item.operatingMarginPct >= 15) {
      score += 8;
      reasons.push(`Healthy OPM ${item.operatingMarginPct}%`);
    } else if (item.operatingMarginPct >= 10) {
      score += 2;
      reasons.push(`OPM ${item.operatingMarginPct}%`);
    } else {
      score -= 10;
      reasons.push(`Low OPM ${item.operatingMarginPct}%`);
    }
  }

  if (item.peerMarginGapPp != null && item.peerMarginGapPp <= -5) {
    score -= 12;
    reasons.push(`OPM ${Math.abs(item.peerMarginGapPp)}pp below peers`);
  }

  if (item.priceHigh || item.priceLow) {
    score += 3;
  }

  if (reasons.length === 0) {
    reasons.push("Thin public fundamentals — dig deeper before deciding");
  }

  score = clamp(Math.round(score), 0, 100);
  return { score, label: labelFor(score), reasons: reasons.slice(0, 5) };
}

function scoreLvx(item: PrivateMarketItem): StrengthScore {
  let score = 50;
  const reasons: string[] = [];

  if (item.stage) {
    const s = item.stage.toLowerCase();
    if (s.includes("growth") || s.includes("series c") || s.includes("series d")) {
      score += 15;
      reasons.push(`Later stage (${item.stage})`);
    } else if (s.includes("series a") || s.includes("series b")) {
      score += 10;
      reasons.push(`Mid stage (${item.stage})`);
    } else if (s.includes("seed") || s.includes("angel")) {
      score += 2;
      reasons.push(`Early stage (${item.stage})`);
    } else {
      reasons.push(`Stage: ${item.stage}`);
    }
  }

  if (item.sector) {
    score += 8;
    reasons.push(`Sector ${item.sector}`);
  }
  if (item.roe != null && item.roe >= 15) {
    score += 10;
    reasons.push(`ROE ${item.roe}%`);
  }
  if (item.notes) {
    score += 4;
    reasons.push(item.notes.slice(0, 80));
  }

  score = clamp(Math.round(score), 0, 100);
  return {
    score,
    label: labelFor(score),
    reasons: reasons.slice(0, 4).length
      ? reasons.slice(0, 4)
      : ["LVX deal — review platform memo"],
  };
}

function scoreBondLike(item: PrivateMarketItem): StrengthScore {
  let score = 45;
  const reasons: string[] = [];
  const rating = (item.creditRating || "").toUpperCase();
  if (rating.includes("AAA")) {
    score += 25;
    reasons.push(`Credit ${item.creditRating}`);
  } else if (rating.includes("AA")) {
    score += 18;
    reasons.push(`Credit ${item.creditRating}`);
  } else if (rating.includes("A")) {
    score += 10;
    reasons.push(`Credit ${item.creditRating}`);
  } else if (rating) {
    score -= 8;
    reasons.push(`Credit ${item.creditRating}`);
  } else {
    reasons.push("Credit rating not available");
  }
  if (item.yieldPct != null) {
    if (item.yieldPct >= 8 && item.yieldPct <= 12) {
      score += 12;
      reasons.push(`Yield ${item.yieldPct}%`);
    } else if (item.yieldPct > 14) {
      score -= 6;
      reasons.push(`Very high yield ${item.yieldPct}% (risk premium?)`);
    } else if (item.yieldPct > 0) {
      score += 4;
      reasons.push(`Yield ${item.yieldPct}%`);
    }
  }
  if (item.kind === "govt_bond") {
    score += 10;
    reasons.push("Sovereign / govt-linked");
  }
  if (reasons.length === 0) reasons.push("Limited bond fields — review offer document");
  score = clamp(Math.round(score), 0, 100);
  return { score, label: labelFor(score), reasons: reasons.slice(0, 4) };
}

function scoreReitLike(item: PrivateMarketItem): StrengthScore {
  let score = 42;
  const reasons: string[] = [];
  if (item.distributionYieldPct != null) {
    if (item.distributionYieldPct >= 6 && item.distributionYieldPct <= 10) {
      score += 18;
      reasons.push(`Distribution yield ${item.distributionYieldPct}%`);
    } else if (item.distributionYieldPct > 0) {
      score += 8;
      reasons.push(`Distribution yield ${item.distributionYieldPct}%`);
    }
  }
  if (item.nav != null && item.priceHigh != null && item.nav > 0) {
    const premium = ((item.priceHigh - item.nav) / item.nav) * 100;
    if (premium <= 5) {
      score += 12;
      reasons.push(`Near NAV (${premium.toFixed(1)}%)`);
    } else if (premium > 20) {
      score -= 10;
      reasons.push(`Rich vs NAV (+${premium.toFixed(1)}%)`);
    } else {
      reasons.push(`Vs NAV ${premium.toFixed(1)}%`);
    }
  }
  if (item.pe != null && item.pe > 0 && item.pe <= 20) {
    score += 8;
    reasons.push(`P/E ${item.pe}`);
  }
  if (reasons.length === 0) reasons.push("REIT/InvIT metrics thin — check offer docs");
  score = clamp(Math.round(score), 0, 100);
  return { score, label: labelFor(score), reasons: reasons.slice(0, 4) };
}

function scoreRights(item: PrivateMarketItem): StrengthScore {
  let score = 40;
  const reasons: string[] = [];
  if (item.priceHigh != null && item.priceLow != null && item.priceLow > 0) {
    const discount =
      ((item.priceHigh - item.priceLow) / item.priceHigh) * 100;
    // For rights, priceHigh may be cum-rights / offer varies — use notes when present
    reasons.push(`Price band ₹${item.priceLow}–${item.priceHigh}`);
    if (discount > 0) score += 6;
  } else if (item.priceText) {
    reasons.push(`Price ${item.priceText}`);
    score += 4;
  }
  if (isOpenStatus(item.status)) {
    score += 8;
    reasons.push("Rights window open");
  }
  if (item.subscriptionTimes != null && item.subscriptionTimes >= 1) {
    score += 10;
    reasons.push(`Subscribed ${item.subscriptionTimes.toFixed(2)}x`);
  }
  if (reasons.length === 0) reasons.push("Rights issue — verify entitlement & ratio");
  score = clamp(Math.round(score), 0, 100);
  return { score, label: labelFor(score), reasons: reasons.slice(0, 4) };
}

function scoreBuyback(item: PrivateMarketItem): StrengthScore {
  let score = 48;
  const reasons: string[] = [];
  if (item.priceHigh != null) {
    score += 10;
    reasons.push(`Buyback price ₹${item.priceHigh}`);
  }
  if (isOpenStatus(item.status)) {
    score += 10;
    reasons.push("Buyback open");
  }
  if (item.notes) reasons.push(item.notes.slice(0, 80));
  if (reasons.length === 0) reasons.push("Buyback — check tender ratio & tax");
  score = clamp(Math.round(score), 0, 100);
  return { score, label: labelFor(score), reasons: reasons.slice(0, 4) };
}

/** Transparent rule scorecard using GMP, demand, and fundamentals. */
export function scorePrivateMarketItem(item: PrivateMarketItem): StrengthScore {
  switch (item.kind) {
    case "ipo":
      return scoreIpo(item);
    case "unlisted":
      return scoreUnlisted(item);
    case "lvx":
      return scoreLvx(item);
    case "corporate_bond":
    case "govt_bond":
    case "ncd":
      return scoreBondLike(item);
    case "reit":
    case "invit":
      return scoreReitLike(item);
    case "rights":
      return scoreRights(item);
    case "buyback":
      return scoreBuyback(item);
    default:
      return { score: 40, label: "Watch", reasons: ["Unknown kind"] };
  }
}

function riskFor(
  item: PrivateMarketItem,
  strength: StrengthScore,
  redFlags: string[]
): RiskLevel {
  if (redFlags.length >= 2) return "Critical";
  if (redFlags.length === 1) return "High";
  if (item.kind === "lvx") return "High";
  if (isSme(item.segment)) return strength.score >= 60 ? "Medium" : "High";
  if (item.kind === "unlisted") return "Medium";
  if (strength.score >= 70) return "Low";
  if (strength.score >= 45) return "Medium";
  return "High";
}

function horizonFor(item: PrivateMarketItem): string {
  switch (item.kind) {
    case "ipo":
      return "Listing / 6–18 months";
    case "unlisted":
      return "Medium–long (illiquid)";
    case "lvx":
      return "Long (private / lock-up)";
    case "corporate_bond":
    case "govt_bond":
    case "ncd":
      return "Hold to maturity / secondary";
    case "reit":
    case "invit":
      return "Income + medium–long";
    case "rights":
      return "Short (rights window)";
    case "buyback":
      return "Short (tender window)";
    default:
      return "Review terms";
  }
}

function capitalBlockingNote(item: PrivateMarketItem): string | undefined {
  if (item.kind === "ipo") {
    if (item.closeDate || item.listingDate) {
      return [
        "IPO application capital is blocked until allotment / refund",
        item.closeDate ? `closes ${item.closeDate}` : null,
        item.listingDate ? `lists ${item.listingDate}` : null,
      ]
        .filter(Boolean)
        .join(" · ");
    }
    return "IPO application capital is blocked until allotment / refund";
  }
  if (item.kind === "unlisted") {
    return "Unlisted shares are typically illiquid — exit timing uncertain";
  }
  if (item.kind === "lvx") {
    return "Private deals often have lock-ups; check LVX deal terms";
  }
  if (item.kind === "rights") {
    return "Rights require applying with capital during the offer window";
  }
  if (item.kind === "buyback") {
    return "Tendered shares are blocked until buyback settles";
  }
  return undefined;
}

function recommendationFor(
  strength: StrengthScore,
  redFlags: string[],
  confidence: DataConfidence
): Recommendation {
  if (redFlags.length > 0) return "Avoid";
  if (confidence === "Low") return "Insufficient data";
  if (strength.label === "Strong") return "Consider";
  if (strength.label === "Watch") return "Watch";
  return "Avoid";
}

/** Apply red-flag override: cap score and force Weak when serious concerns exist. */
function applyRedFlagOverride(
  strength: StrengthScore,
  redFlags: string[]
): StrengthScore {
  if (redFlags.length === 0) return strength;
  const capped = clamp(Math.min(strength.score, 40), 0, 100);
  const reasons = [
    `Red flag: ${redFlags[0]}`,
    ...strength.reasons.filter((r) => !r.startsWith("Red flag")),
  ].slice(0, 4);
  return { score: capped, label: "Weak", reasons };
}

/** Full analysis for API / UI — research only, no fabricated fields. */
export function analyzePrivateMarketItem(
  item: PrivateMarketItem
): OpportunityAnalysis {
  const redFlags = collectRedFlags(item);
  const cautionNotes = collectCautionNotes(item);
  let strength = scorePrivateMarketItem(item);
  if (cautionNotes.length && redFlags.length === 0) {
    const adjusted = clamp(strength.score - cautionNotes.length * 4, 0, 100);
    strength = {
      score: adjusted,
      label: labelFor(adjusted),
      reasons: [
        ...cautionNotes.slice(0, 1).map((c) => `Caution: ${c}`),
        ...strength.reasons,
      ].slice(0, 4),
    };
  }
  strength = applyRedFlagOverride(strength, redFlags);
  const dataConfidence = dataConfidenceFor(item);
  const listingGainScore =
    item.kind === "ipo" ? scoreIpoListingGain(item) : undefined;
  const longTermScore = item.kind === "ipo" ? scoreIpoLongTerm(item) : undefined;

  return {
    strength,
    listingGainScore,
    longTermScore,
    riskLevel: riskFor(item, strength, redFlags),
    dataConfidence,
    recommendation: recommendationFor(strength, redFlags, dataConfidence),
    redFlags,
    cautionNotes,
    investmentHorizon: horizonFor(item),
    minInvestmentEstimate: estimateMinInvestment(item),
    capitalBlockingNote: capitalBlockingNote(item),
  };
}

export function toScoredPrivateMarketItem(
  item: PrivateMarketItem
): ScoredPrivateMarketItem {
  const analysis = analyzePrivateMarketItem(item);
  return { ...item, ...analysis };
}

import type {
  PrivateMarketItem,
  StrengthLabel,
  StrengthScore,
} from "@/lib/private-markets/types";

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function labelFor(score: number): StrengthLabel {
  if (score >= 70) return "Strong";
  if (score >= 45) return "Watch";
  return "Weak";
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

  if ((item.segment || "").toUpperCase().includes("SME")) {
    score -= 4;
    reasons.push("SME board (higher risk)");
  } else if ((item.segment || "").toLowerCase().includes("main")) {
    score += 4;
    reasons.push("Mainboard");
  }

  if (item.issueSizeCr != null && item.issueSizeCr >= 1000) {
    score += 4;
    reasons.push(`Large issue ₹${item.issueSizeCr.toFixed(0)} Cr`);
  }

  if ((item.status || "").toLowerCase() === "open") {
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

  if (item.priceHigh || item.priceLow) {
    score += 3;
  }

  if (reasons.length === 0) {
    reasons.push("Thin public fundamentals — dig deeper before deciding");
  }

  score = clamp(Math.round(score), 0, 100);
  return { score, label: labelFor(score), reasons: reasons.slice(0, 4) };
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

/** Transparent rule scorecard using GMP, demand, and fundamentals. */
export function scorePrivateMarketItem(item: PrivateMarketItem): StrengthScore {
  switch (item.kind) {
    case "ipo":
      return scoreIpo(item);
    case "unlisted":
      return scoreUnlisted(item);
    case "lvx":
      return scoreLvx(item);
    default:
      return { score: 40, label: "Watch", reasons: ["Unknown kind"] };
  }
}

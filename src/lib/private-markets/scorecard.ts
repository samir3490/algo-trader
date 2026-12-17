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
  let score = 40;
  const reasons: string[] = [];

  const sub = item.subscriptionTimes;
  if (sub != null && sub > 0) {
    if (sub >= 5) {
      score += 28;
      reasons.push(`Strong demand (${sub.toFixed(2)}x subscribed)`);
    } else if (sub >= 2) {
      score += 18;
      reasons.push(`Decent demand (${sub.toFixed(2)}x)`);
    } else if (sub >= 1) {
      score += 8;
      reasons.push(`Covered (~${sub.toFixed(2)}x)`);
    } else {
      score -= 12;
      reasons.push(`Weak subscription (${sub.toFixed(2)}x)`);
    }
  } else {
    reasons.push("Subscription not yet available");
  }

  if (item.gmp != null) {
    if (item.gmp >= 50) {
      score += 18;
      reasons.push(`High GMP ₹${item.gmp}`);
    } else if (item.gmp >= 10) {
      score += 10;
      reasons.push(`Positive GMP ₹${item.gmp}`);
    } else if (item.gmp > 0) {
      score += 4;
      reasons.push(`Mild GMP ₹${item.gmp}`);
    } else if (item.gmp < 0) {
      score -= 15;
      reasons.push(`Negative GMP ₹${item.gmp}`);
    }
  }

  const seg = (item.segment || "").toUpperCase();
  if (seg.includes("SME")) {
    score -= 5;
    reasons.push("SME listing (higher volatility)");
  } else if (seg.includes("EQ") || seg.includes("MAIN") || !seg) {
    score += 5;
    reasons.push("Mainboard / equity segment");
  }

  if (item.status?.toLowerCase() === "active") {
    score += 5;
    reasons.push("Issue currently open");
  }

  score = clamp(Math.round(score), 0, 100);
  return { score, label: labelFor(score), reasons };
}

function scoreUnlisted(item: PrivateMarketItem): StrengthScore {
  let score = 45;
  const reasons: string[] = [];

  const mid =
    item.priceHigh && item.priceLow
      ? (item.priceHigh + item.priceLow) / 2
      : item.priceHigh || item.priceLow || 0;

  if (mid > 0) {
    score += 10;
    reasons.push(`Indicative price ₹${mid}`);
  } else {
    score -= 10;
    reasons.push("No indicative price");
  }

  const stage = (item.stage || "").toLowerCase();
  if (stage.includes("ipo") || stage.includes("sebi") || stage.includes("rhp")) {
    score += 15;
    reasons.push(`Closer to listing (${item.stage})`);
  } else if (stage) {
    score += 5;
    reasons.push(`Stage: ${item.stage}`);
  }

  if (item.sector) {
    score += 5;
    reasons.push(`Sector: ${item.sector}`);
  }

  // Freshness: prefer items fetched recently (snapshot age handled at UI)
  score += 5;
  reasons.push("Unlisted quotes are indicative only");

  score = clamp(Math.round(score), 0, 100);
  return { score, label: labelFor(score), reasons };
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
    } else if (s.includes("seed") || s.includes("angel") || s.includes("pre-seed")) {
      score += 2;
      reasons.push(`Early stage (${item.stage})`);
    } else {
      reasons.push(`Stage: ${item.stage}`);
    }
  } else {
    reasons.push("Stage not provided");
  }

  if (item.sector) {
    score += 8;
    reasons.push(`Sector: ${item.sector}`);
  }
  if (item.minInvestment && item.minInvestment > 0) {
    score += 5;
    reasons.push(`Ticket from ₹${item.minInvestment.toLocaleString("en-IN")}`);
  }
  if (item.notes) {
    score += 5;
    reasons.push("Deal notes available");
  }

  score = clamp(Math.round(score), 0, 100);
  return { score, label: labelFor(score), reasons };
}

function scoreNews(item: PrivateMarketItem): StrengthScore {
  return {
    score: 40,
    label: "Watch",
    reasons: ["News context only — not a scored deal", item.sourceName],
  };
}

/** Transparent rule scorecard for private-market research rows. */
export function scorePrivateMarketItem(item: PrivateMarketItem): StrengthScore {
  switch (item.kind) {
    case "ipo":
      return scoreIpo(item);
    case "unlisted":
      return scoreUnlisted(item);
    case "lvx":
      return scoreLvx(item);
    case "news":
      return scoreNews(item);
    default:
      return { score: 40, label: "Watch", reasons: ["Unknown kind"] };
  }
}

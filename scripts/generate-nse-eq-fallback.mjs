import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dir = path.join(process.env.TEMP || "/tmp", "nse-universe");

function parseCsv(file) {
  const text = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  const lines = text.split(/\r?\n/).filter((line) => line.trim());
  const header = lines[0].split(",").map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cols = line.split(",");
    const row = {};
    header.forEach((key, i) => {
      row[key] = (cols[i] || "").trim();
    });
    return row;
  });
}

const PSU = new Set([
  "BANKBARODA",
  "BANKINDIA",
  "CANBK",
  "CENTRALBK",
  "INDIANB",
  "IOB",
  "MAHABANK",
  "PNB",
  "PSB",
  "UCOBANK",
  "UNIONBANK",
]);

const INDUSTRY = {
  "Automobile and Auto Components": "auto",
  "Capital Goods": "infra",
  Chemicals: "fmcg",
  Construction: "infra",
  "Construction Materials": "infra",
  "Consumer Durables": "fmcg",
  "Consumer Services": "fmcg",
  Diversified: "infra",
  "Fast Moving Consumer Goods": "fmcg",
  "Financial Services": "financial_services",
  "Forest Materials": "infra",
  Healthcare: "pharma",
  "Information Technology": "it",
  "Media Entertainment & Publication": "media",
  "Metals & Mining": "metal",
  "Oil Gas & Consumable Fuels": "energy",
  Power: "energy",
  Realty: "realty",
  Services: "infra",
  Telecommunication: "media",
  Textiles: "fmcg",
  Utilities: "energy",
};

const NAME_RULES = [
  ["psu_bank", /\b(bank of baroda|bank of india|bank of maharashtra|canara bank|central bank|indian bank|indian overseas|punjab national|punjab & sind|uco bank|union bank)\b/i],
  ["bank", /\bbank\b/i],
  ["pharma", /\b(pharma|pharmaceutical|drug|drugs|healthcare|hospital|hospitals|laborator|lifescience|life science|biotech|medic|diagnostic)\b/i],
  ["it", /\b(software|infotech|infosystem|infosystems|technologies|technology|digital|cyber)\b/i],
  ["metal", /\b(steel|metal|metals|aluminium|aluminum|zinc|copper|mining|mineral|minerals|ispat|alloy|alloys|iron)\b/i],
  ["energy", /\b(power|energy|oil|gas|petroleum|petro|coal|solar|renewable)\b/i],
  ["realty", /\b(realty|real estate|estate|housing|properties|property|builders|developer|developers)\b/i],
  ["auto", /\b(motor|motors|auto|automobile|automotive|tyre|tyres|vehicle|vehicles)\b/i],
  ["media", /\b(media|broadcast|broadcasting|publication|publications|entertainment|television|telecom|telecommunication)\b/i],
  ["financial_services", /\b(finance|financial|finserv|insurance|capital|investment|investments|securities|leasing|credit)\b/i],
  ["infra", /\b(cement|cements|infra|infrastructure|construction|engineering|engineers|industrial|industries|projects|shipping|logistics|welding)\b/i],
  ["fmcg", /\b(food|foods|sugar|tea|coffee|dairy|consumer|textile|textiles|paint|paints|fmcg|agro|agrolife|chemical|chemicals|fashion|fashions|hotel|hotels|surfacts|surfactants|spintex|decor)\b/i],
];

function sectorFor(symbol, name, industry) {
  if (PSU.has(symbol)) return "psu_bank";
  if (industry && INDUSTRY[industry]) {
    const mapped = INDUSTRY[industry];
    if (mapped === "financial_services" && /\bbank\b/i.test(`${name} ${symbol}`)) {
      return PSU.has(symbol) ? "psu_bank" : "bank";
    }
    return mapped;
  }
  const haystack = `${name} ${symbol}`;
  for (const [sector, pattern] of NAME_RULES) {
    if (pattern.test(haystack)) return sector;
  }
  return "";
}

const equity = parseCsv(path.join(dir, "equity.csv")).filter((row) => row.SERIES === "EQ");
const industryBySymbol = new Map();
for (const file of ["total.csv", "micro.csv", "small.csv", "mid.csv"]) {
  for (const row of parseCsv(path.join(dir, file))) {
    const symbol = (row.Symbol || "").trim().toUpperCase();
    if (symbol && row.Industry && !industryBySymbol.has(symbol)) {
      industryBySymbol.set(symbol, row.Industry.trim());
    }
  }
}

const rows = equity
  .map((row) => {
    const symbol = row.SYMBOL.trim().toUpperCase();
    const name = row["NAME OF COMPANY"].trim();
    const sector = sectorFor(symbol, name, industryBySymbol.get(symbol) || "");
    return { symbol, name, sector };
  })
  .filter((row) => row.symbol)
  .sort((a, b) => a.symbol.localeCompare(b.symbol));

const unique = [];
const seen = new Set();
for (const row of rows) {
  if (seen.has(row.symbol)) continue;
  seen.add(row.symbol);
  unique.push(row);
}

const unmappedIndustry = unique.filter((row) => !industryBySymbol.has(row.symbol)).length;
const body = unique
  .map(
    (row) =>
      `  { symbol: ${JSON.stringify(row.symbol)}, name: ${JSON.stringify(row.name)}, sector: ${JSON.stringify(row.sector)} },`
  )
  .join("\n");

const out = `/** Generated from NSE EQUITY_L.csv EQ series. Refresh with scripts/generate-nse-eq-fallback.mjs. */
export interface NseEqFallbackRow {
  symbol: string;
  name: string;
  sector: string;
}

export const NSE_EQ_FALLBACK: NseEqFallbackRow[] = [
${body}
];
`;

fs.writeFileSync(path.join(root, "src/lib/universe/nse-eq-fallback.ts"), out);
console.log(`wrote ${unique.length} EQ rows; without NSE industry ${unmappedIndustry}`);

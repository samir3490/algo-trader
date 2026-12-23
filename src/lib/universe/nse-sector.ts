import type { SectorId } from "@/lib/universe/sectors";

const PSU_BANK_SYMBOLS = new Set([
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

const INDUSTRY_SECTOR: Record<string, SectorId> = {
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

const NAME_RULES: Array<{ sector: SectorId; pattern: RegExp }> = [
  { sector: "psu_bank", pattern: /\b(bank of baroda|bank of india|bank of maharashtra|canara bank|central bank|indian bank|indian overseas|punjab national|punjab & sind|uco bank|union bank)\b/i },
  { sector: "bank", pattern: /\bbank\b/i },
  { sector: "pharma", pattern: /\b(pharma|pharmaceutical|drug|drugs|healthcare|hospital|hospitals|laborator|lifescience|life science|biotech|medic|diagnostic)\b/i },
  { sector: "it", pattern: /\b(software|infotech|infosystem|infosystems|technologies|technology|digital|cyber)\b/i },
  { sector: "metal", pattern: /\b(steel|metal|metals|aluminium|aluminum|zinc|copper|mining|mineral|minerals|ispat|alloy|alloys|iron)\b/i },
  { sector: "energy", pattern: /\b(power|energy|oil|gas|petroleum|petro|coal|solar|renewable)\b/i },
  { sector: "realty", pattern: /\b(realty|real estate|estate|housing|properties|property|builders|developer|developers)\b/i },
  { sector: "auto", pattern: /\b(motor|motors|auto|automobile|automotive|tyre|tyres|vehicle|vehicles)\b/i },
  { sector: "media", pattern: /\b(media|broadcast|broadcasting|publication|publications|entertainment|television|telecom|telecommunication)\b/i },
  { sector: "financial_services", pattern: /\b(finance|financial|finserv|insurance|capital|investment|investments|securities|leasing|credit)\b/i },
  { sector: "infra", pattern: /\b(cement|cements|infra|infrastructure|construction|engineering|engineers|industrial|industries|projects|shipping|logistics|welding)\b/i },
  { sector: "fmcg", pattern: /\b(food|foods|sugar|tea|coffee|dairy|consumer|textile|textiles|paint|paints|fmcg|agro|agrolife|chemical|chemicals|fashion|fashions|hotel|hotels|surfacts|surfactants|spintex|decor)\b/i },
];

export function sectorFromBankSymbol(symbol: string): SectorId | null {
  const sym = symbol.trim().toUpperCase();
  if (PSU_BANK_SYMBOLS.has(sym)) return "psu_bank";
  return null;
}

export function sectorFromNseIndustry(
  industry: string,
  symbol: string
): SectorId | null {
  const bank = sectorFromBankSymbol(symbol);
  if (bank) return bank;
  const mapped = INDUSTRY_SECTOR[industry.trim()];
  if (!mapped) return null;
  if (mapped === "financial_services" && /\bbank\b/i.test(symbol)) return "bank";
  return mapped;
}

export function sectorFromCompanyName(
  name: string,
  symbol: string
): SectorId | null {
  const bank = sectorFromBankSymbol(symbol);
  if (bank) return bank;
  const haystack = `${name} ${symbol}`;
  for (const rule of NAME_RULES) {
    if (rule.pattern.test(haystack)) return rule.sector;
  }
  return null;
}

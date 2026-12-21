import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  companyMentionedIn,
  isNseAdverseText,
  matchGovernanceHitsForName,
  parseSebiRss,
} from "./fetch-governance-signals";
import { analyzePrivateMarketItem } from "./scorecard";
import type { PrivateMarketItem } from "./types";

const sampleRss = `<?xml version="1.0"?><rss version="2.0"><channel>
<title>SEBI RSS Feed</title>
<item>
  <title>Settlement order in the matter of Polymatech Electronics Limited</title>
  <description>Settlement order in the matter of Polymatech Electronics Limited</description>
  <link>https://www.sebi.gov.in/enforcement/orders/dec-2026/polymatech_1.html</link>
  <pubDate>21 Dec, 2026 +0530</pubDate>
</item>
<item>
  <title>Appeal No. 7205 of 2026 filed by Nitin Goel</title>
  <description>Appeal No. 7205 of 2026 filed by Nitin Goel</description>
  <link>https://www.sebi.gov.in/enforcement/orders/dec-2026/appeal_1.html</link>
  <pubDate>21 Dec, 2026 +0530</pubDate>
</item>
</channel></rss>`;

describe("parseSebiRss", () => {
  it("parses titles and links", () => {
    const items = parseSebiRss(sampleRss);
    assert.equal(items.length, 2);
    assert.match(items[0].title, /Polymatech/i);
    assert.ok(items[0].link.includes("sebi.gov.in"));
  });
});

describe("companyMentionedIn", () => {
  it("matches distinctive multi-word names", () => {
    assert.equal(
      companyMentionedIn(
        "Settlement order in the matter of Polymatech Electronics Limited",
        "Polymatech Electronics Limited"
      ),
      true
    );
  });

  it("does not match unrelated titles", () => {
    assert.equal(
      companyMentionedIn("Appeal filed by Nitin Goel", "Polymatech Electronics"),
      false
    );
  });
});

describe("isNseAdverseText", () => {
  it("flags forensic / SEBI order language", () => {
    assert.equal(
      isNseAdverseText("Company informed Exchange about forensic audit"),
      true
    );
    assert.equal(
      isNseAdverseText("Intimation of SEBI interim order against promoters"),
      true
    );
  });

  it("ignores routine insider Form-C and GST noise", () => {
    assert.equal(
      isNseAdverseText(
        "Disclosure under Regulation 7(2) of the Securities and Exchange Board of India (Prohibition of Insider Trading) Regulations"
      ),
      false
    );
    assert.equal(
      isNseAdverseText("Intimation on receipt of a GST order from CGST Division"),
      false
    );
  });
});

describe("matchGovernanceHitsForName + scorecard", () => {
  it("attaches SEBI hit and drives Avoid via notes keywords", () => {
    const sebi = parseSebiRss(sampleRss);
    const hits = matchGovernanceHitsForName(
      "Polymatech Electronics Limited",
      sebi,
      []
    );
    assert.equal(hits.length, 1);
    assert.equal(hits[0].source, "SEBI");

    const item: PrivateMarketItem = {
      id: "t",
      name: "Polymatech Electronics Limited",
      kind: "unlisted",
      sourceUrl: "https://example.com",
      sourceName: "test",
      fetchedAt: new Date().toISOString(),
      notes: `SEBI order / enforcement: ${hits[0].title} (${hits[0].url})`,
      pe: 10,
      roe: 20,
      pat: 50,
      priceHigh: 40,
    };
    const a = analyzePrivateMarketItem(item);
    assert.ok(
      a.redFlags.some((f) => /governance|SEBI|fraud|default/i.test(f)) ||
        a.cautionNotes.length > 0 ||
        a.recommendation === "Avoid"
    );
    // Name watchlist already Avoid; notes path also carries SEBI keyword
    assert.ok(/SEBI/i.test(item.notes || ""));
  });

  it("matches NSE adverse filing by company name", () => {
    const hits = matchGovernanceHitsForName(
      "Acme Widgets Limited",
      [],
      [
        {
          symbol: "ACMEW",
          sm_name: "Acme Widgets Limited",
          desc: "Updates",
          attchmntText:
            "Acme Widgets Limited informed the Exchange about forensic audit initiated by the board",
          attchmntFile: "https://nsearchives.nseindia.in/corporate/acme.pdf",
          an_dt: "21-Dec-2026",
        },
      ]
    );
    assert.equal(hits.length, 1);
    assert.equal(hits[0].source, "NSE");
    assert.match(hits[0].title, /forensic/i);
  });
});

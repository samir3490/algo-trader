import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  parseOperatingMarginPct,
  parsePeerMarginGapPp,
  parseRevenueGrowthPct,
} from "./parse-financials";

const mohanSnippet = `
<table><thead><tr><th>Particulars</th><th>FY23</th><th>FY24</th><th>FY25</th><th class="latest">FY26<span class="latest-tag">Latest</span></th></tr></thead>
<tbody>
<tr><td>Revenue</td><td class="num">1,771</td><td class="num">1,930</td><td class="num">2,151</td><td class="num latest">2,302<span class="yoy up">▲<!-- -->7<!-- -->%</span></td></tr>
<tr><td>EBITDA</td><td class="num">88</td><td class="num">111</td><td class="num">133</td><td class="num latest">188<span class="yoy up">▲<!-- -->41<!-- -->%</span></td></tr>
<tr><td>OPM (%)</td><td class="num">4.97</td><td class="num">5.75</td><td class="num">6.18</td><td class="num latest">8.17<span class="yoy up">▲<!-- -->32<!-- -->%</span></td></tr>
<tr><td>PAT</td><td class="num">68</td><td class="num">85</td><td class="num">103</td><td class="num latest">157<span class="yoy up">▲<!-- -->52<!-- -->%</span></td></tr>
</tbody></table>
<div class="blkcard"><h2><span class="eyebrow">Versus listed peers</span>Peer Comparison</h2>
<table><thead><tr><th>Particulars (cr)</th><th class="num">Mohan Meakin</th><th class="num">United Spirits</th><th class="num">United Breweries</th><th class="num">Radico Khaitan</th></tr></thead>
<tbody>
<tr><td class="">OPM (%)</td><td class="num">8.17</td><td class="num">18%</td><td class="num">9%</td><td class="num">17%</td></tr>
</tbody></table></div>
`;

describe("parse-financials (UnlistedZone HTML)", () => {
  it("reads YoY revenue growth from yoy span", () => {
    assert.equal(parseRevenueGrowthPct(mohanSnippet), 7);
  });

  it("reads latest OPM %", () => {
    assert.equal(parseOperatingMarginPct(mohanSnippet), 8.17);
  });

  it("computes peer OPM gap (company − peer avg)", () => {
    // 8.17 - avg(18,9,17)=14.666… ≈ -6.5
    const gap = parsePeerMarginGapPp(mohanSnippet);
    assert.ok(gap != null);
    assert.ok(gap! < -5);
    assert.ok(gap! > -8);
  });

  it("treats yoy down as negative growth", () => {
    const html = `<tr><td>Revenue</td><td class="num">100</td><td class="num latest">90<span class="yoy down">▼<!-- -->10<!-- -->%</span></td></tr>`;
    assert.equal(parseRevenueGrowthPct(html), -10);
  });
});

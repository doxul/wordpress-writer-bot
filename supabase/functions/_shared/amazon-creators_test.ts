import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { mapCreatorsItems } from "./amazon-creators.ts";

Deno.test("maps Creators API search items to product fields", () => {
  const out = mapCreatorsItems({ searchResult: { items: [{
    asin: "B01",
    detailPageURL: "https://www.amazon.com/dp/B01?tag=x-20",
    images: { primary: { large: { url: "https://m.media-amazon.com/a.jpg" } } },
    itemInfo: { title: { displayValue: "Pipe Wrench" }, features: { displayValues: ["Steel"] } },
    offersV2: { listings: [{ price: { money: { displayAmount: "$19.99" } } }] },
  }] } });
  assertEquals(out[0].asin, "B01");
  assertEquals(out[0].title, "Pipe Wrench");
  assertEquals(out[0].imageUrl, "https://m.media-amazon.com/a.jpg");
  assertEquals(out[0].price, "$19.99");
  assertEquals(out[0].features, ["Steel"]);
});

Deno.test("missing price falls back to placeholder", () => {
  const out = mapCreatorsItems({ searchResult: { items: [{ asin: "B02" }] } });
  assertEquals(out[0].price, "Price not available");
  assertEquals(out[0].imageUrl, "");
});

import { mapDeal as _mapDeal } from './amazon-creators.ts';
Deno.test('mapDeal reads deal badge, end time and savings', () => {
  const d = _mapDeal({ dealDetails: { badge: 'Cyber Monday Deal', endTime: '2026-12-01T08:00:00Z' }, price: { savings: { percentage: 30 } } });
  if (d?.badge !== 'Cyber Monday Deal' || d?.endTime !== '2026-12-01T08:00:00Z' || d?.savingsPct !== 30) throw new Error(JSON.stringify(d));
  if (_mapDeal({ price: {} }) !== undefined) throw new Error('no deal expected');
});

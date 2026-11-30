import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";

import { deckPriceCaption, mdxComponentsForPost, SCRYFALL_BULK_DATE } from "./mdx-components";

test("a Scryfall-sum price uses the Scryfall bulk date, not the MTGJSON fetch date", () => {
  const mtgjsonFetchedAt = "2026-11-23";
  const caption = deckPriceCaption(
    { total_cost_usd: 37.14, price_source: "scryfall-nonfoil" },
    mtgjsonFetchedAt,
  );
  assert.match(caption, /Scryfall nonfoil sum \$37\.14/);
  assert.match(caption, new RegExp(SCRYFALL_BULK_DATE));
  assert.equal(caption.includes(mtgjsonFetchedAt), false);
  assert.equal(SCRYFALL_BULK_DATE, "2026-11-01");

  const printing = deckPriceCaption({ total_cost_usd: 31.38 }, mtgjsonFetchedAt);
  assert.match(printing, /MTGJSON AllPricesToday, 2026-11-23/);
  assert.equal(printing.includes("Scryfall"), false);
});

test("the live burn deck block still labels its product price as AllPricesToday", () => {
  const html = renderToStaticMarkup(createElement(mdxComponentsForPost(false, "mill-deck-guide").DeckBlock, { id: "mono-red-burn" }));
  assert.match(html, /MTGJSON AllPricesToday, 2026-11-01/);
  assert.equal(html.includes("Scryfall nonfoil sum"), false);
});

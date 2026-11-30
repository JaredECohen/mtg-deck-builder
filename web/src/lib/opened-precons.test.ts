import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { getCatalogDeck } from "./example-catalog";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

type Card = { name: string; quantity: number };
type Official = {
  id: string;
  file_name: string;
  set_code: string;
  commanders: string[];
  mainboard: Card[];
  sideboard: Card[];
};

function cards(list: Card[] | undefined): Card[] {
  return (list ?? []).map((card) => ({ name: card.name, quantity: card.quantity }));
}

test("each new catalog precon resolves to its set and keeps the full official list", () => {
  const catalog = JSON.parse(fs.readFileSync(path.join(root, "src/data/example-decks.json"), "utf8")) as {
    decks: Record<string, {
      id: string;
      mtgjson_file: string;
      set_code?: string;
      guide_code?: string;
      commanders?: string[];
      mainboard: Card[];
      sideboard: Card[];
      analysis?: { price_source?: string; total_cost_usd?: number; goldfish?: unknown };
    }>;
  };
  const lists = JSON.parse(fs.readFileSync(path.join(root, "src/data/example-deck-lists.json"), "utf8")) as {
    decks: Record<string, { mainboard: Card[]; sideboard: Card[]; commander: string }>;
  };
  const official = JSON.parse(fs.readFileSync(path.join(root, "../api/app/data/official_decks.json"), "utf8")) as {
    decks: Official[];
  };
  const facts = JSON.parse(fs.readFileSync(path.join(root, "src/data/precon_facts.json"), "utf8")) as {
    decks: Record<string, { price_usd: number }>;
  };
  const byFile = new Map(official.decks.map((deck) => [deck.file_name, deck]));
  const added = Object.values(catalog.decks).filter((deck) => deck.analysis?.price_source === "scryfall-nonfoil");
  assert.equal(added.length, 68);
  const guides = new Set<string>();
  for (const deck of added) {
    const source = byFile.get(deck.mtgjson_file);
    assert.ok(source, deck.mtgjson_file);
    assert.equal(deck.set_code, source.set_code);
    assert.equal(typeof deck.guide_code, "string");
    guides.add(deck.guide_code as string);
    assert.deepEqual(cards(deck.mainboard), cards(source.mainboard));
    assert.deepEqual(cards(deck.sideboard), cards(source.sideboard));
    assert.deepEqual(deck.commanders, source.commanders);
    const copies = cards(deck.mainboard).reduce((sum, card) => sum + card.quantity, 0) + (deck.commanders?.length ?? 0);
    assert.ok(copies >= 98, `${deck.id} has ${copies} cards`);
    assert.equal(deck.analysis?.total_cost_usd, facts.decks[source.id].price_usd);
    assert.equal(deck.analysis?.goldfish, null);
    const list = lists.decks[deck.id];
    assert.ok(list, deck.id);
    assert.deepEqual(cards(list.mainboard), cards(deck.mainboard));
    assert.deepEqual(cards(list.sideboard), cards(deck.sideboard));
    assert.equal(list.commander, deck.commanders?.[0] ?? "");
    const resolved = getCatalogDeck(deck.id);
    assert.equal(resolved?.set_code, source.set_code);
    assert.equal(resolved?.mainboard.length, deck.mainboard.length);
  }
  assert.equal(guides.size, 21);
});

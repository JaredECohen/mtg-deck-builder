import catalog from "@/data/example-decks.json";

import type { ExampleCard } from "@/lib/example-decks";
import { readExampleDeck } from "@/lib/example-decks";

type Goldfish = { win_rate: number; avg_kill_turn: number | null; games: number };

export type CatalogDeck = {
  id: string;
  name: string;
  format: string;
  commander: string;
  commanders?: string[];
  source_url: string | null;
  mtgjson_file: string;
  mtgjson_deck_url: string;
  release_date: string;
  type: string;
  set_code?: string;
  mainboard: ExampleCard[];
  sideboard: ExampleCard[];
  analysis: {
    total_cost_usd: number;
    top3_share: number | null;
    unpriced: string[];
    /** Set when the total is a Scryfall nonfoil sum, not AllPricesToday. */
    price_source?: string;
    tokens_skipped?: string[];
    goldfish: Goldfish | null;
  };
};

type Catalog = {
  fetched_at?: string;
  decks?: object;
};

const data = catalog as Catalog;

export function catalogFetchedAt(): string {
  return typeof data.fetched_at === "string" ? data.fetched_at : "";
}

/** Full priced catalog for server-rendered deck blocks. Not imported by the builder. */
export function getCatalogDeck(id: string | null | undefined): CatalogDeck | null {
  const decks = data.decks;
  if (!decks || typeof decks !== "object") return null;
  const list = readExampleDeck(decks, id);
  if (!list || typeof id !== "string" || !Object.hasOwn(decks, id)) return null;
  const deck = (decks as Record<string, CatalogDeck>)[id];
  if (!deck.analysis || typeof deck.analysis.total_cost_usd !== "number") return null;
  const scryfall = deck.analysis.price_source === "scryfall-nonfoil";
  if (!scryfall && !deck.analysis.goldfish) return null;
  if (typeof deck.type !== "string" || typeof deck.release_date !== "string") return null;
  return deck;
}

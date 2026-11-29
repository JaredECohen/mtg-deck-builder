import opened from "@/data/opened-set-guides.json";
import preconFacts from "@/data/precon_facts.json";
import setFacts from "@/data/set_facts.json";

export type SetGuideRow = {
  code: string;
  name: string;
  slug: string;
  cards: number;
  common: number;
  uncommon: number;
  removal: number;
  fixing: number;
  keyword: string;
  keywordCount: number;
  precons: { id: string; name: string }[];
  releaseDate: string;
};

/** The Commander list each guide opens, in snapshot order. Counts stay in set_facts.json. */
const FEATURED = opened.featured as { code: string; slug: string; preconIds: string[] }[];

type DeckFacts = { name?: string; release_date?: string; color_identity?: string[] };

function deckOf(id: string): DeckFacts {
  const decks = preconFacts.decks as Record<string, DeckFacts>;
  const deck = decks[id];
  if (!deck?.name) throw new Error(`precon facts have no ${id}`);
  return deck;
}

/** Rows for the /blog/sets comparison. Numbers come only from set_facts.json. */
export function setGuideRows(): SetGuideRow[] {
  const sets = setFacts.sets as Record<string, {
    name: string;
    cards: number;
    rarity: { common: number; uncommon: number };
    removal: number;
    fixing: number;
    keywords: { name: string; count: number }[];
  }>;
  return FEATURED.map((entry) => {
    const set = sets[entry.code];
    if (!set) throw new Error(`set facts have no ${entry.code}`);
    const keyword = set.keywords[0];
    if (!keyword) throw new Error(`${entry.code} has no keyword`);
    const precons = entry.preconIds.map((id) => ({ id, name: deckOf(id).name as string }));
    return {
      code: entry.code,
      name: set.name,
      slug: entry.slug,
      cards: set.cards,
      common: set.rarity.common,
      uncommon: set.rarity.uncommon,
      removal: set.removal,
      fixing: set.fixing,
      keyword: keyword.name,
      keywordCount: keyword.count,
      precons,
      releaseDate: deckOf(entry.preconIds[0]).release_date ?? "",
    };
  });
}

export function colorIdentity(preconId: string): string[] {
  return [...(deckOf(preconId).color_identity ?? [])];
}

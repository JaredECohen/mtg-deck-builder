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
const FEATURED: { code: string; slug: string; preconIds: string[] }[] = [
  { code: "iko", slug: "ikoria-lair-of-behemoths-mtg-set-guide", preconIds: ["mtgjson-ArcaneMaelstrom_C20"] },
  { code: "znr", slug: "zendikar-rising-mtg-set-guide", preconIds: ["mtgjson-LandSWrath_ZNC", "mtgjson-SneakAttack_ZNC"] },
  { code: "stx", slug: "strixhaven-school-of-mages-mtg-set-guide", preconIds: ["mtgjson-PrismariPerformance_C21"] },
  { code: "afr", slug: "adventures-in-the-forgotten-realms-mtg-set-guide", preconIds: ["mtgjson-AuraOfCourage_AFC"] },
  { code: "clb", slug: "commander-legends-battle-for-baldurs-gate-mtg-set-guide", preconIds: ["mtgjson-MindFlayarrrs_CLB"] },
  { code: "one", slug: "phyrexia-all-will-be-one-mtg-set-guide", preconIds: ["mtgjson-RebellionRising_ONC"] },
  { code: "woe", slug: "wilds-of-eldraine-mtg-set-guide", preconIds: ["mtgjson-VirtueAndValor_WOC"] },
  { code: "lci", slug: "lost-caverns-of-ixalan-mtg-set-guide", preconIds: ["mtgjson-VelociRampTor_LCC", "mtgjson-BloodRites_LCC"] },
  { code: "mkm", slug: "murders-at-karlov-manor-mtg-set-guide", preconIds: ["mtgjson-RevenantRecon_MKC"] },
];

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

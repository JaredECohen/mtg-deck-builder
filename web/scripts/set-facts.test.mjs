import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { analyzeSet, analyzeSets, isFixing, isRemoval, keepSetKeyword, printingColorIdentity, printingColors, rulesKeywordNames, sourceFromBulkPath } from "./set-facts.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const cards = JSON.parse(fs.readFileSync(path.join(root, "src/data/set-cards.json"), "utf8"));
const stored = JSON.parse(fs.readFileSync(path.join(root, "src/data/set_facts.json"), "utf8"));

test("set facts recompute from the pinned Scryfall rows", () => {
  const facts = analyzeSets(cards);
  assert.equal(facts.source, "https://data.scryfall.io/default-cards/default-cards-20261101220628.jsonl.gz");
  assert.equal(facts.updated_at, "2026-11-01T22:06:28+00:00");
  assert.deepEqual(facts.sets, stored.sets);
});

function pinned(set, name) {
  const row = cards.sets[set].cards.find((card) => card.name === name);
  assert.ok(row, `${set} ${name}`);
  return row;
}

test("removal ignores blink, and fixing needs two colors or any color", () => {
  assert.equal(isRemoval("Instant", "Destroy target creature."), true);
  assert.equal(isRemoval("Instant", "Exile target creature you control, then return it to the battlefield."), false);
  assert.equal(isRemoval("Land", "Destroy target creature."), false);
  assert.equal(isFixing({ name: "Plains", basic: true, type_line: "Basic Land — Plains", produced_mana: ["W"], oracle_text: "" }), false);
  assert.equal(
    isFixing({ name: "Hengegate Pathway", basic: false, type_line: "Land", produced_mana: ["W", "U"], oracle_text: "" }),
    true,
  );
  assert.equal(
    isFixing({
      name: "Any Color Rock",
      basic: false,
      type_line: "Artifact",
      produced_mana: [],
      oracle_text: "{T}: Add one mana of any color.",
    }),
    true,
  );
});

test("fetch lands and Landscapes count as fixing; one-type searches and basic landcycling do not", () => {
  // Positive: sacrifice this land, search for any basic, any land, or two or more named basics.
  // Oracle text is the pinned Scryfall row, not a hand list of names.
  assert.equal(isFixing(pinned("woe", "Evolving Wilds")), true);
  assert.equal(isFixing(pinned("blb", "Fabled Passage")), true);
  assert.equal(isFixing(pinned("mh3", "Polluted Delta")), true);
  assert.equal(isFixing(pinned("mh3", "Flooded Strand")), true);
  assert.equal(isFixing(pinned("mh3", "Bountiful Landscape")), true);
  assert.equal(isFixing(pinned("mh3", "Urza's Cave")), true);
  assert.equal(isFixing(pinned("snc", "Brokers Hideout")), true);
  assert.equal(isFixing(pinned("cmm", "Krosan Verge")), true);
  assert.equal(isFixing(pinned("clb", "Blighted Woodland")), true);
  assert.equal(isFixing(pinned("fdn", "Demolition Field")), true);
  const panorama = JSON.parse(fs.readFileSync(path.join(root, "src/data/example-card-oracle.json"), "utf8")).cards["Naya Panorama"];
  assert.equal(
    isFixing({
      name: "Naya Panorama",
      basic: false,
      type_line: panorama.type_line,
      produced_mana: ["C"],
      oracle_text: panorama.oracle_text,
    }),
    true,
  );

  // Basic landcycling's search lives in reminder text, which this census ignores.
  // Ash Barrens is a land; Topiary Panther is not. Neither sacrifices to find a land.
  assert.equal(isFixing(pinned("clb", "Ash Barrens")), false);
  assert.equal(isFixing(pinned("mkm", "Topiary Panther")), false);
  // Myriad Landscape sacrifices, but the basics must share one land type, so it does not fix a second color.
  assert.equal(isFixing(pinned("clb", "Myriad Landscape")), false);
  // A search that names one basic type is not fixing. No pinned booster land prints that line.
  assert.equal(
    isFixing({
      name: "One-type fetch",
      basic: false,
      type_line: "Land",
      produced_mana: ["C"],
      oracle_text: "{T}, Sacrifice this land: Search your library for a basic Mountain card, put it onto the battlefield tapped, then shuffle.",
    }),
    false,
  );
  // A Gate search is one subtype, and this land does not sacrifice.
  assert.equal(isFixing(pinned("fdn", "Maze's End")), false);
  // Sacrificing to find an Aura or Equipment is not a land fetch.
  assert.equal(isFixing(pinned("khm", "Axgard Armory")), false);
});

test("each set's booster census stays pinned", () => {
  const facts = analyzeSets(cards).sets;
  const woe = facts.woe;
  assert.equal(woe.cards, 261);
  assert.equal(woe.rarity.common, 101);
  assert.equal(woe.keywords.find((row) => row.name === "Role token").count, 34);
  assert.equal(woe.keywords.find((row) => row.name === "Bargain").count, 20);
  assert.equal(woe.layouts.adventure, 50);
  assert.equal(woe.removal, 31);
  assert.equal(woe.removal_commons, 12);
  assert.equal(woe.fixing_lands, 8);
  assert.equal(woe.curve["2"], 52);
  assert.ok(woe.removal_common_names.includes("Torch the Tower"));

  const lci = facts.lci;
  assert.equal(lci.cards, 286);
  assert.equal(lci.color.white, 44);
  assert.equal(lci.color.blue, 43);
  assert.equal(lci.color.black, 44);
  assert.equal(lci.color.red, 43);
  assert.equal(lci.color.green, 45);
  assert.equal(lci.color.multicolor, 26);
  assert.equal(lci.color.colorless, 41);
  assert.equal(lci.layouts.transform, 35);
  assert.equal(lci.keywords.find((row) => row.name === "Discover").count, 22);
  assert.equal(lci.removal_commons, 10);

  const mkm = facts.mkm;
  assert.equal(mkm.cards, 271);
  assert.equal(mkm.rarity.common, 81);
  assert.equal(mkm.rarity.uncommon, 100);
  assert.equal(mkm.keywords.find((row) => row.name === "Disguise").count, 36);
  assert.equal(mkm.keywords.find((row) => row.name === "Investigate").count, 38);
  assert.equal(mkm.layouts.case, 12);

  const one = facts.one;
  assert.equal(one.color.white, 39);
  assert.equal(one.color.blue, 39);
  assert.equal(one.color.black, 39);
  assert.equal(one.color.red, 39);
  assert.equal(one.color.green, 39);
  assert.equal(one.keywords.find((row) => row.name === "Toxic").count, 32);
  assert.equal(one.keywords.find((row) => row.name === "Proliferate").count, 33);
  assert.equal(one.removal, 35);

  const znr = facts.znr;
  assert.equal(znr.cards, 265);
  assert.equal(znr.layouts.modal_dfc, 36);
  assert.equal(znr.modal_both_land, 6);
  assert.equal(znr.modal_uncommon_spells, 20);
  assert.equal(znr.color.white, 44);
  assert.equal(znr.color.colorless, 23);
  assert.equal(znr.rarity.rare, 64);
  assert.equal(znr.keywords.find((row) => row.name === "Kicker").count, 38);
  assert.equal(znr.keywords.find((row) => row.name === "Landfall").count, 25);

  const afr = facts.afr;
  assert.equal(afr.keywords.find((row) => row.name === "Venture into the dungeon").count, 33);
  assert.equal(afr.keyword_counts["Venture into the dungeon"], 33);
  assert.equal(afr.keyword_counts.Treasure, 21);
  assert.equal(afr.color_each_mono, 43);
  assert.equal(afr.layouts.class, 12);
  assert.equal(afr.fixing_lands, 2);
  assert.equal(afr.removal_commons, 15);

  const clb = facts.clb;
  assert.equal(clb.cards, 361);
  assert.equal(clb.outside_booster, 285);
  assert.equal(clb.basics, 0);
  assert.equal(clb.rarity.special, 1);
  assert.equal(clb.keywords.find((row) => row.name === "Choose a background").count, 28);
  assert.equal(clb.keyword_counts["Choose a background"], 28);
  assert.equal(clb.layout_keyword.adventure.Treasure, 1);
  assert.equal(clb.fixing, 47);
  assert.ok(clb.removal_common_names.includes("Lightning Bolt"));

  const stx = facts.stx;
  assert.equal(stx.cards, 275);
  assert.equal(stx.rarity.common, 105);
  assert.equal(stx.color.white, 32);
  assert.equal(stx.color.multicolor, 90);
  assert.equal(stx.color.colorless, 31);
  assert.equal(stx.keywords.find((row) => row.name === "Learn").count, 21);
  assert.equal(stx.keywords.find((row) => row.name === "Magecraft").count, 24);

  const dsk = facts.dsk;
  assert.equal(dsk.cards, 271);
  assert.equal(dsk.rarity.common, 91);
  assert.equal(dsk.rarity.uncommon, 100);
  assert.equal(dsk.keywords.find((row) => row.name === "Manifest").count, 25);
  assert.equal(dsk.keywords.find((row) => row.name === "Manifest dread").count, 25);
  assert.equal(dsk.layouts.split, 23);
  assert.equal(dsk.removal, 30);

  const blb = facts.blb;
  assert.equal(blb.cards, 261);
  assert.equal(blb.outside_booster, 13);
  assert.equal(blb.keywords.find((row) => row.name === "Gift").count, 22);
  assert.equal(blb.keywords.find((row) => row.name === "Offspring").count, 17);

  const tdm = facts.tdm;
  assert.equal(tdm.cards, 271);
  assert.equal(tdm.basics, 0);
  assert.equal(tdm.color.multicolor, 66);
  assert.equal(tdm.keywords.find((row) => row.name === "Mobilize").count, 12);

  const fdn = facts.fdn;
  assert.equal(fdn.cards, 271);
  assert.equal(fdn.outside_booster, 241);
  assert.equal(fdn.basics, 5);
  assert.equal(fdn.keywords.find((row) => row.name === "Raid").count, 9);

  const iko = facts.iko;
  assert.equal(iko.cards, 259);
  assert.equal(iko.rarity.common, 111);
  assert.equal(iko.rarity.rare, 53);
  assert.equal(iko.rarity.mythic, 15);
  assert.equal(iko.keywords.find((row) => row.name === "Cycling").count, 46);
  assert.equal(iko.keywords.find((row) => row.name === "Mutate").count, 30);
  assert.equal(iko.keywords.find((row) => row.name === "Companion").count, 10);
  assert.equal(iko.layouts.mutate, 30);

  for (const set of Object.values(facts)) {
    assert.equal(set.per_oracle, 1, set.code);
    assert.deepEqual(set.curve_labels, { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7 });
    const raritySum = Object.values(set.rarity).reduce((sum, count) => sum + count, 0);
    assert.equal(raritySum, set.cards, set.code);
    assert.equal(set.color_sum, set.cards, set.code);
    const curveSum = Object.values(set.curve).reduce((sum, count) => sum + count, 0);
    assert.equal(curveSum, set.curve_cards, set.code);
  }
});

test("a double-faced spell counts as its front-face color", () => {
  const card = {
    name: "Agadeem's Awakening",
    booster: true,
    basic: false,
    rarity: "mythic",
    colors: [],
    color_identity: [],
    card_faces: [
      { name: "Agadeem's Awakening", colors: ["B"], color_identity: ["B"] },
      { name: "Agadeem, the Undercrypt", colors: [], color_identity: ["B"] },
    ],
    cmc: 3,
    type_line: "Sorcery // Land",
    oracle_text: "",
    keywords: [],
    layout: "modal_dfc",
  };
  assert.deepEqual(printingColors(card), ["B"]);
  assert.deepEqual(printingColorIdentity(card), ["B"]);
  const facts = analyzeSet({ code: "znr", name: "Zendikar Rising", cards: [card] });
  assert.equal(facts.color.black, 1);
  assert.equal(facts.color.colorless, 0);
  const stored = cards.sets.znr.cards.find((row) => row.name === "Agadeem's Awakening // Agadeem, the Undercrypt");
  assert.ok(stored, "pinned census includes Agadeem's Awakening");
  assert.deepEqual(printingColors(stored), ["B"]);
});

test("flavor words and the bogus Double keyword stay out of the census", () => {
  const rules = rulesKeywordNames(fs.readFileSync(path.join(root, "content/rules/MagicCompRules-20261106.txt"), "utf8"));
  assert.equal(keepSetKeyword("Double", 7, rules), false);
  assert.equal(keepSetKeyword("Blizzaga", 1, rules), false);
  assert.equal(keepSetKeyword("GOOOOAAAALLL!", 1, rules), false);
  assert.equal(keepSetKeyword("Manifest dread", 25, rules), true);
  assert.equal(keepSetKeyword("Plot", 37, rules), true);
  const facts = analyzeSets(cards).sets;
  for (const set of Object.values(facts)) {
    assert.equal(set.keywords.some((row) => row.name === "Double"), false, set.code);
  }
  const fin = facts.fin.keywords.map((row) => row.name);
  assert.equal(fin.includes("Blizzaga"), false);
  assert.equal(fin.includes("GOOOOAAAALLL!"), false);
  assert.equal(fin.includes("Job select"), true);
});

test("a bulk filename supplies the source URL and the timestamp", () => {
  const parsed = sourceFromBulkPath("/tmp/default-cards-20261101220628.jsonl.gz");
  assert.equal(parsed.source, "https://data.scryfall.io/default-cards/default-cards-20261101220628.jsonl.gz");
  assert.equal(parsed.updated_at, "2026-11-01T22:06:28+00:00");
  assert.throws(() => sourceFromBulkPath("oracle-cards.jsonl.gz"), /Scryfall bulk date/);
});

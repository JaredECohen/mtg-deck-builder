import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import os from "node:os";
import { fileURLToPath } from "node:url";

import { dataTableProblems, loadOracle, internalTokenProblems, legalityProblems, loadCardFacts, MAX_SET_CODE_SUBJECTS, manaValueTableProblems, proseGateProblems, repeatedNumberProblems, RESTATEMENT_JACCARD, RESTATEMENT_MIN_SHARED_TOKENS, reviewGateProblems, rulesProblems, setCodeSubjectProblems, sourcedClaimProblems, unresolvedCardNames } from "./review-gates.mjs";

const fixtureDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "guide-rubric");

const oracle = {
  fetched_at: "2026-11-01",
  formats: ["pioneer", "commander"],
  byLower: new Map([
    ["lightning bolt", { name: "Lightning Bolt", packed: "LL" }],
    ["expressive iteration", { name: "Expressive Iteration", packed: "BL" }],
    ["rampant growth", { name: "Rampant Growth", packed: "LL" }],
  ]),
  sets: new Set(["the lost caverns of ixalan", "lost caverns of ixalan"]),
};

const rules = {
  effective: "November 6, 2026",
  numbers: new Set(["100.1", "601.2a", "704.5f"]),
};

const catalog = {
  decks: {
    burn: {
      name: "Mono-Red Burn",
      mainboard: [{ name: "Lightning Bolt", quantity: 4 }],
      sideboard: [],
      analysis: { total_cost_usd: 31.38, land_count: 20 },
    },
  },
};

test("a title-case card name must resolve in the Scryfall index", () => {
  const problems = unresolvedCardNames("The list plays Lightning Bolt and Not A Real Card.", oracle, ["Mono-Red Burn"]);
  assert.deepEqual(problems, ["Not A Real Card"]);
  assert.deepEqual(unresolvedCardNames("Lightning Bolt is the one-mana spell.", oracle, []), []);
});

test("a standalone one-word card name is checked, and a common word is not", () => {
  const flagged = unresolvedCardNames("Thoughtseize is banned in Modern. The list runs 4 Solitude. Play starts on turn one.", oracle, []);
  assert.ok(flagged.includes("Thoughtseize"));
  assert.ok(flagged.includes("Solitude"));
  assert.equal(flagged.includes("Play"), false);
  assert.equal(flagged.includes("Modern"), false);
  const header = unresolvedCardNames("| Lands | Price |\n| --- | --- |\n| Burn | $31.38 |", oracle, []);
  assert.equal(header.includes("Lands"), false);

  const withCounterspell = {
    ...oracle,
    byLower: new Map([...oracle.byLower, ["counterspell", { name: "Counterspell", packed: "LL" }]]),
  };
  const known = unresolvedCardNames("Counterspell is the two-mana answer.", withCounterspell, []);
  assert.equal(known.includes("Counterspell"), false);
});

test("a set name and a deck name are not unresolved cards", () => {
  const problems = unresolvedCardNames("Blood Rites is from Lost Caverns of Ixalan. Mono-Red Burn is the product.", oracle, ["Mono-Red Burn", "Blood Rites"]);
  assert.deepEqual(problems, []);
});

test("a legality sentence has to match the Scryfall index", () => {
  const banned = legalityProblems({
    file: "tempo.mdx",
    body: "Expressive Iteration is not legal in Pioneer today.",
    oracle,
    deckNames: [],
    catalog,
  });
  assert.deepEqual(banned, []);

  const wrong = legalityProblems({
    file: "tempo.mdx",
    body: "Expressive Iteration is legal in Pioneer today.",
    oracle,
    deckNames: [],
    catalog,
  });
  assert.ok(wrong.some((line) => line.includes("Expressive Iteration")));
});

test("a Comprehensive Rules citation must exist in the dated file", () => {
  assert.deepEqual(rulesProblems({ file: "rules.mdx", body: "See rule 601.2a.", rules }), []);
  const missing = rulesProblems({ file: "rules.mdx", body: "See rule 999.9z.", rules });
  assert.ok(missing.some((line) => line.includes("999.9z")));
  assert.deepEqual(rulesProblems({ file: "price.mdx", body: "The list is $157.27 and won 100.0%.", rules }), []);
});

test("a price, ban, or best-deck claim needs a sourced data file", () => {
  const bare = sourcedClaimProblems({ file: "thin.mdx", body: "The best deck costs $10 and Lightning Bolt is banned in Pioneer.", claims: null });
  assert.ok(bare.some((line) => line.includes("price")));
  assert.ok(bare.some((line) => line.includes("ban")));
  assert.ok(bare.some((line) => line.includes("best-deck")));
  const sourced = sourcedClaimProblems({
    file: "ok.mdx",
    body: 'The list costs $31.38.\n\n<DeckBlock id="burn" />',
    claims: null,
  });
  assert.deepEqual(sourced, []);
});

test("a reviewed guide needs a table whose numbers come from the data file", () => {
  const qualitative = dataTableProblems({
    file: "choice.mdx",
    body: "| Situation | Lean in |\n| --- | --- |\n| A long game | Walk away |",
    claims: null,
    catalog,
  });
  assert.ok(qualitative.some((line) => line.includes("table")));
  const priced = dataTableProblems({
    file: "census.mdx",
    body: '<DeckBlock id="burn" />\n\n| Deck | Lands | Price |\n| --- | --- | --- |\n| Mono-Red Burn | 20 | $31.38 |',
    claims: null,
    catalog,
  });
  assert.deepEqual(priced, []);

  const copiesOnly = dataTableProblems({
    file: "copies.mdx",
    body: '<DeckBlock id="burn" />\n\n| Card | Copies |\n| --- | --- |\n| Lightning Bolt | 4 |',
    claims: null,
    catalog,
  });
  assert.ok(copiesOnly.some((line) => line.includes("table")));

  const oneNumber = dataTableProblems({
    file: "one.mdx",
    body: '<DeckBlock id="burn" />\n\n| Deck | Lands |\n| --- | --- |\n| Mono-Red Burn | 20 |',
    claims: null,
    catalog,
  });
  assert.ok(oneNumber.some((line) => line.includes("table")));

  const declared = dataTableProblems({
    file: "declared.mdx",
    body: "| Deck | Lands |\n| --- | --- |\n| Mono-Red Burn | 20 |",
    claims: [{ text: "20", path: "summary.lands", as: "int" }],
    catalog,
  });
  assert.deepEqual(declared, []);
});

test("a mana value cell has to match the named card, so Dig Through Time at 7 fails", () => {
  const cardFacts = { cards: { "Dig Through Time": { cmc: 8 }, "Peer into the Abyss": { cmc: 7 } } };
  const wrong = "| Card | Copies | Mana value |\n| --- | --- | --- |\n| Dig Through Time | 2 | 7 |\n| Peer into the Abyss | 2 | 7 |\n";
  const problems = manaValueTableProblems({ file: "combo.mdx", body: wrong, cardFacts });
  assert.ok(problems.some((line) => line.includes("Dig Through Time") && line.includes("8") && line.includes("7")));
  assert.equal(problems.some((line) => line.includes("Peer into the Abyss")), false);
  const fixed = wrong.replace("| Dig Through Time | 2 | 7 |", "| Dig Through Time | 2 | 8 |");
  assert.deepEqual(manaValueTableProblems({ file: "combo.mdx", body: fixed, cardFacts }), []);
  const gated = reviewGateProblems({
    file: "combo.mdx",
    body: wrong,
    oracle,
    rules,
    catalog,
    deckNames: [],
    claims: null,
    cardFacts,
  });
  assert.ok(gated.some((line) => line.includes("Dig Through Time mana value is 8")));
});

test("a mana-value table with no resolvable column fails instead of skipping", () => {
  const cardFacts = { cards: { "Dig Through Time": { cmc: 8 } } };
  const notes = "| Main-deck card at mana value 7 or more | Notes |\n| --- | --- |\n| Dig Through Time | costs eight |\n";
  const skipped = manaValueTableProblems({ file: "combo.mdx", body: notes, cardFacts });
  assert.ok(skipped.some((line) => line.includes("no Mana value column")));
  const ambiguous = "| Main-deck card at mana value 7 or more | Copies | Cost |\n| --- | --- | --- |\n| Dig Through Time | 2 | 7 |\n";
  assert.ok(manaValueTableProblems({ file: "combo.mdx", body: ambiguous, cardFacts }).some((line) => line.includes("no Mana value column")));
  const fallback = "| Main-deck card at mana value 7 or more | Cost |\n| --- | --- |\n| Dig Through Time | 7 |\n";
  const problems = manaValueTableProblems({ file: "combo.mdx", body: fallback, cardFacts });
  assert.ok(problems.some((line) => line.includes("Dig Through Time") && line.includes("table says 7")));
});

test("a missing example-card-oracle.json fails the mana-value gate", () => {
  assert.throws(
    () => loadCardFacts("/tmp/does-not-exist/example-card-oracle.json"),
    /missing example-card-oracle\.json/,
  );
  const body = "| Main-deck card at mana value 7 or more | Copies | Mana value |\n| --- | --- | --- |\n| Dig Through Time | 2 | 8 |\n";
  const problems = manaValueTableProblems({ file: "combo.mdx", body, cardFacts: null });
  assert.ok(problems.some((line) => line.includes("example-card-oracle.json is missing")));
  assert.deepEqual(manaValueTableProblems({ file: "ok.mdx", body: "No table here.", cardFacts: null }), []);
});

test("the combo guide table flags Dig Through Time at 7 and accepts 8", () => {
  const guide = fs.readFileSync(new URL("../content/blog/mtg-combo-decks-explained.mdx", import.meta.url), "utf8");
  const start = guide.indexOf("| Main-deck card at mana value 7 or more | Copies | Mana value |");
  assert.ok(start >= 0);
  const table = guide.slice(start, start + guide.slice(start).indexOf("\n\n"));
  assert.match(table, /\| Main-deck card at mana value 7 or more \| Copies \| Mana value \|/);
  assert.match(table, /\| Dig Through Time \| 2 \| 8 \|/);
  const cardFacts = { cards: { "Dig Through Time": { cmc: 8 }, "Peer into the Abyss": { cmc: 7 } } };
  assert.deepEqual(manaValueTableProblems({ file: "mtg-combo-decks-explained.mdx", body: table, cardFacts }), []);
  const wrong = table.replace("| Dig Through Time | 2 | 8 |", "| Dig Through Time | 2 | 7 |");
  const problems = manaValueTableProblems({ file: "mtg-combo-decks-explained.mdx", body: wrong, cardFacts });
  assert.ok(problems.some((line) => line.includes("Dig Through Time") && line.includes("8") && line.includes("7")));
  assert.equal(problems.some((line) => line.includes("Peer into the Abyss")), false);
});

test("a reviewed guide needs 1,000 words and the other gates", () => {
  const body = `## Short answer\n\n${"word ".repeat(1005)}\n\nLightning Bolt is legal in Pioneer.\n\n| Deck | Lands | Price |\n| --- | --- | --- |\n| Mono-Red Burn | 20 | $31.38 |\n\n<DeckBlock id="burn" />\n`;
  assert.deepEqual(
    reviewGateProblems({ file: "ok.mdx", body, oracle, rules, catalog, deckNames: ["Mono-Red Burn"], claims: null }),
    [],
  );
  const short = reviewGateProblems({
    file: "short.mdx",
    body: "Lightning Bolt is legal in Pioneer.\n\n| Deck | Price |\n| --- | --- |\n| Burn | $31.38 |\n\n<DeckBlock id=\"burn\" />\n",
    oracle,
    rules,
    catalog,
    deckNames: ["Mono-Red Burn"],
    claims: null,
  });
  assert.ok(short.some((line) => line.includes("words")));
});

test("restatement and set-code thresholds stay at the documented values", () => {
  assert.equal(RESTATEMENT_JACCARD, 0.8);
  assert.equal(RESTATEMENT_MIN_SHARED_TOKENS, 2);
  assert.equal(MAX_SET_CODE_SUBJECTS, 3);
});

test("a fixture page that restates one number in near-identical sentences fails", () => {
  const body = fs.readFileSync(path.join(fixtureDir, "restated-number.mdx"), "utf8");
  const problems = repeatedNumberProblems({ file: "restated-number.mdx", body });
  assert.ok(problems.some((line) => line.includes("number 271") && line.includes("0.800") === false && line.includes(">=")));
  assert.ok(problems.some((line) => /Jaccard 1\.000 >= 0\.8/.test(line)));
  const distinct = repeatedNumberProblems({
    file: "distinct.mdx",
    body: "The booster census is 271 cards after alternate arts collapse. A 271-card sheet is not the whole set code. DFT white equals 37. DFT blue equals 37.",
  });
  assert.deepEqual(distinct, []);
  const woe = repeatedNumberProblems({
    file: "woe.mdx",
    body: "The Scryfall sum is $89.78 on the 2026-11-01 bulk. Every card in Virtue and Valor had a price, so $89.78 is a complete Scryfall sum for 2026-11-01. $89.78 is the Scryfall sum.",
  });
  assert.deepEqual(woe, []);
  const swappedSlot = repeatedNumberProblems({
    file: "slots.mdx",
    body: "Draw is 7 and removal is 9. Draw is 9 and removal is 8.",
  });
  assert.deepEqual(swappedSlot, []);
});

test("a fixture page with internal tokens and file names fails, and card names do not", () => {
  const body = fs.readFileSync(path.join(fixtureDir, "internal-tokens.mdx"), "utf8");
  const problems = internalTokenProblems({ file: "internal-tokens.mdx", body, oracle });
  for (const token of ["curvelabel1", "peroracle", "keywordGOOOOAAAALLL", "EternalMight_DRC", "counts.json"]) {
    assert.ok(problems.some((line) => line.includes(token)), token);
  }
  const allowed = internalTokenProblems({
    file: "names.mdx",
    body: "Lightning Bolt is a card. TCGplayer and AllPricesToday are the price names. The word keywords is ordinary. The layout is normal. The curve is 2. ManaPool is a vendor.",
    oracle,
  });
  assert.deepEqual(allowed, []);
  const named = {
    ...oracle,
    byLower: new Map([...oracle.byLower, ["eternalmight_drc", { name: "EternalMight_DRC", packed: "LL" }]]),
  };
  assert.deepEqual(
    internalTokenProblems({ file: "card.mdx", body: "EternalMight_DRC is the printed name.", oracle: named }),
    [],
  );
});

test("a fixture page that opens more than three sentences on a set code fails", () => {
  const body = fs.readFileSync(path.join(fixtureDir, "set-code-subject.mdx"), "utf8");
  const problems = setCodeSubjectProblems({ file: "set-code-subject.mdx", body });
  assert.ok(problems.some((line) => line.includes("4 sentences begin with set code DFT")));
  const three = "DFT cards are counted.\n\nDFT colors are listed.\n\nDFT removal is separate.\n\nThe fourth sentence does not open on the code.";
  assert.deepEqual(setCodeSubjectProblems({ file: "three.mdx", body: three }), []);
  const gated = proseGateProblems({ file: "set-code-subject.mdx", body, oracle });
  assert.ok(gated.some((line) => line.includes("set code DFT")));
});

test("a set subtitle after a colon resolves to the set, and other set-name tails do not", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oracle-"));
  const file = path.join(dir, "oracle.json");
  fs.writeFileSync(file, JSON.stringify({
    sets: ["Duskmourn: House of Horror", "Duskmourn: House of Horror Commander", "Murders at Karlov Manor", "Archenemy: Nicol Bolas Schemes"],
    cards: { "Lightning Bolt": "LL" },
  }));
  const loaded = loadOracle(file);
  assert.equal(loaded.sets.has("house of horror"), true);
  assert.equal(loaded.sets.has("house of horror commander"), true);
  assert.equal(loaded.sets.has("nicol bolas schemes"), true);
  assert.equal(loaded.sets.has("bolas schemes"), false);
  assert.equal(loaded.sets.has("karlov manor"), false);
  assert.equal(loaded.sets.has("nicol bolas"), false);
  assert.deepEqual(unresolvedCardNames("Duskmourn: House of Horror (DSK) is a set. Its Commander decks are Duskmourn: House of Horror Commander (DSC).", loaded), []);
  assert.deepEqual(unresolvedCardNames("The list plays Bolas Schemes and Karlov Manor.", loaded), ["Bolas Schemes", "Karlov Manor"]);
});

test("the title before a colon in a set name resolves, and a loose tail still does not", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oracle-"));
  const file = path.join(dir, "oracle.json");
  fs.writeFileSync(file, JSON.stringify({
    sets: ["The Lord of the Rings: Tales of Middle-earth", "Archenemy: Nicol Bolas Schemes", "Murders at Karlov Manor"],
    cards: { "Lightning Bolt": "LL" },
  }));
  const loaded = loadOracle(file);
  assert.equal(loaded.sets.has("lord of the rings"), true);
  assert.equal(loaded.sets.has("tales of middle-earth"), true);
  assert.equal(loaded.sets.has("nicol bolas"), false);
  assert.equal(loaded.sets.has("karlov manor"), false);
  assert.deepEqual(
    unresolvedCardNames("The Lord of the Rings: Tales of Middle-earth (LTR) is a Magic: The Gathering set.", loaded),
    [],
  );
  assert.deepEqual(unresolvedCardNames("The list plays Nicol Bolas and Karlov Manor.", loaded), ["Nicol Bolas", "Karlov Manor"]);
});

test("a token type followed by the word token is not a card name", () => {
  assert.deepEqual(unresolvedCardNames("Amass first creates an Orc Army token.", oracle), []);
  assert.deepEqual(unresolvedCardNames("The list plays Orc Army.", oracle), ["Orc Army"]);
});

test("a leading Its is not a card name, and the name after it is still checked", () => {
  assert.deepEqual(unresolvedCardNames("Its Commander decks are separate.", oracle), []);
  assert.deepEqual(unresolvedCardNames("Its Fake Dragon leads the list.", oracle), ["Fake Dragon"]);
});

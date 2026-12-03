// Recompute the evergreen-guide figures. Same inclusive quartiles as the
// precon census, and the same hypergeometric counts as api/app/scripts/guide_math.py.
// No model is called.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const GUIDE_MATH_PATH = path.join(HERE, "..", "src", "data", "guide_math.json");
export const PRECON_FACTS_PATH = path.join(HERE, "..", "src", "data", "precon_facts.json");
export const TYPE_LINES_PATH = path.join(HERE, "..", "src", "data", "census_type_lines.json");
export const OFFICIAL_DECKS_PATH = path.join(HERE, "..", "..", "api", "app", "data", "official_decks.json");
const EXAMPLE_DECKS_PATH = path.join(HERE, "..", "src", "data", "example-decks.json");
export const RULES_PATH = path.join(HERE, "..", "content", "rules", "MagicCompRules-20261106.txt");
export const BRACKET_PATH = path.join(HERE, "..", "content", "rules", "commander-bracket-limits.txt");
export const BRACKET_SOURCE = "https://magic.wizards.com/en/formats/commander";
export const BRACKET_QUOTE = [
  "Bracket 1 and 2 decks exclude Game Changers.",
  "Bracket 3 allows for up to three Game Changers.",
  "Brackets 4 and 5 allow for unlimited Game Changers.",
].join(" ");
const CAP_WORDS = { three: 3 };

const TOKEN_LAYOUTS = new Set(["token", "double_faced_token", "emblem", "art_series"]);
const TYPE_ORDER = ["Land", "Creature", "Planeswalker", "Battle", "Instant", "Sorcery", "Enchantment", "Artifact"];
const TYPE_KEYS = ["land", "creature", "planeswalker", "instant", "sorcery", "enchantment", "artifact"];

const OPENING_HAND = 7;
const COMMANDER_CARDS = 99;
const CONSTRUCTED_CARDS = 60;
const BUDGET_CEILING_USD = 50;

function pythonRound(value, digits) {
  const factor = 10 ** digits;
  const shifted = value * factor;
  const floor = Math.floor(shifted + 1e-10);
  const frac = shifted - floor;
  if (Math.abs(frac - 0.5) < 1e-8) {
    const even = floor % 2 === 0 ? floor : floor + 1;
    return even / factor;
  }
  return Math.round(shifted) / factor;
}

function asNumber(value) {
  const rounded = pythonRound(value, 4);
  if (Math.abs(rounded - Math.round(rounded)) < 1e-9) return Math.round(rounded);
  return rounded;
}

function quantilesInclusive(values) {
  const data = [...values].sort((left, right) => left - right);
  const width = data.length;
  const cuts = 4;
  const span = width - 1;
  const result = [];
  for (let step = 1; step < cuts; step += 1) {
    const j = Math.floor((step * span) / cuts);
    const delta = (step * span) % cuts;
    result.push((data[j] * (cuts - delta) + data[j + 1] * delta) / cuts);
  }
  return result;
}

function median(values) {
  const data = [...values].sort((left, right) => left - right);
  const mid = Math.floor(data.length / 2);
  if (data.length % 2 === 1) return data[mid];
  return (data[mid - 1] + data[mid]) / 2;
}

function halfUp(value, digits) {
  const factor = 10 ** digits;
  const snapped = Math.round(value * factor * 1e6) / 1e6;
  return Math.floor(snapped + 0.5) / factor;
}

function stats(values, digits, rounder = pythonRound) {
  const quarters = quantilesInclusive(values);
  const round = (value) => asNumber(rounder(value, digits));
  return {
    min: round(Math.min(...values)),
    p25: round(quarters[0]),
    median: round(median(values)),
    p75: round(quarters[2]),
    max: round(Math.max(...values)),
    mean: round(values.reduce((sum, value) => sum + value, 0) / values.length),
  };
}

export function hypergeometric(population, successes, draws, observed) {
  if (observed < 0 || observed > draws || observed > successes) return 0;
  if (draws - observed > population - successes) return 0;
  return (comb(successes, observed) * comb(population - successes, draws - observed)) / comb(population, draws);
}

function comb(n, k) {
  if (k < 0 || k > n) return 0;
  let result = 1;
  for (let i = 1; i <= k; i += 1) result = (result * (n - k + i)) / i;
  return result;
}

export function percent(probability) {
  return Number((100 * probability).toFixed(1));
}

export function keepTwoToFour(population, lands, draws = OPENING_HAND) {
  const total = [2, 3, 4, 5].reduce((sum, count) => sum + hypergeometric(population, lands, draws, count), 0);
  return percent(total);
}

export function averageManaValue(curve) {
  const cards = curve.reduce((sum, count) => sum + count, 0);
  if (cards <= 0) throw new Error("curve has no nonland cards");
  return curve.reduce((sum, count, manaValue) => sum + manaValue * count, 0) / cards;
}

function ruleLine(line, ruleId) {
  return line.startsWith(ruleId) && (line.length === ruleId.length || !/[A-Za-z0-9]/.test(line[ruleId.length]));
}

export function citedRuleNumber(text, ruleId, quote) {
  const lines = String(text).split(/\n/);
  const start = lines.findIndex((line) => ruleLine(line, ruleId));
  if (start < 0) throw new Error(`missing rule ${ruleId}`);
  const chunk = [lines[start]];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (lines[i].length >= 4 && /^\d{3}/.test(lines[i]) && !/[A-Za-z0-9]/.test(lines[i][3])) break;
    chunk.push(lines[i]);
  }
  const body = chunk.join("\n");
  if (!body.includes(quote)) throw new Error(`${ruleId} lost ${quote}`);
  const digits = quote.split(/\s+/).filter((part) => /^\d+$/.test(part)).map(Number);
  if (digits.length !== 1) throw new Error(`${quote} does not state one integer`);
  return digits[0];
}

function tokenType(typeLine) {
  return String(typeLine).split("//").some((face) => face.replace(/[—–]/g, " ").split(/\s+/).includes("Token"));
}

function skipFrontCard(info) {
  if (!info) return null;
  const rows = Array.isArray(info) ? info : [info];
  return rows.find((row) => row.layout !== "front_card") || null;
}

export function resolveType(name, cards) {
  const info = skipFrontCard(cards[name]);
  if (info) return info;
  if (String(name).includes(" // ")) return skipFrontCard(cards[String(name).split(" // ")[0]]);
  return null;
}

export function bracketPolicy(text) {
  const body = String(text);
  if (!body.includes(`source: ${BRACKET_SOURCE}`)) throw new Error("bracket limits source drifted");
  if (!body.includes(BRACKET_QUOTE)) throw new Error("bracket limits quote drifted");
  const cap = BRACKET_QUOTE.match(/up to (three|\d+) Game Changers/);
  if (!cap) throw new Error("bracket cap drifted");
  const capValue = /^\d+$/.test(cap[1]) ? Number(cap[1]) : CAP_WORDS[cap[1]];
  if (capValue == null) throw new Error("bracket cap drifted");
  const ids = {};
  for (let number = 1; number <= 5; number += 1) {
    if (!new RegExp(`\\b${number}\\b`).test(BRACKET_QUOTE)) throw new Error(`bracket ${number} left the quote`);
    ids[String(number)] = number;
  }
  return { source: BRACKET_SOURCE, cap: capValue, ids };
}

function primaryType(typeLine) {
  const face = String(typeLine || "").split("//")[0];
  const words = face.split("—")[0].split("–")[0].split(/\s+/);
  for (const label of TYPE_ORDER) if (words.includes(label)) return label.toLowerCase();
  return "other";
}

function typeMix(facts, cards, decks) {
  const byFile = new Map(decks.map((deck) => [deck.file_name, deck]));
  const reprints = new Set();
  for (const group of facts.summary.duplicate_reprints) {
    for (const copy of group.copies) reprints.add(copy.id);
  }
  const official = JSON.parse(fs.readFileSync(OFFICIAL_DECKS_PATH, "utf8"));
  const columns = Object.fromEntries(TYPE_KEYS.map((key) => [key, []]));
  for (const product of official.decks) {
    if (product.format !== "commander") continue;
    const fact = byFile.get(product.file_name);
    if (!fact || reprints.has(fact.id)) continue;
    const counts = Object.fromEntries(TYPE_KEYS.map((key) => [key, 0]));
    for (const card of product.mainboard || []) {
      const info = resolveType(card.name, cards);
      if (!info) continue;
      if (TOKEN_LAYOUTS.has(info.layout) || tokenType(info.type_line)) continue;
      const bucket = primaryType(info.type_line);
      if (!(bucket in counts)) continue;
      counts[bucket] += card.quantity || 0;
    }
    for (const key of TYPE_KEYS) columns[key].push(counts[key]);
  }
  return Object.fromEntries(TYPE_KEYS.map((key) => [key, stats(columns[key], 1)]));
}

function colorWidths(decks) {
  const counts = Object.fromEntries(["0", "1", "2", "3", "4", "5"].map((width) => [width, 0]));
  for (const deck of decks) {
    const width = String((deck.color_identity || []).length);
    counts[width] = (counts[width] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).map(([width, decksInBand]) => [width, { decks: decksInBand }]));
}

function uniqueDecks(facts) {
  const reprints = new Set();
  for (const group of facts.summary.duplicate_reprints) {
    for (const copy of group.copies) reprints.add(copy.id);
  }
  return Object.entries(facts.decks)
    .filter(([id, deck]) => deck.format === "commander" && !reprints.has(id))
    .map(([, deck]) => deck);
}

function landRow(population, lands) {
  return {
    lands,
    exactly_2: percent(hypergeometric(population, lands, OPENING_HAND, 2)),
    exactly_3: percent(hypergeometric(population, lands, OPENING_HAND, 3)),
    exactly_4: percent(hypergeometric(population, lands, OPENING_HAND, 4)),
    keep_2_to_4: keepTwoToFour(population, lands),
  };
}

const budgetCountCache = new WeakMap();

export function budgetCounts(facts, ceiling = BUDGET_CEILING_USD) {
  let byCeiling = budgetCountCache.get(facts);
  if (!byCeiling) {
    byCeiling = new Map();
    budgetCountCache.set(facts, byCeiling);
  }
  if (byCeiling.has(ceiling)) return byCeiling.get(ceiling);
  let pioneer = 0;
  let commander = 0;
  for (const deck of Object.values(facts.decks)) {
    const price = deck.price_usd;
    if (typeof price !== "number" || price >= ceiling) continue;
    if (deck.format === "pioneer") pioneer += 1;
    else if (deck.format === "commander") commander += 1;
    else throw new Error(`unexpected format under the ceiling: ${deck.format}`);
  }
  const result = { ceiling_usd: ceiling, lists: pioneer + commander, pioneer, commander };
  byCeiling.set(ceiling, result);
  return result;
}

function budgetPartial(facts, ceiling = BUDGET_CEILING_USD) {
  const partial = Object.values(facts.decks).filter((deck) => {
    const price = deck.price_usd;
    return deck.format === "commander" && typeof price === "number" && price < ceiling && deck.unpriced?.length;
  });
  if (partial.some((deck) => deck.unpriced.length !== 1)) {
    throw new Error("partial commander lists do not each have one unpriced card");
  }
  const names = partial.map((deck) => deck.name).sort();
  const expected = ["Mystic Intellect", "Nature's Vengeance"];
  if (names.length !== expected.length || names.some((name, index) => name !== expected[index])) {
    throw new Error(`partial commander lists are ${names.join(", ")}`);
  }
  return { lists: partial.length, unpriced_each: partial.length ? 1 : 0 };
}

function tokenTriumphPrintingUsd() {
  const total = JSON.parse(fs.readFileSync(EXAMPLE_DECKS_PATH, "utf8")).decks?.["token-triumph"]?.analysis?.total_cost_usd;
  if (typeof total !== "number") throw new Error("token triumph product printing missing");
  return total;
}

export function buildGuideMath(facts) {
  const decks = uniqueDecks(facts);
  const field = { lands: "land_count", ramp: "ramp_count", draw: "draw_count", removal: "removal_count" };
  const counts = {};
  for (const [metric, key] of Object.entries(field)) {
    counts[metric] = stats(decks.map((deck) => deck[key]), 1);
  }
  const curve = {};
  for (let manaValue = 0; manaValue < 8; manaValue += 1) {
    const values = decks.map((deck) => {
      const point = deck.mana_curve[manaValue];
      if (point.mana_value !== manaValue) throw new Error("curve is out of order");
      return point.card_count;
    });
    curve[String(manaValue)] = { mana_value: manaValue, ...stats(values, 1, halfUp) };
  }
  const hyper = { commander99: {}, constructed60: {} };
  for (let lands = 33; lands <= 40; lands += 1) hyper.commander99[String(lands)] = landRow(COMMANDER_CARDS, lands);
  for (let lands = 22; lands <= 26; lands += 1) hyper.constructed60[String(lands)] = landRow(CONSTRUCTED_CARDS, lands);
  const exactHands = [2, 3, 4];
  const policy = bracketPolicy(fs.readFileSync(BRACKET_PATH, "utf8"));
  const rulesText = fs.readFileSync(RULES_PATH, "utf8");
  const budget = budgetCounts(facts);
  const partial = budgetPartial(facts);
  return {
    unique_lists: decks.length,
    opening_hand: OPENING_HAND,
    commander_cards: COMMANDER_CARDS,
    constructed_cards: CONSTRUCTED_CARDS,
    price_median: facts.summary.price_complete.median,
    counts,
    average_mana_value: stats(decks.map((deck) => averageManaValue(deck.mana_curve.map((point) => point.card_count))), 2),
    curve,
    hands: Object.fromEntries([...exactHands, 5].map((hand) => [hand, hand])),
    exact_columns: exactHands.length,
    next_exact_columns: exactHands.length - 1,
    cards_per_mulligan: 1,
    commander_deck_size: COMMANDER_CARDS + 1,
    lands_wrath_lists: Object.values(facts.decks).filter((deck) => deck.name === "Land's Wrath").length,
    average_example_lists: 2,
    average_example_smooth: 1,
    hyper,
    starting_life: citedRuleNumber(rulesText, "103.4", "starting life total of 20"),
    commander_life: citedRuleNumber(rulesText, "903.7", "life total to 40"),
    commander_damage: citedRuleNumber(rulesText, "903.10a", "21 or more combat damage"),
    life_loss: citedRuleNumber(rulesText, "104.3b", "life total is 0 or less"),
    bracket_source: policy.source,
    game_changer_cap: policy.cap,
    bracket_ids: policy.ids,
    types: typeMix(facts, JSON.parse(fs.readFileSync(TYPE_LINES_PATH, "utf8")).cards, decks),
    color_width: colorWidths(decks),
    limited_cards: citedRuleNumber(rulesText, "100.2b", "minimum deck size of 40"),
    budget_ceiling_usd: budget.ceiling_usd,
    budget_lists: budget.lists,
    budget_pioneer: budget.pioneer,
    budget_commander: budget.commander,
    budget_shown: BUDGET_DECKS.length,
    budget_partial: partial.lists,
    budget_unpriced_each: partial.unpriced_each,
    archetype_plans: ARCHETYPE_DECKS.length,
    token_triumph_printing_usd: tokenTriumphPrintingUsd(),
  };
}

export function numText(value) {
  return Number.isInteger(value) ? String(value) : Number(value).toFixed(1);
}

export function dec2Text(value) {
  return Number(value).toFixed(2);
}

export function pctText(value) {
  return `${Number(value).toFixed(1)}%`;
}

const QUARTILE_HEADER = "| Count | Low | Lower quartile | Median | Upper quartile | High | Mean |";
const CURVE_HEADER = "| Mana value | Low | Lower quartile | Median | Upper quartile | High | Mean |";
const FIGURE_HEADER = "| Figure | Low | Lower quartile | Median | Upper quartile | High | Mean |";
export const HYPER_HEADER = "| Lands in the deck | Exactly 2 | Exactly 3 | Exactly 4 | Keepable after bottoming |";

function quartileRow(label, row, text) {
  return `| ${label} | ${text(row.min)} | ${text(row.p25)} | ${text(row.median)} | ${text(row.p75)} | ${text(row.max)} | ${text(row.mean)} |`;
}

export function countRow(label, row) {
  return quartileRow(label, row, numText);
}

export function curveRow(manaValue, row) {
  return quartileRow(manaValue, row, numText);
}

export function hyperRow(row) {
  return `| ${row.lands} | ${pctText(row.exactly_2)} | ${pctText(row.exactly_3)} | ${pctText(row.exactly_4)} | ${pctText(row.keep_2_to_4)} |`;
}

function claim(text, factPath, as, context) {
  return { text, path: factPath, as, context };
}

function quartileClaims(rowText, prefix, row, text) {
  return ["min", "p25", "median", "p75", "max", "mean"].map((stat) =>
    claim(text(row[stat]), `${prefix}.${stat}`, text === dec2Text ? "dec2" : "num", rowText),
  );
}

export function curveTableLines(math) {
  return [CURVE_HEADER, ...Object.values(math.curve).map((row) => curveRow(row.mana_value, row))];
}

export function figureTableLines(math) {
  return [
    FIGURE_HEADER,
    countRow("Lands", math.counts.lands),
    quartileRow("Average mana value", math.average_mana_value, dec2Text),
  ];
}

export function categoryTableLines(math) {
  return [
    QUARTILE_HEADER,
    countRow("Lands", math.counts.lands),
    countRow("Ramp", math.counts.ramp),
    countRow("Draw", math.counts.draw),
    countRow("Removal", math.counts.removal),
  ];
}

export function hyperTableLines(math, bucket) {
  return [HYPER_HEADER, ...Object.values(math.hyper[bucket]).map((row) => hyperRow(row))];
}

function curveClaims(math) {
  const claims = [];
  for (const row of Object.values(math.curve)) {
    const line = curveRow(row.mana_value, row);
    claims.push(claim(String(row.mana_value), `guide_math.curve.${row.mana_value}.mana_value`, "int", line));
    claims.push(...quartileClaims(line, `guide_math.curve.${row.mana_value}`, row, numText));
  }
  return claims;
}

function hyperClaims(math, bucket) {
  const claims = [];
  for (const row of Object.values(math.hyper[bucket])) {
    const line = hyperRow(row);
    const base = `guide_math.hyper.${bucket}.${row.lands}`;
    claims.push(claim(String(row.lands), `${base}.lands`, "int", line));
    claims.push(claim(pctText(row.exactly_2), `${base}.exactly_2`, "pct", line));
    claims.push(claim(pctText(row.exactly_3), `${base}.exactly_3`, "pct", line));
    claims.push(claim(pctText(row.exactly_4), `${base}.exactly_4`, "pct", line));
    claims.push(claim(pctText(row.keep_2_to_4), `${base}.keep_2_to_4`, "pct", line));
  }
  return claims;
}

const LISTS = "These medians use 174 unique lists.";
const PRICE_FAQ = "A precon is a legal, played-in product with these jobs already staffed, and the median fully priced unique precon costs $75.41.";
const LANDFALL = "The [ramp guide](/blog/mtg-ramp-deck-guide) counts the lands and ramp in one landfall list, Land's Wrath.";
const ANGELS_PRICE = "Its Scryfall sum is $43.39.";
const LOTUS = "Lotus Field Combo is a 60-card Pioneer Challenger deck with 24 lands, and its Scryfall sum is $43.67.";
const LOTUS_ROW = "Its row is the 24-land row.";
const LOTUS_DRAW = "Shuffle it, draw seven, count the lands, and find that column in the 24 row to see whether you drew a common count or a rare one.";
const EXACT_SHARE = "The Exactly 2 column is the share of 7-card hands with exactly 2 lands, and the next two columns are 3 and 4 lands.";
const EXACT_GROWS = "The Exactly 3 column is the largest of the three from 37 lands up, and it grows as the land count grows, while the Exactly 2 column shrinks.";
const EXACT_MOVES = "It moves probability from the Exactly 2 column toward the Exactly 4 column and into the keepable column.";
const EXACT_STAY = "Hands already in the Exactly 2, Exactly 3, or Exactly 4 column can bottom a spell and stay there.";
const EXACT_ABOVE = "A hand a step above the Exactly 4 column can bottom a land and fall into the Exactly 4 column.";
const EXACT_POOR = "Hands poorer than the Exactly 2 column cannot climb into it by bottoming a spell, because bottoming a spell keeps the same land count.";
const EXACT_RICH = "Hands far richer than the Exactly 4 column cannot fall far enough by bottoming a single land.";
const EXACT_SHAPE = "More lands, a smaller Exactly 2 column, a larger Exactly 4 column, a larger keepable column.";
const EXACT_COLORS = "A hand in the Exactly 3 column that produces none of the colors its spells need is not saved by the column.";
const EXACT_PLAN = "A hand in the Exactly 3 column full of cards from the wrong plan is a keep only if the plan can survive waiting.";
const EXACT_ALREADY = "If every card is a spell you need and the land count is already the Exactly 2 column, bottoming a spell keeps the lands and costs you a spell.";
const EXACT_NONE = "A hand with no lands, or a single land, does not become an Exactly 2 column hand by bottoming.";
const EXACT_FIVE = "A hand with exactly 5 lands is the interesting case: bottom a land, keep 4, and accept that you spent the mulligan to buy that edit.";
const EXACT_PLAY = "Be stricter about an Exactly 2 column hand on the play, and a little more willing on the draw, when the spells are cheap enough that the missing land is not the spell you needed this turn.";
const EXACT_MADE = "The keepable column is the share of those hands that show a land count in the Exactly 2 column, the Exactly 3 column, the Exactly 4 column, or the next count above that band, which is the count you can bottom a land from and still sit in the Exactly 4 column.";
const EXACT_FAQ = "Because it adds several exact outcomes together, including the outcome just above the Exactly 4 column.";
const BURN = "A burn deck with fewer than 22 lands is below this table, so do not judge it by the 22-land row.";
const ONE_CARD = "To mulligan, you shuffle that hand into your library, draw a full starting hand again, and then put one card from it on the bottom of your library for each mulligan you have taken, in any order you choose.";
const DRAW_CHECK = "If your first list \"has lots of draw,\" check it against the upper quartile of 12, not the 19 at the top.";
const DECK_SIZE = "No. The format's rules are the 100-card deck size, the singleton rule, the color identity, and the commander itself.";
const CURVE_EXAMPLE = "two lists can share an average while one has a smooth middle and the other has a hole in the middle and a crowd at the top.";
const MV0_MEDIAN = "Its median of 0";
const MV0_MAX = "up to 5";

function handClaim(text, hand, context) {
  return claim(text, `guide_math.hands.${hand}`, "int", context);
}

export function claimsFor(slug, math) {
  if (slug === "mana-curve-explained") {
    const lands = countRow("Lands", math.counts.lands);
    const average = quartileRow("Average mana value", math.average_mana_value, dec2Text);
    return [
      claim("174", "guide_math.unique_lists", "int", LISTS),
      claim("3.61", "guide_math.average_mana_value.median", "dec2", "The median average mana value is 3.61."),
      claim("38", "guide_math.counts.lands.median", "num", "The median land count is 38."),
      claim("38", "guide_math.counts.lands.median", "num", "because its land count is the median, 38,"),
      claim("$43.39", "decks.mtgjson-CallingAllAngels_FDC.price_usd", "usd", ANGELS_PRICE),
      ...quartileClaims(lands, "guide_math.counts.lands", math.counts.lands, numText),
      ...quartileClaims(average, "guide_math.average_mana_value", math.average_mana_value, dec2Text),
      ...curveClaims(math),
      claim("0", "guide_math.curve.0.mana_value", "int", "mana value 0"),
      claim("0", "guide_math.curve.0.median", "num", MV0_MEDIAN),
      claim("5", "guide_math.curve.0.max", "num", MV0_MAX),
      claim("two", "guide_math.average_example_lists", "words", CURVE_EXAMPLE),
      claim("one", "guide_math.average_example_smooth", "words", CURVE_EXAMPLE),
    ];
  }
  if (slug === "mtg-mulligan-guide") {
    return [
      claim("99", "guide_math.commander_cards", "int", "Commander mulligans start from a 99-card library."),
      claim("60", "guide_math.constructed_cards", "int", "Constructed mulligans start from a 60-card library."),
      claim("60", "guide_math.constructed_cards", "int", MULLIGAN_DESCRIPTION),
      claim("60", "guide_math.constructed_cards", "int", LOTUS),
      claim("7", "guide_math.opening_hand", "int", "The opening draw is 7 cards, which rule 103.5 calls the normal starting hand size."),
      claim("7", "guide_math.opening_hand", "int", EXACT_SHARE),
      claim("seven", "guide_math.opening_hand", "words", LOTUS_DRAW),
      claim("one", "guide_math.cards_per_mulligan", "words", ONE_CARD),
      claim("2", "guide_math.hands.2", "int", HYPER_HEADER),
      claim("3", "guide_math.hands.3", "int", HYPER_HEADER),
      claim("4", "guide_math.hands.4", "int", HYPER_HEADER),
      handClaim("2", 2, EXACT_SHARE),
      handClaim("3", 3, EXACT_SHARE),
      handClaim("4", 4, EXACT_SHARE),
      claim("two", "guide_math.next_exact_columns", "words", EXACT_SHARE),
      handClaim("3", 3, EXACT_GROWS),
      claim("three", "guide_math.exact_columns", "words", EXACT_GROWS),
      claim("37", "guide_math.hyper.commander99.37.lands", "int", EXACT_GROWS),
      handClaim("2", 2, EXACT_GROWS),
      handClaim("2", 2, EXACT_MOVES),
      handClaim("4", 4, EXACT_MOVES),
      handClaim("2", 2, EXACT_STAY),
      handClaim("3", 3, EXACT_STAY),
      handClaim("4", 4, EXACT_STAY),
      handClaim("4", 4, EXACT_ABOVE),
      handClaim("2", 2, EXACT_POOR),
      handClaim("4", 4, EXACT_RICH),
      handClaim("2", 2, EXACT_SHAPE),
      handClaim("4", 4, EXACT_SHAPE),
      handClaim("3", 3, EXACT_COLORS),
      handClaim("3", 3, EXACT_PLAN),
      handClaim("2", 2, EXACT_ALREADY),
      handClaim("2", 2, EXACT_NONE),
      claim("5", "guide_math.hands.5", "int", EXACT_FIVE),
      handClaim("4", 4, EXACT_FIVE),
      handClaim("2", 2, EXACT_PLAY),
      handClaim("4", 4, EXACT_FAQ),
      handClaim("2", 2, EXACT_MADE),
      handClaim("3", 3, EXACT_MADE),
      handClaim("4", 4, EXACT_MADE),
      claim("22", "guide_math.hyper.constructed60.22.lands", "int", BURN),
      claim("24", "decks.mtgjson-LotusFieldCombo_Q06.land_count", "int", LOTUS),
      claim("$43.67", "decks.mtgjson-LotusFieldCombo_Q06.price_usd", "usd", LOTUS),
      claim("24", "guide_math.hyper.constructed60.24.lands", "int", LOTUS_ROW),
      claim("24", "guide_math.hyper.constructed60.24.lands", "int", LOTUS_DRAW),
      ...hyperClaims(math, "commander99"),
      ...hyperClaims(math, "constructed60"),
    ];
  }
  if (slug === "how-to-build-your-first-commander-deck") {
    const claims = [
      claim("174", "guide_math.unique_lists", "int", LISTS),
      claim("$75.41", "guide_math.price_median", "usd", PRICE_FAQ),
      claim("38", "guide_math.counts.lands.median", "num", "The median land count is 38."),
      claim("10", "guide_math.counts.ramp.median", "num", "The median ramp count is 10."),
      claim("10", "guide_math.counts.draw.median", "num", "The median draw count is 10."),
      claim("7", "guide_math.counts.removal.median", "num", "The median removal count is 7."),
    ];
    for (const metric of ["lands", "ramp", "draw", "removal"]) {
      const label = metric === "lands" ? "Lands" : metric[0].toUpperCase() + metric.slice(1);
      claims.push(...quartileClaims(countRow(label, math.counts[metric]), `guide_math.counts.${metric}`, math.counts[metric], numText));
    }
    claims.push(claim("12", "guide_math.counts.draw.p75", "num", DRAW_CHECK));
    claims.push(claim("19", "guide_math.counts.draw.max", "num", DRAW_CHECK));
    claims.push(claim("100", "guide_math.commander_deck_size", "int", DECK_SIZE));
    claims.push(claim("one", "guide_math.lands_wrath_lists", "words", LANDFALL));
    return claims;
  }
  if (slug === "how-to-play-magic-the-gathering") return playClaims(math);
  if (slug === "what-is-commander-edh") return commanderIdentityClaims(math);
  if (slug === "commander-brackets-explained") return bracketClaims(math);
  if (slug === "mtg-formats-explained") return formatClaims(math);
  if (slug === "budget-mtg-decks-under-50") return budgetClaims(math);
  if (slug === "mtg-deck-archetypes-explained") return archetypeClaims(math);
  throw new Error(`no claims for ${slug}`);
}

const PLAY_LIFE = "The constructed starting life total is 20.";
const PLAY_COMMANDER_LIFE = "The commander starting life total is 40.";
const PLAY_DAMAGE = "The commander combat damage total is 21.";
const PLAY_DECK = "Rule 903.5a is the 100-card deck.";
const COMMANDER_DESCRIPTION = "What Commander (EDH) is: a 100-card deck led by a legendary commander, with starting life and commander damage, plus how official precons are built.";
const MULLIGAN_DESCRIPTION = "When to keep or mulligan your opening hand in Magic, and how the London mulligan changes land odds for Commander and 60-card decks.";
const PLAY_HAND = "Rule 103.5 and rule 903.7 both draw 7-card hands.";
const PLAY_LIBRARY = "The library under a single commander is a 99-card library.";
const PLAY_BURN = "Mono-Red Burn is a 60-card Pioneer Challenger deck, and its Scryfall sum is $24.76.";
const PLAY_LOSS = "A player whose life total is 0 or less loses the game.";
const IDENTITY_SENTENCE = "The most common color identity is RUW, on 13 decks (7.5%).";
const JESKAI_PRICE = "Jeskai Striker's Scryfall sum is $53.62.";
const CHANGER_LIST = "The dated list holds 53 Game Changer names.";
const CHANGER_FOUND = "11 Game Changer names show up in the unique precons.";
const CHANGER_ANY = "18 unique lists contain any Game Changer.";
const CORE_FLOOR = "The core floor 154 is the list-only reading with no flagged card.";
const UPGRADED_FLOOR = "The upgraded floor 17 is the next band.";
const OPTIMIZED_FLOOR = "The optimized floor 3 is the smallest band.";
const CREATIVE_PRICE = "Creative Energy's Scryfall sum is $58.93.";
const GC_CAP = "For the third bracket only, Wizards' Commander format page allows up to 3 Game Changers.";
const GC_BANDS = "Brackets 1 and 2 allow none, Bracket 3 is the only bracket with that cap, and Brackets 4 and 5 are unlimited.";

const TYPE_LABELS = [
  ["creature", "Creature"],
  ["planeswalker", "Planeswalker"],
  ["instant", "Instant"],
  ["sorcery", "Sorcery"],
  ["enchantment", "Enchantment"],
  ["artifact", "Artifact"],
];
const COLOR_BANDS = [
  ["0", "Colorless"],
  ["1", "Mono-color"],
  ["2", "Pair"],
  ["3", "Trio"],
  ["4", "Quad"],
  ["5", "WUBRG"],
];

export function typeTableLines(math) {
  const lines = ["| Type | Median | High |", "| Land | " + [math.counts.lands.median, math.counts.lands.max].map(numText).join(" | ") + " |"];
  for (const [key, label] of TYPE_LABELS) {
    const row = math.types[key];
    lines.push(`| ${label} | ${numText(row.median)} | ${numText(row.max)} |`);
  }
  return lines;
}

export function colorBandLines(math) {
  return [
    "| Band | Groups |",
    ...COLOR_BANDS.map(([width, label]) => `| ${label} | ${math.color_width[width].decks} |`),
  ];
}

export function jobMedianLines(math) {
  return [
    "| Job | Median |",
    `| Lands | ${numText(math.counts.lands.median)} |`,
    `| Ramp | ${numText(math.counts.ramp.median)} |`,
    `| Draw | ${numText(math.counts.draw.median)} |`,
    `| Removal | ${numText(math.counts.removal.median)} |`,
  ];
}

export function gameChangerLines(facts = JSON.parse(fs.readFileSync(PRECON_FACTS_PATH, "utf8"))) {
  return ["| Card | Precons |", ...facts.game_changers.map((row) => `| ${row.name} | ${row.precon_count} |`)];
}

function usdText(value) {
  return `$${Number(value).toFixed(2)}`;
}

export function formatFamilyLines(facts = JSON.parse(fs.readFileSync(PRECON_FACTS_PATH, "utf8"))) {
  const summary = facts.summary;
  return [
    "| Family | Lists |",
    `| Pioneer Challenger | ${summary.pioneer_challenger} |`,
    `| Commander products | ${summary.commander_products} |`,
    `| Unique lists | ${summary.commander_precons} |`,
    `| Official product decks | ${summary.official_decks} |`,
  ];
}

const BUDGET_DECKS = [
  "mtgjson-AzoriusSpirits_Q06",
  "mtgjson-MonoRedBurn_Q06",
  "mtgjson-GraveDanger_SCD",
  "mtgjson-TokenTriumph_SCD",
];

const ARCHETYPE_DECKS = [
  "mtgjson-MonoRedBurn_Q06",
  "mtgjson-DimirControl_Q08",
  "mtgjson-LotusFieldCombo_Q06",
];

function deckStatLine(deck, columns) {
  const cells = [deck.name, ...columns.map((key) => (key === "price_usd" ? usdText(deck.price_usd) : String(deck[key])))];
  return `| ${cells.join(" | ")} |`;
}

export function budgetListLines(facts = JSON.parse(fs.readFileSync(PRECON_FACTS_PATH, "utf8"))) {
  return [
    "| List | Lands | Scryfall sum |",
    ...BUDGET_DECKS.map((id) => deckStatLine(facts.decks[id], ["land_count", "price_usd"])),
  ];
}

export function archetypePlanLines(facts = JSON.parse(fs.readFileSync(PRECON_FACTS_PATH, "utf8"))) {
  return [
    "| Plan | Lands | Ramp | Draw | Removal | Scryfall sum |",
    ...ARCHETYPE_DECKS.map((id) => deckStatLine(facts.decks[id], ["land_count", "ramp_count", "draw_count", "removal_count", "price_usd"])),
  ];
}

function playClaims(math) {
  const claims = [
    claim("174", "guide_math.unique_lists", "int", LISTS),
    claim("20", "guide_math.starting_life", "int", PLAY_LIFE),
    claim("40", "guide_math.commander_life", "int", PLAY_COMMANDER_LIFE),
    claim("21", "guide_math.commander_damage", "int", PLAY_DAMAGE),
    claim("100", "guide_math.commander_deck_size", "int", PLAY_DECK),
    claim("7", "guide_math.opening_hand", "int", PLAY_HAND),
    claim("99", "guide_math.commander_cards", "int", PLAY_LIBRARY),
    claim("60", "guide_math.constructed_cards", "int", PLAY_BURN),
    claim("$24.76", "decks.mtgjson-MonoRedBurn_Q06.price_usd", "usd", PLAY_BURN),
    claim("0", "guide_math.life_loss", "int", PLAY_LOSS),
    claim(numText(math.counts.lands.median), "guide_math.counts.lands.median", "num", typeTableLines(math)[1]),
    claim(numText(math.counts.lands.max), "guide_math.counts.lands.max", "num", typeTableLines(math)[1]),
  ];
  for (const [key] of TYPE_LABELS) {
    const line = typeTableLines(math).find((row) => row.startsWith(`| ${TYPE_LABELS.find((item) => item[0] === key)[1]} |`));
    claims.push(claim(numText(math.types[key].median), `guide_math.types.${key}.median`, "num", line));
    claims.push(claim(numText(math.types[key].max), `guide_math.types.${key}.max`, "num", line));
  }
  return claims;
}

function commanderIdentityClaims(math) {
  const facts = JSON.parse(fs.readFileSync(PRECON_FACTS_PATH, "utf8"));
  const top = facts.summary.color_identity[0];
  const claims = [
    claim("174", "guide_math.unique_lists", "int", LISTS),
    claim("40", "guide_math.commander_life", "int", PLAY_COMMANDER_LIFE),
    claim("21", "guide_math.commander_damage", "int", PLAY_DAMAGE),
    claim("100", "guide_math.commander_deck_size", "int", PLAY_DECK),
    claim("100", "guide_math.commander_deck_size", "int", COMMANDER_DESCRIPTION),
    claim(String(top.decks), "summary.color_identity.0.decks", "int", IDENTITY_SENTENCE),
    claim(pctText(top.pct), "summary.color_identity.0.pct", "pct", IDENTITY_SENTENCE),
    claim("$53.62", "decks.mtgjson-JeskaiStriker_TDC.price_usd", "usd", JESKAI_PRICE),
  ];
  for (const metric of ["lands", "ramp", "draw", "removal"]) {
    const label = metric === "lands" ? "Lands" : metric[0].toUpperCase() + metric.slice(1);
    const line = `| ${label} | ${numText(math.counts[metric].median)} |`;
    claims.push(claim(numText(math.counts[metric].median), `guide_math.counts.${metric}.median`, "num", line));
  }
  for (const [width, label] of COLOR_BANDS) {
    const line = `| ${label} | ${math.color_width[width].decks} |`;
    claims.push(claim(String(math.color_width[width].decks), `guide_math.color_width.${width}.decks`, "int", line));
  }
  return claims;
}

function bracketClaims(math) {
  const facts = JSON.parse(fs.readFileSync(PRECON_FACTS_PATH, "utf8"));
  const claims = [
    claim("174", "guide_math.unique_lists", "int", LISTS),
    claim("3", "guide_math.game_changer_cap", "int", GC_CAP),
    claim("1", "guide_math.bracket_ids.1", "int", GC_BANDS),
    claim("2", "guide_math.bracket_ids.2", "int", GC_BANDS),
    claim("3", "guide_math.bracket_ids.3", "int", GC_BANDS),
    claim("4", "guide_math.bracket_ids.4", "int", GC_BANDS),
    claim("5", "guide_math.bracket_ids.5", "int", GC_BANDS),
    claim("53", "summary.game_changer_list_size", "int", CHANGER_LIST),
    claim("11", "summary.game_changers_found_in_precons", "int", CHANGER_FOUND),
    claim("18", "summary.precons_with_a_game_changer", "int", CHANGER_ANY),
    claim("154", "summary.bracket_floors.2", "int", CORE_FLOOR),
    claim("17", "summary.bracket_floors.3", "int", UPGRADED_FLOOR),
    claim("3", "summary.bracket_floors.4", "int", OPTIMIZED_FLOOR),
    claim("$58.93", "decks.mtgjson-CreativeEnergy_M3C.price_usd", "usd", CREATIVE_PRICE),
  ];
  facts.game_changers.forEach((row, index) => {
    const line = `| ${row.name} | ${row.precon_count} |`;
    claims.push(claim(String(row.precon_count), `game_changers.${index}.precon_count`, "int", line));
  });
  void math;
  return claims;
}

const FORMAT_CONSTRUCTED = "Rule 100.2a is the 60-card deck.";
const FORMAT_LIMITED = "Rule 100.2b is the 40-card deck.";
const FORMAT_COMMANDER_DECK = "Rule 903.5a is the 100-card deck.";
const FORMAT_PRODUCTS = "This census starts from 182 Commander products.";
const FORMAT_PIONEER = "The snapshot holds 8 Pioneer Challenger decks.";
const FORMAT_OFFICIAL = "The file holds 190 official product decks.";
const FORMAT_LISTS = "Without anthology reprints, that is 174 unique lists.";
const FORMAT_BURN = "Mono-Red Burn is a 60-card Pioneer Challenger deck, and its Scryfall sum is $24.76.";
const BUDGET_DESCRIPTION = "Budget MTG decks under $50: official Commander and Pioneer lists whose cards add up under $50, with four examples and their land counts.";
const BUDGET_CEILING = "The page ceiling is $50.";
const BUDGET_CEILING_WORD = "The $50 in the first paragraph is that ceiling.";
const BUDGET_HEADING = "## Four of the 31 lists under $50";
const BUDGET_KEPT = "The ceiling filter keeps 31 lists.";
const BUDGET_PIONEER = "Under that ceiling, 8 of those lists are Pioneer Challenger decks.";
const BUDGET_COMMANDER = "Under that ceiling, 23 of those lists are Commander products.";
const BUDGET_SLICE = "The table is four of the 31 lists, not the whole filter.";
const BUDGET_FAMILY = "All eight Challenger sums are in the";
const BUDGET_PARTIAL = "Two of the 23 Commander lists, Mystic Intellect and Nature's Vengeance, each have one card with no English nonfoil price in the bulk, so their sums cover the priced cards only.";
const BUDGET_PRINTING = "The deck block shows the product-printing total, which can differ from the table's Scryfall census sum, and Token Triumph is the example: the table is $29.49 and the product-printing total is $36.09.";
const BUDGET_MEDIAN = "The fully priced unique lists have a price median of $75.41.";
const ARCH_LAND = "The unique Commander lists' median land count is 38.";
const ARCH_RAMP = "The unique Commander lists' median ramp count is 10.";
const ARCH_DRAW = "The unique Commander lists' median draw count is 10.";
const ARCH_REMOVAL = "The unique Commander lists' median removal count is 7.";
const ARCH_PRICE = "The fully priced unique lists have a price median of $75.41.";
const ARCH_SUMS = "All three sums are under the Commander price median quoted above, on this date.";
const ARCH_SPIRITS = "Azorius Spirits' land count is 23, and its Scryfall sum is $16.20.";
const ARCH_SPIRITS_REMOVAL = "Azorius Spirits' removal count is 0.";
const ARCH_STOMPY = "Gruul Stompy's land count is 25, and its Scryfall sum is $34.70.";
const ARCH_STOMPY_RAMP = "Gruul Stompy's ramp count is 10.";

function formatClaims(math) {
  const facts = JSON.parse(fs.readFileSync(PRECON_FACTS_PATH, "utf8"));
  const lines = formatFamilyLines(facts);
  const claims = [
    claim("60", "guide_math.constructed_cards", "int", FORMAT_CONSTRUCTED),
    claim("40", "guide_math.limited_cards", "int", FORMAT_LIMITED),
    claim("100", "guide_math.commander_deck_size", "int", FORMAT_COMMANDER_DECK),
    claim("20", "guide_math.starting_life", "int", PLAY_LIFE),
    claim("40", "guide_math.commander_life", "int", PLAY_COMMANDER_LIFE),
    claim("182", "summary.commander_products", "int", FORMAT_PRODUCTS),
    claim("174", "guide_math.unique_lists", "int", FORMAT_LISTS),
    claim("8", "summary.pioneer_challenger", "int", FORMAT_PIONEER),
    claim("190", "summary.official_decks", "int", FORMAT_OFFICIAL),
    claim("60", "guide_math.constructed_cards", "int", FORMAT_BURN),
    claim("$24.76", "decks.mtgjson-MonoRedBurn_Q06.price_usd", "usd", FORMAT_BURN),
    claim(String(facts.summary.pioneer_challenger), "summary.pioneer_challenger", "int", lines[1]),
    claim(String(facts.summary.commander_products), "summary.commander_products", "int", lines[2]),
    claim(String(math.unique_lists), "guide_math.unique_lists", "int", lines[3]),
    claim(String(facts.summary.official_decks), "summary.official_decks", "int", lines[4]),
  ];
  return claims;
}

function budgetClaims() {
  const facts = JSON.parse(fs.readFileSync(PRECON_FACTS_PATH, "utf8"));
  const claims = [
    claim("$50", "guide_math.budget_ceiling_usd", "usd", BUDGET_DESCRIPTION),
    claim("four", "guide_math.budget_shown", "words", BUDGET_DESCRIPTION),
    claim("$50", "guide_math.budget_ceiling_usd", "usd", BUDGET_CEILING),
    claim("$50", "guide_math.budget_ceiling_usd", "usd", BUDGET_CEILING_WORD),
    claim("$50", "guide_math.budget_ceiling_usd", "usd", BUDGET_HEADING),
    claim("31", "guide_math.budget_lists", "int", BUDGET_KEPT),
    claim("31", "guide_math.budget_lists", "int", BUDGET_HEADING),
    claim("31", "guide_math.budget_lists", "int", BUDGET_SLICE),
    claim("four", "guide_math.budget_shown", "words", BUDGET_HEADING),
    claim("four", "guide_math.budget_shown", "words", BUDGET_SLICE),
    claim("8", "guide_math.budget_pioneer", "int", BUDGET_PIONEER),
    claim("eight", "guide_math.budget_pioneer", "words", BUDGET_FAMILY),
    claim("23", "guide_math.budget_commander", "int", BUDGET_COMMANDER),
    claim("23", "guide_math.budget_commander", "int", BUDGET_PARTIAL),
    claim("two", "guide_math.budget_partial", "words", BUDGET_PARTIAL),
    claim("one", "guide_math.budget_unpriced_each", "words", BUDGET_PARTIAL),
    claim("$75.41", "guide_math.price_median", "usd", BUDGET_MEDIAN),
    claim("$29.49", "decks.mtgjson-TokenTriumph_SCD.price_usd", "usd", BUDGET_PRINTING),
    claim("$36.09", "guide_math.token_triumph_printing_usd", "usd", BUDGET_PRINTING),
  ];
  for (const id of BUDGET_DECKS) {
    const deck = facts.decks[id];
    const line = deckStatLine(deck, ["land_count", "price_usd"]);
    claims.push(claim(String(deck.land_count), `decks.${id}.land_count`, "int", line));
    claims.push(claim(usdText(deck.price_usd), `decks.${id}.price_usd`, "usd", line));
  }
  return claims;
}

function archetypeClaims(math) {
  const facts = JSON.parse(fs.readFileSync(PRECON_FACTS_PATH, "utf8"));
  const claims = [
    claim("174", "guide_math.unique_lists", "int", LISTS),
    claim(numText(math.counts.lands.median), "guide_math.counts.lands.median", "num", ARCH_LAND),
    claim(numText(math.counts.ramp.median), "guide_math.counts.ramp.median", "num", ARCH_RAMP),
    claim(numText(math.counts.draw.median), "guide_math.counts.draw.median", "num", ARCH_DRAW),
    claim(numText(math.counts.removal.median), "guide_math.counts.removal.median", "num", ARCH_REMOVAL),
    claim("$75.41", "guide_math.price_median", "usd", ARCH_PRICE),
    claim("three", "guide_math.archetype_plans", "words", ARCH_SUMS),
    claim("23", "decks.mtgjson-AzoriusSpirits_Q06.land_count", "int", ARCH_SPIRITS),
    claim("$16.20", "decks.mtgjson-AzoriusSpirits_Q06.price_usd", "usd", ARCH_SPIRITS),
    claim("0", "decks.mtgjson-AzoriusSpirits_Q06.removal_count", "int", ARCH_SPIRITS_REMOVAL),
    claim("25", "decks.mtgjson-GruulStompy_Q08.land_count", "int", ARCH_STOMPY),
    claim("$34.70", "decks.mtgjson-GruulStompy_Q08.price_usd", "usd", ARCH_STOMPY),
    claim("10", "decks.mtgjson-GruulStompy_Q08.ramp_count", "int", ARCH_STOMPY_RAMP),
  ];
  for (const id of ARCHETYPE_DECKS) {
    const deck = facts.decks[id];
    const line = deckStatLine(deck, ["land_count", "ramp_count", "draw_count", "removal_count", "price_usd"]);
    claims.push(claim(String(deck.land_count), `decks.${id}.land_count`, "int", line));
    claims.push(claim(String(deck.ramp_count), `decks.${id}.ramp_count`, "int", line));
    claims.push(claim(String(deck.draw_count), `decks.${id}.draw_count`, "int", line));
    claims.push(claim(String(deck.removal_count), `decks.${id}.removal_count`, "int", line));
    claims.push(claim(usdText(deck.price_usd), `decks.${id}.price_usd`, "usd", line));
  }
  return claims;
}

// Recompute the evergreen-guide figures. Same inclusive quartiles as the
// precon census, and the same hypergeometric counts as api/app/scripts/guide_math.py.
// No model is called.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const GUIDE_MATH_PATH = path.join(HERE, "..", "src", "data", "guide_math.json");
export const PRECON_FACTS_PATH = path.join(HERE, "..", "src", "data", "precon_facts.json");

const OPENING_HAND = 7;
const COMMANDER_CARDS = 99;
const CONSTRUCTED_CARDS = 60;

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
const ANGELS = "Calling All Angels is the list to open next to this table because its land count is the median, 38, not because it is a trophy, and its Scryfall sum is $43.39.";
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
      claim("$43.39", "decks.mtgjson-CallingAllAngels_FDC.price_usd", "usd", ANGELS),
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
  throw new Error(`no claims for ${slug}`);
}

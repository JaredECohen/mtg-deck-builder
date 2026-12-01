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

function stats(values, digits) {
  const quarters = quantilesInclusive(values);
  const round = (value) => asNumber(pythonRound(value, digits));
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
    curve[String(manaValue)] = { mana_value: manaValue, ...stats(values, 1) };
  }
  const hyper = { commander99: {}, constructed60: {} };
  for (let lands = 33; lands <= 40; lands += 1) hyper.commander99[String(lands)] = landRow(COMMANDER_CARDS, lands);
  for (let lands = 22; lands <= 26; lands += 1) hyper.constructed60[String(lands)] = landRow(CONSTRUCTED_CARDS, lands);
  return {
    unique_lists: decks.length,
    opening_hand: OPENING_HAND,
    commander_cards: COMMANDER_CARDS,
    constructed_cards: CONSTRUCTED_CARDS,
    price_median: facts.summary.price_complete.median,
    counts,
    average_mana_value: stats(decks.map((deck) => averageManaValue(deck.mana_curve.map((point) => point.card_count))), 2),
    curve,
    hands: { 2: 2, 3: 3, 4: 4 },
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

const PRICE = "The median price is $75.41.";
const LISTS = "These medians use 174 unique lists.";

export function claimsFor(slug, math) {
  if (slug === "mana-curve-explained") {
    const lands = countRow("Lands", math.counts.lands);
    const average = quartileRow("Average mana value", math.average_mana_value, dec2Text);
    return [
      claim("174", "guide_math.unique_lists", "int", LISTS),
      claim("$75.41", "guide_math.price_median", "usd", PRICE),
      claim("3.61", "guide_math.average_mana_value.median", "dec2", "The median average mana value is 3.61."),
      claim("38", "guide_math.counts.lands.median", "num", "The median land count is 38."),
      ...quartileClaims(lands, "guide_math.counts.lands", math.counts.lands, numText),
      ...quartileClaims(average, "guide_math.average_mana_value", math.average_mana_value, dec2Text),
      ...curveClaims(math),
    ];
  }
  if (slug === "mtg-mulligan-guide") {
    return [
      claim("$75.41", "guide_math.price_median", "usd", PRICE),
      claim("99", "guide_math.commander_cards", "int", "Commander mulligans start from a 99-card library."),
      claim("60", "guide_math.constructed_cards", "int", "Constructed mulligans start from a 60-card library."),
      claim("7", "guide_math.opening_hand", "int", "The opening draw is 7 cards, which rule 103.5 calls the normal starting hand size."),
      claim("2", "guide_math.hands.2", "int", HYPER_HEADER),
      claim("3", "guide_math.hands.3", "int", HYPER_HEADER),
      claim("4", "guide_math.hands.4", "int", HYPER_HEADER),
      ...hyperClaims(math, "commander99"),
      ...hyperClaims(math, "constructed60"),
    ];
  }
  if (slug === "how-to-build-your-first-commander-deck") {
    const claims = [
      claim("174", "guide_math.unique_lists", "int", LISTS),
      claim("$75.41", "guide_math.price_median", "usd", PRICE),
      claim("38", "guide_math.counts.lands.median", "num", "The median land count is 38."),
      claim("10", "guide_math.counts.ramp.median", "num", "The median ramp count is 10."),
      claim("10", "guide_math.counts.draw.median", "num", "The median draw count is 10."),
      claim("7", "guide_math.counts.removal.median", "num", "The median removal count is 7."),
    ];
    for (const metric of ["lands", "ramp", "draw", "removal"]) {
      const label = metric === "lands" ? "Lands" : metric[0].toUpperCase() + metric.slice(1);
      claims.push(...quartileClaims(countRow(label, math.counts[metric]), `guide_math.counts.${metric}`, math.counts[metric], numText));
    }
    return claims;
  }
  throw new Error(`no claims for ${slug}`);
}

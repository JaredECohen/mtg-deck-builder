import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  PRECON_FACTS_PATH,
  GUIDE_MATH_PATH,
  averageManaValue,
  buildGuideMath,
  resolveType,
  categoryTableLines,
  claimsFor,
  curveTableLines,
  figureTableLines,
  hypergeometric,
  hyperTableLines,
  keepTwoToFour,
  percent,
  typeTableLines,
  colorBandLines,
  jobMedianLines,
  gameChangerLines,
  formatFamilyLines,
  budgetListLines,
  archetypePlanLines,
} from "./guide-math.mjs";

const root = path.dirname(fileURLToPath(import.meta.url));
const facts = JSON.parse(fs.readFileSync(PRECON_FACTS_PATH, "utf8"));
const stored = JSON.parse(fs.readFileSync(GUIDE_MATH_PATH, "utf8"));

test("guide math recomputes to the committed file", () => {
  assert.deepEqual(buildGuideMath(facts), stored);
});

test("a front_card layout is skipped so the real card is used", () => {
  const cards = {
    "Savage Lands": [
      { type_line: "Card", layout: "front_card" },
      { type_line: "Land", layout: "normal" },
    ],
    Blink: [
      { type_line: "Card", layout: "front_card" },
      { type_line: "Enchantment — Saga", layout: "saga" },
    ],
  };
  assert.equal(resolveType("Savage Lands", cards).type_line, "Land");
  assert.equal(resolveType("Blink", cards).type_line, "Enchantment — Saga");
  assert.equal(stored.types.land.median, 38);
  assert.equal(stored.types.land.max, 44);
  assert.equal(stored.types.creature.median, 28);
  assert.equal(stored.types.enchantment.median, 5);
  assert.equal(stored.types.planeswalker.median, 0);
});

test("the top curve bucket counts as seven in the average", () => {
  assert.equal(averageManaValue([0, 0, 0, 0, 0, 0, 0, 4]), 7);
  assert.equal(averageManaValue([0, 0, 2, 0, 2, 0, 0, 0]), 3);
});

test("a known constructed hand matches the counted fraction", () => {
  const expected = (comb(24, 3) * comb(36, 4)) / comb(60, 7);
  assert.equal(hypergeometric(60, 24, 7, 3), expected);
  assert.equal(percent(expected), 30.9);
  assert.equal(stored.hyper.constructed60["24"].exactly_3, 30.9);
  const total = [0, 1, 2, 3, 4, 5, 6, 7].reduce((sum, count) => sum + hypergeometric(60, 24, 7, count), 0);
  assert.ok(Math.abs(total - 1) < 1e-9);
});

test("the London keep column is four land counts, rounded once", () => {
  const raw = [2, 3, 4, 5].reduce((sum, count) => sum + hypergeometric(99, 38, 7, count), 0);
  assert.equal(keepTwoToFour(99, 38), percent(raw));
  assert.equal(stored.hyper.commander99["38"].keep_2_to_4, 81.7);
  assert.equal(stored.hyper.commander99["38"].exactly_3, 29.6);
});

test("keep rates rise as the library adds lands", () => {
  const commander = [];
  for (let lands = 33; lands <= 40; lands += 1) commander.push(keepTwoToFour(99, lands));
  const constructed = [];
  for (let lands = 22; lands <= 26; lands += 1) constructed.push(keepTwoToFour(60, lands));
  assert.deepEqual(commander, [...commander].sort((left, right) => left - right));
  assert.deepEqual(constructed, [...constructed].sort((left, right) => left - right));
  assert.equal(new Set(commander).size, commander.length);
});

test("curve and category medians match the precon census", () => {
  assert.equal(stored.unique_lists, facts.summary.commander_precons);
  assert.equal(stored.counts.lands.median, facts.summary.lands.median);
  assert.equal(stored.counts.ramp.median, facts.summary.ramp.median);
  assert.equal(stored.counts.draw.median, facts.summary.draw.median);
  assert.equal(stored.counts.removal.median, facts.summary.removal.median);
  assert.equal(stored.price_median, facts.summary.price_complete.median);
  assert.equal(stored.curve["3"].median, 16);
  assert.equal(stored.curve["2"].median, 13);
  assert.equal(stored.average_mana_value.median, 3.61);
});

test("the three guides print the computed tables and claims", () => {
  const guides = {
    "mana-curve-explained": [...curveTableLines(stored), ...figureTableLines(stored)],
    "mtg-mulligan-guide": [...hyperTableLines(stored, "commander99"), ...hyperTableLines(stored, "constructed60")],
    "how-to-build-your-first-commander-deck": categoryTableLines(stored),
    "how-to-play-magic-the-gathering": typeTableLines(stored),
    "what-is-commander-edh": [...jobMedianLines(stored), ...colorBandLines(stored)],
    "commander-brackets-explained": gameChangerLines(facts),
    "mtg-formats-explained": formatFamilyLines(facts),
    "budget-mtg-decks-under-50": budgetListLines(facts),
    "mtg-deck-archetypes-explained": archetypePlanLines(facts),
  };
  for (const [slug, lines] of Object.entries(guides)) {
    const body = fs.readFileSync(path.join(root, "..", "content", "blog", `${slug}.mdx`), "utf8");
    for (const line of lines) assert.ok(body.includes(line), `${slug} missing ${line}`);
    const claims = JSON.parse(fs.readFileSync(path.join(root, "..", "content", "blog", `${slug}.claims.json`), "utf8"));
    assert.deepEqual(claims, claimsFor(slug, stored));
    for (const claim of claims) assert.ok(body.includes(claim.context), `${slug} missing context ${claim.context}`);
  }
});

function comb(n, k) {
  let result = 1;
  for (let i = 1; i <= k; i += 1) result = (result * (n - k + i)) / i;
  return result;
}

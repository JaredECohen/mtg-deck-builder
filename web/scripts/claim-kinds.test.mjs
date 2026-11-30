import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { nounKindProblems } from "./claim-kinds.mjs";
import { loadCardFacts, loadRules, rulesFactProblems } from "./review-gates.mjs";

const fixtureDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "claim-kinds");
const webRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const facts = {
  sets: {
    afr: {
      fixing: 21,
      keyword_counts: { Treasure: 21, "Pack tactics": 8 },
      keywords: [
        { name: "Treasure", count: 21 },
        { name: "Pack tactics", count: 8 },
      ],
      curve_labels: { 7: 7 },
      per_oracle: 1,
    },
  },
  summary: { removal: { median: 7 } },
};

test("a Treasure count bound to the Treasure keyword passes", () => {
  const claims = JSON.parse(fs.readFileSync(path.join(fixtureDir, "treasure-pass.claims.json"), "utf8"));
  const problems = nounKindProblems({
    file: "treasure-pass.mdx",
    body: "Treasure is on 21.",
    claims,
    facts,
  });
  assert.deepEqual(problems, []);
});

test("a Treasure count bound to the fixing count fails", () => {
  const claims = JSON.parse(fs.readFileSync(path.join(fixtureDir, "treasure-fail.claims.json"), "utf8"));
  const problems = nounKindProblems({
    file: "treasure-fail.mdx",
    body: "Treasure is on 21.",
    claims,
    facts,
  });
  assert.ok(problems.some((line) => line.includes("Treasure") && line.includes("fixing")));
});

test("a keyword path that uses a list index fails", () => {
  const problems = nounKindProblems({
    file: "index.mdx",
    body: "Pack tactics is on 8.",
    claims: [{ text: "8", path: "sets.afr.keywords.1.count", as: "int", context: "Pack tactics is on 8." }],
    facts,
  });
  assert.ok(problems.some((line) => line.includes("list index")));
});

test("a curve label does not back a removal median", () => {
  const problems = nounKindProblems({
    file: "median.mdx",
    body: "Removal at 9 is over the median of 7.",
    claims: [{ text: "7", path: "sets.afr.curve_labels.7", as: "int", context: "Removal at 9 is over the median of 7." }],
    facts,
  });
  assert.ok(problems.some((line) => line.includes("curve_labels.7") && line.includes("removal")));
});

test("rules facts cite the pinned Comprehensive Rules or the pinned oracle extract", () => {
  const rules = loadRules(path.join(webRoot, "content/rules/MagicCompRules-20261106.txt"));
  const oracleCards = loadCardFacts(path.join(webRoot, "src/data/example-card-oracle.json"));
  const rulesFacts = JSON.parse(fs.readFileSync(path.join(webRoot, "content/rules-facts.json"), "utf8"));
  assert.deepEqual(rulesFactProblems({ rulesFacts, rules, oracleCards }), []);

  const broken = {
    sources: {
      "spree.modes": { value: 9, nouns: ["mode"], type: "rule", id: "702.172a", quote: "Choose one or more modes" },
    },
  };
  const problems = rulesFactProblems({ rulesFacts: broken, rules, oracleCards });
  assert.ok(problems.some((line) => line.includes("value 9")));
});

const publishedFacts = {
  ...JSON.parse(fs.readFileSync(path.join(webRoot, "src/data/precon_facts.json"), "utf8")),
  sets: JSON.parse(fs.readFileSync(path.join(webRoot, "src/data/set_facts.json"), "utf8")).sets,
};

const reviewedSentences = [
  ["published draw 15", "The published draw count, 15, is what the census found on the mainboard.", "15", "decks.mtgjson-AuraOfCourage_AFC.draw_count", "sets.afr.removal_commons"],
  ["booster basics 0", "Basics are absent from the booster pile: that count is 0.", "0", "sets.clb.basics", "sets.clb.modal_uncommon_spells"],
  ["background 28", "The background keyword is on 28.", "28", "sets.clb.keyword_counts.Choose a background", "sets.clb.removal"],
  ["companions 10", "Companions are on 10 cards.", "10", "sets.iko.keyword_counts.Companion", "sets.iko.fixing_spells"],
  ["land median 38", "The land median across unique precons is 38.", "38", "summary.lands.median", "sets.znr.keyword_counts.Kicker"],
  ["outside-booster 0", "The outside-booster count for this set code is 0.", "0", "sets.afr.outside_booster", "sets.afr.curve.0"],
  ["draw count 13", "The 13 draw count is the mainboard under the census rule.", "13", "decks.mtgjson-RevenantRecon_MKC.draw_count", "sets.mkm.fixing_lands"],
  ["list ramp 5", "This list has 5 ramp cards.", "5", "decks.mtgjson-VirtueAndValor_WOC.ramp_count", "sets.woe.basics"],
  ["fixing lands 10", "Fixing is 24 cards, and 10 of those are lands.", "10", "sets.lci.fixing_lands", "sets.lci.removal_commons"],
  ["date fragment 10", "The Commander decks from 2023-02-10 are Rebellion Rising and Corrupting Influence.", "10", null, "sets.one.keyword_counts.For Mirrodin!"],
];

test("the ten mis-bound sentences fail on the old path and pass on the true one", () => {
  for (const [name, context, text, right, wrong] of reviewedSentences) {
    const wrongProblems = nounKindProblems({
      file: `${name}.mdx`,
      body: context,
      claims: [{ text, path: wrong, as: "int", context }],
      facts: publishedFacts,
    });
    assert.ok(wrongProblems.length > 0, `${name} should reject ${wrong}`);
    if (!right) continue;
    const rightProblems = nounKindProblems({
      file: `${name}.mdx`,
      body: context,
      claims: [{ text, path: right, as: "int", context }],
      facts: publishedFacts,
    });
    assert.deepEqual(rightProblems, [], `${name} should accept ${right}: ${rightProblems.join("; ")}`);
  }
});

test("swapping a correct claim for another fact with the same value fails in three guides", () => {
  const swaps = [
    ["adventures-in-the-forgotten-realms-mtg-set-guide", "The published draw count, 15, is what the census found on the mainboard.", "sets.afr.removal_commons"],
    ["ikoria-lair-of-behemoths-mtg-set-guide", "Companions are on 10 cards.", "sets.iko.fixing_spells"],
    ["zendikar-rising-mtg-set-guide", "The land median across unique precons is 38", "sets.znr.keyword_counts.Kicker"],
  ];
  for (const [slug, snippet, wrongPath] of swaps) {
    const raw = fs.readFileSync(path.join(webRoot, "content/blog", `${slug}.mdx`), "utf8");
    const body = raw.split(/^---\s*$/m).slice(2).join("---");
    const claims = JSON.parse(fs.readFileSync(path.join(webRoot, "content/blog", `${slug}.claims.json`), "utf8"));
    const claim = claims.find((item) => item.context.includes(snippet));
    assert.ok(claim, snippet);
    const clean = nounKindProblems({ file: `${slug}.mdx`, body, claims: [claim], facts: publishedFacts });
    assert.deepEqual(clean, [], `${slug} published claim should pass: ${clean.join("; ")}`);
    const broken = nounKindProblems({
      file: `${slug}.mdx`,
      body,
      claims: [{ ...claim, path: wrongPath }],
      facts: publishedFacts,
    });
    assert.ok(broken.length > 0, `${slug} swapped path ${wrongPath} should fail`);
  }
});

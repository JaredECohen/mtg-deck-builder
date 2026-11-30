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

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { nounKindProblems, unreadableAllowKey } from "./claim-kinds.mjs";
import { formatFact } from "./guide-claims.mjs";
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
  guide_math: JSON.parse(fs.readFileSync(path.join(webRoot, "src/data/guide_math.json"), "utf8")),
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

const roundTwoProbes = [
  ["afr treasure", "probe.mdx", "With 1 fixing land, a splash leans on the 20 fixing spells or on treasure, and treasure is on 21 cards.", "21", "sets.afr.keyword_counts.Treasure", "sets.afr.fixing"],
  ["znr colorless", "probe.mdx", "Colorless is 23, the same size as multicolor.", "23", "sets.znr.color.colorless", "sets.znr.color.multicolor"],
  ["afr fixing lands", "probe.mdx", "Fixing lands in this census: 1.", "1", "sets.afr.fixing_lands", "sets.afr.keyword_counts.Fight"],
  ["lci basics", "probe.mdx", "Basics, 5 of them, are reported and excluded from the 286.", "5", "sets.lci.basics", "sets.lci.keyword_counts.Typecycling"],
  ["woe sagas", "probe.mdx", "Sagas are a smaller layout: 8 cards.", "8", "sets.woe.layouts.saga", "sets.woe.keyword_counts.Treasure"],
  ["clb column", "probe.mdx", "The multicolor column is 33.", "33", "sets.clb.color.multicolor", "sets.clb.curve.5"],
  ["znr modal", "probe.mdx", "Only the 6 that are lands on both faces are.", "6", "sets.znr.modal_both_land", "sets.znr.fixing_spells"],
  ["dsk count", "duskmourn-mtg-set-guide.mdx", "The count is 16, against a median of 10.", "16", "decks.mtgjson-JumpScare_DSC.ramp_count", "sets.dsk.fixing_lands"],
  ["blb draw", "probe.mdx", "The list plays 38 lands, 27 ramp, 9 draw, and 8 removal.", "9", "decks.mtgjson-AnimatedArmy_BLC.draw_count", "sets.blb.removal_commons"],
  ["tdm median", "probe.mdx", "Ramp, at 14, is above the median ramp count of 10, but ramp is not why this page opens the deck.", "10", "summary.ramp.median", "sets.tdm.layout_keyword.normal.Endure"],
];

test("the ten round-two probes fail on the wrong fact and pass on the right one", () => {
  for (const [name, file, sentence, text, rightPath, wrongPath] of roundTwoProbes) {
    const wrongProblems = nounKindProblems({
      file,
      body: sentence,
      claims: [{ text, path: wrongPath, as: "int", context: sentence }],
      facts: publishedFacts,
    });
    assert.ok(wrongProblems.length > 0, `${name} should reject ${wrongPath}`);
    const rightProblems = nounKindProblems({
      file,
      body: sentence,
      claims: [{ text, path: rightPath, as: "int", context: sentence }],
      facts: publishedFacts,
    });
    assert.deepEqual(rightProblems, [], `${name} should accept ${rightPath}: ${rightProblems.join("; ")}`);
  }
});

const readablePatterns = [
  ["draws N", "Spirits draws 4 and removes 0.", "4", "decks.mtgjson-AzoriusSpirits_Q06.draw_count", "decks.mtgjson-AzoriusSpirits_Q06.removal_count"],
  ["removes N", "Spirits draws 4 and removes 0.", "0", "decks.mtgjson-AzoriusSpirits_Q06.removal_count", "decks.mtgjson-AzoriusSpirits_Q06.draw_count"],
  ["ramps N", "Lotus Field Combo ramps 4, draws 8, and removes 0.", "4", "decks.mtgjson-LotusFieldCombo_Q06.ramp_count", "decks.mtgjson-LotusFieldCombo_Q06.draw_count"],
  ["plays N", "Gruul Stompy plays 25.", "25", "decks.mtgjson-GruulStompy_Q08.land_count", "decks.mtgjson-GruulStompy_Q08.ramp_count"],
  ["Classes are N", "Classes are the other 12.", "12", "sets.afr.layouts.class", "sets.afr.cards"],
  ["Omens are N", "Omens are 13 cards.", "13", "sets.tdm.layouts.adventure", "sets.tdm.cards"],
  ["Commons account for N", "Commons account for 11 of them.", "11", "sets.mkm.removal_commons", "sets.mkm.rarity.common"],
  ["N at mana value M", "The curve is steep: 57 at mana value 2 and 50 at 3, then 20 at 4.", "57", "sets.znr.curve.2", "sets.znr.curve.3"],
  ["modal double-faced", "36 of them are modal double-faced.", "36", "sets.znr.layouts.modal_dfc", "sets.znr.modal_both_land"],
  ["top mana-value bucket", "Izzet Phoenix has 23 draw cards, mostly cantrips, and it still has 4 cards in the top mana-value bucket.", "4", "decks.mtgjson-IzzetPhoenix_Q08.mana_curve.7.card_count", "decks.mtgjson-IzzetPhoenix_Q08.draw_count"],
  ["median of N", "Draw, at 9, is the column that does not match the median of 10.", "10", "summary.draw.median", "summary.ramp.median"],
  ["The median is N", "Calling Reign of Dragons a typical removal precon. The median is 7.", "7", "summary.removal.median", "summary.lands.min"],
  ["the draw count is N", "The draw count is 4, all Light Up the Stage, and ramp is 0.", "4", "decks.mtgjson-MonoRedBurn_Q06.draw_count", "decks.mtgjson-MonoRedBurn_Q06.ramp_count"],
  ["draw count of N", "The draw count of 1 is that list, counted once.", "1", "summary.draw.lowest.0.value", "summary.draw.median"],
  ["companions", "- Treating the 10 companions as the format.", "10", "sets.iko.keyword_counts.Companion", "sets.iko.keyword_counts.Cycling"],
  ["cases", "- Counting the 12 cases as if they were the investigate count.", "12", "sets.mkm.layouts.case", "sets.mkm.layouts.adventure"],
  ["non-booster", "- Adding the 285 non-booster cards to the 361 and calling the sum the draft format.", "285", "sets.clb.outside_booster", "sets.clb.cards"],
  ["the sheet is N cards", "The sheet is 275 cards.", "275", "sets.stx.cards", "sets.stx.curve_cards"],
];

test("a nearby count word names the fact, and the wrong fact fails", () => {
  for (const [name, sentence, text, rightPath, wrongPath] of readablePatterns) {
    const rightProblems = nounKindProblems({
      file: "pattern.mdx",
      body: sentence,
      claims: [{ text, path: rightPath, as: "int", context: sentence }],
      facts: publishedFacts,
    });
    assert.deepEqual(rightProblems, [], `${name} should accept ${rightPath}: ${rightProblems.join("; ")}`);
    const wrongProblems = nounKindProblems({
      file: "pattern.mdx",
      body: sentence,
      claims: [{ text, path: wrongPath, as: "int", context: sentence }],
      facts: publishedFacts,
    });
    assert.ok(wrongProblems.length > 0, `${name} should reject ${wrongPath}`);
  }
});

const roundFourMisses = [
  ["duskmourn-mtg-set-guide.mdx", "The count is 16, against a median of 10.", "10", "summary.draw.median"],
  ["duskmourn-mtg-set-guide.mdx", "That is the next pile under Jump Scare!, still above the median of 10.", "10", "summary.draw.median"],
  ["pioneer-challenger-decks.mdx", "Spirits draws 4 and removes 0.", "4", "decks.mtgjson-DimirControl_Q08.draw_count"],
  ["pioneer-challenger-decks.mdx", "Spirits draws 4 and removes 0.", "4", "decks.mtgjson-MonoRedBurn_Q06.draw_count"],
  ["pioneer-challenger-decks.mdx", "Spirits draws 4 and removes 0.", "0", "decks.mtgjson-LotusFieldCombo_Q06.removal_count"],
  ["pioneer-challenger-decks.mdx", "Spirits draws 4 and removes 0.", "0", "decks.mtgjson-OrzhovAuras_Q06.removal_count"],
  ["pioneer-challenger-decks.mdx", "Lotus Field still removes 0 permanents, and Dimir removes 12.", "0", "decks.mtgjson-AzoriusSpirits_Q06.removal_count"],
  ["pioneer-challenger-decks.mdx", "Lotus Field still removes 0 permanents, and Dimir removes 12.", "0", "decks.mtgjson-OrzhovAuras_Q06.removal_count"],
  ["precon-lands-ramp-draw.mdx", "Removal, under a definition that counts damage to any target and a spell that gives a creature -N/-N, and that does not count blink, has a median of 7.", "7", "decks.mtgjson-BlastFromThePast_WHO.removal_count"],
  ["precon-lands-ramp-draw.mdx", "Removal, under a definition that counts damage to any target and a spell that gives a creature -N/-N, and that does not count blink, has a median of 7.", "7", "decks.mtgjson-GraveDanger_SCD.removal_count"],
  ["precon-lands-ramp-draw.mdx", "- Reading the removal median of 7 as a stack of unconditional exile spells.", "7", "decks.mtgjson-BlastFromThePast_WHO.removal_count"],
  ["precon-lands-ramp-draw.mdx", "- Reading the removal median of 7 as a stack of unconditional exile spells.", "7", "decks.mtgjson-GraveDanger_SCD.removal_count"],
  ["outlaws-of-thunder-junction-mtg-set-guide.mdx", "The median land count is 38, and this list plays 37.", "37", "summary.lands.p25"],
  ["tarkir-dragonstorm-mtg-set-guide.mdx", "The median land count is 38, and this list plays 37, close to the middle while the draw column is not.", "37", "summary.lands.p25"],
];

test("a mono-color range does not accept colorless or multicolor", () => {
  const cases = [
    ["tarkir-dragonstorm-mtg-set-guide.mdx", "The mono colors sit from 34 to 35.", "35", "sets.tdm.color.colorless", "sets.tdm.color.white"],
    ["tarkir-dragonstorm-mtg-set-guide.mdx", "The mono colors sit from 34 to 35.", "34", "sets.tdm.color.multicolor", "sets.tdm.color_each_mono"],
    ["strixhaven-school-of-mages-mtg-set-guide.mdx", "Mono colors sit between 30 and 32.", "32", "sets.stx.color.colorless", "sets.stx.color.white"],
    ["strixhaven-school-of-mages-mtg-set-guide.mdx", "Mono colors sit between 30 and 32.", "30", "sets.stx.color.multicolor", "sets.stx.color.blue"],
  ];
  for (const [file, context, text, wrongPath, rightPath] of cases) {
    const wrong = nounKindProblems({
      file,
      body: context,
      claims: [{ text, path: wrongPath, as: "int", context }],
      facts: publishedFacts,
    });
    assert.ok(wrong.length > 0, `${context} should reject ${wrongPath}`);
    const right = nounKindProblems({
      file,
      body: context,
      claims: [{ text, path: rightPath, as: "int", context }],
      facts: publishedFacts,
    });
    assert.deepEqual(right, [], `${context} should accept ${rightPath}: ${right.join("; ")}`);
  }
});

test("the fourteen round-four same-value misses fail", () => {
  assert.equal(roundFourMisses.length, 14);
  for (const [file, context, text, wrongPath] of roundFourMisses) {
    const body = blogBody(file);
    const problems = nounKindProblems({
      file,
      body,
      claims: [{ text, path: wrongPath, as: "int", context }],
      facts: publishedFacts,
    });
    assert.ok(problems.length > 0, `${context} should reject ${wrongPath}`);
  }
});

function blogBody(file) {
  const raw = fs.readFileSync(path.join(webRoot, "content/blog", file), "utf8");
  const parts = raw.split(/^---\s*$/m);
  return parts.length >= 3 ? parts.slice(2).join("---") : raw;
}

function factLeaves(node, prefix, out = []) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((item, index) => factLeaves(item, `${prefix}.${index}`, out));
    return out;
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === "sources" || key === "name" || key === "id") continue;
    const next = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "number") out.push([next, value]);
    else if (value && typeof value === "object") factLeaves(value, next, out);
  }
  return out;
}

test("an unreadable noun is reported unless the claim is on the reviewed allowlist", () => {
  const allowlist = JSON.parse(fs.readFileSync(path.join(fixtureDir, "unreadable-allowlist.json"), "utf8"));
  const live = [];
  for (const file of fs.readdirSync(path.join(webRoot, "content/blog")).filter((name) => name.endsWith(".claims.json")).sort()) {
    const claims = JSON.parse(fs.readFileSync(path.join(webRoot, "content/blog", file), "utf8"));
    const mdx = file.replace(/\.claims\.json$/, ".mdx");
    const body = blogBody(mdx);
    const problems = nounKindProblems({ file: mdx, body, claims, facts: publishedFacts });
    assert.deepEqual(problems.filter((line) => !line.includes("fragment of a date")), [], problems.join("\n"));
    for (const claim of claims) {
      const alone = nounKindProblems({
        file: mdx,
        body,
        claims: [claim],
        facts: publishedFacts,
        ignoreAllowlist: true,
      });
      if (!alone.some((line) => line.includes("no readable noun"))) continue;
      assert.equal(formatFact(factAt(publishedFacts, claim.path), claim.as), claim.text, `${mdx} ${claim.path}`);
      assert.ok(body.includes(claim.context), `${mdx} context is not in the guide`);
      live.push({ file: mdx, text: claim.text, path: claim.path, context: claim.context });
    }
  }
  const key = (row) => unreadableAllowKey(row);
  live.sort((left, right) => key(left).localeCompare(key(right)));
  const listed = [...allowlist].sort((left, right) => key(left).localeCompare(key(right)));
  assert.deepEqual(listed.map(key), live.map(key));
});

function factAt(facts, factPath) {
  return String(factPath).split(".").reduce((node, part) => node?.[part], facts);
}

test("Peace Offering draw 19 and Prismari Performance removal 3 are tied census readings", () => {
  const body = blogBody("precon-lands-ramp-draw.mdx");
  const draw = "Draw runs from Heavenly Inferno at 1, Power Hungry at 3, and Arm for Battle at 4 up to Quick Draw, Peace Offering, and Jeskai Striker at 19, with 99 lists (56.9%) between 8 and 12.";
  const removal = "The low cluster is 20 Ways to Win, Deep Clue Sea, and Prismari Performance at 3, and the high end is Draconic Destruction at 19, From Cute to Brute at 18, and Heavenly Inferno at 15.";
  const accept = (context, text, factPath) => {
    const problems = nounKindProblems({
      file: "precon-lands-ramp-draw.mdx",
      body,
      claims: [{ text, path: factPath, as: "int", context }],
      facts: publishedFacts,
    });
    assert.deepEqual(problems, [], `${factPath} should read ${text}: ${problems.join("; ")}`);
  };
  accept(draw, "19", "summary.draw.highest.0.value");
  accept(draw, "19", "summary.draw.highest.1.value");
  accept(removal, "3", "summary.removal.lowest.0.value");
  accept(removal, "3", "summary.removal.lowest.2.value");
  assert.equal(publishedFacts.decks["mtgjson-PeaceOffering_BLC"].draw_count, 19);
  assert.equal(publishedFacts.decks["mtgjson-PrismariPerformance_C21"].removal_count, 3);
  assert.equal(publishedFacts.summary.draw.highest[1].name, "Peace Offering");
  assert.equal(publishedFacts.summary.removal.lowest[2].name, "Prismari Performance");
});

test("Name at N stops at a clause break", () => {
  const sentence = "The removal floor names Prismari Performance, and 20 Ways to Win at 3 is the tied reading.";
  const problems = (factPath) => nounKindProblems({
    file: "probe.mdx",
    body: sentence,
    claims: [{ text: "3", path: factPath, as: "int", context: sentence }],
    facts: publishedFacts,
  });
  assert.equal(publishedFacts.decks["mtgjson-20WaysToWin_SLD"].removal_count, 3);
  assert.equal(publishedFacts.decks["mtgjson-PrismariPerformance_C21"].removal_count, 3);
  assert.deepEqual(problems("decks.mtgjson-20WaysToWin_SLD.removal_count"), []);
  assert.ok(problems("decks.mtgjson-PrismariPerformance_C21.removal_count").length > 0);
});

test("Name at N reads the names listed at the number, not a deck mentioned earlier", () => {
  const sentence = "Sneak Attack draws. Quick Draw, Peace Offering, and Jeskai Striker at 19 are tied.";
  const problems = (factPath) => nounKindProblems({
    file: "probe.mdx",
    body: sentence,
    claims: [{ text: "19", path: factPath, as: "int", context: sentence }],
    facts: publishedFacts,
  });
  assert.deepEqual(problems("summary.draw.highest.1.value"), []);
  assert.ok(problems("decks.mtgjson-SneakAttack_ZNC.draw_count").length > 0);
});

test("Calling All Angels median 38 is not Abzan Armor's land count", () => {
  const sentence = "Calling All Angels is the list to open next to this table because its land count is the median, 38, not because it is a trophy.";
  const body = blogBody("mana-curve-explained.mdx");
  const problems = (factPath, kind) => nounKindProblems({
    file: "mana-curve-explained.mdx",
    body,
    claims: [{ text: "38", path: factPath, as: kind, context: sentence }],
    facts: publishedFacts,
  });
  assert.equal(publishedFacts.decks["mtgjson-AbzanArmor_TDC"].land_count, 38);
  assert.equal(publishedFacts.decks["mtgjson-CallingAllAngels_FDC"].land_count, 38);
  assert.ok(problems("decks.mtgjson-AbzanArmor_TDC.land_count", "int").length > 0);
  assert.deepEqual(problems("guide_math.counts.lands.median", "num"), []);
  assert.deepEqual(problems("decks.mtgjson-CallingAllAngels_FDC.land_count", "int"), []);
});

test("same-value swaps miss nothing outside the reviewed equivalent readings", () => {
  const reviewed = JSON.parse(fs.readFileSync(path.join(fixtureDir, "swap-equivalents.json"), "utf8"));
  const sets = Object.fromEntries(Object.entries(publishedFacts.sets).map(([code, set]) => [code, factLeaves(set, `sets.${code}`)]));
  const decks = Object.fromEntries(Object.entries(publishedFacts.decks || {}).map(([id, deck]) => [id, factLeaves(deck, `decks.${id}`)]));
  const deckCounts = Object.fromEntries(Object.entries(publishedFacts.decks || {}).map(([id, deck]) => [
    id,
    ["land_count", "ramp_count", "draw_count", "removal_count"]
      .filter((key) => typeof deck[key] === "number")
      .map((key) => [`decks.${id}.${key}`, deck[key]]),
  ]));
  const summaryStats = ["lands", "ramp", "draw", "removal"].flatMap((metric) =>
    ["min", "max", "median", "p25", "p75", "mean"]
      .filter((stat) => typeof publishedFacts.summary?.[metric]?.[stat] === "number")
      .map((stat) => [`summary.${metric}.${stat}`, publishedFacts.summary[metric][stat]]),
  );
  const summary = factLeaves(publishedFacts.summary, "summary");
  const changers = factLeaves(publishedFacts.game_changers, "game_changers");
  const guideMath = factLeaves(publishedFacts.guide_math, "guide_math");
  const evergreen = new Set([
    "mana-curve-explained.mdx",
    "mtg-mulligan-guide.mdx",
    "how-to-build-your-first-commander-deck.mdx",
    "how-to-play-magic-the-gathering.mdx",
    "what-is-commander-edh.mdx",
    "commander-brackets-explained.mdx",
    "mtg-formats-explained.mdx",
    "budget-mtg-decks-under-50.mdx",
    "mtg-deck-archetypes-explained.mdx",
  ]);
  const scopeOf = (factPath) => {
    const set = factPath.match(/^sets\.([^.]+)\./);
    if (set) return sets[set[1]] || [];
    const deck = factPath.match(/^decks\.([^.]+)\./);
    if (deck) return decks[deck[1]] || [];
    if (factPath.startsWith("summary.")) return summary;
    if (factPath.startsWith("game_changers.")) return changers;
    if (factPath.startsWith("guide_math.")) return guideMath;
    return [];
  };
  const misses = [];
  let pairs = 0;
  for (const file of fs.readdirSync(path.join(webRoot, "content/blog")).filter((name) => name.endsWith(".claims.json"))) {
    const claims = JSON.parse(fs.readFileSync(path.join(webRoot, "content/blog", file), "utf8"));
    const mdx = file.replace(/\.claims\.json$/, ".mdx");
    const body = blogBody(mdx);
    const referenced = [...new Set(claims.map((claim) => claim.path.match(/^decks\.([^.]+)\./)?.[1]).filter(Boolean))];
    const referencedCounts = referenced.flatMap((id) => deckCounts[id] || []);
    const referencedLeaves = referenced.flatMap((id) => decks[id] || []);
    for (const claim of claims) {
      const kind = evergreen.has(mdx) ? claim.as : "int";
      if (formatFact(factAt(publishedFacts, claim.path), kind) !== claim.text) continue;
      const pool = new Map(scopeOf(claim.path));
      if (claim.path.startsWith("summary.")) {
        for (const row of referencedCounts) pool.set(row[0], row[1]);
      }
      if (claim.path.startsWith("decks.") || claim.path.startsWith("sets.")) {
        for (const row of referencedCounts) pool.set(row[0], row[1]);
        for (const row of summaryStats) pool.set(row[0], row[1]);
      }
      if (evergreen.has(mdx)) {
        for (const row of guideMath) pool.set(row[0], row[1]);
        for (const row of summaryStats) pool.set(row[0], row[1]);
        for (const row of referencedLeaves) pool.set(row[0], row[1]);
      }
      for (const [other, value] of pool) {
        if (other === claim.path || formatFact(value, kind) !== claim.text) continue;
        pairs += 1;
        const problems = nounKindProblems({
          file: mdx,
          body,
          claims: [{ ...claim, path: other }],
          facts: publishedFacts,
        });
        if (problems.length === 0) {
          misses.push({ file: mdx, text: claim.text, from: claim.path, to: other, context: claim.context });
        }
      }
    }
  }
  const key = (row) => [row.file, row.text, row.from, row.to, row.context].join("\n");
  const missKeys = new Set(misses.map(key));
  const reviewedKeys = new Set(reviewed.map(key));
  const unexpected = misses.filter((row) => !reviewedKeys.has(key(row)));
  const stale = reviewed.filter((row) => !missKeys.has(key(row)));
  assert.deepEqual(unexpected, [], `unexpected same-value misses: ${unexpected.length} of ${pairs}`);
  assert.deepEqual(stale, [], `reviewed swap entries the gate now catches: ${stale.length}`);
  assert.equal(misses.length, reviewed.length);
});

test("color columns that add up to the set size bind to the card count", () => {
  const context = "The mono, multicolor, and colorless columns add up to the full 303, so each card sits in a single column.";
  const facts = { sets: { mh3: { cards: 303, keyword_counts: {} } }, decks: {}, summary: {} };
  const problems = nounKindProblems({
    file: "mh3.mdx",
    body: context,
    claims: [{ text: "303", path: "sets.mh3.cards", as: "int", context }],
    facts,
  });
  assert.deepEqual(problems, []);
  const loose = nounKindProblems({
    file: "mh3.mdx",
    body: "The full 303 is written without saying which columns.",
    claims: [{ text: "303", path: "sets.mh3.cards", as: "int", context: "The full 303 is written without saying which columns." }],
    facts,
  });
  assert.ok(loose.length > 0);
});

test("a modal double-faced layout count is not the uncommon modal spell count", () => {
  const context = "Modal double-faced cards are a separate layout, on 20 cards: you choose which face to play.";
  const facts = {
    sets: { mh3: { layouts: { modal_dfc: 20 }, modal_uncommon_spells: 20, keyword_counts: {} } },
    decks: {},
    summary: {},
  };
  const layout = nounKindProblems({
    file: "mh3.mdx",
    body: context,
    claims: [{ text: "20", path: "sets.mh3.layouts.modal_dfc", as: "int", context }],
    facts,
  });
  const spells = nounKindProblems({
    file: "mh3.mdx",
    body: context,
    claims: [{ text: "20", path: "sets.mh3.modal_uncommon_spells", as: "int", context }],
    facts,
  });
  assert.deepEqual(layout, []);
  assert.ok(spells.length > 0);
});

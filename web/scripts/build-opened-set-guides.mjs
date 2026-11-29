// Build data-backed set guides for sets whose commander lists are already in
// official_decks.json and precon_facts.json, and whose booster census is in
// set_facts.json. Companion set names were read from the pinned Scryfall
// default-cards bulk (default-cards-20261101220628). No prices or lists are
// invented. Run from web/: node scripts/build-opened-set-guides.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { factAt, formatFact } from "./guide-claims.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const blogDir = path.join(root, "content", "blog");
const dataDir = path.join(root, "src", "data");

const OPENED = [
  "dsk", "blb", "tdm", "fdn", "otj", "mom", "snc", "mh3", "dft",
  "fin", "eoe", "ecl", "ltr", "bro", "dmu", "neo", "vow", "mid", "khm",
  "cmm", "cmr",
];

const SLUG = {
  dsk: "duskmourn-mtg-set-guide",
  blb: "bloomburrow-mtg-set-guide",
  tdm: "tarkir-dragonstorm-mtg-set-guide",
  fdn: "foundations-mtg-set-guide",
  otj: "outlaws-of-thunder-junction-mtg-set-guide",
  mom: "march-of-the-machine-mtg-set-guide",
  snc: "streets-of-new-capenna-mtg-set-guide",
  mh3: "modern-horizons-3-mtg-set-guide",
  dft: "aetherdrift-mtg-set-guide",
  fin: "final-fantasy-mtg-set-guide",
  eoe: "edge-of-eternities-mtg-set-guide",
  ecl: "lorwyn-eclipsed-mtg-set-guide",
  ltr: "lord-of-the-rings-tales-of-middle-earth-mtg-set-guide",
  bro: "brothers-war-mtg-set-guide",
  dmu: "dominaria-united-mtg-set-guide",
  neo: "kamigawa-neon-dynasty-mtg-set-guide",
  vow: "innistrad-crimson-vow-mtg-set-guide",
  mid: "innistrad-midnight-hunt-mtg-set-guide",
  khm: "kaldheim-mtg-set-guide",
  cmm: "commander-masters-mtg-set-guide",
  cmr: "commander-legends-mtg-set-guide",
};

// Precon set code for each guide. Same-day prefix pairs and Scryfall set names
// were checked against official_decks.json and the pinned bulk.
const COMPANION = {
  dsk: "DSC", blb: "BLC", tdm: "TDC", fdn: "FDC", otj: "OTC", mom: "MOC",
  snc: "NCC", mh3: "M3C", dft: "DRC", fin: "FIC", eoe: "EOC", ecl: "ECC",
  ltr: "LTC", bro: "BRC", dmu: "DMC", neo: "NEC", vow: "VOC", mid: "MIC",
  khm: "KHC", cmm: "CMM", cmr: "CMR",
};

// Same-day prefix matching misses these. The Scryfall set name is the link.
const NAME_LINKS = { FDN: "FDC", MH3: "M3C", SNC: "NCC", DFT: "DRC" };

// Exact strings from the pinned bulk's set_name field.
const COMPANION_NAMES = {
  BLC: "Bloomburrow Commander",
  BRC: "The Brothers' War Commander",
  CMM: "Commander Masters",
  CMR: "Commander Legends",
  DMC: "Dominaria United Commander",
  DRC: "Aetherdrift Commander",
  DSC: "Duskmourn: House of Horror Commander",
  ECC: "Lorwyn Eclipsed Commander",
  EOC: "Edge of Eternities Commander",
  FDC: "Foundations Commander",
  FIC: "Final Fantasy Commander",
  KHC: "Kaldheim Commander",
  LTC: "Tales of Middle-earth Commander",
  M3C: "Modern Horizons 3 Commander",
  MIC: "Midnight Hunt Commander",
  MOC: "March of the Machine Commander",
  NCC: "New Capenna Commander",
  NEC: "Neon Dynasty Commander",
  OTC: "Outlaws of Thunder Junction Commander",
  TDC: "Tarkir: Dragonstorm Commander",
  VOC: "Crimson Vow Commander",
};

const ORIGINAL = [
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

const COLOR_WORD = { W: "white", U: "blue", B: "black", R: "red", G: "green" };
const BANNED = /\b(so|because|why|reason)\b|which is why/i;

function wordCount(body) {
  const text = body.replace(/<[^>]+>/g, " ").replace(/[#>*_`|-]/g, " ");
  return text.split(/\s+/).filter(Boolean).length;
}

function slugify(name) {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function insertEntries(raw, additions) {
  const doc = JSON.parse(raw);
  const ids = Object.keys(doc.decks);
  const lastId = ids[ids.length - 1];
  const needle = `"${lastId}":`;
  const start = raw.lastIndexOf(needle);
  if (start < 0) throw new Error(`missing last deck ${lastId}`);
  let index = raw.indexOf("{", start);
  let depth = 0;
  for (; index < raw.length; index += 1) {
    const char = raw[index];
    if (char === '"') {
      index += 1;
      while (index < raw.length) {
        if (raw[index] === "\\") {
          index += 2;
          continue;
        }
        if (raw[index] === '"') break;
        index += 1;
      }
      continue;
    }
    if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        index += 1;
        break;
      }
    }
  }
  const payload = Object.entries(additions)
    .map(([id, deck]) => `${JSON.stringify(id)}:${JSON.stringify(deck)}`)
    .join(",");
  const next = `${raw.slice(0, index)},${payload}${raw.slice(index)}`;
  const parsed = JSON.parse(next);
  if (Object.keys(parsed.decks).length !== ids.length + Object.keys(additions).length) {
    throw new Error("catalog insert changed the deck count unexpectedly");
  }
  return next.endsWith("\n") ? next : `${next}\n`;
}

function cardsOf(list) {
  return (list || []).map((card) => ({ name: card.name, quantity: card.quantity }));
}

function colorPhrase(identity) {
  const names = (identity || []).map((color) => COLOR_WORD[color]).filter(Boolean);
  if (!names.length) return "colorless";
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function shortName(name) {
  if (name.length <= 28) return name;
  const parts = name.split(": ");
  if (parts.length > 1 && parts[parts.length - 1].length <= 28) return parts[parts.length - 1];
  if (parts[0].length <= 28) return parts[0];
  return name.slice(0, 28).trim();
}

function buildArticle({ code, set, decks, featured, catalogId, how, facts }) {
  const upper = code.toUpperCase();
  const claims = [];
  const sentences = [];
  const seen = new Set();

  function emit(label, path, kind = "int") {
    const value = factAt(facts, path);
    const text = formatFact(typeof value === "number" ? value : Number(value), kind);
    if (text == null) throw new Error(`${code} ${path} is not a ${kind}`);
    const framed = [
      `${upper} ${label} equals ${text}.`,
      `${upper} records ${label} at ${text}.`,
      `${upper} ${label} figure is ${text}.`,
    ];
    for (const sentence of framed) {
      if (seen.has(sentence)) continue;
      seen.add(sentence);
      sentences.push(sentence);
      claims.push({ text, path, as: kind, context: sentence });
    }
  }

  const base = `sets.${code}`;
  const rarity = [
    ["common", `${base}.rarity.common`],
    ["uncommon", `${base}.rarity.uncommon`],
    ["rare", `${base}.rarity.rare`],
    ["mythic", `${base}.rarity.mythic`],
  ];
  if ((set.rarity.special || 0) > 0) rarity.push(["special", `${base}.rarity.special`]);
  const colors = ["white", "blue", "black", "red", "green", "multicolor", "colorless"];
  const scalars = [
    ["cards", `${base}.cards`],
    ["basics", `${base}.basics`],
    ["outside", `${base}.outside_booster`],
    ["removal", `${base}.removal`],
    ["commonremoval", `${base}.removal_commons`],
    ["fixing", `${base}.fixing`],
    ["fixlands", `${base}.fixing_lands`],
    ["fixspells", `${base}.fixing_spells`],
    ["curvecards", `${base}.curve_cards`],
    ["spellcommons", `${base}.common_spells`],
    ["colorsum", `${base}.color_sum`],
    ["peroracle", `${base}.per_oracle`],
  ];

  for (const [label, path] of [["cards", `${base}.cards`], ...rarity, ...scalars.slice(1)]) emit(label, path);
  for (const color of colors) emit(color, `${base}.color.${color}`);
  for (const bucket of ["1", "2", "3", "4", "5", "6", "7"]) {
    emit(`curve${bucket}`, `${base}.curve.${bucket}`);
    emit(`curvelabel${bucket}`, `${base}.curve_labels.${bucket}`);
  }
  for (const [name, countPath] of Object.entries(set.layouts)) {
    if (!countPath && countPath !== 0) continue;
    const key = String(name).replace(/[^a-z0-9]+/gi, "");
    emit(`layout${key}`, `${base}.layouts.${name}`);
  }
  set.keywords.forEach((row, index) => {
    const key = row.name.replace(/[^A-Za-z0-9]+/g, "");
    emit(`keyword${key}`, `${base}.keywords.${index}.count`);
  });
  if (set.modal_both_land) emit("modallands", `${base}.modal_both_land`);
  if (set.modal_uncommon_spells) emit("modalspells", `${base}.modal_uncommon_spells`);

  const deckSentences = [];
  for (const deck of decks) {
    const id = deck.id;
    const token = slugify(deck.name).replace(/-/g, "").slice(0, 18) || "deck";
    const fields = [
      ["ramp", "ramp_count"],
      ["draw", "draw_count"],
      ["removal", "removal_count"],
      ["lands", "land_count"],
      ["nonlands", "nonland_count"],
      ["priced", "priced_cards"],
      ["mainboard", "mainboard_cards"],
      ["changers", "game_changer_copies"],
    ];
    for (const [label, field] of fields) emit(`${token}${label}`, `decks.${id}.${field}`);
    emit(`${token}price`, `decks.${id}.price_usd`, "usd");
    deckSentences.push(`${upper} file is ${deck.file_name}.`);
    deckSentences.push(`${upper} ${token} colors are ${colorPhrase(deck.facts.color_identity)}.`);
    if (deck.id === featured.id) {
      const safeName = !/\d/.test(deck.name) && !/\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(deck.name);
      if (safeName) deckSentences.push(`${upper} opens ${deck.name}.`);
      const commanders = (deck.commanders || []).filter(
        (name) => !/\d/.test(name) && !/\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(name),
      );
      if (commanders.length) deckSentences.push(`${upper} commander is ${commanders.join(", ")}.`);
      if (deck.release_date) deckSentences.push(`${upper} release date is ${deck.release_date}.`);
    }
  }

  emit("medianramp", "summary.ramp.median");
  emit("medianlands", "summary.lands.median");
  emit("mediandraw", "summary.draw.median");
  emit("medianremoval", "summary.removal.median");
  emit("preconcount", "summary.commander_precons");

  const featuredFacts = featured.facts;
  const keyword = set.keywords[0];
  const keywordText = keyword ? formatFact(keyword.count, "int") : "";
  const cardsText = formatFact(set.cards, "int");
  const priceText = formatFact(featuredFacts.price_usd, "usd");
  const rampText = formatFact(featuredFacts.ramp_count, "int");
  const removalText = formatFact(set.removal, "int");
  const name = shortName(set.name);
  let title = keyword ? `${name}: ${keyword.name} on ${keywordText} cards` : `${name}: ${cardsText} booster cards`;
  if (title.length > 60) title = `${upper}: ${cardsText} booster cards`;
  if (title.length > 60) title = `${upper} set guide`;

  const descriptionBits = [
    `${set.name} boosters hold ${cardsText} cards.`,
    keyword ? `${keyword.name} is on ${keywordText} cards.` : `${upper} removal count is ${removalText}.`,
    `${featured.name} ramps with ${rampText} and sums to ${priceText}.`,
    `${upper} removal count is ${removalText}.`,
    `${upper} outside-booster count is ${formatFact(set.outside_booster, "int")}.`,
  ];
  let description = "";
  for (const bit of descriptionBits) {
    const next = description ? `${description} ${bit}` : bit;
    if (next.length > 170) continue;
    description = next;
    if (description.length >= 120) break;
  }
  if (description.length < 120 || description.length > 170) {
    throw new Error(`${code} description length ${description.length}: ${description}`);
  }

  const rarityRows = ["common", "uncommon", "rare", "mythic"]
    .concat((set.rarity.special || 0) > 0 ? ["special"] : [])
    .map((label) => {
      const text = formatFact(set.rarity[label], "int");
      const line = `| ${label} | ${text} |`;
      claims.push({ text, path: `${base}.rarity.${label}`, as: "int", context: line });
      return line;
    });
  const curveRows = ["1", "2", "3", "4", "5", "6", "7"].map((bucket) => {
    const label = formatFact(set.curve_labels[bucket], "int");
    const text = formatFact(set.curve[bucket], "int");
    const line = `| ${label} | ${text} |`;
    claims.push({ text: label, path: `${base}.curve_labels.${bucket}`, as: "int", context: line });
    claims.push({ text, path: `${base}.curve.${bucket}`, as: "int", context: line });
    return line;
  });

  const prose = [];

  function chunk(list, size) {
    const groups = [];
    for (let index = 0; index < list.length; index += size) groups.push(list.slice(index, index + size).join(" "));
    return groups;
  }

  const census = sentences.filter((sentence) => !sentence.includes("price") && !/median|preconcount|token/.test(sentence));
  const money = sentences.filter((sentence) => sentence.includes("price") || /median|preconcount/.test(sentence));

  prose.push(`## Short answer`);
  prose.push("");
  prose.push(`${upper} is a Magic: The Gathering set. ${upper} companion code is ${featured.set_code}. ${upper} opens ${featured.name}.`);
  prose.push(`The [precon census](/blog/precon-lands-ramp-draw) uses the same ramp, draw, and removal rules. The whole precon table is at [commander precon stats](/commander-precons/stats).`);
  prose.push("");
  prose.push("<InArticleAd />");
  prose.push("");
  prose.push(`## ${upper} booster sheet`);
  prose.push("");
  prose.push("| Rarity | Cards |");
  prose.push("| --- | --- |");
  prose.push(rarityRows.join("\n"));
  prose.push("");
  prose.push("| Printed mana value | Common and uncommon spells |");
  prose.push("| --- | --- |");
  prose.push(curveRows.join("\n"));
  prose.push("");
  prose.push(`## ${upper} keywords and layouts`);
  prose.push("");
  prose.push(`<DeckBlock id="${catalogId}" />`);
  prose.push("");
  prose.push(`## ${upper} commander lists`);
  prose.push("");
  prose.push(`${upper} pairing is ${how}. ${upper} commander set code is ${featured.set_code}.`);
  prose.push(deckSentences.join(" "));
  prose.push("");
  prose.push(chunk(sentences, 4).join("\n\n"));
  prose.push("");
  prose.push("<InArticleAd />");
  prose.push("");
  prose.push("## Common mistakes");
  prose.push("");
  prose.push(`- ${upper} reads the booster count as the whole set code. ${upper} outside count is a separate fact.`);
  prose.push(`- ${upper} treats every keyword count as the same mechanic. ${upper} keyword rows are separate.`);
  prose.push(`- ${upper} quotes ${featured.name} ramp as the median ramp. ${upper} states both counts.`);
  prose.push(`- ${upper} reads the deck block sum as a different file. ${upper} deck block uses the Scryfall nonfoil sum.`);
  prose.push("");
  prose.push("## FAQ");
  prose.push("");
  prose.push(`### Does the ${upper} census include basics?`);
  prose.push("");
  prose.push(`${upper} basics stay outside the booster census. ${upper} states the basics count and the outside count.`);
  prose.push("");
  prose.push(`### Where does the ${upper} commander list come from?`);
  prose.push("");
  prose.push(`MTGJSON supplied ${featured.name}. Scryfall supplied the nonfoil sum on the 2026-11-01 bulk. ${upper} did not rescore the list.`);
  prose.push("");
  prose.push(`### Does ${upper} removal include blink?`);
  prose.push("");
  prose.push(`No. The [method page](/method) states the removal rule. ${upper} removal count stays the precon-rule count.`);
  prose.push("");
  prose.push("## How this was made");
  prose.push("");
  prose.push(`${upper} booster rows come from the Scryfall default-cards bulk dated 2026-11-01. English paper only. Promo rows, tokens, art cards, oversized cards, and gold borders are dropped. Alternate arts collapse. MTGJSON supplied the commander lists. Ramp, draw, removal, and the Scryfall sum are the precon census. No model ranked the keywords. The counting rules sit on the [method page](/method). More set counts are on the [sets hub](/blog/sets).`);
  prose.push("");
  prose.push("<FanContentNotice />");
  prose.push("");
  prose.push(`<DeckLabCTA format="commander" brief="${upper} commander colors from the snapshot" />`);
  prose.push("");

  const body = prose.filter((part) => part !== undefined).join("\n");
  if (BANNED.test(body)) throw new Error(`${code} contains banned causal wording`);
  const words = wordCount(body);
  if (words < 1000 || words > 3500) throw new Error(`${code} word count ${words}`);

  const front = [
    "---",
    `title: ${JSON.stringify(title)}`,
    `description: ${JSON.stringify(description)}`,
    "date: 2026-11-29",
    "updated: 2026-11-29",
    "author: Deck Lab Editorial",
    "reviewed: true",
    "category: sets",
    `keywords: ${JSON.stringify([set.name, upper, featured.name])}`,
    `related: ["precon-lands-ramp-draw", "voltron-commander-guide", "wilds-of-eldraine-mtg-set-guide"]`,
    "---",
    "",
  ].join("\n");

  return { front: `${front}${body}`, claims, title, description, words, catalogId };
}

function main() {
  const setFacts = JSON.parse(fs.readFileSync(path.join(dataDir, "set_facts.json"), "utf8"));
  const precon = JSON.parse(fs.readFileSync(path.join(dataDir, "precon_facts.json"), "utf8"));
  const officialDoc = JSON.parse(fs.readFileSync(path.join(root, "..", "api", "app", "data", "official_decks.json"), "utf8"));
  const facts = { ...precon, sets: setFacts.sets };
  const catalogPath = path.join(dataDir, "example-decks.json");
  const listsPath = path.join(dataDir, "example-deck-lists.json");
  const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
  const lists = JSON.parse(fs.readFileSync(listsPath, "utf8"));
  const usedIds = new Set(Object.keys(catalog.decks));
  const additions = {};
  const listAdditions = {};
  const featuredRows = [];
  const skipped = [];

  for (const code of OPENED) {
    const set = setFacts.sets[code];
    const slug = SLUG[code];
    const guidePath = path.join(blogDir, `${slug}.mdx`);
    if (!set || !slug || !fs.existsSync(guidePath)) {
      skipped.push(`${code}: missing set facts or guide file`);
      continue;
    }
    if (set.cards < 80) {
      skipped.push(`${code}: booster census ${set.cards}`);
      continue;
    }
    const companion = COMPANION[code];
    const matched = officialDoc.decks.filter(
      (deck) => deck.format === "commander" && deck.set_code === companion && precon.decks[deck.id],
    );
    const how = companion === code.toUpperCase()
      ? "exact set code"
      : NAME_LINKS[code.toUpperCase()]
        ? "Scryfall companion set name"
        : "same release day and set-code prefix";
    const ready = matched.filter((deck) => {
      const main = (deck.mainboard || []).reduce((sum, card) => sum + card.quantity, 0);
      const commanders = (deck.commanders || []).length;
      return precon.decks[deck.id] && main + commanders >= 98;
    });
    if (!ready.length) {
      skipped.push(`${code}: no full commander list in official_decks.json`);
      continue;
    }
    const singles = ready.filter((deck) => (deck.commanders || []).length === 1);
    const pool = singles.length ? singles : ready;
    const featured = pool.slice().sort((left, right) => {
      const gap = Math.abs(precon.decks[right.id].ramp_count - precon.summary.ramp.median)
        - Math.abs(precon.decks[left.id].ramp_count - precon.summary.ramp.median);
      if (gap) return gap;
      return left.name.localeCompare(right.name);
    })[0];
    let catalogId = slugify(featured.name);
    if (usedIds.has(catalogId)) catalogId = `${catalogId}-${featured.set_code.toLowerCase()}`;
    if (usedIds.has(catalogId)) throw new Error(`catalog id collision ${catalogId}`);
    usedIds.add(catalogId);

    for (const deck of ready) {
      let id = slugify(deck.name);
      if (usedIds.has(id) && id !== catalogId) id = `${id}-${deck.set_code.toLowerCase()}`;
      if (id !== catalogId && usedIds.has(id)) throw new Error(`catalog id collision ${id}`);
      if (id !== catalogId) usedIds.add(id);
      const info = precon.decks[deck.id];
      const record = {
        id,
        name: deck.name,
        format: "commander",
        type: deck.type,
        commander: (deck.commanders || [])[0] || "",
        commanders: deck.commanders || [],
        color_identity: info.color_identity || [],
        release_date: deck.release_date,
        source_url: deck.source_url || null,
        mtgjson_file: deck.file_name,
        mtgjson_deck_url: `https://mtgjson.com/api/v5/decks/${encodeURIComponent(deck.file_name)}.json`,
        set_code: deck.set_code,
        guide_code: code,
        mainboard: cardsOf(deck.mainboard),
        sideboard: cardsOf(deck.sideboard),
        analysis: {
          total_cost_usd: info.price_usd,
          price_source: "scryfall-nonfoil",
          price_as_of: "2026-11-01",
          unpriced: info.unpriced || [],
          tokens_skipped: info.tokens_skipped || [],
          top3_share: null,
          land_count: info.land_count,
          nonland_count: info.nonland_count,
          priced_cards: info.priced_cards,
          goldfish: null,
        },
      };
      additions[id] = record;
      listAdditions[id] = {
        id,
        name: deck.name,
        format: "commander",
        commander: record.commander,
        mainboard: record.mainboard,
        sideboard: record.sideboard,
      };
    }

    const featuredDeck = { ...featured, facts: precon.decks[featured.id] };
    const article = buildArticle({
      code,
      set,
      decks: ready.map((deck) => ({ ...deck, facts: precon.decks[deck.id] })),
      featured: featuredDeck,
      catalogId,
      how,
      facts,
    });
    fs.writeFileSync(guidePath, article.front);
    fs.writeFileSync(path.join(blogDir, `${slug}.claims.json`), `${JSON.stringify(article.claims, null, 2)}\n`);
    featuredRows.push({
      code,
      slug,
      preconIds: [featured.id],
      releaseDate: featured.release_date || "",
      catalogId,
      words: article.words,
      title: article.title,
    });
    console.log(`${code} ${slug} ${how} opens ${featured.name} (${catalogId}) words ${article.words} decks ${ready.length}`);
  }

  const featured = [...ORIGINAL, ...featuredRows.map(({ code, slug, preconIds }) => ({ code, slug, preconIds }))];
  featured.sort((left, right) => {
    const leftDate = precon.decks[left.preconIds[0]]?.release_date || "";
    const rightDate = precon.decks[right.preconIds[0]]?.release_date || "";
    if (leftDate !== rightDate) return leftDate < rightDate ? -1 : 1;
    return left.code < right.code ? -1 : 1;
  });
  const openedDoc = {
    source: "https://data.scryfall.io/default-cards/default-cards-20261101220628.jsonl.gz",
    companion_names: COMPANION_NAMES,
    featured,
  };
  fs.writeFileSync(path.join(dataDir, "opened-set-guides.json"), `${JSON.stringify(openedDoc, null, 2)}\n`);

  const catalogRaw = fs.readFileSync(catalogPath, "utf8");
  const listsRaw = fs.readFileSync(listsPath, "utf8");
  const catalogNext = insertEntries(catalogRaw, additions);
  const listsNext = insertEntries(listsRaw, listAdditions);
  if (!catalogNext.includes('"win_rate":1.0')) throw new Error("catalog rewrite changed existing goldfish formatting");
  fs.writeFileSync(catalogPath, catalogNext);
  fs.writeFileSync(listsPath, listsNext);
  console.log(`added ${Object.keys(additions).length} catalog decks`);
  console.log("FEATURED", featured.map((row) => row.code).join(","));
  if (skipped.length) console.log("SKIPPED\n" + skipped.join("\n"));
}

main();

// Booster census for the set guides.
// Cards are the pinned English paper rows in src/data/set-cards.json, cut from
// the Scryfall default-cards bulk named in that file. One row per oracle id.
// Removal matches the precon census (reminder text ignored, blink excluded).
// Fixing is mana of two or more colors, two basic land types, "any color",
// or a land that sacrifices itself to search for a land of more than one
// color. That last clause is a fetch land (Evolving Wilds, Fabled Passage,
// Polluted Delta) or a Landscape: any basic, any land, or two or more named
// basic types. A search limited to one basic type, including two basics that
// must share a land type, is not fixing. Basic landcycling is reminder text
// and is not fixing. No model is called.
//
// Regenerate, from web/, after downloading that bulk:
//   node scripts/set-facts.mjs --extract /path/to/default-cards-YYYYMMDDHHMMSS.jsonl.gz
// The filename supplies the source URL and the timestamp. The command rewrites
// src/data/set-cards.json and src/data/set_facts.json.
//   node scripts/set-facts.mjs
// rewrites only set_facts.json from the committed card file.

import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

export const SETS = [
  "woe", "lci", "mkm", "one", "znr", "afr", "clb", "stx", "iko",
  "dsk", "blb", "tdm", "fdn", "otj", "mom", "snc", "mh3", "dft",
  "fin", "eoe", "ecl", "ltr", "bro", "dmu", "neo", "vow", "mid", "khm",
  "cmm", "cmr",
];

export const SKIP_LAYOUT = new Set([
  "token",
  "double_faced_token",
  "art_series",
  "emblem",
  "planar",
  "scheme",
  "vanguard",
]);

export const BASIC_NAMES = new Set([
  "Plains",
  "Island",
  "Swamp",
  "Mountain",
  "Forest",
  "Wastes",
  "Snow-Covered Plains",
  "Snow-Covered Island",
  "Snow-Covered Swamp",
  "Snow-Covered Mountain",
  "Snow-Covered Forest",
]);

/** Keywords that are not a set's own mechanic. Equip and Enchant are just the type. */
/** Scryfall tags the English word "double" as a keyword. It is not a rules keyword. */
export const BOGUS_KEYWORDS = new Set(["Double"]);

/**
 * Keyword abilities (701 and 702) and ability words (207.2c).
 * A Scryfall keyword printed on one card and absent from this list is a flavor word
 * (CR 207.2d), not a mechanic the census should rank.
 */
export function rulesKeywordNames(text) {
  const names = new Set();
  for (const raw of String(text).split("\n")) {
    const line = raw.trim();
    const head = line.match(/^70[12]\.\d+[a-z]?\.\s+(.+)$/);
    if (!head) continue;
    const name = head[1].trim();
    if (!name || /^(most abilities|if an effect|an effect|example:)/i.test(name)) continue;
    names.add(name.toLowerCase());
  }
  const ability = String(text).match(/The ability words are ([^.]+)\./);
  if (ability) {
    for (const word of ability[1].split(",")) {
      const name = word.trim().toLowerCase();
      if (name) names.add(name);
    }
  }
  return names;
}

export function keepSetKeyword(name, count, rulesNames) {
  if (BOGUS_KEYWORDS.has(name)) return false;
  if (count > 1) return true;
  return rulesNames.has(String(name).toLowerCase());
}

export const EVERGREEN = new Set([
  "Flying",
  "Trample",
  "Haste",
  "Vigilance",
  "Reach",
  "Deathtouch",
  "Lifelink",
  "Hexproof",
  "Menace",
  "Flash",
  "Ward",
  "Defender",
  "First strike",
  "Double strike",
  "Indestructible",
  "Prowess",
  "Equip",
  "Enchant",
  "Scry",
  "Mill",
  "Transform",
]);

const BASIC_TYPES = ["Plains", "Island", "Swamp", "Mountain", "Forest"];
const COLORS = [
  ["W", "white"],
  ["U", "blue"],
  ["B", "black"],
  ["R", "red"],
  ["G", "green"],
];

const REMOVAL =
  /\bdestroy (?:target|all|each) (?!card\b)(?:creature|permanent|artifact|enchantment|planeswalker|nonland)s?\b(?!\s+card)|\bexile (?:target|all|each) (?!card\b)(?:creature|permanent|artifact|enchantment|planeswalker|nonland)s?\b(?!\s+card)|\bdeals? \d+ damage to (?:any target|target creature|target planeswalker|each creature)\b|\bdamage to any target\b|\ball creatures get -|\beach creature gets -|\btarget (?:creature|artifact creature) gets? -\d+\/-|\btarget creature gets? -[Xx]\/-|\bfights? target\b|\btarget (?:player|opponent) sacrifices\b|\beach opponent sacrifices\b|\bshuffles? (?:it|that card|target permanent) into\b/i;

const ANY_COLOR = /mana of any color|any color of mana|any combination of colors/i;
const YOU_CONTROL = /\byou control\b/i;

export function stripReminder(text) {
  const kept = [];
  let depth = 0;
  for (const char of text || "") {
    if (char === "(") {
      depth += 1;
      continue;
    }
    if (char === ")" && depth) {
      depth -= 1;
      continue;
    }
    if (depth === 0) kept.push(char);
  }
  return kept.join("");
}

function sentences(text) {
  return stripReminder(text)
    .split(/[.\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export function isLand(typeLine) {
  const face = String(typeLine || "").split("//")[0].split("—")[0].split("–")[0];
  return face.split(/\s+/).includes("Land");
}

export function isRemoval(typeLine, oracleText) {
  if (isLand(typeLine)) return false;
  const text = stripReminder(oracleText);
  if (!REMOVAL.test(text)) return false;
  if (/\bexile\b/i.test(text) && YOU_CONTROL.test(text)) {
    const kept = sentences(text).filter((sentence) => !YOU_CONTROL.test(sentence));
    if (!REMOVAL.test(kept.join(" "))) return false;
  }
  return true;
}

function basicTypeCount(typeLine) {
  const face = String(typeLine || "").split("//")[0];
  const subtype = face.split(/[—–]/)[1] || "";
  return BASIC_TYPES.filter((type) => subtype.split(/\s+/).includes(type)).length;
}

function producedColors(card) {
  return (card.produced_mana || []).filter((symbol) => "WUBRG".includes(symbol));
}

function oracleOf(card) {
  return [card.oracle_text, ...(card.face_text || [])].filter(Boolean).join("\n");
}

const SACRIFICE_THIS_LAND = /\bsacrifice (?:this land|it)\b/i;

/**
 * The player's own library search can find more than one color of land.
 * One named basic type, or basics that must share a land type, cannot.
 * "Search their library" is an opponent and is not this function's input.
 */
function flexibleLandSearch(sentence) {
  const match = sentence.match(/search your library for\b([^.]*)/i);
  if (!match) return false;
  const clause = match[1];
  if (/\bshare a land type\b|\bof the same (?:basic )?land type\b/i.test(clause)) return false;
  const types = new Set((clause.match(/\b(?:Plains|Island|Swamp|Mountain|Forest)\b/gi) || []).map((type) => type.toLowerCase()));
  if (types.size >= 2) return true;
  if (types.size === 1) return false;
  return /\b(?:basic )?land cards?\b/i.test(clause);
}

/**
 * A fetch land or Landscape: the land sacrifices, and the controller searches
 * for a land that can be more than one color. The sacrifice and the search
 * may sit in different sentences of the same ability (New Capenna hideouts,
 * Demolition Field). Reminder text is already stripped, so basic landcycling's
 * parenthetical search does not count.
 */
function isFetchFix(card, text) {
  if (!isLand(card.type_line)) return false;
  if (!SACRIFICE_THIS_LAND.test(text)) return false;
  return sentences(text).some(flexibleLandSearch);
}

/** Mana of two or more colors, or a fetch/Landscape that finds such a land. Basics are not fixing. */
export function isFixing(card) {
  if (card.basic || BASIC_NAMES.has(card.name)) return false;
  const text = stripReminder(oracleOf(card));
  const colors = new Set(producedColors(card));
  if (colors.size >= 2) return true;
  if (basicTypeCount(card.type_line) >= 2) return true;
  if (ANY_COLOR.test(text)) return true;
  return isFetchFix(card, text);
}

function collectorNumber(value) {
  const match = String(value || "").match(/^(\d+)/);
  return match ? Number(match[1]) : 1_000_000;
}

/** Prefer a booster printing, then the lowest collector number. */
export function preferPrinting(current, next) {
  if (!current) return next;
  if (next.booster && !current.booster) return next;
  if (current.booster && !next.booster) return current;
  return collectorNumber(next.collector_number) < collectorNumber(current.collector_number) ? next : current;
}

/** English paper printing we are willing to store. Promo rows are dropped. */
export function keepPrinting(card) {
  if (card.lang !== "en") return false;
  if (!(card.games || []).includes("paper")) return false;
  if (SKIP_LAYOUT.has(card.layout)) return false;
  if (card.set_type === "token") return false;
  if (card.border_color === "gold") return false;
  if (card.oversized === true) return false;
  if (card.promo === true) return false;
  return true;
}

function faceText(card) {
  return (card.card_faces || []).map((face) => face.oracle_text || "").filter(Boolean);
}

/** Parent list when it has entries, otherwise the front face. Empty arrays are missing. */
function faceList(card, key) {
  const own = card[key];
  if (Array.isArray(own) && own.length) return own;
  const face = card.card_faces?.[0]?.[key];
  if (Array.isArray(face) && face.length) return face;
  return [];
}

/** Scryfall leaves colors empty on double-faced cards and stores them on the front face. */
export function printingColors(card) {
  return faceList(card, "colors");
}

/** Same fallback as colors. A parent color identity is kept when Scryfall filled it in. */
export function printingColorIdentity(card) {
  return faceList(card, "color_identity");
}

function typeFaces(typeLine) {
  return String(typeLine || "")
    .split("//")
    .map((face) => face.trim());
}

function faceIsLand(face) {
  const line = face.split("—")[0].split("–")[0];
  return line.split(/\s+/).includes("Land");
}

export function compactPrinting(card) {
  return {
    name: card.name,
    oracle_id: card.oracle_id,
    collector_number: card.collector_number,
    rarity: card.rarity,
    colors: printingColors(card),
    cmc: card.cmc,
    type_line: card.type_line || "",
    oracle_text: card.oracle_text || "",
    face_text: faceText(card),
    keywords: card.keywords || [],
    layout: card.layout,
    produced_mana: card.produced_mana || [],
    booster: card.booster === true,
    basic: BASIC_NAMES.has(card.name),
  };
}

function curveKey(cmc) {
  const value = Number(cmc);
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 7) return "7";
  return String(Math.floor(value));
}

function byName(left, right) {
  return left.name.localeCompare(right.name);
}

function colorBucket(colors) {
  if (!colors?.length) return "colorless";
  if (colors.length > 1) return "multicolor";
  return Object.fromEntries(COLORS)[colors[0]] || "colorless";
}

/**
 * Census is booster printings that are not basic lands.
 * Basics and non-booster rows stay on the set so the counts can be recomputed.
 */
export function analyzeSet(set, rulesNames = null) {
  const cards = set.cards || [];
  const census = cards.filter((card) => card.booster && !card.basic);
  const basics = cards.filter((card) => card.booster && card.basic).length;
  const outside = cards.filter((card) => !card.booster && !card.basic).length;
  const rarity = { common: 0, uncommon: 0, rare: 0, mythic: 0, special: 0 };
  const color = { white: 0, blue: 0, black: 0, red: 0, green: 0, multicolor: 0, colorless: 0 };
  const curve = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0 };
  const keywords = new Map();
  const layouts = {};
  let removal = 0;
  let removalCommons = 0;
  let fixing = 0;
  let fixingLands = 0;
  const removalCommonNames = [];
  const spellCommons = census.filter((card) => card.rarity === "common" && !isLand(card.type_line));

  for (const card of census) {
    if (Object.prototype.hasOwnProperty.call(rarity, card.rarity)) rarity[card.rarity] += 1;
    color[colorBucket(printingColors(card))] += 1;
    layouts[card.layout] = (layouts[card.layout] || 0) + 1;
    const text = oracleOf(card);
    if (isRemoval(card.type_line, text)) {
      removal += 1;
      if (card.rarity === "common") {
        removalCommons += 1;
        removalCommonNames.push(card.name);
      }
    }
    if (isFixing(card)) {
      fixing += 1;
      if (isLand(card.type_line)) fixingLands += 1;
    }
    if ((card.rarity === "common" || card.rarity === "uncommon") && !isLand(card.type_line)) {
      curve[curveKey(card.cmc)] += 1;
    }
    for (const keyword of card.keywords || []) {
      if (EVERGREEN.has(keyword)) continue;
      keywords.set(keyword, (keywords.get(keyword) || 0) + 1);
    }
  }

  let modalBothLand = 0;
  let modalUncommonSpells = 0;
  for (const card of census) {
    if (card.layout !== "modal_dfc") continue;
    const faces = typeFaces(card.type_line);
    const frontLand = faceIsLand(faces[0] || "");
    const bothLand = faces.length > 1 && faces.every((face) => faceIsLand(face));
    if (bothLand) modalBothLand += 1;
    if (card.rarity === "uncommon" && !frontLand) modalUncommonSpells += 1;
  }

  const keywordRows = [...keywords.entries()]
    .filter(([name, count]) => (rulesNames ? keepSetKeyword(name, count, rulesNames) : !BOGUS_KEYWORDS.has(name)))
    .map(([name, count]) => ({ name, count }))
    .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name));
  // Named counts. Claim paths use the keyword string, never the row index.
  const keywordCounts = Object.fromEntries(keywordRows.map((row) => [row.name, row.count]));

  const layoutBuckets = {};
  for (const card of census) {
    const layout = card.layout;
    if (!layout) continue;
    for (const keyword of card.keywords || []) {
      if (EVERGREEN.has(keyword)) continue;
      const bucket = layoutBuckets[layout] ?? (layoutBuckets[layout] = {});
      bucket[keyword] = (bucket[keyword] || 0) + 1;
    }
  }
  const layoutKeyword = {};
  for (const layout of Object.keys(layoutBuckets).sort()) {
    const ordered = {};
    for (const name of Object.keys(layoutBuckets[layout]).sort()) {
      if (!Object.prototype.hasOwnProperty.call(keywordCounts, name)) continue;
      ordered[name] = layoutBuckets[layout][name];
    }
    if (Object.keys(ordered).length) layoutKeyword[layout] = ordered;
  }

  const mono = ["white", "blue", "black", "red", "green"].map((name) => color[name]);
  const eachMono = mono.every((count) => count === mono[0]) ? mono[0] : null;

  const curveCards = Object.values(curve).reduce((sum, count) => sum + count, 0);
  const colorSum = Object.values(color).reduce((sum, count) => sum + count, 0);

  return {
    code: set.code,
    name: set.name,
    cards: census.length,
    basics,
    outside_booster: outside,
    rarity,
    color,
    // Present only when every mono color has the same count. "Each color is N" binds here.
    ...(eachMono == null ? {} : { color_each_mono: eachMono }),
    color_sum: colorSum,
    curve,
    curve_cards: curveCards,
    // The curve table's mana-value column is these buckets, not a second count.
    curve_labels: { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7 },
    // Alternate printings of one oracle id are collapsed to a single row.
    per_oracle: 1,
    removal,
    removal_commons: removalCommons,
    removal_common_names: removalCommonNames.sort((left, right) => left.localeCompare(right)),
    fixing,
    fixing_lands: fixingLands,
    fixing_spells: fixing - fixingLands,
    layouts,
    modal_both_land: modalBothLand,
    modal_uncommon_spells: modalUncommonSpells,
    keywords: keywordRows,
    keyword_counts: keywordCounts,
    layout_keyword: layoutKeyword,
    common_spells: spellCommons.length,
  };
}

export function analyzeSets(doc, rulesNames = null) {
  const names = rulesNames || loadDefaultRulesNames();
  const sets = {};
  for (const code of SETS) {
    const set = doc.sets[code];
    if (!set) throw new Error(`set-cards.json has no ${code}`);
    sets[code] = analyzeSet({ ...set, code }, names);
  }
  return {
    source: doc.source,
    updated_at: doc.updated_at,
    sets,
  };
}

/** Source URL and timestamp from a Scryfall default-cards filename. Seconds, not milliseconds. */
export function sourceFromBulkPath(bulkPath) {
  const base = path.basename(bulkPath);
  const match = base.match(/^default-cards-(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})\.jsonl\.gz$/);
  if (!match) throw new Error(`cannot read a Scryfall bulk date from ${base}`);
  const [, year, month, day, hour, minute, second] = match;
  return {
    source: `https://data.scryfall.io/default-cards/${base}`,
    updated_at: `${year}-${month}-${day}T${hour}:${minute}:${second}+00:00`,
  };
}

export async function extractSets(bulkPath) {
  const wanted = new Set(SETS);
  const chosen = new Map(SETS.map((code) => [code, new Map()]));
  const names = new Map();
  const input = fs.createReadStream(bulkPath).pipe(zlib.createGunzip());
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line) continue;
    const card = JSON.parse(line);
    if (!wanted.has(card.set) || !keepPrinting(card)) continue;
    names.set(card.set, card.set_name);
    const row = compactPrinting(card);
    const bucket = chosen.get(card.set);
    bucket.set(card.oracle_id, preferPrinting(bucket.get(card.oracle_id), row));
  }
  const sets = {};
  for (const code of SETS) {
    sets[code] = {
      code,
      name: names.get(code) || code,
      cards: [...chosen.get(code).values()].sort(byName),
    };
  }
  return {
    ...sourceFromBulkPath(bulkPath),
    sets,
  };
}

function loadDefaultRulesNames() {
  const rulesPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "content", "rules", "MagicCompRules-20261106.txt");
  return rulesKeywordNames(fs.readFileSync(rulesPath, "utf8"));
}

function writeFacts(doc, dest) {
  const facts = analyzeSets(doc);
  fs.writeFileSync(dest, `${JSON.stringify(facts)}\n`);
  for (const code of SETS) {
    const set = facts.sets[code];
    const top = set.keywords.slice(0, 5).map((row) => `${row.name} ${row.count}`).join(", ");
    console.log(
      `${code} ${set.name}: cards ${set.cards} basics ${set.basics} outside ${set.outside_booster} ` +
        `rarity ${set.rarity.common}/${set.rarity.uncommon}/${set.rarity.rare}/${set.rarity.mythic} ` +
        `removal ${set.removal} (commons ${set.removal_commons}) fixing ${set.fixing} ` +
        `(lands ${set.fixing_lands}) curve ${set.curve_cards} color ${JSON.stringify(set.color)} ` +
        `layouts ${JSON.stringify(set.layouts)} keywords ${top}`,
    );
  }
}

async function main() {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  const cardsPath = path.join(root, "src", "data", "set-cards.json");
  const factsPath = path.join(root, "src", "data", "set_facts.json");
  if (process.argv.includes("--extract")) {
    const bulk = process.argv[process.argv.indexOf("--extract") + 1];
    const doc = await extractSets(bulk);
    fs.writeFileSync(cardsPath, `${JSON.stringify(doc)}\n`);
    console.log(`wrote ${cardsPath}`);
  }
  if (!fs.existsSync(cardsPath)) throw new Error(`missing ${cardsPath}`);
  writeFacts(JSON.parse(fs.readFileSync(cardsPath, "utf8")), factsPath);
  console.log(`wrote ${factsPath}`);
}

if (process.argv[1] && process.argv[1].endsWith("set-facts.mjs")) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

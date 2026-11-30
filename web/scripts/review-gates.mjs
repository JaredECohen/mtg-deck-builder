// Extra gates for reviewed: true. No model is called. Card names and legality
// come from the cached Scryfall oracle-cards index. Rule numbers come from the
// dated Comprehensive Rules file. Prices, bans, and "best deck" claims need a
// checked-in data file. A guide needs 1,000 words and a table whose numbers
// are in that data.

import fs from "node:fs";

import { similarityProblems } from "./guide-claims.mjs";
import { nounKindProblems } from "./claim-kinds.mjs";
import { wordCount } from "./guide-rubric.mjs";

export const MIN_REVIEWED_WORDS = 1000;

const STOP = new Set(["of", "the", "and", "a", "an", "to", "in", "into", "for", "from", "with", "on", "at", "or", "vs", "versus", "its"]);
const LEAD = new Set(["cast", "casting", "play", "playing", "paying", "calling", "treating", "buying", "open", "opening", "if", "using", "add", "adding", "running", "copy", "copying", "registering", "cut"]);
// Ordinary words that show up capitalized. A one-word token is a card reference only when it is not one of these.
const COMMON_WORD = new Set([
  "about", "after", "again", "against", "already", "also", "another", "around", "because", "before", "being",
  "below", "between", "both", "build", "building", "cannot", "could", "does", "doing", "during", "each", "early",
  "enough", "even", "every", "first", "from", "game", "games", "hand", "hands", "have", "here", "into", "just",
  "keep", "later", "like", "list", "lists", "long", "made", "make", "many", "more", "most", "much", "need",
  "never", "only", "open", "other", "over", "plan", "play", "playing", "read", "same", "should", "some", "still",
  "than", "that", "their", "them", "then", "there", "these", "they", "this", "those", "through", "turn", "turns",
  "under", "until", "using", "very", "want", "what", "when", "where", "which", "while", "with", "without", "would",
  "your", "above", "across", "almost", "always", "among", "anything", "away", "back", "better", "come", "comes",
  "different", "down", "else", "ever", "full", "give", "going", "good", "high", "inside", "instead", "last",
  "leave", "left", "less", "little", "look", "looking", "means", "might", "must", "next", "nothing", "once",
  "order", "part", "point", "rather", "real", "right", "second", "seen", "since", "something", "start", "such",
  "take", "thing", "things", "three", "today", "together", "toward", "true", "used", "usually", "well", "whole",
  "worth", "wrong", "above", "tempo", "aggro", "voltron", "spellslinger",
]);
const GENERIC = new Set([
  "magic", "deck", "decks", "lab", "editorial", "pioneer", "modern", "standard", "legacy", "vintage",
  "commander", "pauper", "brawl", "alchemy", "historic", "timeless", "oathbreaker", "challenger",
  "format", "formats", "guide", "guides", "rules", "comprehensive", "scryfall", "mtgjson", "wizards",
  "coast", "gathering", "content", "policy", "game", "changer", "changers", "today", "bulk", "english",
  "paper", "nonfoil", "official", "product", "products", "list", "lists", "census", "goldfish",
  "sideboard", "main", "total", "price", "prices", "card", "cards", "spell", "spells", "legal",
  "legality", "ban", "bans", "best", "top", "new", "york", "all", "how", "this", "was", "made",
  "short", "answer", "common", "mistakes", "faq", "example", "examples", "when", "choose", "fan",
  "allpricestoday", "tcgplayer", "wizards",
]);

export function normalizeName(name) {
  return String(name)
    .normalize("NFKC")
    .replace(/[’‘]/g, "'")
    .replace(/[,:]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function loadOracle(file) {
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const sets = new Set();
  for (const name of data.sets ?? []) {
    const key = normalizeName(name);
    sets.add(key);
    const withoutThe = key.replace(/^the /, "");
    if (withoutThe !== key) sets.add(withoutThe);
    // "Duskmourn: House of Horror" splits at the colon, so the subtitle resolves to the set too.
    const colon = String(name).indexOf(":");
    if (colon > 0) {
      const subtitle = normalizeName(String(name).slice(colon + 1)).replace(/^the /, "");
      if (subtitle.split(" ").length >= 2) sets.add(subtitle);
      // "The Lord of the Rings: Tales of Middle-earth" also splits off the title before the colon.
      const prefix = normalizeName(String(name).slice(0, colon));
      const prefixBody = prefix.replace(/^the /, "");
      if (prefixBody.split(" ").length >= 2) sets.add(prefixBody);
    }
  }
  const preferred = new Map();
  const legalityScore = (packed) => [...packed].filter((code) => code === "L" || code === "R" || code === "B").length;
  for (const [name, packed] of Object.entries(data.cards ?? {})) {
    const key = normalizeName(name);
    const row = { name, packed: String(packed) };
    const current = preferred.get(key);
    if (!current || legalityScore(row.packed) > legalityScore(current.packed)) preferred.set(key, row);
  }
  return {
    fetched_at: data.fetched_at ?? "",
    source: data.source ?? "",
    formats: data.formats ?? [],
    byLower: preferred,
    sets,
  };
}

export function loadRules(file) {
  const text = fs.readFileSync(file, "utf8");
  const numbers = new Set();
  for (const line of text.split(/\n/)) {
    const match = line.match(/^(\d{3}(?:\.\d+)?[a-z]?)\b/);
    if (match) numbers.add(match[1]);
  }
  const effective = text.slice(0, 400).match(/effective as of ([A-Za-z]+ \d{1,2}, \d{4})/)?.[1] ?? "";
  return { effective, numbers, source: file, text };
}

/** Pinned Scryfall subset used to check printed mana values. A missing file is a failed gate. */
export function loadCardFacts(file) {
  if (!fs.existsSync(file)) {
    throw new Error(`missing example-card-oracle.json (${file})`);
  }
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!data?.cards || typeof data.cards !== "object") {
    throw new Error(`example-card-oracle.json has no cards (${file})`);
  }
  return data;
}

function deckNamesFrom(catalog, facts) {
  const names = [];
  for (const deck of Object.values(catalog?.decks ?? {})) if (deck?.name) names.push(deck.name);
  for (const deck of Object.values(facts?.decks ?? {})) if (deck?.name) names.push(deck.name);
  return names;
}

function prepareProse(body) {
  return String(body)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6} .+$/gm, " ");
}

function tokensOf(span) {
  return span
    .replace(/[’‘]/g, "'")
    .replace(/\s*\/\/\s*/g, " // ")
    .replace(/[,:;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

function lookupKeys(phrase) {
  const primary = normalizeName(phrase);
  const stripped = normalizeName(phrase.replace(/'s$/i, ""));
  return stripped === primary ? [primary] : [primary, stripped];
}

function contentWords(words) {
  return words.filter((word) => word !== "//" && !STOP.has(word.toLowerCase()));
}

function isGeneric(words) {
  const content = contentWords(words);
  return content.length > 0 && content.every((word) => GENERIC.has(word.toLowerCase().replace(/[^a-z-]/gi, "")));
}

const SMALL = "of|the|and|a|an|to|in|into|for|from|with|on|at|or|vs\\.?";
const NAME = "[A-Z][\\p{L}\\p{N}'’\\-]*";
const SPAN = new RegExp(`\\b(${NAME}(?:\\s*(?:\\/\\/|,)?\\s+(?:${NAME}|${SMALL})){1,12})\\b`, "gu");

function expandDeckNames(deckNames) {
  const names = new Set();
  for (const raw of deckNames.filter(Boolean)) {
    names.add(raw);
    for (const match of String(raw).matchAll(/\(([^)]+)\)/g)) names.add(match[1]);
    const noParen = String(raw).replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
    if (noParen) names.add(noParen);
    const stripped = noParen.replace(/^\d+\s+/, "");
    if (stripped) names.add(stripped);
  }
  return names;
}

function productNickname(phrase, decks) {
  const words = String(phrase).split(" ").filter(Boolean);
  if (words.length !== 2) return false;
  if (!["challenger", "deck", "precon", "product"].includes(words[1].toLowerCase())) return false;
  const head = normalizeName(words[0]);
  if (head.length < 4) return false;
  for (const name of decks) {
    if (name === head || name.startsWith(`${head} `) || name.includes(` ${head} `) || name.endsWith(` ${head}`)) return true;
  }
  return false;
}

function findKnown(phrase, oracle, decks) {
  for (const key of lookupKeys(phrase)) {
    if (decks.has(key)) return { kind: "deck" };
    const card = oracle?.byLower?.get(key);
    if (card) return { kind: "card", card };
    if (oracle?.sets?.has(key)) return { kind: "set" };
  }
  return null;
}

function coverRun(words, oracle, decks, trailing = "") {
  const covered = new Array(words.length).fill(false);
  for (let size = words.length; size >= 1; size -= 1) {
    for (let start = 0; start + size <= words.length; start += 1) {
      if (covered.slice(start, start + size).every(Boolean)) continue;
      const slice = words.slice(start, start + size);
      if (!contentWords(slice).length) continue;
      if (size === 1) {
        const word = slice[0].replace(/'s$/i, "");
        if (findKnown(word, oracle, decks)) covered[start] = true;
        continue;
      }
      if (findKnown(slice.join(" "), oracle, decks) || isGeneric(slice) || productNickname(slice.join(" "), decks)) {
        for (let index = start; index < start + size; index += 1) covered[index] = true;
      }
    }
  }
  const problems = [];
  let run = [];
  const flush = (next = "") => {
    let trimmed = [...run];
    while (trimmed.length && STOP.has(trimmed[0].toLowerCase())) trimmed.shift();
    while (trimmed.length && STOP.has(trimmed[trimmed.length - 1].toLowerCase())) trimmed.pop();
    const content = contentWords(trimmed);
    if (content.length && LEAD.has(content[0].replace(/'s$/i, "").toLowerCase())) {
      const at = trimmed.findIndex((word) => word.replace(/'s$/i, "").toLowerCase() === content[0].replace(/'s$/i, "").toLowerCase());
      trimmed = trimmed.slice(at + 1);
    }
    const groups = [[]];
    for (const word of trimmed) {
      if (word.toLowerCase() === "and" || word.toLowerCase() === "or") groups.push([]);
      else groups[groups.length - 1].push(word);
    }
    groups.forEach((group, groupIndex) => {
      const words = [...group];
      while (words.length && STOP.has(words[0].toLowerCase())) words.shift();
      while (words.length && STOP.has(words[words.length - 1].toLowerCase())) words.pop();
      const left = contentWords(words);
      // "Orc Army token" names a token type, not a card in the Scryfall index.
      const tokenTail = groupIndex === groups.length - 1 && String(next).toLowerCase() === "token";
      if (left.length >= 2 && !tokenTail && !productNickname(words.join(" "), decks)) problems.push(words.join(" "));
    });
    run = [];
  };
  for (let index = 0; index < words.length; index += 1) {
    if (covered[index]) flush(words[index]);
    else run.push(words[index]);
  }
  flush(trailing);
  return problems;
}

/** Title-case spans that are not a Scryfall card, a set, a known deck, or a generic phrase. */
export function unresolvedCardNames(body, oracle, deckNames = []) {
  const decks = new Set([...expandDeckNames(deckNames)].map(normalizeName));
  const problems = [];
  const seen = new Set();
  const push = (label) => {
    if (!label || seen.has(label)) return;
    seen.add(label);
    problems.push(label);
  };
  const prose = prepareProse(body);
  for (const match of prose.matchAll(SPAN)) {
    const trailing = prose.slice(match.index + match[0].length).match(/^\s*([A-Za-z]+)/)?.[1] || "";
    for (const label of coverRun(tokensOf(match[1]), oracle, decks, trailing)) push(label);
  }
  const single = /\b([A-Z][\p{L}'’]{4,})\b/gu;
  const nameWords = new Set();
  for (const name of [...decks, ...oracle.byLower.keys(), ...(oracle.sets ?? [])]) {
    for (const part of name.split(/[\s-]+/)) if (part.length >= 4) nameWords.add(part);
  }
  for (const match of prose.matchAll(single)) {
    const word = match[1];
    const lower = normalizeName(word);
    if (lower.endsWith("ing")) continue;
    if (GENERIC.has(lower) || STOP.has(lower) || LEAD.has(lower) || COMMON_WORD.has(lower)) continue;
    if (findKnown(word, oracle, decks) || nameWords.has(lower)) continue;
    const before = prose.slice(Math.max(0, match.index - 16), match.index);
    const after = prose.slice(match.index + word.length, match.index + word.length + 48);
    // Part of a longer title-case name, not a standalone card.
    if (/[A-Z][\p{L}'’]*\s+$/u.test(before) || /^\s+[A-Z]/u.test(after)) continue;
    const sentence = `${before} ${word} ${after}`.toLowerCase();
    const cued = /\d+\s+$/.test(before)
      || /\b(?:cast|casts|play|plays|played)\s+$/.test(before.toLowerCase())
      || /\b(?:banned|legal)\b/.test(sentence);
    if (!cued) continue;
    push(word);
  }
  const quantity = new RegExp(`\\b\\d+\\s+([A-Z][\\p{L}\\p{N}'’\\-]*(?:\\s*(?:,|\\/\\/)?\\s+(?:[A-Z][\\p{L}\\p{N}'’\\-]*|${SMALL})){0,8})`, "gu");
  for (const match of prose.matchAll(quantity)) {
    if (match.index > 0 && /[-/\d]/.test(prose[match.index - 1])) continue;
    const words = tokensOf(match[1]);
    if (words.length >= 2) continue;
    const word = words[0] ?? "";
    if (GENERIC.has(word.toLowerCase()) || STOP.has(word.toLowerCase())) continue;
    const known = findKnown(word, oracle, decks);
    if (!known) push(word);
  }
  return problems;
}

function cardsIn(text, oracle, deckNames) {
  const decks = new Set([...expandDeckNames(deckNames)].map(normalizeName));
  const found = [];
  const seen = new Set();
  const prose = prepareProse(text);
  for (const match of prose.matchAll(SPAN)) {
    const words = tokensOf(match[1]);
    for (let size = words.length; size >= 2; size -= 1) {
      for (let start = 0; start + size <= words.length; start += 1) {
        const hit = findKnown(words.slice(start, start + size).join(" "), oracle, decks);
        if (hit?.kind === "card" && !seen.has(hit.card.name)) {
          seen.add(hit.card.name);
          found.push(hit.card);
        }
      }
    }
  }
  for (const match of prose.matchAll(/\b([A-Z][\p{L}'’]{4,})\b/gu)) {
    const before = prose.slice(Math.max(0, match.index - 16), match.index);
    const after = prose.slice(match.index + match[1].length, match.index + match[1].length + 16);
    if (/[A-Z][\p{L}'’]*\s+$/u.test(before) || /^\s+[A-Z]/u.test(after)) continue;
    const hit = findKnown(match[1], oracle, decks);
    if (hit?.kind === "card" && !seen.has(hit.card.name)) {
      seen.add(hit.card.name);
      found.push(hit.card);
    }
  }
  return found;
}

function legalityStatus(sentence) {
  const text = sentence.toLowerCase();
  if (/\b(?:is|was|were|been|are)\s+banned\b/.test(text) || /\bbanned in\b/.test(text)) return "banned";
  if (/\b(?:is|was|were|been|are)\s+restricted\b/.test(text) || /\brestricted in\b/.test(text)) return "restricted";
  if (/\bnot\s+(?:\w+-)?legal\b/.test(text) || /\bisn'?t\s+legal\b/.test(text) || /\bnot\s+\w+-legal\b/.test(text)) return "not_legal";
  if (/\b(?:is|are|was|were)\s+legal\b/.test(text) || /(?<!not\s)(?<!n't\s)\b[a-z]+-legal\b/.test(text)) return "legal";
  return null;
}

const FORMAT_PATTERN = /\b(?:in|for)\s+(standard|pioneer|modern|legacy|vintage|commander|pauper)\b|(standard|pioneer|modern|legacy|vintage|commander|pauper)-legal\b|\b(standard|pioneer|modern|legacy|vintage|pauper)\b/gi;

function formatIn(text) {
  FORMAT_PATTERN.lastIndex = 0;
  const match = FORMAT_PATTERN.exec(text);
  if (!match) return null;
  return (match[1] || match[2] || match[3]).toLowerCase();
}

function lastFormat(text) {
  let found = null;
  for (const match of String(text).matchAll(FORMAT_PATTERN)) found = (match[1] || match[2] || match[3]).toLowerCase();
  return found;
}

function codeMatches(status, code) {
  if (!code || code === "?") return false;
  if (status === "banned") return code === "B";
  if (status === "restricted") return code === "R";
  if (status === "legal") return code === "L" || code === "R";
  if (status === "not_legal") return code === "N" || code === "B";
  return false;
}

export function legalityProblems({ file, body, oracle, deckNames, catalog }) {
  if (!oracle?.byLower?.size) return [`${file}: legality claims have no Scryfall index`];
  const problems = [];
  const source = String(body);
  const paragraphs = source.split(/\n\s*\n/);
  for (const paragraph of paragraphs) {
    const sentences = paragraph.split(/\n+|(?<=[.!?])\s+/);
    for (const sentence of sentences) {
      const status = legalityStatus(sentence);
      if (!status) continue;
      const at = source.indexOf(sentence);
      const format = formatIn(sentence) ?? lastFormat(source.slice(Math.max(0, at - 4000), at));
      const formatIndex = oracle.formats.indexOf(format);
      const named = cardsIn(sentence, oracle, deckNames);
      if (!format || formatIndex < 0) {
        if (named.length) problems.push(`${file}: ${named[0].name} legality claim has no format`);
        continue;
      }
      for (const card of named) {
        const code = card.packed[formatIndex] ?? "?";
        if (!codeMatches(status, code)) {
          problems.push(`${file}: ${card.name} is ${status.replace("_", " ")} in ${format} but Scryfall says "${code}"`);
        }
      }
    }
  }
  const every = /\bevery card in ([^.\n]+?) is legal in (standard|pioneer|modern|legacy|vintage|commander|pauper)\b/gi;
  for (const match of String(body).matchAll(every)) {
    const deckName = match[1].trim();
    const format = match[2].toLowerCase();
    const formatIndex = oracle.formats.indexOf(format);
    const deck = Object.values(catalog?.decks ?? {}).find((item) => normalizeName(item.name) === normalizeName(deckName));
    if (!deck) {
      problems.push(`${file}: "every card in ${deckName}" does not name a deck in the catalog`);
      continue;
    }
    const names = [
      ...(deck.mainboard ?? []).map((card) => card.name),
      ...(deck.sideboard ?? []).map((card) => card.name),
      ...(deck.commanders ?? []),
      ...(deck.commander ? [deck.commander] : []),
    ];
    for (const name of names) {
      const card = oracle.byLower.get(normalizeName(name));
      const code = card?.packed?.[formatIndex] ?? "?";
      if (!codeMatches("legal", code)) {
        problems.push(`${file}: ${name} is not legal in ${format} on the Scryfall index (${code})`);
      }
    }
  }
  return problems;
}

function ruleCitations(body) {
  const cites = new Set();
  const text = String(body)
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\$\d+(?:\.\d+)?/g, " ")
    .replace(/\d+(?:\.\d+)?%/g, " ");
  for (const match of text.matchAll(/\brules?\s+(\d{3}(?:\.\d+)?[a-z]?)\b/gi)) cites.add(match[1]);
  for (const match of text.matchAll(/\b(\d{3}\.\d+[a-z]?)\b/g)) {
    if (/^\d{3}\.\d{2}$/.test(match[1])) continue;
    cites.add(match[1]);
  }
  return [...cites];
}

export function rulesProblems({ file, body, rules }) {
  if (!rules?.numbers?.size) return [`${file}: Comprehensive Rules file is missing`];
  const problems = [];
  for (const cite of ruleCitations(body)) {
    if (!rules.numbers.has(cite)) problems.push(`${file}: Comprehensive Rules citation ${cite} is not in the ${rules.effective || "dated"} rules file`);
  }
  return problems;
}

function sourcedNumbers({ claims, catalog, body }) {
  const prices = new Set();
  const ints = new Set();
  const addPrice = (value) => {
    const number = Number(value);
    if (Number.isFinite(number)) prices.add(number.toFixed(2));
  };
  const addInt = (value) => {
    const number = Number(value);
    if (Number.isInteger(number)) ints.add(String(number));
  };
  for (const claim of claims ?? []) {
    const text = String(claim?.text ?? "");
    if (text.startsWith("$")) addPrice(text.slice(1));
    else if (/^\d+$/.test(text)) addInt(text);
  }
  const ids = [...String(body).matchAll(/<DeckBlock\s+id="([^"]+)"/g)].map((match) => match[1]);
  for (const id of ids) {
    const deck = catalog?.decks?.[id];
    if (!deck) continue;
    const analysis = deck.analysis ?? {};
    for (const key of ["total_cost_usd", "basic_land_cost_usd", "top3_cost_usd"]) addPrice(analysis[key]);
    for (const key of ["priced_cards", "land_count", "nonland_count"]) addInt(analysis[key]);
    for (const point of analysis.mana_curve ?? []) addInt(point?.count ?? point?.card_count);
    for (const card of analysis.top_cards ?? []) {
      addPrice(card?.usd);
      addPrice(card?.line_usd);
    }
    for (const card of [...(deck.mainboard ?? []), ...(deck.sideboard ?? [])]) addInt(card?.quantity);
    const goldfish = analysis.goldfish ?? {};
    addInt(goldfish.games);
    addInt(goldfish.seed);
    for (const value of Object.values(analysis.role ?? {})) addInt(value);
  }
  return { prices, ints };
}

function tablesOf(body) {
  const tables = [];
  let current = [];
  for (const line of String(body).split("\n")) {
    if (/^\s*\|/.test(line)) current.push(line);
    else if (current.length) {
      tables.push(current.join("\n"));
      current = [];
    }
  }
  if (current.length) tables.push(current.join("\n"));
  return tables;
}

function tableRows(table) {
  return String(table)
    .split("\n")
    .filter((line) => /^\s*\|/.test(line))
    .map((line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim()));
}

function parsedFaceMana(cost) {
  const symbols = [...String(cost || "").matchAll(/\{([^}]+)\}/g)].map((match) => match[1]);
  if (!symbols.length) return null;
  let total = 0;
  for (const symbol of symbols) {
    if (/^\d+$/.test(symbol)) total += Number(symbol);
    else if (symbol !== "X") total += 1;
  }
  return total;
}

function manaEntries(cardFacts) {
  const entries = [];
  for (const [name, info] of Object.entries(cardFacts?.cards ?? {})) {
    if (info?.cmc != null) entries.push({ name, mv: Number(info.cmc) });
    for (const face of info?.faces ?? []) {
      const mv = parsedFaceMana(face.mana_cost);
      if (face?.name && mv != null) entries.push({ name: face.name, mv });
    }
  }
  entries.sort((left, right) => right.name.length - left.name.length);
  return entries;
}

function namedManaIn(text, entries) {
  const found = [];
  let haystack = String(text);
  const lower = () => haystack.toLowerCase();
  for (const entry of entries) {
    const needle = entry.name.toLowerCase();
    let from = 0;
    const source = lower();
    while (from < source.length) {
      const index = source.indexOf(needle, from);
      if (index < 0) break;
      const end = index + needle.length;
      const before = index === 0 || !/[a-z0-9]/i.test(haystack[index - 1]);
      const after = end >= haystack.length || !/[a-z0-9]/i.test(haystack[end]);
      if (before && after) {
        found.push(entry);
        haystack = `${haystack.slice(0, index)}${" ".repeat(entry.name.length)}${haystack.slice(end)}`;
        break;
      }
      from = index + 1;
    }
  }
  return found;
}

function dataRows(rows) {
  return rows.slice(1).filter((row) => !row.every((cell) => /^:?-+:?$/.test(cell)));
}

function columnIsIntegers(rows, index) {
  return rows.length > 0 && rows.every((row) => /^\d+$/.test(row[index] ?? ""));
}

/**
 * Exact "Mana value" wins. Otherwise the column whose body cells are all
 * integers. A header that only mentions mana value ("At mana value 2 or less")
 * is that column when its own cells are all integers, which keeps count tables
 * on the column they already use. null means the table is not a mana-value
 * table. -1 means it is one and no column could be resolved.
 */
function manaColumnIndex(rows) {
  const header = rows[0];
  const exact = header.findIndex((cell) => /^\s*mana value\s*$/i.test(cell));
  if (exact >= 0) return exact;

  const mentions = [];
  header.forEach((cell, index) => {
    if (/mana value/i.test(cell)) mentions.push(index);
  });
  if (!mentions.length) return null;

  const body = dataRows(rows);
  const width = Math.max(header.length, ...body.map((row) => row.length), 0);
  const integerColumns = [];
  for (let index = 0; index < width; index += 1) {
    if (columnIsIntegers(body, index)) integerColumns.push(index);
  }
  const mentionedIntegers = integerColumns.filter((index) => mentions.includes(index));
  if (mentionedIntegers.length === 1) return mentionedIntegers[0];
  if (integerColumns.length === 1) return integerColumns[0];
  return -1;
}

/** A mana-value cell has to be that row's card, not some other integer on the deck. */
export function manaValueTableProblems({ file, body, cardFacts }) {
  const entries = cardFacts?.cards ? manaEntries(cardFacts) : null;
  const problems = [];
  let reportedMissingFacts = false;
  for (const table of tablesOf(body)) {
    const rows = tableRows(table);
    if (rows.length < 2) continue;
    const manaColumn = manaColumnIndex(rows);
    if (manaColumn === null) continue;
    if (!entries) {
      if (!reportedMissingFacts) {
        problems.push(`${file}: example-card-oracle.json is missing, so mana values cannot be checked`);
        reportedMissingFacts = true;
      }
      continue;
    }
    if (manaColumn < 0) {
      problems.push(`${file}: mana value table has no Mana value column`);
      continue;
    }
    for (const row of rows.slice(1)) {
      if (row.every((cell) => /^:?-+:?$/.test(cell))) continue;
      const cell = row[manaColumn] ?? "";
      if (!/^\d+$/.test(cell)) continue;
      for (const entry of namedManaIn(row.join(" "), entries)) {
        if (String(entry.mv) !== cell) {
          problems.push(`${file}: ${entry.name} mana value is ${entry.mv}, table says ${cell}`);
        }
      }
    }
  }
  return problems;
}

function meaningfulTableHits(table, sourced) {
  const hits = new Set();
  for (const match of table.matchAll(/\$(\d+(?:\.\d+)?)/g)) {
    const formatted = Number(match[1]).toFixed(2);
    if (sourced.prices.has(formatted)) hits.add(`$${formatted}`);
  }
  for (const match of table.matchAll(/\b(\d+)\b/g)) {
    const value = Number(match[1]);
    // Copy counts of 1–4 show up in almost any list and do not make a table sourced.
    if (value >= 1 && value <= 4) continue;
    if (sourced.ints.has(match[1])) hits.add(match[1]);
  }
  return hits;
}

export function dataTableProblems({ file, body, claims, catalog }) {
  const tables = tablesOf(body);
  const sourced = sourcedNumbers({ claims, catalog, body });
  const declared = Array.isArray(claims) && claims.length > 0;
  const backed = tables.some((table) => {
    const hits = meaningfulTableHits(table, sourced);
    if (hits.size >= 2) return true;
    return declared && hits.size >= 1;
  });
  if (!backed) return [`${file}: no table built from a sourced data file`];
  return [];
}

export function sourcedClaimProblems({ file, body, claims }) {
  const problems = [];
  const hasClaims = Array.isArray(claims) && claims.length > 0;
  const hasDeck = /<DeckBlock\s+id="[^"]+"/.test(body);
  if (/\$\d/.test(body) && !hasClaims && !hasDeck) problems.push(`${file}: price claim without a sourced data file`);
  if (/\b(?:is|was|were|been|are)\s+banned\b|\bbanned in\b/i.test(body) && !hasClaims && !hasDeck) {
    problems.push(`${file}: ban claim without a sourced data file`);
  }
  const bestDeck = /\bbest decks?\b/i.test(body);
  const bestCards = /(?<!opponent's )(?<!your )\bbest cards\b/i.test(body);
  if ((bestDeck || bestCards) && !hasClaims) problems.push(`${file}: best-deck claim without a sourced data file`);
  return problems;
}

/**
 * Restated numbers. Sentences that share a numeric literal are compared on
 * content tokens: lowercase, punctuation and the literal removed, and this
 * closed list of restatement words dropped. Jaccard at or above
 * RESTATEMENT_JACCARD, with at least RESTATEMENT_MIN_SHARED_TOKENS in common,
 * is a near-copy. Only the shared literal is masked, so a count that fills a
 * different slot is not a restatement. That catches "DFT cards equals 271",
 * "DFT records cards at 271", and "DFT cards figure is 271". Dates and
 * four-digit years are not the shared literal. Do not lower these.
 */
export const RESTATEMENT_JACCARD = 0.8;
export const RESTATEMENT_MIN_SHARED_TOKENS = 2;
const RESTATEMENT_DROP = new Set([
  "a", "an", "the", "of", "and", "or", "to", "in", "on", "at", "for", "with", "by", "from",
  "is", "are", "was", "were", "be", "been", "being",
  "equals", "equal", "equaling",
  "records", "record", "recorded",
  "figure", "figures",
  "its", "it", "this", "that", "these", "those",
  "has", "have", "had",
]);

/**
 * Set-code subjects. A sentence opens on a set code when its first token is a
 * 3–5 character all-caps code (a letter plus letters or digits) outside the
 * acronym allowlist. More than MAX_SET_CODE_SUBJECTS sentences may not open on
 * the same code. Do not raise this.
 */
export const MAX_SET_CODE_SUBJECTS = 3;
const SET_CODE_ACRONYMS = new Set([
  "MTG", "FAQ", "CMC", "USD", "EDH", "TCG", "API", "JSON", "HTML", "CSS", "RNG", "PDF", "URL",
  "WOTC", "DCI", "WUBRG", "MVP", "PTQ", "RCQ",
]);

/** Public mixed-case names. Internal identifiers such as curvelabel1 are not on this list. */
const MIXED_CASE_ALLOW = new Set(["tcgplayer", "allpricestoday", "manapool"]);
const GLUED_FIELDS = new Set([
  "peroracle", "commonremoval", "fixlands", "fixspells", "curvecards", "spellcommons", "colorsum",
  "preconcount", "modallands", "modalspells", "medianramp", "medianlands", "mediandraw", "medianremoval",
]);
const GLUED_SUFFIX = /^[a-z]{6,}(?:ramp|draw|removal|lands|nonlands|priced|mainboard|changers|price|count)$/;
const FILE_NAME = /^[A-Za-z0-9][\w.-]*\.(?:json|jsonl|mdx|mjs|js|txt|csv|gz)$/i;
const SNAKE = /[A-Za-z0-9]_[A-Za-z0-9]/;
const CAMEL = /[a-z][A-Z]/;

function gateProse(body) {
  return String(body)
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\|.*$/gm, " ")
    .replace(/^#{1,6} .+$/gm, " ");
}

function sentencesOf(body) {
  return gateProse(body)
    .split(/\n+|(?<=[.!?])\s+/)
    .map((sentence) => sentence.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function contentTokens(sentence, literal) {
  const escaped = String(literal).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Mask only the shared literal. Other numbers stay, so "draw is 7 and removal
  // is 9" is not the same sentence as "draw is 9 and removal is 8".
  const masked = sentence
    .replace(/\b20\d{2}-\d{2}-\d{2}\b/g, " ")
    .replace(new RegExp(`\\$${escaped}(?!\\d)|(?<![\\d.])${escaped}(?!\\d)(?!\\.\\d)%?`, "g"), " ")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ");
  return masked.split(/\s+/).filter((token) => token && !RESTATEMENT_DROP.has(token));
}

function numericLiterals(sentence) {
  const stripped = sentence.replace(/\b20\d{2}-\d{2}-\d{2}\b/g, " ").replace(/\+\d+\/\+\d+/g, " ");
  const found = new Set();
  const pattern = /\$(\d{1,3}(?:,\d{3})*(?:\.\d+)?)|(\d{1,3}(?:,\d{3})*(?:\.\d+)?)%|\b(\d{1,3}(?:,\d{3})*(?:\.\d+)?)\b/g;
  for (const match of stripped.matchAll(pattern)) {
    const raw = (match[1] || match[2] || match[3]).replace(/,/g, "");
    if (/^(?:19|20)\d{2}$/.test(raw)) continue;
    found.add(raw);
  }
  return found;
}

function tokenJaccard(left, right) {
  if (!left.length || !right.length) return 0;
  const a = new Set(left);
  const b = new Set(right);
  let shared = 0;
  for (const token of a) if (b.has(token)) shared += 1;
  if (shared < RESTATEMENT_MIN_SHARED_TOKENS) return 0;
  const union = a.size + b.size - shared;
  return union ? shared / union : 0;
}

/** Same number, near-identical sentences. */
export function repeatedNumberProblems({ file, body }) {
  const groups = new Map();
  for (const sentence of sentencesOf(body)) {
    for (const literal of numericLiterals(sentence)) {
      const group = groups.get(literal) ?? [];
      group.push(contentTokens(sentence, literal));
      groups.set(literal, group);
    }
  }
  const problems = [];
  for (const [literal, group] of groups) {
    let worst = 0;
    for (let i = 0; i < group.length; i += 1) {
      for (let j = i + 1; j < group.length; j += 1) {
        worst = Math.max(worst, tokenJaccard(group[i], group[j]));
      }
    }
    if (worst >= RESTATEMENT_JACCARD) {
      problems.push(
        `${file}: number ${literal} is restated in near-identical sentences (Jaccard ${worst.toFixed(3)} >= ${RESTATEMENT_JACCARD})`,
      );
    }
  }
  return problems;
}

function cardAllow(oracle) {
  const allowed = new Set(MIXED_CASE_ALLOW);
  for (const name of oracle?.byLower?.keys() ?? []) {
    allowed.add(String(name).toLowerCase());
    for (const part of String(name).toLowerCase().split(/[^a-z0-9]+/)) {
      if (part) allowed.add(part);
    }
  }
  return allowed;
}

function keywordField(token) {
  if (!/^keyword/i.test(token)) return false;
  const rest = token.slice("keyword".length);
  return /^[A-Za-z0-9]+$/.test(rest) && !/^s$/i.test(rest);
}

function layoutField(token) {
  if (!/^layout/i.test(token)) return false;
  const rest = token.slice("layout".length);
  return /^[A-Za-z0-9]+$/.test(rest) && !/^s$/i.test(rest);
}

function internalToken(token) {
  if (FILE_NAME.test(token)) return true;
  if (SNAKE.test(token) || CAMEL.test(token)) return true;
  if (/^curvelabel\d+$/i.test(token) || /^curve\d+$/i.test(token)) return true;
  if (keywordField(token) || layoutField(token)) return true;
  const lower = token.toLowerCase();
  if (GLUED_FIELDS.has(lower) || GLUED_SUFFIX.test(lower) || /^[a-z]{5,}\d+$/.test(lower)) return true;
  return false;
}

/**
 * camelCase, snake_case, glued field names, and file names in prose.
 * Real card names and MIXED_CASE_ALLOW (TCGplayer, AllPricesToday, ManaPool) stay.
 */
export function internalTokenProblems({ file, body, oracle }) {
  const allowed = cardAllow(oracle);
  const problems = [];
  const seen = new Set();
  const prose = gateProse(body);
  const push = (token) => {
    if (!token || seen.has(token) || allowed.has(token.toLowerCase())) return;
    seen.add(token);
    problems.push(`${file}: internal token in prose: ${token}`);
  };
  for (const match of prose.matchAll(/\b[\w.-]+\.(?:json|jsonl|mdx|mjs|js|txt|csv|gz)\b/gi)) push(match[0]);
  for (const token of prose.split(/[^\w]+/)) {
    if (token.length < 3 || allowed.has(token.toLowerCase())) continue;
    if (!internalToken(token)) continue;
    push(token);
  }
  return problems;
}

function setCodeSubject(sentence) {
  const cleaned = sentence.replace(/^[-*\d.)\s"'(]+/, "");
  const match = cleaned.match(/^([A-Z0-9]{3,5})\b/);
  if (!match) return null;
  const code = match[1];
  if (!/[A-Z]/.test(code) || code !== code.toUpperCase()) return null;
  if (SET_CODE_ACRONYMS.has(code)) return null;
  return code;
}

/** Too many sentences that open on the same set code. */
export function setCodeSubjectProblems({ file, body }) {
  const counts = new Map();
  for (const sentence of sentencesOf(body)) {
    const code = setCodeSubject(sentence);
    if (!code) continue;
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  const problems = [];
  for (const [code, count] of [...counts.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    if (count > MAX_SET_CODE_SUBJECTS) {
      problems.push(`${file}: ${count} sentences begin with set code ${code} (max ${MAX_SET_CODE_SUBJECTS})`);
    }
  }
  return problems;
}

export function proseGateProblems({ file, body, oracle }) {
  return [
    ...repeatedNumberProblems({ file, body }),
    ...internalTokenProblems({ file, body, oracle }),
    ...setCodeSubjectProblems({ file, body }),
  ];
}

const NUMBER_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

function ruleBody(text, id) {
  const lines = String(text || "").split(/\n/);
  const start = lines.findIndex((line) => line.startsWith(`${id} `) || line.startsWith(`${id}\t`));
  if (start < 0) return "";
  const chunk = [lines[start]];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^\d{3}(?:\.\d+)?[a-z]?\b/.test(lines[i])) break;
    chunk.push(lines[i]);
  }
  return chunk.join("\n");
}

function numbersInQuote(quote) {
  const found = new Set();
  for (const match of String(quote).matchAll(/\d+/g)) found.add(Number(match[0]));
  for (const match of String(quote).toLowerCase().matchAll(/\b(zero|one|two|three|four|five|six|seven|eight|nine|ten)\b/g)) {
    found.add(NUMBER_WORDS[match[1]]);
  }
  return found;
}

/** Each rules-fact value is the number in its cited rule or oracle text. */
export function rulesFactProblems({ rulesFacts, rules, oracleCards }) {
  if (!rulesFacts?.sources) return ["rules-facts.json is missing"];
  const rows = Object.entries(rulesFacts.sources);
  if (!rows.length) return ["rules-facts.json has no sourced numbers"];
  const problems = [];
  for (const [factPath, row] of rows) {
    const quote = String(row.quote || "");
    const label = `rules.${factPath}`;
    if (!quote) {
      problems.push(`${label} has no quote`);
      continue;
    }
    if (row.type === "rule") {
      const body = ruleBody(rules?.text, row.id);
      if (!rules?.numbers?.has(row.id)) {
        problems.push(`${label} cites ${row.id}, which is not in the pinned Comprehensive Rules`);
      } else if (!body.toLowerCase().includes(quote.toLowerCase())) {
        problems.push(`${label} quote is not in rule ${row.id}`);
      }
    } else if (row.type === "oracle") {
      const card = oracleCards?.cards?.[row.card];
      const text = card?.oracle_text || "";
      if (!card) problems.push(`${label} cites ${row.card}, which is not in the pinned oracle extract`);
      else if (!text.toLowerCase().includes(quote.toLowerCase())) {
        problems.push(`${label} quote is not in ${row.card}'s oracle text`);
      }
    } else {
      problems.push(`${label} has no rule or oracle source`);
    }
    if (!numbersInQuote(quote).has(row.value)) {
      problems.push(`${label} value ${row.value} is not the number in its quote`);
    }
  }
  return problems;
}

export function reviewGateProblems({ file, body, oracle, rules, catalog, deckNames, claims, cardFacts, facts = null }) {
  const problems = [];
  const words = wordCount(body);
  if (words < MIN_REVIEWED_WORDS) problems.push(`${file}: ${words} words (reviewed guides need at least ${MIN_REVIEWED_WORDS})`);
  for (const name of unresolvedCardNames(body, oracle, deckNames)) {
    problems.push(`${file}: card name not in the Scryfall index: ${name}`);
  }
  problems.push(...legalityProblems({ file, body, oracle, deckNames, catalog }));
  problems.push(...rulesProblems({ file, body, rules }));
  problems.push(...sourcedClaimProblems({ file, body, claims }));
  problems.push(...dataTableProblems({ file, body, claims, catalog }));
  problems.push(...manaValueTableProblems({ file, body, cardFacts }));
  problems.push(...proseGateProblems({ file, body, oracle }));
  if (Array.isArray(claims) && claims.length && facts) {
    problems.push(...nounKindProblems({ file, body, claims, facts }));
  }
  return problems;
}

/** Pairwise outline failures. Shared headings are included. */
export function outlineGateProblems(posts) {
  return similarityProblems(posts).filter((line) => line.includes("section outline"));
}


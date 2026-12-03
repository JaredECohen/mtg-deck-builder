// Noun-kind check for numeric claims.
// A claim may bind a number only to a fact that measures the words next to it.
// Keyword paths name the keyword. A list index is not a name.
// No model is called.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const COLOR_WORDS = ["white", "blue", "black", "red", "green", "multicolor", "colorless"];

const LAYOUT_PHRASES = [
  ["class layout", "class"],
  ["classes", "class"],
  ["ordinary-layout", "normal"],
  ["ordinary layout", "normal"],
  ["normal layout", "normal"],
  ["adventure layout", "adventure"],
  ["adventures", "adventure"],
  ["saga layout", "saga"],
  ["sagas", "saga"],
  ["transform layout", "transform"],
  ["mutate layout", "mutate"],
  ["mutates", "mutate"],
  ["modal dfc", "modal_dfc"],
  ["modal double-faced", "modal_dfc"],
  ["case layout", "case"],
  ["split layout", "split"],
];

function norm(text) {
  return String(text)
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[-]+/g, " ")
    .replace(/\s+/g, " ");
}

function findPhrase(haystack, phrase) {
  const source = norm(haystack);
  const needle = norm(phrase);
  if (!needle) return -1;
  return source.indexOf(needle);
}

export function spansOf(haystack, needle) {
  const positions = [];
  const text = String(haystack);
  const raw = String(needle);
  if (!raw) return positions;
  if (raw.startsWith("$") || raw.endsWith("%")) {
    let from = 0;
    while (from <= text.length) {
      const index = text.indexOf(raw, from);
      if (index < 0) break;
      positions.push(index);
      from = index + raw.length;
    }
    return positions;
  }
  const escaped = raw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const word = /[a-z]/i.test(raw) ? "(?![a-z])" : "";
  const re = new RegExp(`(?<![\\d.a-z])${escaped}(?!\\d)(?!\\.\\d)${word}`, "gi");
  for (const match of text.matchAll(re)) positions.push(match.index);
  return positions;
}

function cellsOf(line) {
  return String(line)
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function cellIndexAt(line, index) {
  let cursor = 0;
  const parts = String(line).split("|");
  for (let i = 0; i < parts.length; i += 1) {
    const start = cursor;
    const end = cursor + parts[i].length;
    if (index >= start && index < end) {
      // Leading and trailing empties from the outer pipes are not cells.
      const cell = i === 0 || i === parts.length - 1 ? null : i - 1;
      return cell;
    }
    cursor = end + 1;
  }
  return null;
}

function headerBefore(body, row) {
  const trimmed = row.trim();
  const at = String(body).indexOf(trimmed);
  if (at < 0) return null;
  const lines = String(body).slice(0, at).split("\n");
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (/^\s*\|?\s*:?-{3,}/.test(lines[i])) {
      const header = lines[i - 1];
      return header && /^\s*\|/.test(header) ? cellsOf(header) : null;
    }
    if (!/^\s*\|/.test(lines[i]) && lines[i].trim()) return null;
  }
  return null;
}

export function sentenceBounds(text, index) {
  let start = 0;
  for (const breakAt of [text.lastIndexOf("\n", index - 1), text.lastIndexOf(". ", index - 1)]) {
    if (breakAt >= start) start = breakAt < 0 ? start : breakAt + 1;
  }
  let end = text.length;
  const lineEnd = text.indexOf("\n", index);
  const sentenceEnd = text.indexOf(". ", index);
  if (lineEnd >= 0) end = Math.min(end, lineEnd);
  if (sentenceEnd >= 0) end = Math.min(end, sentenceEnd + 1);
  return { start, end, sentence: text.slice(start, end) };
}

function keywordNames(facts, setCode) {
  const counts = facts?.sets?.[setCode]?.keyword_counts;
  if (!counts) return [];
  return Object.keys(counts).sort((left, right) => right.length - left.length);
}

function deckRecords(facts) {
  return Object.entries(facts?.decks ?? {}).map(([id, deck]) => ({
    id,
    name: deck?.name || id,
  }));
}

const DECK_STOP = new Set([
  "white", "blue", "black", "green", "red", "colorless",
  "deck", "list", "cards", "card", "draw", "ramp", "removal", "land", "lands",
  "mana", "median", "mainboard", "census", "count", "call",
]);
const SHORT_DECK_ALIASES = new Set(["burn", "dimir", "gruul"]);
const FUNCTION_WORDS = new Set(["of", "the", "and", "a", "an", "in", "on", "for", "to", "with", "from", "by", "at", "its"]);

function namedDecksIn(text, decks) {
  const ordered = [...decks].sort((left, right) => String(right.name || "").length - String(left.name || "").length);
  const haystack = String(text);
  const lower = haystack.toLowerCase();
  const names = [];
  const taken = [];
  for (const deck of ordered) {
    const needle = String(deck.name || "").toLowerCase();
    if (needle.length < 4) continue;
    let from = 0;
    while (from < lower.length) {
      const index = lower.indexOf(needle, from);
      if (index < 0) break;
      const end = index + needle.length;
      const beforeOk = index === 0 || !/[A-Za-z0-9]/.test(haystack[index - 1]);
      const afterOk = end >= haystack.length || !/[A-Za-z0-9]/.test(haystack[end]);
      const overlaps = taken.some(([start, stop]) => index < stop && end > start);
      if (beforeOk && afterOk && !overlaps) {
        taken.push([index, end]);
        if (!names.includes(deck.name)) names.push(deck.name);
        break;
      }
      from = index + 1;
    }
  }
  return names;
}

function hostSentence(hints, fragment) {
  const body = String(hints.body || "");
  const needle = String(fragment || "");
  const at = needle && body.includes(needle) ? body.indexOf(needle) : -1;
  const source = at >= 0 ? body : needle;
  const origin = at >= 0 ? at : 0;
  let start = 0;
  for (const breakAt of [source.lastIndexOf("\n", origin - 1), source.lastIndexOf(". ", origin - 1)]) {
    if (breakAt + 1 > start) start = breakAt + 1;
  }
  let end = source.length;
  const lineEnd = source.indexOf("\n", origin);
  const sentenceEnd = source.indexOf(". ", origin);
  if (lineEnd >= 0) end = Math.min(end, lineEnd);
  if (sentenceEnd >= 0) end = Math.min(end, sentenceEnd + 1);
  return source.slice(start, end);
}

function contextDecks(hints, fragment) {
  const sentence = hostSentence(hints, fragment);
  const inSentence = namedDecksIn(sentence, hints.decks || []);
  if (inSentence.length) return inSentence;
  const body = String(hints.body || "");
  const at = body.indexOf(String(fragment || ""));
  if (at < 0) return [];
  const paraStart = Math.max(body.lastIndexOf("\n\n", at), body.lastIndexOf("\n#", at), 0);
  return namedDecksIn(body.slice(paraStart, at + String(fragment || "").length), hints.decks || []);
}

function subjectDecks(before, decks, lookback = 80) {
  const window = String(before).slice(Math.max(0, String(before).length - lookback));
  let best = null;
  for (const deck of decks) {
    const parts = String(deck.name || "").split(/\s+/).filter(Boolean);
    for (let size = Math.min(parts.length, 4); size >= 1; size -= 1) {
      for (let start = 0; start + size <= parts.length; start += 1) {
        const phrase = parts.slice(start, start + size).join(" ");
        if (phrase.length < 4 || DECK_STOP.has(phrase.toLowerCase())) continue;
        const lastWord = parts[parts.length - 1];
        if (size === 1 && phrase !== lastWord && !SHORT_DECK_ALIASES.has(phrase.toLowerCase())) continue;
        if (size === 1 && phrase.length < 5 && !SHORT_DECK_ALIASES.has(phrase.toLowerCase())) continue;
        if (parts.slice(start, start + size).every((word) => FUNCTION_WORDS.has(word.toLowerCase()))) continue;
        const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const matches = [...window.matchAll(new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, "gi"))];
        const usable = matches.filter((match) => /[A-Z]/.test(window[match.index] || ""));
        if (!usable.length) continue;
        const match = usable[usable.length - 1];
        const end = match.index + phrase.length;
        if (!best || end > best.end || (end === best.end && phrase.length > best.length)) {
          best = { end, length: phrase.length, names: [deck.name] };
        } else if (end === best.end && phrase.length === best.length && !best.names.includes(deck.name)) {
          best.names.push(deck.name);
        }
      }
    }
  }
  return best?.names || [];
}

function deckAfter(after, decks) {
  const window = String(after).replace(/^\s*\d+\s*/, "").slice(0, 48);
  return subjectDecks(` ${window}`, decks, window.length + 1);
}

function carriedDeck(body, sentence, decks) {
  if (!body || !sentence || body === sentence) return [];
  const at = String(body).indexOf(sentence);
  if (at <= 0) return [];
  const prior = String(body).slice(Math.max(0, at - 800), at);
  const heading = prior.lastIndexOf("\n#");
  const window = heading >= 0 ? prior.slice(heading) : prior;
  return subjectDecks(window, decks, window.length);
}

function paragraphDecks(body, sentence, decks) {
  if (!body || !sentence) return [];
  const at = String(body).indexOf(sentence);
  if (at < 0) return [];
  const start = String(body).lastIndexOf("\n", at);
  const end = String(body).indexOf("\n", at + sentence.length);
  const paragraph = String(body).slice(start + 1, end < 0 ? undefined : end);
  const names = [];
  const window = paragraph;
  for (const deck of decks) {
    if (new RegExp(`(?<![A-Za-z0-9])${String(deck.name).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![A-Za-z0-9])`).test(window)) {
      names.push(deck.name);
    }
  }
  return names;
}

function attachDeck(noun, text, index, hints, sentence) {
  if (!noun || !["deck_lands", "deck_ramp", "deck_draw", "deck_removal", "deck_curve"].includes(noun.kind)) return noun;
  if (noun.decks?.length) return noun;
  if (/\bagainst\b|land deck/i.test(sentence)) {
    const compared = paragraphDecks(hints.body, sentence, hints.decks || []);
    if (compared.length) return { ...noun, decks: compared };
  }
  const local = subjectDecks(text.slice(Math.max(0, index - 90), index + 1), hints.decks || []);
  if (local.length) return { ...noun, decks: local };
  const carried = carriedDeck(hints.body, sentence, hints.decks || []);
  return carried.length ? { ...noun, decks: carried } : noun;
}

function metricWord(text) {
  const plain = String(text).replace(/\[[^\]]*\]\([^)]*\)/g, " ").replace(/\/[A-Za-z0-9_./-]+/g, " ");
  const found = closestMetric(norm(plain));
  return found === "land" ? "lands" : found;
}

function metricBeforeSentence(body, sentence) {
  if (!body || !sentence) return null;
  const at = String(body).indexOf(sentence);
  if (at <= 0) return null;
  const prior = String(body).slice(Math.max(0, at - 280), at);
  const pieces = prior.split(/(?<=[.!?])\s+/);
  return metricWord(pieces[pieces.length - 1] || prior);
}

function uniqueAliases(decks) {
  const counts = new Map();
  for (const deck of decks) {
    for (const part of deck.name.split(/\s+/)) {
      if (part.length < 5) continue;
      const key = part.toLowerCase();
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const aliases = [];
  for (const deck of decks) {
    const parts = deck.name.split(/\s+/);
    const last = parts[parts.length - 1];
    if (last && last.length >= 5 && counts.get(last.toLowerCase()) === 1) {
      aliases.push({ alias: last, name: deck.name, id: deck.id });
    }
  }
  return aliases.sort((left, right) => right.alias.length - left.alias.length);
}

function push(list, item) {
  if (item) list.push(item);
}

function nearestDeck(context, index, decks, aliases) {
  const bounds = sentenceBounds(context, index);
  const windowStart = bounds.start;
  const windowEnd = bounds.end;
  const slice = context.slice(windowStart, windowEnd);
  const found = [];
  for (const deck of decks) {
    const hit = closestPhrase(slice, deck.name, index - windowStart);
    if (hit) found.push({ name: deck.name, id: deck.id, at: windowStart + hit.at, length: deck.name.length });
  }
  if (!found.length) {
    for (const alias of aliases) {
      const hit = closestPhrase(slice, alias.alias, index - windowStart);
      if (hit && hit.distance <= 40) found.push({ name: alias.name, id: alias.id, at: windowStart + hit.at, length: alias.alias.length });
    }
  }
  const comparison = slice.search(/\b(than|against)\b/i);
  const numberAt = index - windowStart;
  const besideNumber = comparison < 0 ? found : found.filter((item) => {
    const deckAt = item.at - windowStart;
    if (numberAt < comparison && deckAt > comparison) return false;
    if (numberAt > comparison && deckAt < comparison) return false;
    return true;
  });
  besideNumber.sort((left, right) => Math.abs(left.at - index) - Math.abs(right.at - index) || right.length - left.length);
  return besideNumber.map((item) => ({ name: item.name, id: item.id }));
}

function labelNoun(label, keywords) {
  const text = String(label || "").trim();
  const lowered = norm(text);
  if (!text) return null;
  if (/^commons?$/.test(lowered)) return { kind: "commons", phrase: text };
  if (/^uncommons?$/.test(lowered)) return { kind: "uncommons", phrase: text };
  if (/^rares?$/.test(lowered)) return { kind: "rares", phrase: text };
  if (/^mythics?$/.test(lowered)) return { kind: "mythics", phrase: text };
  if (lowered === "special") return { kind: "special", phrase: text };
  for (const color of COLOR_WORDS) {
    if (lowered === color) return { kind: "color", name: color, phrase: text };
  }
  if (/^fixing lands?$/.test(lowered) || lowered === "fixing land") return { kind: "fixing_lands", phrase: text };
  if (/^fixing spells?$/.test(lowered)) return { kind: "fixing_spells", phrase: text };
  if (lowered === "basics" || lowered === "basic lands") return { kind: "basics", phrase: text };
  for (const [phrase, name] of LAYOUT_PHRASES) {
    if (lowered === norm(phrase) || lowered.includes(norm(phrase))) return { kind: "layout", name, phrase: text };
  }
  if (lowered === "class" || lowered.endsWith(" class")) return { kind: "layout", name: "class", phrase: text };
  for (const name of keywords) {
    if (norm(text) === norm(name)) return { kind: "keyword", name, phrase: text };
  }
  for (const name of keywords) {
    if (norm(text).includes(norm(name))) return { kind: "keyword", name, phrase: text };
  }
  return { kind: "label", phrase: text };
}

function quartileStat(head) {
  if (head === "median") return "median";
  if (head === "low") return "min";
  if (head === "high") return "max";
  if (/lower quartile/.test(head)) return "p25";
  if (/upper quartile/.test(head)) return "p75";
  if (head === "mean") return "mean";
  return null;
}

function hyperBucket(body, line) {
  const at = String(body || "").indexOf(String(line).trim());
  const prior = at >= 0 ? String(body).slice(0, at) : "";
  const heads = [...prior.matchAll(/^## (.+)$/gm)];
  const heading = (heads.length ? heads[heads.length - 1][1] : "").toLowerCase();
  if (heading.includes("constructed")) return "constructed60";
  if (heading.includes("commander")) return "commander99";
  return "";
}

function tableNoun({ context, index, body, keywords }) {
  const lineStart = context.lastIndexOf("\n", index - 1) + 1;
  const lineEndBreak = context.indexOf("\n", index);
  const line = context.slice(lineStart, lineEndBreak < 0 ? context.length : lineEndBreak);
  if (!/^\s*\|/.test(line)) return null;
  const local = index - lineStart;
  const cell = cellIndexAt(line, local);
  if (cell == null || cell < 0) return null;
  const row = cellsOf(line);
  const header = headerBefore(body || context, line);
  const head = norm(header?.[cell] || "");
  const card = row[0] && !/^\$?\d/.test(row[0]) ? row[0] : null;
  if (header) {
    const head = norm(header[cell] || "");
    const decks = card ? [card] : [];
    if (/^lands?$/.test(head)) return { kind: "deck_lands", decks, phrase: header[cell] };
    if (head === "ramp") return { kind: "deck_ramp", decks, phrase: header[cell] };
    if (head === "draw") return { kind: "deck_draw", decks, phrase: header[cell] };
    if (head === "removal") return { kind: "deck_removal", decks, phrase: header[cell] };
    if (/one[- ]drops?/.test(head)) return { kind: "deck_curve", mv: "1", decks, phrase: header[cell] };
    if (/sum|price/.test(head)) return { kind: "price", decks, phrase: header[cell] };
    if (head === "precons" || head === "decks") return { kind: "card_precons", card, phrase: card || header[cell] };
    const typeName = {
      creature: "creature",
      planeswalker: "planeswalker",
      instant: "instant",
      sorcery: "sorcery",
      enchantment: "enchantment",
      artifact: "artifact",
    }[norm(row[0] || "")];
    if (typeName && cell > 0) {
      if (head === "median") return { kind: "type_mix", name: typeName, stat: "median", phrase: row[0] };
      if (head === "high") return { kind: "type_mix", name: typeName, stat: "max", phrase: row[0] };
    }
    const band = {
      colorless: "0",
      "mono color": "1",
      pair: "2",
      trio: "3",
      quad: "4",
      wubrg: "5",
    }[norm(row[0] || "")];
    if (band && head === "groups" && cell > 0) return { kind: "color_width", name: band, phrase: row[0] };
    const rowMetric = /^land/.test(norm(row[0] || "")) ? "lands" : /^(ramp|draw|removal)$/.test(norm(row[0] || "")) ? norm(row[0]) : null;
    if (rowMetric) {
      if (head === "median") return { kind: "median", metric: rowMetric, phrase: header[cell] };
      if (head === "low") return { kind: "stat", metric: rowMetric, stat: "min", phrase: header[cell] };
      if (head === "high") return { kind: "stat", metric: rowMetric, stat: "max", phrase: header[cell] };
      if (/lower quartile/.test(head)) return { kind: "stat", metric: rowMetric, stat: "p25", phrase: header[cell] };
      if (/upper quartile/.test(head)) return { kind: "stat", metric: rowMetric, stat: "p75", phrase: header[cell] };
      if (head === "mean") return { kind: "stat", metric: rowMetric, stat: "mean", phrase: header[cell] };
    }
  }
  if (card && row.some((item) => item.startsWith("$"))) {
    const priced = row.findIndex((item) => item.startsWith("$"));
    if (cell === priced) return { kind: "price", card, phrase: card };
    if (/^\d/.test(row[cell] || "")) return { kind: "card_precons", card, phrase: card };
  }
  if (header && /mana value/.test(norm(header[0] || "")) && /^\d+$/.test(row[0] || "")) {
    if (cell === 0) return { kind: "curve_label", mv: row[0], phrase: header[0] };
    if (/spell|card/.test(head)) return { kind: "curve", mv: row[0], scope: "set", phrase: header[cell] || "spells" };
    const bucketStat = quartileStat(norm(header[cell] || ""));
    if (bucketStat && /^mana value$/.test(norm(header[0] || ""))) {
      return { kind: "curve_bucket", mv: row[0], stat: bucketStat, phrase: header[cell] };
    }
  }
  if (header && /average mana value/.test(norm(row[0] || ""))) {
    const averageStat = quartileStat(norm(header[cell] || ""));
    if (averageStat) return { kind: "average_mv", stat: averageStat, phrase: header[cell] };
  }
  if (header && /lands in the deck/.test(norm(header[0] || "")) && /^\d+$/.test(row[0] || "")) {
    const bucket = hyperBucket(body || context, line);
    const lands = row[0];
    if (cell === 0) return { kind: "hyper_lands", bucket, lands, phrase: header[0] };
    const label = norm(header[cell] || "");
    const exact = label.match(/^exactly (\d+)$/);
    if (exact) return { kind: "hyper_exact", bucket, lands, hand: exact[1], phrase: header[cell] };
    if (label.startsWith("keepable")) return { kind: "hyper_keep", bucket, lands, phrase: header[cell] };
  }
  if (cell > 0) {
    const labeled = labelNoun(row[0], keywords);
    if (labeled && labeled.kind !== "label") return labeled;
  }
  return null;
}

function closestPhrase(haystack, phrase, index) {
  const source = haystack.toLowerCase().replace(/[’‘]/g, "'");
  const forms = [phrase.toLowerCase(), phrase.toLowerCase().replace(/-/g, " "), phrase.toLowerCase().replace(/ /g, "-")];
  let best = null;
  for (const form of forms) {
    const needle = form.replace(/[’‘]/g, "'");
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, "g");
    for (const match of source.matchAll(re)) {
      const distance = Math.min(Math.abs(match.index - index), Math.abs(match.index + needle.length - index));
      if (!best || distance < best.distance) best = { at: match.index, distance };
    }
  }
  return best;
}

function phraseGap(at, phraseLength, index, numberLength) {
  const phraseEnd = at + phraseLength;
  const numberEnd = index + numberLength;
  if (phraseEnd <= index) return index - phraseEnd;
  if (at >= numberEnd) return at - numberEnd;
  return 0;
}

function addPhrase(found, context, index, phrase, noun, specificity, numberLength) {
  const hit = closestPhrase(context, phrase, index);
  if (!hit) return;
  const distance = phraseGap(hit.at, phrase.length, index, numberLength);
  if (distance > 16) return;
  const numberEnd = index + numberLength;
  const after = hit.at >= numberEnd;
  if (after && noun.kind === "keyword" && distance > 1) return;
  if (after && ["commons", "uncommons", "rares", "mythics", "special", "color"].includes(noun.kind) && distance > 2) return;
  found.push({ ...noun, phrase, specificity, distance });
}

/**
 * The words that tell what a number is counting, at one occurrence.
 * `index` is the start of the number inside `context`.
 */
function medianMetric(sentence, numberAt = sentence.length) {
  const lowered = sentence.toLowerCase();
  let best = null;
  for (const match of lowered.matchAll(/median/g)) {
    const dist = Math.abs(match.index - numberAt);
    if (!best || dist < best.dist) best = { index: match.index, dist };
  }
  if (!best) return null;
  const window = lowered.slice(best.index, Math.max(best.index, numberAt));
  if (/\bremoval\b/.test(window)) return "removal";
  if (/\bramp\b/.test(window)) return "ramp";
  if (/\bdraw\b/.test(window)) return "draw";
  if (/\bland/.test(window)) return "lands";
  return null;
}

/**
 * A number whose words already name the fact: "mana value 4 has 29",
 * "Black is 36", "outside-booster count is 0", "22 discover".
 */
function structuralNoun(text, index, sentence, hints) {
  const before = text.slice(Math.max(0, index - 72), index);
  const number = (text.slice(index).match(/^\d+/) || [""])[0];
  const after = text.slice(index + number.length);
  const keywords = hints.keywords || [];
  const deckNames = hints.deckNames || [];

  const rarityWord = (word) => {
    const lowered = word.toLowerCase();
    if (lowered.startsWith("uncommon")) return "uncommons";
    if (lowered.startsWith("common")) return "commons";
    if (lowered.startsWith("rare")) return "rares";
    return "mythics";
  };
  const rarityBefore = before.match(/\b(commons?|uncommons?|rares?|mythics?)\s+are\s+$/i)
    || before.match(/(?:^|[,;]\s*)(commons?|uncommons?|rares?|mythics?)\s+$/i);
  if (rarityBefore) return { kind: rarityWord(rarityBefore[1]), phrase: rarityBefore[1] };

  const floorAfter = after.match(/^(?:\s+\S+){0,4}\s+land on the (upgraded|optimized|core) floor\b/i);
  if (floorAfter) {
    const bracket = floorAfter[1].toLowerCase() === "optimized" ? "4" : floorAfter[1].toLowerCase() === "upgraded" ? "3" : "2";
    return { kind: "bracket", bracket, phrase: `${floorAfter[1].toLowerCase()} floor` };
  }

  if (/^-cards?\s+census\b/i.test(after)) return { kind: "cards", phrase: "cards" };
  if (/\bclasses\s+are(?:\s+the\s+other)?\s+$/i.test(before)) return { kind: "layout", name: "class", phrase: "classes" };
  if (/\bomens\s+are\s+$/i.test(before)) return { kind: "layout", name: "adventure", phrase: "omens" };
  if (/\bcommons account for\s+$/i.test(before)) return { kind: "removal_commons", phrase: "commons" };
  if (/\bdraw count of\s+$/i.test(before) && !/\bmedian draw count of\s+$/i.test(before)) {
    return { kind: "extreme", metric: "draw", phrase: "draw count" };
  }
  if (/\bdraw count is\s+$/i.test(before) && !/\bmedian draw count is\s+$/i.test(before)) {
    return { kind: "deck_draw", phrase: "draw count", decks: deckNames };
  }
  const atManaValue = after.match(/^\s+at mana value\s+(\d+)\b/i);
  if (atManaValue) return { kind: "curve", mv: atManaValue[1], scope: "set", phrase: `at mana value ${atManaValue[1]}` };
  if (/^\s+of them are modal double-faced\b/i.test(after)) return { kind: "layout", name: "modal_dfc", phrase: "modal double-faced" };
  if (/^\s+companions\b/i.test(after)) return { kind: "keyword", name: "Companion", phrase: "companions" };
  if (/^\s+cases\b/i.test(after)) return { kind: "layout", name: "case", phrase: "cases" };
  if (/^\s+non-booster\b/i.test(after)) return { kind: "outside", phrase: "non-booster" };
  if (/mono colors sit (?:from|between)\s+$/i.test(before) || (/mono colors/.test(norm(sentence)) && (/from\s+\d+\s+to\s+$/i.test(before) || /between\s+\d+\s+and\s+$/i.test(before)))) {
    return { kind: "color", phrase: "mono color range", monoRange: true };
  }
  if (/The sheet is\s+$/i.test(before) && !/on the sheet is\s+$/i.test(before) && /^\s+cards\b/i.test(after)) {
    return { kind: "cards", phrase: "sheet" };
  }
  if (/^\s+cards in the top mana-value bucket\b/i.test(after)) {
    return { kind: "deck_curve", phrase: "top mana-value bucket", decks: deckNames };
  }
  if (/^-land row\b/i.test(after)) {
    const bucket = hyperBucket(hints.body || text, sentence) || "constructed60";
    return { kind: "hyper_lands", bucket, lands: number, phrase: "land row" };
  }
  if (/^-lands?\b/i.test(after)) return { kind: "deck_lands", phrase: "lands", decks: deckNames };
  if (/\bland counts run from\b/i.test(sentence)) {
    const named = namedDecksIn(String(after).split(/\bto\b/i)[0], hints.decks || []);
    if (named.length) return { kind: "deck_lands", phrase: "land count", decks: named };
  }
  if (/^\s+on\b/i.test(after)) {
    const head = String(after).replace(/^\s+on\s+/i, "").split(/[,.]/)[0];
    const named = namedDecksIn(head, hints.decks || []);
    const metric = metricWord(sentence.slice(0, index));
    const kind = { lands: "deck_lands", ramp: "deck_ramp", draw: "deck_draw", removal: "deck_removal" }[metric];
    if (named.length && kind) return { kind, phrase: metric, decks: named };
  }
  if (/^the\s+$/i.test(before) && /same (ramp|draw|removal|land) rule/i.test(sentence)) {
    const metric = sentence.match(/same (ramp|draw|removal|land) rule/i)[1].toLowerCase();
    const kind = { ramp: "deck_ramp", draw: "deck_draw", removal: "deck_removal", land: "deck_lands" }[metric];
    return { kind, phrase: `${metric} rule`, decks: deckNames };
  }
  if (/is at\s+$/i.test(before)) {
    const named = subjectDecks(before, hints.decks || []);
    const metric = metricBeforeSentence(hints.body, sentence);
    const kind = { lands: "deck_lands", ramp: "deck_ramp", draw: "deck_draw", removal: "deck_removal" }[metric];
    if (named.length && kind) return { kind, phrase: metric, decks: named };
  }
  const counted = before.match(/\b(draws|removes|ramps|plays)\s+$/i);
  if (counted) {
    const word = counted[1].toLowerCase();
    const decks = subjectDecks(before, hints.decks || []);
    const noun = { phrase: word, decks, strict: true };
    if (word === "draws") return { ...noun, kind: "deck_draw" };
    if (word === "removes") return { ...noun, kind: "deck_removal" };
    if (word === "ramps") return { ...noun, kind: "deck_ramp" };
    return { ...noun, kind: "deck_lands" };
  }
  if (/^\s+commons and uncommons\b/i.test(after)) return { kind: "curve_cards", phrase: "commons and uncommons" };
  if (/^\s+uncommon modal\b/i.test(after)) return { kind: "modal_spells", phrase: "uncommon modal" };
  if (/^\s+of the\s+\d+\s+modal\b/i.test(after) || /^\s+(?:modal cards )?that are lands on both faces\b/i.test(after) || /^\s+of them are lands on both faces\b/i.test(after)) {
    return { kind: "modal_lands", phrase: "lands on both faces" };
  }
  const ofMv = after.match(/^\s+spells of mana value\s+(\d+)\b/i);
  if (ofMv) return { kind: "curve", mv: ofMv[1], scope: "set", phrase: "spells", decks: deckNames };
  if (/-card\b/i.test(after.slice(0, 6))) {
    const named = [...keywords].sort((left, right) => right.length - left.length).find((name) => before.toLowerCase().includes(name.toLowerCase()));
    if (named) return { kind: "keyword", name: named, phrase: named };
  }

  if (/mana value\s+$/i.test(before) || /at mana value\s+$/i.test(before)) {
    return { kind: "curve_label", mv: number, phrase: "mana value", decks: namedDecksIn(sentence, hints.decks || []) };
  }
  const hasCount = before.match(/mana value\s+(\d+)\s+(?:still\s+)?has\s+$/i);
  if (hasCount) return { kind: "curve", mv: hasCount[1], scope: "set", phrase: `mana value ${hasCount[1]}` };
  const colonCount = before.match(/mana value\s+(\d+):\s+$/i);
  if (colonCount) return { kind: "curve", mv: colonCount[1], scope: "set", phrase: "spells", decks: deckNames };
  if (/column is\s+$/i.test(before)) {
    const mv = sentence.match(/(\d+)\s+column/i)?.[1];
    if (mv) return { kind: "curve", mv, scope: "set", phrase: "spells" };
  }
  if (/^[-–]drop\b/i.test(after)) return { kind: "curve_label", mv: number, phrase: "drop" };
  if (/exactly\s+$/i.test(before) && /^\s+column\b/i.test(after)) return { kind: "hyper_hand", hand: number, phrase: "exactly" };
  if (/^\s+column\b/i.test(after)) return { kind: "curve_label", mv: number, phrase: "column" };

  if (/median average mana value is\s+$/i.test(before)) return { kind: "average_mv", stat: "median", phrase: "average mana value" };
  if (/median is\s+$/i.test(before) && /^\s+ramp\b/i.test(after)) return { kind: "median", metric: "ramp", phrase: "ramp median" };
  if (/median is\s+$/i.test(before) && /^\s+lands?\b/i.test(after)) return { kind: "median", metric: "lands", phrase: "land median" };
  if ((/median of\s+$/i.test(before) || /median(?: \w+){0,4} (?:is|of)\s+$/i.test(before)) && text[index] !== "$") {
    const body = String(hints.body || sentence);
    const located = body.indexOf(sentence);
    const window = located < 0 ? sentence : body.slice(located, located + sentence.length + 160);
    const manaValue = window.match(/nonland cards at mana value (\d+)/i);
    if (manaValue) return { kind: "curve_bucket", mv: manaValue[1], stat: "median", phrase: "median" };
    const at = sentence.toLowerCase().lastIndexOf(number);
    let metric = medianMetric(sentence, at < 0 ? sentence.length : at);
    if (!metric) metric = metricWord(sentence.slice(0, index));
    if (!metric) metric = metricBeforeSentence(hints.body, sentence);
    if (!metric) return null;
    return { kind: "median", metric, phrase: "median", strict: true, decks: contextDecks(hints, sentence) };
  }

  if (/columns add up to the full\s+$/i.test(before)) return { kind: "cards", phrase: "columns" };
  if (/outside[-\s]booster/i.test(sentence) && /(?:is|are)\s+$/i.test(before.slice(-20))) {
    return { kind: "outside", phrase: "outside-booster" };
  }
  if (/basics are\s+$/i.test(before) || /booster basics are\s+$/i.test(before) || (/basics are absent/i.test(sentence) && /count is\s+$/i.test(before))) {
    return { kind: "basics", phrase: "basics" };
  }
  if (/^\s+basics\b/i.test(after)) return { kind: "basics", phrase: "basics" };

  const colorIs = before.match(/\b(white|blue|black|red|green|multicolor|colorless)\s+is\s+$/i);
  if (colorIs) return { kind: "color", name: colorIs[1].toLowerCase(), phrase: colorIs[1] };
  if (/each mono color is\s+$/i.test(before)) return { kind: "color", name: "each_mono", phrase: "each mono color" };
  const colorBefore = before.match(/\b(white|blue|black|red|green|multicolor|colorless)\s+$/i);
  if (colorBefore) return { kind: "color", name: colorBefore[1].toLowerCase(), phrase: colorBefore[1] };

  const rarity = after.match(/^\s+(commons?|uncommons?|rares?|mythics?)\b/i);
  if (rarity) {
    const word = rarity[1].toLowerCase();
    const kind = word.startsWith("uncommon") ? "uncommons" : word.startsWith("common") ? "commons" : word.startsWith("rare") ? "rares" : "mythics";
    return { kind, phrase: rarity[1] };
  }
  if (/^\s+of (?:them|those) are lands/i.test(after)) return { kind: "fixing_lands", phrase: "fixing lands" };
  if (/^\s+cards\b/i.test(after) && /\bon\s+$/i.test(before)) {
    const head = before.slice(-64).replace(/\bon\s+$/i, "");
    const named = [...keywords].sort((left, right) => right.length - left.length).find((name) => head.toLowerCase().includes(name.toLowerCase()));
    if (named) return { kind: "keyword", name: named, phrase: named };
  }
  if (/^\s+cards\b/i.test(after) && /census is\s+$/i.test(before.slice(-16))) {
    if (/^\s*removal\b/i.test(sentence)) return { kind: "removal", scope: "set", phrase: "removal" };
    return { kind: "cards", phrase: "cards" };
  }
  if (/removal/i.test(sentence) && /^\s+of (?:them|those)\b/i.test(after) && /common/i.test(after.slice(0, 28))) {
    return { kind: "removal_commons", phrase: "common removal" };
  }
  if (/never (?:received|appear)/i.test(sentence) && /booster/i.test(sentence) && /paper cards/i.test(sentence)) {
    return { kind: "outside", phrase: "outside-booster" };
  }
  if (/kept out of the\s+$/i.test(before) || /not in that\s+$/i.test(before)) return { kind: "cards", phrase: "cards" };
  const peaked = before.match(/peaks at\s+(\d+),\s+with\s+$/i);
  if (peaked && /^\s+spells\b/i.test(after)) return { kind: "curve", mv: peaked[1], scope: "set", phrase: "spells", decks: deckNames };
  if (/^\s+spells\b/i.test(after) && /not lands|common and uncommon|spells total/i.test(sentence)) {
    return { kind: "curve_cards", phrase: "spells" };
  }
  if (/page ceiling is\s+\$?$/i.test(before)) return { kind: "budget_ceiling", phrase: "page ceiling" };
  if (text[index] === "$" && /first paragraph is that ceiling/i.test(sentence)) {
    return { kind: "budget_ceiling", phrase: "page ceiling" };
  }
  if (/lists under\s+\$?$/i.test(before)) return { kind: "budget_ceiling", phrase: "page ceiling" };
  if (/decks under\s+\$?$/i.test(before)) return { kind: "budget_ceiling", phrase: "page ceiling" };
  if (/add up under\s+\$?$/i.test(before)) return { kind: "budget_ceiling", phrase: "page ceiling" };
  if (text[index] === "$" && /product-printing total is\s+\$?$/i.test(before)) {
    return { kind: "product_printing", phrase: "product-printing", decks: ["Token Triumph"] };
  }
  if (/ceiling filter keeps\s+$/i.test(before)) return { kind: "budget_lists", phrase: "ceiling filter" };
  if (/of the\s+$/i.test(before) && /^\s+lists\b/i.test(after) && /(?:not the whole filter|lists under)/i.test(sentence)) {
    return { kind: "budget_lists", phrase: "lists" };
  }
  if (/Two of the\s+$/i.test(before) && /^\s+Commander lists\b/i.test(after)) {
    return { kind: "budget_commander", phrase: "Commander lists" };
  }
  const spelled = (text.slice(index).match(/^[A-Za-z]+/) || [""])[0];
  if (/^four$/i.test(spelled) && (/of the\s+\d+\s+lists/i.test(text.slice(index)) || /^\s+examples\b/i.test(text.slice(index + spelled.length)))) {
    return { kind: "budget_shown", phrase: "shown lists" };
  }
  if (/^eight$/i.test(spelled) && /Challenger sums/i.test(sentence)) {
    return { kind: "budget_pioneer", phrase: "Challenger" };
  }
  if (/^two$/i.test(spelled) && /nonfoil price/i.test(sentence)) {
    return { kind: "budget_partial", phrase: "partial lists" };
  }
  if (/^one$/i.test(spelled) && /one card with no English nonfoil price/i.test(sentence)) {
    return { kind: "budget_unpriced_card", phrase: "unpriced card" };
  }
  if (/^three$/i.test(spelled) && /three sums are under/i.test(sentence)) {
    return { kind: "archetype_plans", phrase: "named plans" };
  }
  if (/^\s+of those lists are Pioneer Challenger decks\b/i.test(after)) {
    return { kind: "budget_pioneer", phrase: "Pioneer Challenger" };
  }
  if (/^\s+of those lists are Commander products\b/i.test(after)) {
    return { kind: "budget_commander", phrase: "Commander products" };
  }
  if (/Pioneer Challenger\s+\|\s+$/i.test(before)) return { kind: "challenger", phrase: "Pioneer Challenger" };
  if (/Commander products\s+\|\s+$/i.test(before)) return { kind: "products", phrase: "Commander products" };
  if (/Unique lists\s+\|\s+$/i.test(before)) return { kind: "unique_lists", phrase: "Unique lists" };
  if (/official product decks\s+\|\s+$/i.test(before)) return { kind: "official_decks", phrase: "official product decks" };
  if (/snapshot holds\s+$/i.test(before) && /^\s+Pioneer Challenger decks\b/i.test(after)) {
    return { kind: "challenger", phrase: "Pioneer Challenger decks" };
  }
  if (/file holds\s+$/i.test(before) && /^\s+official product decks\b/i.test(after)) {
    return { kind: "official_decks", phrase: "official product decks" };
  }
  if (/\blists?\s+$/i.test(before.slice(-16)) || /^\s+lists?\b/i.test(after)) return { kind: "precons", phrase: "lists" };
  if (/draw count,\s+$/i.test(before)) return { kind: "deck_draw", phrase: "draw count", decks: deckNames };
  if (/ramp against\s+$/i.test(before) || /^\s+ramp against\b/i.test(after)) {
    return { kind: "deck_ramp", phrase: "ramp", decks: deckNames };
  }
  if (/^ramp is\b/i.test(sentence) && /, at\s+$/i.test(before)) {
    return { kind: "deck_ramp", phrase: "ramp", decks: deckNames };
  }
  if (/land deck's\s+$/i.test(before)) return { kind: "deck_ramp", phrase: "ramp", decks: deckNames };
  if (/^draw at\b/i.test(sentence) && /['’]s\s+$/i.test(before)) {
    return { kind: "deck_draw", phrase: "draw", decks: subjectDecks(before, hints.decks || []) };
  }
  if (/removal is close,/i.test(sentence)) return { kind: "deck_removal", phrase: "removal", decks: deckNames };
  if (/inside that\s+$/i.test(before) && /\bdraw\b/i.test(sentence)) {
    return { kind: "deck_draw", phrase: "draw", decks: deckNames };
  }
  if (/^\s+ramp\b/i.test(after)) {
    if (/median is|the medians|at the medians/i.test(sentence)) return { kind: "median", metric: "ramp", phrase: "ramp median" };
    return { kind: "deck_ramp", phrase: "ramp", decks: deckNames };
  }
  if (/^\s+removal cards\b/i.test(after)) return { kind: "deck_removal", phrase: "removal", decks: deckNames };
  const keywordWord = before.match(/([A-Za-z]{4,})\s+(?:keywords?\s+is\s+on|are\s+on)\s+$/i);
  if (keywordWord) {
    const word = keywordWord[1].toLowerCase().replace(/s$/, "");
    const namedKeyword = [...keywords].sort((left, right) => right.length - left.length).find((name) => name.toLowerCase().includes(word));
    if (namedKeyword) return { kind: "keyword", name: namedKeyword, phrase: namedKeyword };
  }

  const named = [...keywords].sort((left, right) => right.length - left.length).find((name) => {
    const rest = after.replace(/^\s+/, "");
    const lower = rest.toLowerCase();
    const needle = name.toLowerCase();
    return lower.startsWith(needle) && !/[a-z]/i.test(rest[name.length] || " ");
  });
  if (named && !/^(ramp|draw|removal|lands?|cards|basics)$/i.test(named)) {
    return { kind: "keyword", name: named, phrase: named };
  }
  if (/these medians use\s+$/i.test(before) && /^\s+unique lists\b/i.test(after)) {
    return { kind: "unique_lists", phrase: "unique lists" };
  }
  if (/anthology reprints, that is\s+$/i.test(before) && /^\s+unique lists\b/i.test(after)) {
    return { kind: "unique_lists", phrase: "unique lists" };
  }
  if (/^-card library\b/i.test(after)) return { kind: "opening_deck", cards: number, phrase: "card library" };
  if (/-card\b(?:\s+[A-Za-z][A-Za-z'-]*){0,6}\s+decks?\b/i.test(after)) {
    return { kind: "opening_deck", cards: number, phrase: "card deck" };
  }
  if (/-card hands\b/i.test(after)) return { kind: "opening_hand", phrase: "card hands" };
  if (/opening draw is\s+$/i.test(before)) return { kind: "opening_hand", phrase: "opening draw" };
  if (/constructed starting life total is\s+$/i.test(before)) {
    return { kind: "life_total", name: "constructed", phrase: "starting life" };
  }
  if (/commander starting life total is\s+$/i.test(before)) {
    return { kind: "life_total", name: "commander", phrase: "commander life" };
  }
  if (/commander combat damage total is\s+$/i.test(before)) {
    return { kind: "combat_damage", name: "commander", phrase: "combat damage" };
  }
  if (/whose life total is\s+$/i.test(before)) {
    return { kind: "life_total", name: "loss", phrase: "life total" };
  }
  if (/up to\s+$/i.test(before) && /game changer/i.test(sentence)) {
    return { kind: "game_changer_cap", bracket: "3", phrase: "up to" };
  }
  if (/brackets?\s+$/i.test(before) && /unlimited|allow none/i.test(sentence)) {
    return { kind: "bracket_id", bracket: number, phrase: "bracket" };
  }
  if (/\d+\s+and\s+$/i.test(before) && /unlimited|allow none/i.test(sentence)) {
    return { kind: "bracket_id", bracket: number, phrase: "bracket" };
  }
  if (/fewer than\s+$/i.test(before) && /^\s+lands?\b/i.test(after)) {
    const bucket = hyperBucket(hints.body || text, sentence) || "constructed60";
    return { kind: "hyper_lands", bucket, lands: number, phrase: "lands" };
  }
  if (/from\s+$/i.test(before) && /^\s+lands?\b/i.test(after)) {
    const bucket = hyperBucket(hints.body || text, sentence) || "commander99";
    return { kind: "hyper_lands", bucket, lands: number, phrase: "lands" };
  }
  if (/^\s+row\b/i.test(after) && /\b(?:in the|the)\s+$/i.test(before)) {
    const bucket = hyperBucket(hints.body || text, sentence);
    if (bucket) return { kind: "hyper_lands", bucket, lands: number, phrase: "row" };
  }
  if (/^\s+and\s+\d+\s+lands?\b/i.test(after) && /columns are/i.test(sentence)) {
    return { kind: "hyper_hand", hand: number, phrase: "lands in hand" };
  }
  if (/\band\s+$/i.test(before) && /^\s+lands?\b/i.test(after) && /columns are/i.test(sentence)) {
    return { kind: "hyper_hand", hand: number, phrase: "lands in hand" };
  }
  if (/keep\s+$/i.test(before) && /exactly 5 lands/i.test(sentence)) return { kind: "hyper_hand", hand: number, phrase: "keep" };
  if (/upper quartile of\s+$/i.test(before)) {
    const metric = metricWord(sentence);
    if (metric) return { kind: "stat", metric, stat: "p75", phrase: "upper quartile" };
  }
  if (/^\s+at the top\b/i.test(after) && /quartile/i.test(sentence)) {
    const metric = metricWord(sentence);
    if (metric) return { kind: "stat", metric, stat: "max", phrase: "at the top" };
  }
  if (/median,\s+$/i.test(before)) {
    const metric = /land/.test(norm(sentence)) ? "lands" : metricWord(sentence);
    if (metric) {
      return {
        kind: "median",
        metric,
        phrase: "median",
        strict: true,
        decks: contextDecks(hints, sentence),
      };
    }
  }
  if (/median average mana value is\s+$/i.test(before)) return { kind: "average_mv", stat: "median", phrase: "average mana value" };
  if (/exactly\s+$/i.test(before)) return { kind: "hyper_hand", hand: number, phrase: "exactly" };
  if (/\bat\s+$/i.test(before) && text[index] !== "$") {
    const origin = text.lastIndexOf(sentence, index);
    const clusterBefore = origin >= 0 ? text.slice(origin, index) : before;
    const namedDecks = clusterDeckNames(clusterBefore, hints.decks || []);
    const metric = clusterMetric(sentence, index, hints);
    const kind = { lands: "deck_lands", ramp: "deck_ramp", draw: "deck_draw", removal: "deck_removal" }[metric];
    if (namedDecks.length && kind) return { kind, phrase: metric, decks: namedDecks, strict: true };
  }
  const token = (text.slice(index).match(/^[A-Za-z]+/) || [""])[0];
  if (/^seven$/i.test(token) && /draw seven/i.test(sentence)) return { kind: "opening_hand", phrase: "draw seven" };
  if (/^one$/i.test(token) && /put one card from it on the bottom/i.test(sentence)) {
    return { kind: "mulligan_bottom", phrase: "one card" };
  }
  if (/^one$/i.test(token) && /one landfall list/i.test(sentence)) {
    return { kind: "example_list", phrase: "landfall list", decks: ["Land's Wrath"] };
  }
  if (/^two$/i.test(token) && /next two columns/i.test(sentence)) return { kind: "next_columns", phrase: "two columns" };
  if (/^two$/i.test(token) && /two lists can share an average/i.test(sentence)) {
    return { kind: "average_example", which: "lists", phrase: "two lists" };
  }
  if (/^one$/i.test(token) && /one has a smooth middle/i.test(sentence)) {
    return { kind: "average_example", which: "smooth", phrase: "one list" };
  }
  if (/^three$/i.test(token) && /largest of the three/i.test(sentence)) return { kind: "exact_columns", phrase: "three columns" };
  if (/median of\s+$/i.test(before)) {
    const body = String(hints.body || sentence);
    const at = body.indexOf(sentence);
    const window = at < 0 ? sentence : body.slice(at, at + sentence.length + 120);
    const manaValue = window.match(/mana value (\d+)/i);
    if (manaValue && /nonland cards at mana value/i.test(window)) {
      return { kind: "curve_bucket", mv: manaValue[1], stat: "median", phrase: "median" };
    }
  }
  if (/up to\s+$/i.test(before)) {
    const body = String(hints.body || "");
    const at = body.indexOf(sentence);
    const window = at < 0 ? sentence : body.slice(Math.max(0, at - 400), at + sentence.length);
    if (/mana value 0/.test(window) && /nonland cards at mana value 0/.test(window)) {
      return { kind: "curve_bucket", mv: "0", stat: "max", phrase: "up to" };
    }
  }
  return null;
}

function clusterMetric(sentence, index, hints) {
  const local = closestMetric(sentence.slice(0, index).toLowerCase());
  if (local) return local === "land" ? "lands" : local;
  const carried = metricBeforeSentence(hints.body, sentence);
  if (!carried) return null;
  return carried === "land" ? "lands" : carried;
}

function endsWithDeckName(text, name) {
  if (text.length < name.length) return false;
  const start = text.length - name.length;
  if (text.slice(start).toLowerCase() !== name.toLowerCase()) return false;
  return start === 0 || !/[A-Za-z0-9]/.test(text[start - 1]);
}

function peelListSeparator(rest, decks) {
  const commaAnd = rest.match(/^(.*),\s*and$/i);
  if (commaAnd) {
    const left = commaAnd[1].replace(/\s+$/, "");
    const hit = decks.find((deck) => endsWithDeckName(left, deck.name));
    if (!hit) return null;
    const beforeName = left.slice(0, left.length - hit.name.length).replace(/\s+$/, "");
    // ", and" continues an oxford list. A comma-and after a finished clause does not.
    if (!/,$/.test(beforeName)) return null;
    return left;
  }
  const conj = rest.match(/^(.*)\band$/i);
  if (conj) {
    const left = conj[1].replace(/\s+$/, "");
    return decks.some((deck) => endsWithDeckName(left, deck.name)) ? left : null;
  }
  if (/,$/.test(rest)) {
    const left = rest.replace(/,$/, "").replace(/\s+$/, "");
    return decks.some((deck) => endsWithDeckName(left, deck.name)) ? left : null;
  }
  return null;
}

function clusterDeckNames(before, decks) {
  if (!/\bat\s+$/i.test(before)) return [];
  let rest = before.replace(/\s*at\s+$/i, "").replace(/\s+$/, "");
  const ordered = [...decks].sort((left, right) => right.name.length - left.name.length);
  const names = [];
  while (rest) {
    const hit = ordered.find((deck) => endsWithDeckName(rest, deck.name));
    if (!hit) break;
    names.unshift(hit.name);
    rest = rest.slice(0, rest.length - hit.name.length).replace(/\s+$/, "");
    if (!rest) break;
    const peeled = peelListSeparator(rest, ordered);
    if (peeled == null) break;
    rest = peeled;
  }
  return names;
}

export function nounAt(context, index, hints = {}) {
  const text = String(context);
  const keywords = hints.keywords || [];
  const table = tableNoun({ context: text, index, body: hints.body || text, keywords });
  if (table) return table;

  const bounds = sentenceBounds(text, index);
  const sentence = bounds.sentence;
  const localStart = Math.max(bounds.start, index - 80);
  const localEnd = Math.min(bounds.end, index + 42);
  const local = text.slice(localStart, localEnd);
  const numberLength = (text.slice(index).match(/^\$?\d+(?:\.\d+)?%?|^[A-Za-z]+(?:-[A-Za-z]+)?/) || ["0"])[0].length || 1;
  const found = [];
  let decks = nearestDeck(text, index, hints.decks || [], hints.aliases || []);
  const sheetSentence = /\b(sheet|census|booster)\b/i.test(sentence) || /\bon the \d+\b/i.test(sentence);
  if (!decks.length && hints.body && hints.body !== text && !sheetSentence) {
    const anchor = text.slice(Math.max(0, index - 24), index + 12);
    const at = hints.body.indexOf(anchor);
    if (at >= 0) decks = nearestDeck(hints.body, at + Math.min(24, index), hints.decks || [], hints.aliases || []);
  }
  const deckNames = decks.map((deck) => deck.name);
  const structural = structuralNoun(text, index, sentence, { ...hints, keywords, deckNames });
  if (structural) return structural;

  const consider = (phrase, noun, specificity) => addPhrase(found, local, index - localStart, phrase, noun, specificity, numberLength);

  if (/per oracle|row per oracle|single row per oracle/.test(norm(sentence))) {
    consider("oracle", { kind: "per_oracle" }, 100);
  }
  if (/one group, both, or neither/.test(norm(sentence))) {
    consider("one group", { kind: "membership" }, 100);
  }

  for (const name of keywords) {
    consider(name, { kind: "keyword", name }, 96);
    const first = name.split(/\s+/)[0];
    if (first.length >= 7 && keywords.filter((item) => norm(item).startsWith(norm(first))).length === 1) {
      consider(first, { kind: "keyword", name }, 90);
    }
  }
  if (/adventure/.test(norm(local)) && /treasure/.test(norm(local))) {
    consider("adventure", { kind: "layout_keyword", layout: "adventure", name: "Treasure" }, 110);
  }

  consider("fixing lands", { kind: "fixing_lands" }, 94);
  consider("fixing land", { kind: "fixing_lands" }, 94);
  consider("fixing-land", { kind: "fixing_lands" }, 94);
  consider("fixing spells", { kind: "fixing_spells" }, 94);
  consider("fixing spell", { kind: "fixing_spells" }, 94);
  consider("fixing cards are spells", { kind: "fixing_spells" }, 94);
  consider("common removal", { kind: "removal_commons" }, 92);
  consider("removal commons", { kind: "removal_commons" }, 92);
  if (/of those are commons/.test(norm(sentence)) && /removal/.test(norm(sentence))) {
    consider("commons", { kind: "removal_commons" }, 88);
  }

  for (const [phrase, name] of LAYOUT_PHRASES) consider(phrase, { kind: "layout", name }, 86);
  if (/double-faced|double faced/.test(norm(sentence))) {
    const name = hints.layouts?.transform ? "transform" : hints.layouts?.modal_dfc ? "modal_dfc" : null;
    if (name) consider("double-faced", { kind: "layout", name }, 92);
  }
  if (/\bmodal\b/.test(norm(local)) && !/uncommon/.test(norm(local))) {
    consider("modal", { kind: "layout", name: "modal_dfc" }, 80);
  }
  consider("both faces are lands", { kind: "modal_lands" }, 90);
  consider("both faces land", { kind: "modal_lands" }, 90);
  consider("modal lands", { kind: "modal_lands" }, 90);
  consider("modal uncommon", { kind: "modal_spells" }, 90);

  if (/each mono color|each color column|are each\b|each color is/.test(norm(sentence))) {
    consider("each", { kind: "color", name: "each_mono" }, 84);
  }
  for (const color of COLOR_WORDS) {
    consider(color, { kind: "color", name: color }, 78);
  }

  if (/mana value\s*$/i.test(text.slice(Math.max(0, index - 16), index))) {
    found.push({ kind: "curve_label", mv: readMv(text, index), phrase: "mana value", specificity: 120, distance: 1 });
  }
  consider("one-drop", { kind: "deck_curve", mv: "1", decks: deckNames }, 88);
  consider("one-drops", { kind: "deck_curve", mv: "1", decks: deckNames }, 88);

  const curveCount = curveCountNoun(sentence, index - bounds.start);
  if (curveCount) found.push({ ...curveCount, specificity: 92, distance: 8 });

  consider("outside-booster", { kind: "outside" }, 88);
  consider("outside booster", { kind: "outside" }, 88);
  consider("outside the booster", { kind: "outside" }, 84);
  if (/basics are absent|basics were counted|basics kept out|basics are outside/.test(norm(sentence))) {
    consider("basics", { kind: "basics" }, 90);
  }
  consider("basics", { kind: "basics" }, 76);
  consider("mythic rares", { kind: "mythics" }, 80);
  consider("mythics", { kind: "mythics" }, 80);
  consider("mythic", { kind: "mythics" }, 74);
  consider("rares", { kind: "rares" }, 78);
  consider("uncommons", { kind: "uncommons" }, 78);
  consider("commons", { kind: "commons" }, 72);
  consider("special", { kind: "special" }, 84);

  const median = medianNoun(sentence, index - bounds.start);
  if (median) found.push({ ...median, specificity: 91, distance: 6, decks: deckNames });

  const metric = metricNoun(sentence, index - bounds.start, deckNames);
  if (metric) found.push({ ...metric, specificity: metric.specificity || 75, distance: metric.distance || 20 });

  const plus = plusNoun(sentence, index - bounds.start);
  if (plus) return plus;
  const justBefore = text.slice(Math.max(0, index - 16), index);
  if (/census[^.]{0,20}is\s+$/i.test(text.slice(Math.max(0, index - 40), index))) {
    found.push({ kind: "cards", phrase: "census", specificity: 92, distance: 1 });
  }
  if (/is on\s+$/i.test(justBefore)) {
    const head = text.slice(Math.max(0, index - 90), index).replace(/is on\s+$/i, "");
    let best = null;
    for (const name of keywords) {
      const hit = closestPhrase(head, name, head.length);
      if (!hit) continue;
      const before = head.slice(Math.max(0, hit.at - 6), hit.at);
      if (/from\s+$/i.test(before)) continue;
      if (!best || hit.distance < best.distance) best = { name, distance: hit.distance };
    }
    if (best && best.distance <= 48) {
      found.push({ kind: "keyword", name: best.name, phrase: best.name, specificity: 120, distance: 1 });
    }
  }
  if (/outside the\s+$/i.test(justBefore) || /on the\s+$/i.test(justBefore)) {
    found.push({ kind: "cards", phrase: "the census", specificity: 88, distance: 1 });
  }
  if (/among the\s+$/i.test(justBefore) && /removal|commons/.test(norm(text.slice(Math.max(0, index - 180), index)))) {
    found.push({ kind: "removal_commons", phrase: "among the", specificity: 86, distance: 1 });
  }
  if (/shows up on\s+$/i.test(text.slice(Math.max(0, index - 24), index))) {
    const prior = norm(sentence.slice(0, index - bounds.start));
    const layout = LAYOUT_PHRASES.find(([phrase]) => prior.includes(norm(phrase)));
    if (layout) found.push({ kind: "layout", name: layout[1], phrase: layout[0], specificity: 94, distance: 1 });
  }
  if (/layout,? on\s+$/i.test(justBefore)) {
    const prior = norm(sentence.slice(0, index - bounds.start));
    const layout = LAYOUT_PHRASES.find(([phrase]) => prior.includes(norm(phrase)));
    if (layout) found.push({ kind: "layout", name: layout[1], phrase: layout[0], specificity: 94, distance: 1 });
  }
  consider("ordinary", { kind: "layout", name: "normal" }, 86);
  consider("commander products", { kind: "products" }, 90);
  consider("anthology", { kind: "reprints" }, 88);
  consider("partner decks", { kind: "partner_decks" }, 90);
  consider("99-card", { kind: "mainboard_99" }, 90);
  consider("98 cards", { kind: "mainboard_99" }, 94);
  consider("main list", { kind: "mainboard_99" }, 90);
  consider("core floor", { kind: "bracket", bracket: "2" }, 92);
  consider("upgraded floor", { kind: "bracket", bracket: "3" }, 92);
  consider("optimized floor", { kind: "bracket", bracket: "4" }, 92);
  consider("game changer", { kind: "game_changer_list" }, 70);
  consider("booster census", { kind: "cards" }, 70);
  consider("census", { kind: "cards" }, 58);
  consider("spells", { kind: "curve_cards" }, 55);
  consider("cards", { kind: "cards" }, 40);
  consider("precons", { kind: "precons" }, 70);
  consider("lists", { kind: "precons" }, 50);

  if (text[index] === "$") {
    const card = text.slice(Math.max(0, index - 48), index).match(/([A-Z][^($\n]{1,40}?)\s+\($/);
    let priceDecks = deckNames;
    if (!priceDecks.length && /^its\b/i.test(sentence.trim()) && hints.body && hints.body !== text) {
      const at = String(hints.body).indexOf(sentence);
      const prior = at > 0 ? String(hints.body).slice(0, at) : "";
      const prevBreak = Math.max(prior.lastIndexOf(". "), prior.lastIndexOf("\n"));
      priceDecks = namedDecksIn(prior.slice(prevBreak + 1), hints.decks || []);
    }
    return { kind: "price", card: card?.[1]?.trim(), decks: priceDecks, phrase: "price" };
  }
  if (!found.length) return { kind: "unspecified", phrase: local.trim() };
  found.sort((left, right) => left.distance - right.distance || right.specificity - left.specificity);
  const nearest = found[0];
  const generic = new Set(["cards", "precons", "curve_cards"]);
  let chosen = nearest;
  if (generic.has(nearest.kind) && nearest.specificity < 85) {
    const specific = found.find(
      (item) => !generic.has(item.kind) && item.specificity >= 80 && item.distance <= nearest.distance + 14 && item.distance <= 18,
    );
    if (specific) chosen = specific;
  }
  // Only a close, specific phrase is allowed to reject a fact. A distant or
  // generic word does not prove the binding is wrong.
  if (chosen.distance > 12 || chosen.specificity < 80) {
    const head = text.slice(Math.max(0, index - 48), index);
    const named = [...keywords].sort((left, right) => right.length - left.length).find((name) => {
      const at = head.toLowerCase().lastIndexOf(name.toLowerCase());
      if (at < 0) return false;
      const gap = head.slice(at + name.length);
      return gap.length <= 40 && /^(\s*(?:,|is|at|on)\b|\s*$)/i.test(gap);
    });
    if (named) return { kind: "keyword", name: named, phrase: named };
    return { kind: "unspecified", phrase: chosen.phrase };
  }
  return chosen;
}

function readMv(text, index) {
  const after = text.slice(index, index + 8);
  const before = text.slice(Math.max(0, index - 16), index);
  const ahead = after.match(/^\s*(\d+)/);
  if (/mana value\s*$/i.test(before) && ahead) return ahead[1];
  const self = text.slice(index).match(/^(\d+)/);
  return self ? self[1] : null;
}

function curveCountNoun(sentence, index) {
  const at = sentence.match(/(\d+)\s+at\s+(\d+)/g);
  if (!at && !/mana value/.test(norm(sentence))) return null;
  const here = sentence.slice(index);
  const self = here.match(/^(\d+)/);
  if (!self) return null;
  const value = self[1];
  const after = sentence.slice(index + value.length);
  const before = sentence.slice(0, index);
  const spellsAt = after.match(/^\s+spells at mana value\s+(\d+)\b/i);
  if (spellsAt) return { kind: "curve", mv: spellsAt[1], scope: "set", phrase: `spells at mana value ${spellsAt[1]}` };
  const atMv = after.match(/^\s+at\s+(\d+)\b/);
  if (atMv) return { kind: "curve", mv: atMv[1], scope: "set", phrase: `at ${atMv[1]}` };
  if (/at\s*$/i.test(before) && /^[1-7]$/.test(value)) {
    const countBefore = before.match(/(\d+)\s+at\s*$/);
    if (countBefore && Number(countBefore[1]) > Number(value)) {
      return { kind: "curve_label", mv: value, phrase: `at ${value}` };
    }
  }
  const mvBefore = before.match(/mana value\s+(\d+)\s*,\s*at\s*$/i);
  if (mvBefore) return { kind: "curve", mv: mvBefore[1], scope: "set", phrase: `mana value ${mvBefore[1]}` };
  return null;
}

function plusNoun(sentence, index) {
  const match = sentence.match(/(\d+)\s+plus\s+(\d+)\s+plus\s+(\d+)\s+plus\s+(\d+)\s+plus\s+(\d+)\s+is\s+(\d+)/i);
  if (!match || match.index == null) return null;
  const kinds = ["commons", "uncommons", "rares", "mythics", "special", "cards"];
  let cursor = match.index;
  for (let i = 1; i <= 6; i += 1) {
    const at = sentence.indexOf(match[i], cursor);
    if (at === index) return { kind: kinds[i - 1], phrase: "rarity sum", specificity: 100, distance: 0 };
    cursor = at + match[i].length;
  }
  return null;
}

function closestMetric(text) {
  const metrics = ["removal", "ramp", "draw", "land", "price"];
  let best = null;
  for (const name of metrics) {
    const at = text.lastIndexOf(name);
    if (at >= 0 && (!best || at > best.at)) best = { name, at };
  }
  return best?.name || null;
}

function medianNoun(sentence, index) {
  const before = norm(sentence.slice(Math.max(0, index - 48), index));
  if (!/median(?:\s+\w+){0,4}\s+(?:is|of)\s*$/.test(before) && !/median\s*$/.test(before)) return null;
  const metric = closestMetric(before);
  if (!metric) return null;
  const key = metric === "land" ? "lands" : metric;
  return { kind: "median", metric: key, phrase: `${key} median` };
}

function metricNoun(sentence, index, deckNames) {
  const source = sentence;
  const lowered = norm(sentence);
  const mentionsSet = /\b(sheet|booster)\b/.test(lowered) || (/\bcensus\b/.test(lowered) && !/census rules/.test(lowered));
  const deckLine = /\bramp\b/.test(lowered) && /\bdraw\b/.test(lowered) && /\bremoval\b/.test(lowered);
  const deckHere = deckNames.some((name) => lowered.includes(norm(name)));
  const scopeSet = mentionsSet && !deckHere && !deckLine && !/\b(plays|ramps with|draws with|removes with|precon)\b/.test(lowered);
  const before = source.slice(0, index);
  const segments = before.split(/[,;:]/);
  let beforeChunk = norm(segments.pop() || "").replace(/\d+/g, " ").trim();
  if (beforeChunk === "at" && segments.length) {
    beforeChunk = `${norm(segments.pop() || "").replace(/\d+/g, " ").trim()} at`.trim();
  }
  const afterChunk = norm(source.slice(index).replace(/^[^\s]*\s*/, "").split(/[,.;]/)[0]).trim();
  const pair = (kind, phrase, specificity) => ({ kind, phrase, specificity, distance: 1, decks: deckNames, scope: scopeSet ? "set" : "deck" });
  const medianObject = /median is|the medians|at the medians/.test(lowered);
  if (/draws with$|draw count$|draw count is$|draw count of$|draw at$|draw is$|draw$/.test(beforeChunk) || /^(cards|spells)$/.test(afterChunk) && /draw/.test(beforeChunk)) {
    return pair("deck_draw", "draw", 82);
  }
  if (/^draw\b/.test(afterChunk)) {
    if (medianObject) return { kind: "median", metric: "draw", phrase: "draw median", specificity: 90, distance: 1, decks: [] };
    return pair("deck_draw", "draw", 82);
  }
  if (/ramps with$|ramp count(?: is| of)?$|ramp count matches at$|ramp at$|ramp is$|ramp$/.test(beforeChunk)) {
    return pair("deck_ramp", "ramp", 82);
  }
  if (/^ramp\b/.test(afterChunk)) {
    if (medianObject) return { kind: "median", metric: "ramp", phrase: "ramp median", specificity: 90, distance: 1, decks: [] };
    return pair("deck_ramp", "ramp", 82);
  }
  if (/of those are commons/.test(afterChunk)) return pair("removal_commons", "commons", 88);
  if (/removes with$|removal count(?: is| of)?$|removal at$|removal is$|removal is close$|removal total$|removal$/.test(beforeChunk) || /^removal\b/.test(afterChunk) || (/\bremoval\b/.test(beforeChunk) && beforeChunk.length < 48)) {
    if (/removal is on$/.test(beforeChunk)) {
      return { kind: "removal", phrase: "removal", specificity: 86, distance: 1, decks: [], scope: "set" };
    }
    if (/^commons\b/.test(afterChunk)) return pair("removal_commons", "removal", 86);
    if (!deckNames.length && /removal is$/.test(beforeChunk) && /^cards\b/.test(afterChunk)) {
      return { kind: "removal", phrase: "removal", specificity: 84, distance: 1, decks: [], scope: "set" };
    }
    return pair(scopeSet ? "removal" : "deck_removal", "removal", 82);
  }
  if (/plays$/.test(beforeChunk) && /lands?/.test(afterChunk)) return pair("deck_lands", "lands", 84);
  if (/modal land/.test(beforeChunk)) return { kind: "modal_lands", phrase: "modal lands", specificity: 90, distance: 1, decks: [] };
  if (/lands? counts? (?:run )?from$|lands? at$|land count is$|lands than$|lands? count matches at$/.test(beforeChunk)) {
    return pair("deck_lands", "lands", 84);
  }
  if (/^lands?$/.test(afterChunk)) {
    if (deckLine || deckHere) return pair("deck_lands", "lands", 84);
    if (/median/.test(lowered)) return { kind: "median", metric: "lands", phrase: "lands", specificity: 88, distance: 1, decks: deckNames };
    if (/between|quartile|toward|floor|edge|sample/.test(lowered)) {
      return { kind: "stat", metric: "lands", phrase: "lands", specificity: 84, distance: 1, decks: deckNames };
    }
    return pair("deck_lands", "lands", 80);
  }
  if (/fixing is$|fixing on$|fixing$/.test(beforeChunk)) {
    if (/^lands?/.test(afterChunk)) return pair("fixing_lands", "fixing lands", 90);
    return pair("fixing", "fixing", 80);
  }
  return null;
}

export function factDescriptor(path, facts) {
  const parts = String(path || "").split(".");
  if (parts[0] === "sets" && parts.length >= 3) return setDescriptor(parts.slice(2));
  if (parts[0] === "decks" && parts.length >= 3) return deckDescriptor(parts, facts);
  if (parts[0] === "summary") return summaryDescriptor(parts.slice(1), facts);
  if (parts[0] === "game_changers") return changerDescriptor(parts, facts);
  if (parts[0] === "rules") return rulesDescriptor(parts.slice(1), facts);
  if (parts[0] === "guide_math") return guideMathDescriptor(parts.slice(1));
  return { kind: "unknown", path };
}

function guideMathDescriptor(rest) {
  const [head, second, third] = rest;
  if (head === "unique_lists") return { kind: "unique_lists" };
  if (head === "opening_hand") return { kind: "opening_hand" };
  if (head === "commander_cards") return { kind: "opening_deck", cards: "99" };
  if (head === "constructed_cards") return { kind: "opening_deck", cards: "60" };
  if (head === "price_median") return { kind: "median", metric: "price" };
  if (head === "cards_per_mulligan") return { kind: "mulligan_bottom" };
  if (head === "commander_deck_size") return { kind: "opening_deck", cards: String(second || "100") };
  if (head === "exact_columns") return { kind: "exact_columns" };
  if (head === "next_exact_columns") return { kind: "next_columns" };
  if (head === "lands_wrath_lists") return { kind: "example_list", deck: "Land's Wrath" };
  if (head === "average_example_lists") return { kind: "average_example", which: "lists" };
  if (head === "average_example_smooth") return { kind: "average_example", which: "smooth" };
  if (head === "hands" && second) return { kind: "hyper_hand", hand: second };
  if (head === "average_mana_value" && second) return { kind: "average_mv", stat: second };
  if (head === "counts" && second && third) {
    if (third === "median") return { kind: "median", metric: second };
    return { kind: "stat", metric: second, stat: third };
  }
  if (head === "curve" && second != null && third === "mana_value") return { kind: "curve_label", mv: second };
  if (head === "curve" && second != null && third) return { kind: "curve_bucket", mv: second, stat: third };
  if (head === "starting_life") return { kind: "life_total", name: "constructed" };
  if (head === "commander_life") return { kind: "life_total", name: "commander" };
  if (head === "commander_damage") return { kind: "combat_damage", name: "commander" };
  if (head === "life_loss") return { kind: "life_total", name: "loss" };
  if (head === "game_changer_cap") return { kind: "game_changer_cap", bracket: "3" };
  if (head === "bracket_ids" && second) return { kind: "bracket_id", bracket: second };
  if (head === "types" && second && third) return { kind: "type_mix", name: second, stat: third };
  if (head === "color_width" && second && third === "decks") return { kind: "color_width", name: second };
  if (head === "limited_cards") return { kind: "opening_deck", cards: "40" };
  if (head === "budget_ceiling_usd") return { kind: "budget_ceiling" };
  if (head === "budget_lists") return { kind: "budget_lists" };
  if (head === "budget_pioneer") return { kind: "budget_pioneer" };
  if (head === "budget_commander") return { kind: "budget_commander" };
  if (head === "budget_shown") return { kind: "budget_shown" };
  if (head === "budget_partial") return { kind: "budget_partial" };
  if (head === "budget_unpriced_each") return { kind: "budget_unpriced_card" };
  if (head === "archetype_plans") return { kind: "archetype_plans" };
  if (head === "token_triumph_printing_usd") return { kind: "product_printing" };
  if (head === "hyper" && rest.length >= 4) {
    const bucket = second;
    const lands = third;
    const leaf = rest[3];
    if (leaf === "lands") return { kind: "hyper_lands", bucket, lands };
    if (leaf === "keep_2_to_4") return { kind: "hyper_keep", bucket, lands };
    const exact = String(leaf || "").match(/^exactly_(\d+)$/);
    if (exact) return { kind: "hyper_exact", bucket, lands, hand: exact[1] };
  }
  return { kind: "unknown", path: rest.join(".") };
}

function setDescriptor(rest) {
  const [head, second, third] = rest;
  if (head === "keywords" && /^\d+$/.test(second || "")) return { kind: "keyword_index" };
  if (head === "cards") return { kind: "cards" };
  if (head === "basics") return { kind: "basics" };
  if (head === "outside_booster") return { kind: "outside" };
  if (head === "rarity" && second === "common") return { kind: "commons" };
  if (head === "rarity" && second === "uncommon") return { kind: "uncommons" };
  if (head === "rarity" && second === "rare") return { kind: "rares" };
  if (head === "rarity" && second === "mythic") return { kind: "mythics" };
  if (head === "rarity" && second === "special") return { kind: "special" };
  if (head === "color" && second) return { kind: "color", name: second };
  if (head === "color_each_mono") return { kind: "color", name: "each_mono" };
  if (head === "curve" && second != null) return { kind: "curve", mv: second, scope: "set" };
  if (head === "curve_labels" && second != null) return { kind: "curve_label", mv: second };
  if (head === "curve_cards") return { kind: "curve_cards" };
  if (head === "per_oracle") return { kind: "per_oracle" };
  if (head === "removal") return { kind: "removal", scope: "set" };
  if (head === "removal_commons") return { kind: "removal_commons" };
  if (head === "fixing") return { kind: "fixing" };
  if (head === "fixing_lands") return { kind: "fixing_lands" };
  if (head === "fixing_spells") return { kind: "fixing_spells" };
  if (head === "layouts" && second) return { kind: "layout", name: second };
  if (head === "keyword_counts" && second) return { kind: "keyword", name: rest.slice(1).join(".") };
  if (head === "layout_keyword" && second && third) return { kind: "layout_keyword", layout: second, name: rest.slice(2).join(".") };
  if (head === "modal_both_land") return { kind: "modal_lands" };
  if (head === "modal_uncommon_spells") return { kind: "modal_spells" };
  if (head === "common_spells") return { kind: "common_spells" };
  return { kind: "unknown", path: rest.join(".") };
}

function deckDescriptor(parts, facts) {
  const id = parts[1];
  const deck = facts?.decks?.[id];
  const name = deck?.name || "";
  const rest = parts.slice(2);
  const [head, second, third] = rest;
  if (head === "land_count") return { kind: "deck_lands", deck: name };
  if (head === "ramp_count") return { kind: "deck_ramp", deck: name };
  if (head === "draw_count") return { kind: "deck_draw", deck: name };
  if (head === "removal_count") return { kind: "deck_removal", deck: name };
  if (head === "nonland_count") return { kind: "deck_nonlands", deck: name };
  if (head === "price_usd") return { kind: "price", deck: name };
  if (head === "mainboard_cards") return { kind: "mainboard_99", deck: name };
  if (head === "mana_curve" && third === "card_count") return { kind: "deck_curve", mv: second, deck: name };
  if (head === "mana_curve" && third === "mana_value") return { kind: "curve_label", mv: second, deck: name };
  if (head === "removal_cards" && third === "quantity") {
    const card = deck?.removal_cards?.[Number(second)]?.name || "";
    return { kind: "card_quantity", card, deck: name };
  }
  return { kind: "unknown", path: rest.join(".") };
}

function summaryDescriptor(rest, facts) {
  const [metric, stat, index, leaf] = rest;
  if (metric === "commander_precons") return { kind: "precons" };
  if (metric === "commander_products") return { kind: "products" };
  if (metric === "pioneer_challenger") return { kind: "challenger" };
  if (metric === "duplicate_reprint_count") return { kind: "reprints" };
  if (metric === "game_changer_list_size") return { kind: "game_changer_list" };
  if (metric === "game_changers_found_in_precons") return { kind: "game_changers_found" };
  if (metric === "precons_fully_priced") return { kind: "priced_precons" };
  if (metric === "precons_with_a_game_changer") return { kind: "precons_with_game_changer" };
  if (metric === "precons_with_unpriced") return { kind: "unpriced_precons" };
  if (metric === "precons_with_foil_commander") return { kind: "foil_commanders" };
  if (metric === "precons_with_99_card_mainboard") return { kind: "mainboard_99" };
  if (metric === "partner_decks_98") return { kind: "partner_decks" };
  if (metric === "decks_at_100_cards") return { kind: "hundred_card_decks" };
  if (metric === "official_decks") return { kind: "official_decks" };
  if (["lands", "ramp", "draw", "removal", "price", "price_complete"].includes(metric)) {
    const key = metric === "price_complete" ? "price" : metric;
    if (stat === "median") return { kind: "median", metric: key };
    if (["min", "max", "mean", "p25", "p75"].includes(stat)) return { kind: "stat", metric: key, stat };
    if (stat === "in_middle_half") return { kind: "middle", metric: key };
    if (stat === "in_middle_half_pct") return { kind: "middle_pct", metric: key };
    if ((stat === "lowest" || stat === "highest") && leaf === "value") {
      const row = facts?.summary?.[metric]?.[stat]?.[Number(index)];
      return { kind: "extreme", metric: key, which: stat === "lowest" ? "min" : "max", rank: Number(index), deck: row?.name || "" };
    }
  }
  if (metric === "color_identity" && stat != null && (index === "decks" || rest[2] === "decks" || rest[2] === "pct")) {
    const row = facts?.summary?.color_identity?.[Number(secondOf(rest))];
    const field = rest[rest.length - 1];
    return { kind: field === "pct" ? "identity_pct" : "identity_decks", identity: row?.identity || "" };
  }
  if (metric === "bracket_floors" && stat != null) return { kind: "bracket", bracket: stat };
  return { kind: "unknown", path: rest.join(".") };
}

function secondOf(rest) {
  return rest[1];
}

function changerDescriptor(parts, facts) {
  const index = Number(parts[1]);
  const row = facts?.game_changers?.[index];
  const card = row?.name || "";
  if (parts[2] === "usd") return { kind: "price", card };
  if (parts[2] === "precon_count") return { kind: "card_precons", card };
  return { kind: "unknown", path: parts.join(".") };
}

function rulesDescriptor(rest, facts) {
  let node = facts?.rules;
  for (const part of rest) node = node?.[part];
  const parent = rest.slice(0, -1).reduce((current, part) => current?.[part], facts?.rules);
  const nouns = parent?.nouns || node?.nouns || [];
  return { kind: "rules", id: rest.join("."), nouns };
}

function sameName(left, right) {
  if (!left || !right) return true;
  return norm(left) === norm(right);
}

function deckListed(factDeck, nounDecks) {
  if (!factDeck) return true;
  if (!nounDecks?.length) return true;
  return nounDecks.some((name) => norm(name) === norm(factDeck) || norm(name).includes(norm(factDeck)) || norm(factDeck).includes(norm(name)));
}

/** A fact kind agrees with the noun beside the number. Index keyword paths never agree. */
export function descriptorsMatch(fact, noun) {
  if (!fact || !noun) return false;
  if (fact.kind === "keyword_index") return false;
  if (noun.kind === "unspecified") return fact.kind !== "keyword_index" && fact.kind !== "unknown";
  if (fact.kind === "unknown") return false;
  if (noun.kind === "unknown" || noun.kind === "membership") return false;
  if (fact.kind === "rules") {
    return (fact.nouns || []).some((item) => norm(noun.phrase || "").includes(norm(item)) || norm(noun.kind).includes(norm(item)));
  }
  if ((fact.kind === "curve_label" || fact.kind === "deck_curve" || fact.kind === "curve") && fact.deck && !noun.decks?.length) return false;
  if (fact.kind === "price" && noun.kind === "price") {
    if (noun.card || fact.card) return sameName(fact.card, noun.card);
    if (noun.decks?.length) return deckListed(fact.deck, noun.decks);
    return Boolean(fact.deck);
  }
  if (fact.kind !== noun.kind) {
    if (fact.kind === "deck_curve" && noun.kind === "curve" && sameName(fact.mv, noun.mv)) return deckListed(fact.deck, noun.decks);
    if (fact.kind === "extreme" && noun.kind === "stat" && fact.metric === noun.metric && (!noun.stat || fact.which === noun.stat)) {
      if (fact.rank != null && fact.rank !== 0) return false;
      return deckListed(fact.deck, noun.decks);
    }
    if (fact.kind === "deck_lands" && noun.kind === "extreme" && noun.metric === "lands") return deckListed(fact.deck, noun.decks);
    if (fact.kind === "stat" && noun.kind === "extreme" && fact.metric === noun.metric && fact.stat === noun.which) {
      if (noun.rank != null && noun.rank !== 0) return false;
      return true;
    }
    if (noun.kind === "lands" && ["deck_lands", "median", "stat", "extreme"].includes(fact.kind) && (!fact.metric || fact.metric === "lands")) {
      if (fact.kind === "extreme" && fact.rank != null && fact.rank !== 0) return false;
      return deckListed(fact.deck, noun.decks);
    }
    if ((fact.kind === "median" || fact.kind === "stat" || fact.kind === "extreme") && fact.metric === "lands" && noun.kind === "stat" && noun.metric === "lands" && !noun.stat) return true;
    if (noun.kind === "removal" && fact.kind === "deck_removal" && noun.scope !== "set") return deckListed(fact.deck, noun.decks);
    if (noun.kind === "deck_removal" && fact.kind === "removal" && fact.scope === "set" && noun.scope !== "deck") return true;
    if ((fact.kind === "median" || fact.kind === "stat") && fact.metric === "price" && noun.kind === "price") return true;
    if (fact.kind === "mainboard_99" && noun.kind === "mainboard_99") return deckListed(fact.deck, noun.decks);
    const deckMetric = { deck_lands: "lands", deck_ramp: "ramp", deck_draw: "draw", deck_removal: "removal" }[noun.kind];
    if (fact.kind === "extreme" && deckMetric && fact.metric === deckMetric && noun.decks?.length && deckListed(fact.deck, noun.decks)) {
      return true;
    }
    return false;
  }
  if (noun.monoRange && fact.kind === "color") {
    return ["white", "blue", "black", "red", "green", "each_mono"].includes(fact.name);
  }
  if (fact.kind === "life_total" || fact.kind === "combat_damage" || fact.kind === "type_mix" || fact.kind === "color_width") {
    if (fact.kind !== noun.kind) return false;
  }
  if (fact.name && noun.name && !sameName(fact.name, noun.name)) return false;
  if (fact.layout && noun.layout && fact.layout !== noun.layout) return false;
  if (fact.mv != null && noun.mv != null && String(fact.mv) !== String(noun.mv)) return false;
  if (fact.metric && noun.metric && fact.metric !== noun.metric) return false;
  if (fact.stat && noun.stat && fact.stat !== noun.stat) return false;
  if (fact.which && noun.which && fact.which !== noun.which) return false;
  if (fact.card && noun.card && !sameName(fact.card, noun.card)) return false;
  if (fact.identity && noun.identity && fact.identity !== noun.identity) return false;
  if (fact.bracket && noun.bracket && String(fact.bracket) !== String(noun.bracket)) return false;
  if (fact.hand != null && noun.hand != null && String(fact.hand) !== String(noun.hand)) return false;
  if (fact.lands != null && noun.lands != null && String(fact.lands) !== String(noun.lands)) return false;
  if (fact.bucket && noun.bucket && fact.bucket !== noun.bucket) return false;
  if (fact.cards != null && noun.cards != null && String(fact.cards) !== String(noun.cards)) return false;
  if (!deckListed(fact.deck, noun.decks)) return false;
  if (fact.scope === "set" && noun.scope === "deck") return false;
  if (fact.kind === "removal" && noun.scope === "deck") return false;
  if (fact.kind === "deck_removal" && noun.scope === "set") return false;
  return true;
}

export function describeKind(descriptor) {
  if (!descriptor) return "unknown";
  if (descriptor.kind === "keyword_index") return "keyword list index";
  if (descriptor.kind === "keyword") return `keyword ${descriptor.name}`;
  if (descriptor.kind === "layout") return `layout ${descriptor.name}`;
  if (descriptor.kind === "layout_keyword") return `${descriptor.layout} ${descriptor.name}`;
  if (descriptor.kind === "color") return descriptor.name === "each_mono" ? "each mono color" : `${descriptor.name} cards`;
  if (descriptor.kind === "curve") return `spells at mana value ${descriptor.mv}`;
  if (descriptor.kind === "curve_label") return `mana value ${descriptor.mv}`;
  if (descriptor.kind === "deck_curve") return `mana value ${descriptor.mv} cards`;
  if (descriptor.kind === "price") return descriptor.card ? `${descriptor.card} price` : "price";
  if (descriptor.kind === "card_precons") return `${descriptor.card} precons`;
  if (descriptor.kind === "median") return `${descriptor.metric} median`;
  if (descriptor.kind === "per_oracle") return "one row per oracle";
  if (descriptor.kind === "deck_removal") return "deck removal";
  if (descriptor.kind === "deck_ramp") return "deck ramp";
  if (descriptor.kind === "deck_draw") return "deck draw";
  if (descriptor.kind === "deck_lands") return "deck lands";
  if (descriptor.kind === "curve_bucket") return `mana value ${descriptor.mv} ${descriptor.stat}`;
  if (descriptor.kind === "average_mv") return `average mana value ${descriptor.stat}`;
  if (descriptor.kind === "hyper_exact") return `${descriptor.bucket} exactly ${descriptor.hand} at ${descriptor.lands} lands`;
  if (descriptor.kind === "hyper_keep") return `${descriptor.bucket} keepable at ${descriptor.lands} lands`;
  if (descriptor.kind === "hyper_lands") return `${descriptor.bucket} lands ${descriptor.lands}`;
  if (descriptor.kind === "hyper_hand") return `exactly ${descriptor.hand}`;
  if (descriptor.kind === "opening_deck") return `${descriptor.cards}-card library`;
  if (descriptor.kind === "opening_hand") return "opening draw";
  if (descriptor.kind === "mulligan_bottom") return "one card on the bottom";
  if (descriptor.kind === "exact_columns") return "exact columns";
  if (descriptor.kind === "next_columns") return "next columns";
  if (descriptor.kind === "example_list") return `${descriptor.deck || "example"} list`;
  if (descriptor.kind === "average_example") return descriptor.which === "smooth" ? "smooth list" : "two lists";
  if (descriptor.kind === "unique_lists") return "unique lists";
  if (descriptor.kind === "removal_commons") return "common removal";
  if (descriptor.kind === "fixing_lands") return "fixing lands";
  if (descriptor.kind === "fixing_spells") return "fixing spells";
  return descriptor.phrase || descriptor.kind;
}

function hintsFor(claims, facts, body) {
  const setCode = claims.map((claim) => String(claim.path || "").match(/^sets\.([a-z0-9]+)\./)?.[1]).find(Boolean) || null;
  const decks = deckRecords(facts);
  return {
    body,
    keywords: keywordNames(facts, setCode),
    layouts: facts?.sets?.[setCode]?.layouts || {},
    decks,
    aliases: uniqueAliases(decks),
    setCode,
  };
}

function statesBoth(text) {
  const lowered = text.toLowerCase();
  if (/not (?:that|the|sitting on that) median|under the median|above the median|over the median|below the median|far above/.test(lowered)) return false;
  return /cards, the median|matches the (?:precon )?median|which is the median|is the median/.test(lowered);
}

function sameMetric(fact, noun) {
  const deckMetric = {
    deck_lands: "lands",
    deck_ramp: "ramp",
    deck_draw: "draw",
    deck_removal: "removal",
  }[fact.kind] || {
    deck_lands: "lands",
    deck_ramp: "ramp",
    deck_draw: "draw",
    deck_removal: "removal",
  }[noun.kind];
  if (!deckMetric) return false;
  return fact.metric === deckMetric || noun.metric === deckMetric;
}

function sameMeasure(fact, noun, context) {
  const text = context.toLowerCase();
  if (fact.kind === "extreme" && fact.rank != null && fact.rank !== 0 && fact.deck && text.includes(fact.deck.toLowerCase())) {
    const nounMetric = noun.metric || { deck_lands: "lands", deck_ramp: "ramp", deck_draw: "draw", deck_removal: "removal", lands: "lands" }[noun.kind];
    if (nounMetric === fact.metric && (!noun.stat || noun.stat === fact.which)) return true;
  }
  if (fact.deck && text.includes(fact.deck.toLowerCase()) && (fact.kind === noun.kind || (fact.kind === "price" && noun.kind === "price"))) {
    if (!noun.decks?.length) return false;
    return deckListed(fact.deck, noun.decks);
  }
  if (fact.kind === "price" && noun.kind === "price" && (text.includes("sum") || text.includes("price") || text.includes("$"))) return true;
  const deckNoun = { deck_lands: "lands", deck_ramp: "ramp", deck_draw: "draw", deck_removal: "removal" }[noun.kind];
  const deckFact = ["deck_lands", "deck_ramp", "deck_draw", "deck_removal"].includes(fact.kind);
  const censusFact = ["stat", "extreme", "median"].includes(fact.kind);
  const censusNoun = ["stat", "extreme", "median"].includes(noun.kind);
  if (statesBoth(text) && sameMetric(fact, noun) && ((deckNoun && censusFact) || (deckFact && censusNoun))) {
    if (fact.deck && !noun.decks?.length) return false;
    return deckListed(fact.deck, noun.decks);
  }
  if (noun.kind === "commons" && fact.kind === "removal_commons" && /removal/.test(text) && /common/.test(text)) return true;
  if (noun.kind === "removal" && fact.kind === "deck_removal" && /precon|plays|list has|removal cards|removal measured|removal on/.test(text)) return true;
  if (noun.kind === "precons" && (fact.kind === "middle" || fact.kind === "middle_pct") && /between|middle/.test(text)) return true;
  if (noun.kind === "precons" && fact.kind === "identity_decks" && /identity/.test(text)) return true;
  if (noun.kind === "precons" && fact.kind === "unpriced_precons" && /price/.test(text)) return true;
  if (noun.kind === "precons" && fact.kind === "card_precons" && fact.card && text.includes(fact.card.toLowerCase())) return true;
  if (fact.kind === "removal" && noun.kind === "deck_removal" && /sheet|census|booster|on the \d+/.test(text)) return true;
  if (noun.kind === "removal_commons" && fact.kind === "deck_removal" && /precon/.test(text)) return true;
  const tied = { deck_lands: "lands", deck_ramp: "ramp", deck_draw: "draw", deck_removal: "removal" }[noun.kind];
  if (fact.kind === "stat" && tied && fact.metric === tied && noun.decks?.length && (fact.stat === "min" || fact.stat === "max")) {
    const low = /low end|low cluster|sparse end/.test(text);
    const high = /high end|mostly mana/.test(text);
    if (fact.stat === "min" && low) return true;
    if (fact.stat === "max" && high) return true;
  }
  return false;
}

function wordNear(context, index, phrase) {
  const span = Math.max(64, String(phrase).length + 8);
  const window = context.slice(Math.max(0, index - span), index + span);
  const escaped = String(phrase).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, "i").test(window);
}

/**
 * Whole-word, fact-specific terms near the number.
 * Used only when no noun is readable. Generic words (cards, column, $,
 * and the substrings low, high, and end) are not cues.
 */
function factCueNear(fact, context, index, hints = {}) {
  if (!fact || fact.kind === "unknown" || fact.kind === "keyword_index") return false;
  const cues = [];
  if (fact.kind === "keyword" && fact.name) {
    cues.push(fact.name);
    for (const word of fact.name.split(/\s+/)) if (word.length >= 5) cues.push(word);
  }
  if (fact.kind === "color" && fact.name === "each_mono") cues.push("each mono", "each color");
  else if (fact.kind === "color" && fact.name) cues.push(fact.name);
  if (fact.kind === "basics") cues.push("basic", "basics");
  if (fact.kind === "outside") cues.push("outside");
  if (fact.kind === "curve" || fact.kind === "deck_curve") {
    const before = context.slice(Math.max(0, index - 40), index);
    const named = before.match(/mana value\s+(\d+)\b[^0-9]*$/i);
    if (named) return named[1] === String(fact.mv);
    const atCount = context.slice(index).match(/^\d+\s+at\s+(\d+)\b/);
    return Boolean(atCount && atCount[1] === String(fact.mv));
  }
  if (fact.kind === "curve_label") cues.push("mana value", "drop");
  if (fact.kind === "median") {
    const before = norm(context.slice(Math.max(0, index - 48), index));
    const metric = closestMetric(before);
    const key = metric === "land" ? "lands" : metric;
    return key === fact.metric && /median/.test(before);
  }
  if (fact.kind === "stat" || fact.kind === "extreme") cues.push("quartile", "mean");
  if (fact.kind === "mainboard_99") cues.push("mainboard");
  if (fact.kind === "deck_ramp" || fact.kind === "deck_draw" || fact.kind === "deck_lands" || fact.kind === "deck_removal") {
    const word = { deck_ramp: "ramp", deck_draw: "draw", deck_lands: "lands?", deck_removal: "removal" }[fact.kind];
    const before = context.slice(Math.max(0, index - 32), index);
    const after = context.slice(index, index + 18);
    const attached = new RegExp(`(?:${word}(?:\\s+count)?|${word}s)\\s+$`, "i").test(before)
      || new RegExp(`^\\s*${word}\\b`, "i").test(after.replace(/^\d+\s*/, " "));
    if (!attached) return false;
    const named = [...subjectDecks(before, hints.decks || []), ...carriedDeck(hints.body, context, hints.decks || [])];
    if (fact.deck && named.length && !named.some((name) => deckListed(fact.deck, [name]))) return false;
    if (fact.deck && !named.length) return false;
    return true;
  }
  if (fact.kind === "removal" || fact.kind === "removal_commons") cues.push("removal");
  if (fact.kind === "layout" && fact.name) cues.push(fact.name, "layout");
  if (fact.kind === "fixing" || fact.kind === "fixing_lands" || fact.kind === "fixing_spells") cues.push("fixing");
  if (fact.kind === "cards") cues.push("census", "booster");
  if (fact.kind === "curve_cards") cues.push("spell", "spells");
  if (fact.kind === "commons") cues.push("common", "commons");
  if (fact.kind === "uncommons") cues.push("uncommon", "uncommons");
  if (fact.kind === "rares") cues.push("rare", "rares");
  if (fact.kind === "mythics") cues.push("mythic", "mythics");
  if (fact.kind === "special") cues.push("special");
  if (fact.kind === "modal_lands") cues.push("modal", "both faces");
  if (fact.kind === "modal_spells") cues.push("modal");
  if (fact.kind === "middle" || fact.kind === "middle_pct") cues.push("between", "middle");
  if (fact.kind === "identity_decks" || fact.kind === "identity_pct") cues.push("identity");
  if (fact.kind === "unpriced_precons" || fact.kind === "priced_precons") cues.push("price");
  if (fact.kind === "bracket" && String(fact.bracket) === "4") cues.push("optimized");
  if (fact.kind === "bracket" && String(fact.bracket) === "3") cues.push("upgraded");
  if (fact.kind === "bracket" && String(fact.bracket) === "2") cues.push("core floor");
  if (fact.kind === "card_precons") return Boolean(fact.card) && wordNear(context, index, fact.card);
  if (fact.kind === "precons") cues.push("precon", "lists");
  if (fact.kind === "price") cues.push("price", "sum");
  if (fact.kind === "game_changer_list" || fact.kind === "game_changers_found" || fact.kind === "precons_with_game_changer") {
    cues.push("game changer");
  }
  if (fact.kind === "life_total" && fact.name === "constructed") cues.push("starting life");
  if (fact.kind === "life_total" && fact.name === "commander") cues.push("commander starting");
  if (fact.kind === "life_total" && fact.name === "loss") cues.push("life total");
  if (fact.kind === "game_changer_cap") cues.push("game changer");
  if (fact.kind === "bracket_id") cues.push("bracket");
  if (fact.kind === "combat_damage") cues.push("combat damage");
  if (fact.kind === "type_mix" && fact.name) cues.push(fact.name);
  if (fact.kind === "color_width" && fact.name) {
    const label = { 0: "colorless", 1: "mono", 2: "pair", 3: "trio", 4: "quad", 5: "wubrg" }[fact.name];
    if (label) cues.push(label);
  }
  return cues.filter((cue) => cue && String(cue).length >= 3).some((cue) => wordNear(context, index, cue));
}

const unreadableAllowlistPath = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures/claim-kinds/unreadable-allowlist.json",
);

export function unreadableAllowKey(row) {
  return [row.file, row.text, row.path, row.context].join("\n");
}

let unreadableAllowlistCache = null;
function unreadableAllowlist() {
  if (unreadableAllowlistCache) return unreadableAllowlistCache;
  if (!fs.existsSync(unreadableAllowlistPath)) {
    unreadableAllowlistCache = new Set();
    return unreadableAllowlistCache;
  }
  const rows = JSON.parse(fs.readFileSync(unreadableAllowlistPath, "utf8"));
  unreadableAllowlistCache = new Set(rows.map((row) => unreadableAllowKey(row)));
  return unreadableAllowlistCache;
}

/**
 * Every occurrence of a claim's number, inside the context it cites, has to
 * agree with the fact. A keyword path that uses a list index fails here.
 * A number whose noun cannot be read is reported, not skipped, unless that
 * claim is on the checked-in unreadable allowlist.
 */
export function nounKindProblems({ file, body, claims, facts, ignoreAllowlist = false }) {
  if (!Array.isArray(claims) || !claims.length) return [];
  if (!facts) return [`${file}: claims have no facts to check noun kinds`];
  const hints = hintsFor(claims, facts, body || "");
  const problems = [];
  for (const claim of claims) {
    if (/\.keywords\.\d+\./.test(String(claim.path))) {
      problems.push(`${file}: claim ${claim.text} addresses a keyword by list index (${claim.path})`);
      continue;
    }
    const fact = factDescriptor(claim.path, facts);
    const context = String(claim.context || "");
    const withoutDates = context.replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ");
    if (withoutDates !== context && spansOf(withoutDates, claim.text).length === 0 && spansOf(context, claim.text).length > 0) {
      problems.push(`${file}: claim ${claim.text} is a fragment of a date, not a counted fact`);
      continue;
    }
    const positions = spansOf(context, claim.text);
    const nouns = positions.map((index) => attachDeck(nounAt(context, index, hints), context, index, hints, context));
    const readable = nouns.filter((noun) => noun.kind !== "unspecified" && noun.kind !== "unknown");
    if (readable.length) {
      if (readable.some((noun) => descriptorsMatch(fact, noun) || sameMeasure(fact, noun, context))) continue;
      const noun = readable.find((item) => !descriptorsMatch(fact, item) && !sameMeasure(fact, item, context)) || readable[0];
      problems.push(
        `${file}: claim ${claim.text} (${claim.path}) is a ${describeKind(fact)} fact, but the words next to it are ${describeKind(noun)}`,
      );
      continue;
    }
    if (positions.some((index) => factCueNear(fact, context, index, hints))) continue;
    if (!ignoreAllowlist && unreadableAllowlist().has(unreadableAllowKey({ file, text: claim.text, path: claim.path, context }))) continue;
    const phrase = String(nouns[0]?.phrase || "").replace(/\s+/g, " ").trim().slice(0, 80);
    problems.push(`${file}: claim ${claim.text} (${claim.path}) has no readable noun${phrase ? `: ${phrase}` : ""}`);
  }
  return problems;
}

export function claimHints(claims, facts, body) {
  return hintsFor(claims, facts, body);
}

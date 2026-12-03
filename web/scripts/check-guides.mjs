// Validates every guide in web/content/blog before it ships (CI runs this).
//
//   node scripts/check-guides.mjs
//
// Checks, per article:
// - frontmatter: title, description (120-160 chars; 160 is seo.ts DESCRIPTION_MAX), date, known category
// - one article per publishing day (the drip schedule)
// - internal /blog links and `related` slugs resolve to a guide or category.
//   Links to a guide scheduled later are fine: they render as plain text
//   until it publishes (mdx-components Anchor), and `related` skips it.
// - no bare {...} outside code: MDX evaluates it as JavaScript ({2} renders
//   "2", {U} breaks the build)
// - a <DeckLabCTA> with a supported format, two <InArticleAd /> breaks on
//   reviewed guides (unreviewed posts carry none), no "# " h1 in the body
// - the body spells out "Magic: The Gathering" at least once
// - body length 900-3,500 words

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import matter from "gray-matter";

import { loadOracle, proseGateProblems } from "./review-gates.mjs";

const WEB_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const BLOG_DIR = path.join(WEB_DIR, "content", "blog");
const oraclePath = path.join(WEB_DIR, "src", "data", "scryfall-oracle-index.json");
const oracle = fs.existsSync(oraclePath) ? loadOracle(oraclePath) : { byLower: new Map() };
const CATEGORIES = new Set(["learn-to-play", "formats", "deck-archetypes", "strategy", "sets"]);
const FORMATS = new Set(["standard", "modern", "pioneer", "legacy", "commander"]);

const asDate = (value) => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value ?? ""));

const files = fs.readdirSync(BLOG_DIR).filter((file) => file.endsWith(".mdx"));
const posts = files.map((file) => {
  const { data, content } = matter(fs.readFileSync(path.join(BLOG_DIR, file), "utf8"));
  return { file, slug: file.replace(/\.mdx$/, ""), data, body: content, date: asDate(data.date) };
});
// Archived guides stay in the repo but cannot publish. They still count as
// real slugs so an old link is not a typo; they do not count as live targets.
const knownSlugs = new Set(posts.map((post) => post.slug));
const live = posts.filter((post) => post.data.draft !== true && post.data.archived !== true);
const dateOf = new Map(live.map((post) => [post.slug, post.date]));
const reviewedSlugs = new Set(live.filter((post) => post.data.reviewed === true).map((post) => post.slug));
const reviewedInCategory = new Map();
for (const post of live) {
  if (post.data.reviewed !== true) continue;
  const category = String(post.data.category);
  reviewedInCategory.set(category, (reviewedInCategory.get(category) ?? 0) + 1);
}
const indexableHubs = new Set([...CATEGORIES].filter((category) => (reviewedInCategory.get(category) ?? 0) >= 3));
const firstDate = live.reduce((min, post) => (post.date < min ? post.date : min), "9999-12-31");

const problems = [];
const byDate = new Map();

for (const post of live) {
  const fail = (message) => problems.push(`${post.file}: ${message}`);
  const { data, body, date } = post;

  if (!data.title) fail("missing title");
  const description = String(data.description ?? "");
  // 160 must match DESCRIPTION_MAX in ../src/lib/seo.ts (plain node cannot import that .ts).
  if (description.length < 120 || description.length > 160) fail(`description is ${description.length} chars (want 120-160)`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail(`bad date "${date}"`);
  if (!CATEGORIES.has(String(data.category))) fail(`unknown category "${data.category}"`);

  // The launch batch shares its first day; after that, one article per day.
  // Reviewed guides are the quality batch and may share a day with each other
  // or with an older unreviewed guide.
  if (date !== firstDate && data.reviewed !== true) {
    if (byDate.has(date)) fail(`shares publish date ${date} with ${byDate.get(date)}`);
    byDate.set(date, post.file);
  }

  for (const [, slug] of body.matchAll(/\]\(\/blog\/([a-z0-9-]+)(?:#[^)]*)?\)/g)) {
    if (!CATEGORIES.has(slug) && !knownSlugs.has(slug)) fail(`broken link /blog/${slug}`);
    else if (CATEGORIES.has(slug) && !indexableHubs.has(slug)) fail(`link to thin hub /blog/${slug}`);
    else if (!CATEGORIES.has(slug) && !reviewedSlugs.has(slug)) fail(`link to non-reviewed guide /blog/${slug}`);
  }
  for (const slug of Array.isArray(data.related) ? data.related : []) {
    if (!knownSlugs.has(slug)) fail(`related slug "${slug}" doesn't exist`);
    else if (!reviewedSlugs.has(slug)) fail(`related slug "${slug}" is not a reviewed guide`);
  }
  // Every guide needs at least one link that works on its publish day.
  const liveLinks = [...body.matchAll(/\]\(\/blog\/([a-z0-9-]+)/g)].filter(
    ([, slug]) => indexableHubs.has(slug) || (reviewedSlugs.has(slug) && (dateOf.get(slug) ?? "9999") <= date),
  );
  if (!liveLinks.length) fail("no /blog link that is live on its publish day");

  const prose = body
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`[^`]*`/g, "")
    .replace(/<[A-Z][^>]*\/?>/g, "");
  for (const [brace] of prose.matchAll(/\{[^}]*\}/g)) fail(`bare ${brace} (wrap mana symbols in backticks)`);

  const ctas = [...body.matchAll(/<DeckLabCTA\b[^>]*>/g)];
  if (!ctas.length) fail("no <DeckLabCTA />");
  for (const [tag] of ctas) {
    const format = tag.match(/format="([^"]+)"/)?.[1];
    if (format && !FORMATS.has(format)) fail(`DeckLabCTA format "${format}" isn't supported`);
  }
  const adLines = body.split("\n").filter((line) => line.includes("<InArticleAd"));
  if (data.reviewed === true) {
    if (adLines.length < 2) fail(`${adLines.length} <InArticleAd /> (want 2)`);
    for (const line of adLines) if (line.trim() !== "<InArticleAd />") fail("<InArticleAd /> must be alone on its line");
  } else if (adLines.length) {
    fail("unreviewed guide includes <InArticleAd />; ads stay on reviewed guides");
  }
  if (/^# /m.test(body)) fail('body has a "# " h1 (the title is the h1)');
  // Spell the game out at least once; "MTG" alone isn't clear to every reader.
  if (!body.includes("Magic: The Gathering")) fail('never says "Magic: The Gathering" (spell it out at first mention)');

  const words = body.replace(/<[^>]+>|[#>*_`|-]/g, " ").split(/\s+/).filter(Boolean).length;
  if (words < 900 || words > 3500) fail(`${words} words (want 900-3,500)`);
  if (data.reviewed === true) problems.push(...proseGateProblems({ file: post.file, body, oracle }));
}

const scheduled = live.filter((post) => post.date > new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date()));
if (problems.length) {
  console.error(`${problems.length} problem(s) in ${live.length} guides:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log(`${live.length} guides OK (${scheduled.length} scheduled for later).`);

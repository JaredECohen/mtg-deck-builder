// The guides section: MDX articles committed under web/content/blog.
//
// Publishing is scheduled by each article's `date`: a post is live once that
// day has arrived in New York (America/New_York), and hidden everywhere
// until then (index, hubs, related, sitemap, RSS, direct URL). Pages that
// list posts revalidate hourly (BLOG_REVALIDATE_SECONDS), so a post dated
// tomorrow appears tomorrow without a deploy.

import fs from "node:fs";
import path from "node:path";

import matter from "gray-matter";

// Canonical host is the apex. www.mtgdecklab.app is a Vercel-level 308 to
// this origin, so metadataBase, the sitemap, and RSS stay on this host.
export const SITE_URL = "https://mtgdecklab.app";
export const SITE_NAME = "MTG Deck Lab";
export const AUTHOR = "Jared Cohen";
/** Reviewed guides are signed by the desk. Unreviewed guides are not. */
export const GUIDE_AUTHOR = "Deck Lab Editorial";

/** Byline and method link. Only a reviewed guide is signed by the desk. */
export function articleCredit(post: { reviewed: boolean; author: string }): { byline: string; showMethod: boolean } {
  if (post.reviewed) return { byline: post.author || GUIDE_AUTHOR, showMethod: true };
  return { byline: post.author || AUTHOR, showMethod: false };
}

const BLOG_DIR = path.join(process.cwd(), "content", "blog");

export const CATEGORIES = {
  "learn-to-play": {
    label: "Learn to Play",
    description:
      "New to Magic: The Gathering? Start here: how a game works, how to read a card, and the mistakes almost every new player makes.",
  },
  formats: {
    label: "Formats Explained",
    description:
      "Commander rules and brackets, Pioneer Challenger decks, deck size and life, and legality: what the reviewed format guides actually cover.",
  },
  "deck-archetypes": {
    label: "Deck Archetypes & Styles",
    description:
      "Burn, control, and combo from the printed Pioneer lists, sacrifice and mill plans, and the deckbuilding fundamentals behind them: mana curves, budget lists, and your first Commander deck.",
  },
  strategy: {
    label: "Strategy & Improvement",
    description: "Play better games: mulligans, sideboarding and the decisions that separate good players from great ones.",
  },
  sets: {
    label: "Set Guides",
    description:
      "Nine set guides from one Scryfall booster census: size, rarity, removal, fixing, keywords, and the Commander precon each guide opens.",
  },
} as const;

export type CategoryId = keyof typeof CATEGORIES;

export function isCategory(value: string): value is CategoryId {
  return Object.prototype.hasOwnProperty.call(CATEGORIES, value);
}

/** Pages that list or render posts re-render at most this often. */
export const BLOG_REVALIDATE_SECONDS = 3600;

/** Today's date (YYYY-MM-DD) in New York, the publishing time zone. */
export function publishingToday(now: Date = new Date()): string {
  // Server-only override for previewing the schedule, e.g. GUIDES_TODAY=2026-11-01.
  const override = process.env.GUIDES_TODAY;
  if (override && /^\d{4}-\d{2}-\d{2}$/.test(override)) return override;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now);
}

export type PostMeta = {
  slug: string;
  title: string;
  description: string;
  date: string;
  updated: string;
  category: CategoryId;
  keywords: string[];
  related: string[];
  readingMinutes: number;
  wordCount: number;
  /** Passed the guide rubric. Unreviewed posts stay reachable but noindex. */
  reviewed: boolean;
  author: string;
};

export type Post = PostMeta & {
  body: string;
  toc: { id: string; title: string }[];
};

/** Heading text → anchor id. Shared with the MDX heading renderer. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

function plainText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[#>*_`|-]/g, " ");
}

function readPost(file: string): Post | null {
  const slug = file.replace(/\.mdx$/, "");
  const raw = fs.readFileSync(path.join(BLOG_DIR, file), "utf8");
  const { data, content } = matter(raw);
  // Drafts and archived guides are kept on disk and out of the site.
  if (data.draft === true || data.archived === true) return null;
  if (!isCategory(String(data.category))) {
    throw new Error(`content/blog/${file}: unknown category "${data.category}"`);
  }
  for (const field of ["title", "description", "date"]) {
    if (!data[field]) throw new Error(`content/blog/${file}: missing frontmatter "${field}"`);
  }
  const wordCount = plainText(content).split(/\s+/).filter(Boolean).length;
  const toc = Array.from(content.matchAll(/^## (.+)$/gm), (match) => {
    const title = match[1].trim();
    return { id: slugify(title), title };
  });
  const asDate = (value: unknown) => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value));
  return {
    slug,
    title: String(data.title),
    description: String(data.description),
    date: asDate(data.date),
    updated: asDate(data.updated ?? data.date),
    category: data.category as CategoryId,
    keywords: Array.isArray(data.keywords) ? data.keywords.map(String) : [],
    related: Array.isArray(data.related) ? data.related.map(String) : [],
    readingMinutes: Math.max(1, Math.round(wordCount / 230)),
    wordCount,
    reviewed: data.reviewed === true,
    author: data.reviewed === true ? (data.author ? String(data.author) : GUIDE_AUTHOR) : data.author ? String(data.author) : "",
    body: content,
    toc,
  };
}

let cache: Post[] | null = null;

/** Every non-draft post, including scheduled ones, newest first. */
export function allPostsIncludingScheduled(): Post[] {
  if (cache) return cache;
  const files = fs.existsSync(BLOG_DIR) ? fs.readdirSync(BLOG_DIR).filter((f) => f.endsWith(".mdx")) : [];
  cache = files
    .map(readPost)
    .filter((post): post is Post => post !== null)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.title.localeCompare(b.title)));
  return cache;
}

/** Published posts (dated today or earlier in New York), newest first. */
export function allPosts(): Post[] {
  const today = publishingToday();
  return allPostsIncludingScheduled().filter((post) => post.date <= today);
}

/** Reviewed posts that are allowed into the index, sitemap, and RSS. */
export function indexablePosts(): Post[] {
  return allPosts().filter((post) => post.reviewed);
}

export function getPost(slug: string): Post | undefined {
  return allPosts().find((post) => post.slug === slug);
}

export function postsInCategory(category: CategoryId): Post[] {
  return indexablePosts().filter((post) => post.category === category);
}

/** A category hub is indexable only when it has enough reviewed guides to be a real section. */
export const MIN_INDEXABLE_HUB = 3;

export function isIndexableHub(category: CategoryId): boolean {
  return postsInCategory(category).length >= MIN_INDEXABLE_HUB;
}

/** Category chips in the guides nav. Thin hubs are omitted; their URLs redirect. */
export function categoryNavIds(): CategoryId[] {
  return (Object.keys(CATEGORIES) as CategoryId[]).filter((id) => isIndexableHub(id));
}

/**
 * Paths in the sitemap before shared-deck URLs. Hub paths are included only
 * when the hub itself is indexable.
 */
export function indexableStaticPaths(): string[] {
  return [
    "/",
    "/blog",
    ...categoryNavIds().map((id) => `/blog/${id}`),
    ...indexablePosts().map((post) => `/blog/${post.slug}`),
    "/method",
    "/about",
    "/contact",
    "/privacy",
    "/terms",
  ];
}

/**
 * A `/blog/...` href is emitted only for a reviewed guide or an indexable hub.
 * Anything else (unreviewed, archived, thin hub, unknown slug) is not a link.
 */
export function indexableBlogPath(href: string): string | null {
  const match = href.match(/^\/blog\/([a-z0-9-]+)(#[a-z0-9-]*)?$/);
  if (!match) return null;
  const [, slug, hash = ""] = match;
  if (isCategory(slug)) return isIndexableHub(slug) ? `/blog/${slug}${hash}` : null;
  const post = getPost(slug);
  if (!post?.reviewed) return null;
  return `/blog/${slug}${hash}`;
}

/** Frontmatter `related` first, then other posts in the same category. */
export function relatedPosts(post: Post, limit = 3): Post[] {
  const picked: Post[] = [];
  for (const slug of post.related) {
    const match = getPost(slug);
    if (match && match.reviewed && match.slug !== post.slug && !picked.includes(match)) picked.push(match);
  }
  for (const other of postsInCategory(post.category)) {
    if (picked.length >= limit) break;
    if (other.slug !== post.slug && !picked.includes(other)) picked.push(other);
  }
  return picked.slice(0, limit);
}

export function formatDate(iso: string): string {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

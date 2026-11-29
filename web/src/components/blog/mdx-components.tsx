import Link from "next/link";
import React, { type ComponentPropsWithoutRef, type ReactNode } from "react"; // classic JSX runtime for tsx --test

import { AdSlot } from "@/components/ad-slot";
import { ADSENSE_IN_ARTICLE_SLOT } from "@/lib/ads";
import {
  AFFILIATE_DISCLOSURE,
  blogSubId,
  externalAnchorRel,
  isAffiliateUrl,
  tcgplayerMassEntryUrl,
} from "@/lib/affiliate";
import { indexableBlogPath, slugify } from "@/lib/blog";
import { catalogFetchedAt, getCatalogDeck } from "@/lib/example-catalog";
import { exampleBuilderHref } from "@/lib/example-decks";
import type { FormatName } from "@/lib/types";

const FORMATS: FormatName[] = ["standard", "modern", "pioneer", "legacy", "commander"];

/** Pinned Scryfall default-cards bulk. Not the MTGJSON catalog fetch date. */
export const SCRYFALL_BULK_DATE = "2026-11-01";
export const SCRYFALL_PRICE_SOURCE = "scryfall-nonfoil";

/** Scryfall-sum prices use SCRYFALL_BULK_DATE. AllPricesToday keeps the MTGJSON fetch date. */
export function deckPriceCaption(
  analysis: { total_cost_usd: number; price_source?: string },
  mtgjsonFetchedAt: string,
): string {
  const total = analysis.total_cost_usd.toFixed(2);
  if (analysis.price_source === SCRYFALL_PRICE_SOURCE) {
    return `Scryfall nonfoil sum $${total} (pinned bulk ${SCRYFALL_BULK_DATE}).`;
  }
  return `Product-printing total $${total} (MTGJSON AllPricesToday, ${mtgjsonFetchedAt || "the catalog fetch"}).`;
}

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (node && typeof node === "object" && "props" in node) {
    return textOf((node as { props: { children?: ReactNode } }).props.children);
  }
  return "";
}

/** "Try this in Deck Lab": opens the builder with the format and brief filled in. */
export function DeckLabCTA({
  format,
  brief,
  title = "Try it in Deck Lab",
  children,
}: {
  format?: FormatName;
  brief?: string;
  title?: string;
  children?: ReactNode;
}) {
  const params = new URLSearchParams();
  if (format && FORMATS.includes(format)) params.set("format", format);
  if (brief) params.set("brief", brief);
  const query = params.toString();
  const href = `/${query ? `?${query}` : ""}#builder`;
  return (
    <aside className="blog-cta">
      <strong className="blog-cta-title">{title}</strong>
      <div className="blog-cta-body">
        {children ?? <p>Build a legal, playable deck around this idea and see why each card made the list.</p>}
      </div>
      <Link className="button blog-cta-button" href={href}>
        {brief ? `Build: “${brief}”` : "Open the deck builder"}
      </Link>
    </aside>
  );
}

/** In-article ad break. Renders nothing until AdSense and its slot are configured. */
export function InArticleAd() {
  return <AdSlot slot={ADSENSE_IN_ARTICLE_SLOT} className="blog-ad" />;
}

/** Unreviewed guides keep the MDX tag but must not mount an ad unit. */
export function HiddenInArticleAd() {
  return null;
}

/** Official product list, with a button that opens the builder prefilled via ?example=. */
export function DeckBlock({
  id,
  subId = "",
  affiliate = false,
}: {
  id: string;
  /** Page tag for Impact. Reviewed guides pass blog-<slug>. */
  subId?: string;
  /** Unreviewed guides stay on a plain tcgplayer.com URL. */
  affiliate?: boolean;
}) {
  const deck = getCatalogDeck(id);
  if (!deck) {
    return <p>Example deck “{id}” is not in the priced catalog.</p>;
  }
  const fetchedAt = catalogFetchedAt();
  const priceCaption = deckPriceCaption(deck.analysis, fetchedAt);
  const commanders =
    deck.analysis.price_source === SCRYFALL_PRICE_SOURCE && Array.isArray(deck.commanders) && deck.commanders.length
      ? deck.commanders
      : deck.commander
        ? [deck.commander]
        : [];
  const buyUrl = tcgplayerMassEntryUrl(
    [
      ...deck.mainboard,
      ...deck.sideboard,
      ...commanders.map((name) => ({ name, quantity: 1 })),
    ],
    { subId, affiliate },
  );
  const showDisclosure = isAffiliateUrl(buyUrl);
  const goldfish = deck.analysis.goldfish;
  const kill = goldfish ? goldfish.avg_kill_turn : null;
  const tokens = deck.analysis.tokens_skipped ?? [];
  return (
    <section className="deck-block" aria-label={deck.name}>
      <h3 className="deck-block-title">{deck.name}</h3>
      <p className="deck-block-meta">
        {deck.type}, released {deck.release_date}. {priceCaption}
        {deck.analysis.unpriced?.length
          ? ` Priced cards only, ${deck.analysis.unpriced.length} unpriced (${deck.analysis.unpriced.join(", ")}).`
          : ""}
        {tokens.length ? ` Token cards stay in the list and stay out of the sum (${tokens.join(", ")}).` : ""}
        {goldfish
          ? kill != null
            ? ` Goldfish average winning turn ${kill} over ${goldfish.games} games.`
            : ` Goldfish win rate ${(goldfish.win_rate * 100).toFixed(0)}% over ${goldfish.games} games.`
          : ""}
      </p>
      {commanders.length ? (
        <p>
          <strong>{commanders.length > 1 ? "Commanders" : "Commander"}:</strong> {commanders.join(", ")}
        </p>
      ) : null}
      <div className="deck-block-list">
        <ul>
          {deck.mainboard.map((card) => (
            <li key={card.name}>
              {card.quantity} {card.name}
            </li>
          ))}
        </ul>
        {deck.sideboard.length ? (
          <>
            <p>
              <strong>Sideboard</strong>
            </p>
            <ul>
              {deck.sideboard.map((card) => (
                <li key={`side-${card.name}`}>
                  {card.quantity} {card.name}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
      <p className="deck-block-actions">
        <Link className="button blog-cta-button" href={exampleBuilderHref(deck.id)}>
          Open this list in the deck builder
        </Link>
      </p>
      <p className="deck-block-sources">
        <a href={buyUrl} target="_blank" rel={externalAnchorRel(buyUrl)}>
          Price this list on TCGplayer
        </a>
        {deck.source_url ? (
          <>
            {" · "}
            <a href={deck.source_url}>Wizards source</a>
          </>
        ) : null}
        {" · "}
        <a href={deck.mtgjson_deck_url}>MTGJSON deck file</a>
      </p>
      {showDisclosure ? <p className="affiliate-disclosure">{AFFILIATE_DISCLOSURE}</p> : null}
    </section>
  );
}

/** Wizards Fan Content Policy notice. Shown on every reviewed guide. */
export function FanContentNotice() {
  return (
    <aside className="blog-callout">
      <strong className="blog-callout-title">Fan Content</strong>
      <p>
        This is unofficial Fan Content permitted under the{" "}
        <a href="https://company.wizards.com/en/legal/fancontentpolicy">Fan Content Policy</a>. Not approved/endorsed
        by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.
      </p>
    </aside>
  );
}

export function Callout({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <aside className="blog-callout">
      {title ? <strong className="blog-callout-title">{title}</strong> : null}
      <div>{children}</div>
    </aside>
  );
}

function Heading2(props: ComponentPropsWithoutRef<"h2">) {
  const id = slugify(textOf(props.children));
  return (
    <h2 id={id} {...props}>
      <a href={`#${id}`} className="blog-heading-anchor">
        {props.children}
      </a>
    </h2>
  );
}

function Heading3(props: ComponentPropsWithoutRef<"h3">) {
  return <h3 id={slugify(textOf(props.children))} {...props} />;
}

function Anchor({ href = "", ...props }: ComponentPropsWithoutRef<"a">) {
  // Only reviewed guides and indexable hubs stay links. Unreviewed, archived,
  // scheduled, and thin-hub targets render as plain text.
  if (href.startsWith("/blog/")) {
    const path = indexableBlogPath(href);
    if (!path) return <span>{props.children}</span>;
    return <Link href={path} {...props} />;
  }
  if (href.startsWith("/")) return <Link href={href} {...props} />;
  return <a {...props} href={href} target="_blank" rel={externalAnchorRel(href)} />;
}

function Table(props: ComponentPropsWithoutRef<"table">) {
  return (
    <div className="blog-table-wrap">
      <table {...props} />
    </div>
  );
}

export const mdxComponents = {
  h2: Heading2,
  h3: Heading3,
  a: Anchor,
  table: Table,
  DeckLabCTA,
  DeckBlock,
  FanContentNotice,
  InArticleAd,
  Callout,
};

/** Reviewed posts keep the ad break and may affiliate-wrap DeckBlock. Every other post renders the ad tag as nothing and leaves buy links untracked. */
export function mdxComponentsForPost(reviewed: boolean, slug = "") {
  function GuideDeckBlock({ id }: { id: string }) {
    const track = reviewed && slug.length > 0;
    return <DeckBlock id={id} subId={track ? blogSubId(slug) : ""} affiliate={track} />;
  }
  if (reviewed) return { ...mdxComponents, DeckBlock: GuideDeckBlock };
  return { ...mdxComponents, InArticleAd: HiddenInArticleAd, DeckBlock: GuideDeckBlock };
}

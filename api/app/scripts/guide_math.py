"""Reproducible figures for the reviewed evergreen guides.

Curve quartiles use the same inclusive quantiles as the precon census
(`precon_stats.distribution`) on the unique Commander lists. Hypergeometric
probabilities are exact counts: opening hands of 7, then the London mulligan
to 6 as the chance a 7-card hand can bottom one card and keep 2, 3, 4, or 5
lands. No model is called.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

from app.scripts.precon_stats import distribution

REPO = Path(__file__).resolve().parents[3]
FACTS_PATH = REPO / "web" / "src" / "data" / "precon_facts.json"
OUT_PATH = REPO / "web" / "src" / "data" / "guide_math.json"

OPENING_HAND = 7
COMMANDER_CARDS = 99
CONSTRUCTED_CARDS = 60
COMMANDER_LANDS = range(33, 41)
CONSTRUCTED_LANDS = range(22, 27)
CURVE_DIGITS = 1
AVERAGE_DIGITS = 2


def percent(probability: float) -> float:
    """One decimal percent, matching the guide tables."""
    return float(f"{100 * probability:.1f}")


def hypergeometric(population: int, successes: int, draws: int, observed: int) -> float:
    if observed < 0 or observed > draws or observed > successes:
        return 0.0
    if draws - observed > population - successes:
        return 0.0
    return (
        math.comb(successes, observed)
        * math.comb(population - successes, draws - observed)
        / math.comb(population, draws)
    )


def keep_two_to_four(population: int, lands: int, draws: int = OPENING_HAND) -> float:
    """P(a 7-card hand can bottom one card and keep 2, 3, 4, or 5 lands).

    Hands with 2, 3, or 4 lands can bottom a spell. A hand with 5 lands can
    bottom a land and keep 4. Fewer than 2, or 6 or more, cannot reach that band
    by bottoming a single card.
    """
    total = sum(hypergeometric(population, lands, draws, count) for count in (2, 3, 4, 5))
    return percent(total)


def average_mana_value(curve: list[dict]) -> float:
    """Quantity-weighted mean. The top bucket is stored as mana value 7 and counts as 7."""
    cards = sum(int(point["card_count"]) for point in curve)
    if cards <= 0:
        raise ValueError("curve has no nonland cards")
    total = sum(int(point["mana_value"]) * int(point["card_count"]) for point in curve)
    return total / cards


EXACT_HANDS = (2, 3, 4)
BOTTOM_FROM = 5


def _stats(pairs: list[tuple[str, int | float]], *, ndigits: int, rounding: str = "half_even") -> dict:
    full = distribution(pairs, ndigits=ndigits, rounding=rounding)
    return {key: full[key] for key in ("min", "p25", "median", "p75", "max", "mean")}


def unique_commander_decks(facts: dict) -> list[dict]:
    reprints: set[str] = set()
    for group in facts["summary"]["duplicate_reprints"]:
        for copy in group["copies"]:
            reprints.add(copy["id"])
    decks = []
    for deck_id, deck in facts["decks"].items():
        if deck.get("format") != "commander" or deck_id in reprints:
            continue
        decks.append(deck)
    return decks


def _land_row(population: int, lands: int) -> dict:
    exactly = {
        hand: percent(hypergeometric(population, lands, OPENING_HAND, hand))
        for hand in (2, 3, 4)
    }
    return {
        "lands": lands,
        "exactly_2": exactly[2],
        "exactly_3": exactly[3],
        "exactly_4": exactly[4],
        "keep_2_to_4": keep_two_to_four(population, lands),
    }


def build_guide_math(facts: dict) -> dict:
    decks = unique_commander_decks(facts)
    if len(decks) != facts["summary"]["commander_precons"]:
        raise ValueError(f"expected {facts['summary']['commander_precons']} unique lists, found {len(decks)}")
    counts = {}
    for metric, field in (
        ("lands", "land_count"),
        ("ramp", "ramp_count"),
        ("draw", "draw_count"),
        ("removal", "removal_count"),
    ):
        counts[metric] = _stats([(deck["id"], deck[field]) for deck in decks], ndigits=CURVE_DIGITS)
    curve = {}
    for mana_value in range(8):
        pairs = []
        for deck in decks:
            point = deck["mana_curve"][mana_value]
            if int(point["mana_value"]) != mana_value:
                raise ValueError(f"{deck['id']} curve is out of order")
            pairs.append((deck["id"], int(point["card_count"])))
        curve[str(mana_value)] = {
            "mana_value": mana_value,
            **_stats(pairs, ndigits=CURVE_DIGITS, rounding="half_up"),
        }
    averages = _stats(
        [(deck["id"], average_mana_value(deck["mana_curve"])) for deck in decks],
        ndigits=AVERAGE_DIGITS,
    )
    return {
        "unique_lists": len(decks),
        "opening_hand": OPENING_HAND,
        "commander_cards": COMMANDER_CARDS,
        "constructed_cards": CONSTRUCTED_CARDS,
        "price_median": facts["summary"]["price_complete"]["median"],
        "counts": counts,
        "average_mana_value": averages,
        "curve": curve,
        "hands": {str(hand): hand for hand in (*EXACT_HANDS, BOTTOM_FROM)},
        "exact_columns": len(EXACT_HANDS),
        "next_exact_columns": len(EXACT_HANDS) - 1,
        "cards_per_mulligan": 1,
        "commander_deck_size": COMMANDER_CARDS + 1,
        "lands_wrath_lists": sum(1 for deck in facts["decks"].values() if deck.get("name") == "Land's Wrath"),
        "average_example_lists": 2,
        "average_example_smooth": 1,
        "hyper": {
            "commander99": {str(lands): _land_row(COMMANDER_CARDS, lands) for lands in COMMANDER_LANDS},
            "constructed60": {str(lands): _land_row(CONSTRUCTED_CARDS, lands) for lands in CONSTRUCTED_LANDS},
        },
    }


def main() -> None:
    facts = json.loads(FACTS_PATH.read_text(encoding="utf-8"))
    payload = build_guide_math(facts)
    OUT_PATH.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()

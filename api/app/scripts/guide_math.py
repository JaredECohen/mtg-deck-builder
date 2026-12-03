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
import re
from pathlib import Path

from app.scripts.precon_stats import distribution

REPO = Path(__file__).resolve().parents[3]
FACTS_PATH = REPO / "web" / "src" / "data" / "precon_facts.json"
TYPES_PATH = REPO / "web" / "src" / "data" / "census_type_lines.json"
DECKS_PATH = REPO / "api" / "app" / "data" / "official_decks.json"
OUT_PATH = REPO / "web" / "src" / "data" / "guide_math.json"
EXAMPLE_DECKS_PATH = REPO / "web" / "src" / "data" / "example-decks.json"
BUDGET_TABLE = (
    "mtgjson-AzoriusSpirits_Q06",
    "mtgjson-MonoRedBurn_Q06",
    "mtgjson-GraveDanger_SCD",
    "mtgjson-TokenTriumph_SCD",
)
ARCHETYPE_PLANS = (
    "mtgjson-MonoRedBurn_Q06",
    "mtgjson-DimirControl_Q08",
    "mtgjson-LotusFieldCombo_Q06",
)
RULES_PATH = REPO / "web" / "content" / "rules" / "MagicCompRules-20261106.txt"
BRACKET_PATH = REPO / "web" / "content" / "rules" / "commander-bracket-limits.txt"
BRACKET_SOURCE = "https://magic.wizards.com/en/formats/commander"
BRACKET_QUOTE = (
    "Bracket 1 and 2 decks exclude Game Changers. "
    "Bracket 3 allows for up to three Game Changers. "
    "Brackets 4 and 5 allow for unlimited Game Changers."
)
_CAP_WORDS = {"three": 3}

TOKEN_LAYOUTS = {"token", "double_faced_token", "emblem", "art_series"}
TYPE_ORDER = ("Land", "Creature", "Planeswalker", "Battle", "Instant", "Sorcery", "Enchantment", "Artifact")
TYPE_KEYS = ("land", "creature", "planeswalker", "instant", "sorcery", "enchantment", "artifact")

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


def _rule_line(line: str, rule_id: str) -> bool:
    if not line.startswith(rule_id):
        return False
    return len(line) == len(rule_id) or not line[len(rule_id)].isalnum()


def rule_body(text: str, rule_id: str) -> str:
    """The pinned Comprehensive Rules paragraph for ``rule_id``."""
    lines = text.splitlines()
    start = next((i for i, line in enumerate(lines) if _rule_line(line, rule_id)), -1)
    if start < 0:
        raise KeyError(rule_id)
    chunk = [lines[start]]
    for line in lines[start + 1 :]:
        if len(line) >= 4 and line[:3].isdigit() and not line[3].isalnum():
            break
        chunk.append(line)
    return "\n".join(chunk)


def cited_rule_number(text: str, rule_id: str, quote: str) -> int:
    """The integer a dated rules paragraph states, or raise if the quote drifted."""
    body = rule_body(text, rule_id)
    if quote not in body:
        raise ValueError(f"{rule_id} no longer contains {quote!r}")
    digits = [int(part) for part in quote.split() if part.isdigit()]
    if len(digits) != 1:
        raise ValueError(f"{quote!r} does not state one integer")
    return digits[0]


def _is_token_type(type_line: str) -> bool:
    for face in type_line.split("//"):
        words = face.replace("—", " ").replace("–", " ").split()
        if "Token" in words:
            return True
    return False


def _skip_front_card(info: dict | list | None) -> dict | None:
    """A front_card row is the memorabilia face, not the sleeveable card."""
    if info is None:
        return None
    rows = info if isinstance(info, list) else [info]
    for row in rows:
        if str(row.get("layout") or "") != "front_card":
            return row
    return None


def resolve_type_line(name: str, cards: dict) -> dict | None:
    info = _skip_front_card(cards.get(name))
    if info is None and " // " in name:
        info = _skip_front_card(cards.get(name.split(" // ", 1)[0]))
    return info


def bracket_policy(text: str) -> dict:
    """Per-bracket Game Changer limits copied from the pinned Wizards page."""
    if f"source: {BRACKET_SOURCE}" not in text:
        raise ValueError("bracket limits source drifted")
    if BRACKET_QUOTE not in text:
        raise ValueError("bracket limits quote drifted")
    cap = re.search(r"up to (three|\d+) Game Changers", BRACKET_QUOTE)
    if cap is None:
        raise ValueError("bracket cap drifted")
    token = cap.group(1)
    cap_value = int(token) if token.isdigit() else _CAP_WORDS[token]
    ids = {str(number): number for number in range(1, 6)}
    for number in ids:
        if not re.search(rf"\b{number}\b", BRACKET_QUOTE):
            raise ValueError(f"bracket {number} left the quote")
    return {"source": BRACKET_SOURCE, "cap": cap_value, "ids": ids}


def primary_type(type_line: str) -> str:
    """One bucket for the front face. Land wins, then creature, then the other card types."""
    face = (type_line or "").split("//", 1)[0]
    words = face.split("—", 1)[0].split("–", 1)[0].split()
    for label in TYPE_ORDER:
        if label in words:
            return label.lower()
    return "other"


def type_mix(facts: dict, cards: dict, decks: list[dict]) -> dict:
    """Median copies of each front-face type on the unique Commander mainboards."""
    by_file = {deck["file_name"]: deck for deck in decks}
    reprints = {copy["id"] for group in facts["summary"]["duplicate_reprints"] for copy in group["copies"]}
    columns = {key: [] for key in TYPE_KEYS}
    for product in decks_from(decks_path()):
        fact = by_file.get(product["file_name"])
        if fact is None or fact["id"] in reprints or fact.get("format") != "commander":
            continue
        counts = {key: 0 for key in TYPE_KEYS}
        for card in product.get("mainboard") or []:
            info = resolve_type_line(str(card.get("name") or ""), cards)
            if info is None:
                continue
            if info.get("layout") in TOKEN_LAYOUTS or _is_token_type(str(info.get("type_line") or "")):
                continue
            bucket = primary_type(str(info.get("type_line") or ""))
            if bucket not in counts:
                continue
            counts[bucket] += int(card.get("quantity") or 0)
        for key in TYPE_KEYS:
            columns[key].append((fact["id"], counts[key]))
    return {key: _stats(columns[key], ndigits=CURVE_DIGITS) for key in TYPE_KEYS}


def decks_path() -> Path:
    return DECKS_PATH


def decks_from(path: Path) -> list[dict]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    return [deck for deck in payload["decks"] if deck.get("format") == "commander"]


def color_widths(decks: list[dict]) -> dict:
    """How many colors the commander's identity contains, colorless included as 0."""
    counts = {str(width): 0 for width in range(6)}
    for deck in decks:
        width = len(deck.get("color_identity") or [])
        counts[str(width)] = counts.get(str(width), 0) + 1
    return {width: {"decks": count} for width, count in counts.items()}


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


BUDGET_CEILING_USD = 50


def budget_counts(facts: dict, ceiling: float = BUDGET_CEILING_USD) -> dict:
    """Lists whose Scryfall sum is strictly under the page ceiling.

    The ceiling is the question the budget page asks. It is not a card price.
    Every compared sum is that deck's price_usd from the precon snapshot.
    The same facts object and ceiling are not walked again.
    """
    slot = getattr(budget_counts, "_slot", None)
    if slot is None or slot[0] is not facts:
        slot = (facts, {})
        budget_counts._slot = slot
    cached = slot[1].get(ceiling)
    if cached is not None:
        return cached
    pioneer = 0
    commander = 0
    for deck in facts["decks"].values():
        price = deck.get("price_usd")
        if not isinstance(price, (int, float)) or price >= ceiling:
            continue
        fmt = deck.get("format")
        if fmt == "pioneer":
            pioneer += 1
        elif fmt == "commander":
            commander += 1
        else:
            raise ValueError(f"unexpected format under the ceiling: {fmt}")
    result = {
        "ceiling_usd": ceiling,
        "lists": pioneer + commander,
        "pioneer": pioneer,
        "commander": commander,
    }
    slot[1][ceiling] = result
    return result


def budget_partial(facts: dict, ceiling: float = BUDGET_CEILING_USD) -> dict:
    """Commander lists under the ceiling whose sum leaves a card out."""
    partial = []
    for deck in facts["decks"].values():
        price = deck.get("price_usd")
        if deck.get("format") != "commander":
            continue
        if not isinstance(price, (int, float)) or price >= ceiling:
            continue
        missing = deck.get("unpriced") or []
        if missing:
            partial.append(deck)
    if any(len(deck.get("unpriced") or []) != 1 for deck in partial):
        raise ValueError("partial commander lists do not each have one unpriced card")
    names = sorted(deck.get("name") or "" for deck in partial)
    expected = ["Mystic Intellect", "Nature's Vengeance"]
    if names != expected:
        raise ValueError(f"partial commander lists are {', '.join(names)}")
    return {"lists": len(partial), "unpriced_each": 1 if partial else 0}


def token_triumph_printing_usd() -> float:
    decks = json.loads(EXAMPLE_DECKS_PATH.read_text(encoding="utf-8"))["decks"]
    total = decks["token-triumph"]["analysis"]["total_cost_usd"]
    if not isinstance(total, (int, float)):
        raise ValueError("token triumph product printing missing")
    return total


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
    rules = RULES_PATH.read_text(encoding="utf-8")
    policy = bracket_policy(BRACKET_PATH.read_text(encoding="utf-8"))
    type_cards = json.loads(TYPES_PATH.read_text(encoding="utf-8"))["cards"]
    budget = budget_counts(facts)
    partial = budget_partial(facts)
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
        "starting_life": cited_rule_number(rules, "103.4", "starting life total of 20"),
        "commander_life": cited_rule_number(rules, "903.7", "life total to 40"),
        "commander_damage": cited_rule_number(rules, "903.10a", "21 or more combat damage"),
        "life_loss": cited_rule_number(rules, "104.3b", "life total is 0 or less"),
        "bracket_source": policy["source"],
        "game_changer_cap": policy["cap"],
        "bracket_ids": policy["ids"],
        "types": type_mix(facts, type_cards, decks),
        "color_width": color_widths(decks),
        "limited_cards": cited_rule_number(rules, "100.2b", "minimum deck size of 40"),
        "budget_ceiling_usd": budget["ceiling_usd"],
        "budget_lists": budget["lists"],
        "budget_pioneer": budget["pioneer"],
        "budget_commander": budget["commander"],
        "budget_shown": len(BUDGET_TABLE),
        "budget_partial": partial["lists"],
        "budget_unpriced_each": partial["unpriced_each"],
        "archetype_plans": len(ARCHETYPE_PLANS),
        "token_triumph_printing_usd": token_triumph_printing_usd(),
    }


def main() -> None:
    facts = json.loads(FACTS_PATH.read_text(encoding="utf-8"))
    payload = build_guide_math(facts)
    OUT_PATH.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()

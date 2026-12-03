"""The evergreen-guide figures recompute from the precon census and from combinatorics."""

import json
import math

from app.scripts.guide_math import (
    COMMANDER_CARDS,
    CONSTRUCTED_CARDS,
    FACTS_PATH,
    OPENING_HAND,
    OUT_PATH,
    TYPES_PATH,
    average_mana_value,
    build_guide_math,
    hypergeometric,
    keep_two_to_four,
    percent,
    resolve_type_line,
)


def test_average_mana_value_counts_the_top_bucket_as_seven():
    assert average_mana_value([{"mana_value": mv, "card_count": 0} for mv in range(7)] + [{"mana_value": 7, "card_count": 4}]) == 7
    mixed = [{"mana_value": mv, "card_count": 0} for mv in range(8)]
    mixed[2]["card_count"] = 2
    mixed[4]["card_count"] = 2
    assert average_mana_value(mixed) == 3


def test_hypergeometric_matches_a_counted_fraction():
    # 60 cards, 24 lands, opening 7, exactly 3 lands.
    expected = math.comb(24, 3) * math.comb(36, 4) / math.comb(60, 7)
    assert hypergeometric(60, 24, 7, 3) == expected
    assert percent(expected) == 30.9
    total = sum(hypergeometric(60, 24, 7, count) for count in range(8))
    assert abs(total - 1) < 1e-12


def test_london_keep_is_the_sum_of_four_land_counts_before_rounding():
    raw = sum(hypergeometric(99, 38, 7, count) for count in (2, 3, 4, 5))
    assert keep_two_to_four(99, 38) == percent(raw)
    # Bottoming one card cannot turn 0 or 1 land into 2, nor 6 or 7 into 4.
    assert hypergeometric(99, 38, 7, 0) > 0
    assert hypergeometric(99, 38, 7, 6) > 0


def test_keep_rate_rises_as_the_deck_adds_lands():
    commander = [keep_two_to_four(COMMANDER_CARDS, lands) for lands in range(33, 41)]
    constructed = [keep_two_to_four(CONSTRUCTED_CARDS, lands) for lands in range(22, 27)]
    assert commander == sorted(commander)
    assert constructed == sorted(constructed)
    assert len(set(commander)) == len(commander)


def test_curve_quartiles_round_half_up():
    from app.scripts.precon_stats import round_half_up

    assert round_half_up(8.25, 1) == 8.3
    assert round_half_up(2.25, 1) == 2.3
    assert round_half_up(17.75, 1) == 17.8
    facts = json.loads(FACTS_PATH.read_text(encoding="utf-8"))
    built = build_guide_math(facts)
    assert built["curve"]["4"]["p25"] == 8.3
    assert built["curve"]["7"]["p25"] == 2.3
    assert built["curve"]["3"]["p75"] == 17.8
    assert built["curve"]["0"]["max"] == 5
    assert built["cards_per_mulligan"] == 1
    assert built["commander_deck_size"] == 100
    assert built["exact_columns"] == 3
    assert built["next_exact_columns"] == 2
    assert built["lands_wrath_lists"] == 1
    assert built["hands"]["5"] == 5


def test_front_card_layout_resolves_to_the_real_card():
    cards = {
        "Savage Lands": [
            {"type_line": "Card", "layout": "front_card"},
            {"type_line": "Land", "layout": "normal"},
        ],
        "Blink": [
            {"type_line": "Card", "layout": "front_card"},
            {"type_line": "Enchantment — Saga", "layout": "saga"},
            {"type_line": "Card", "layout": "front_card"},
        ],
    }
    assert resolve_type_line("Savage Lands", cards)["type_line"] == "Land"
    assert resolve_type_line("Blink", cards)["type_line"] == "Enchantment — Saga"
    committed = json.loads(TYPES_PATH.read_text(encoding="utf-8"))["cards"]
    assert committed["Savage Lands"]["layout"] != "front_card"
    assert committed["Savage Lands"]["type_line"] == "Land"
    assert committed["Blink"]["type_line"] == "Enchantment — Saga"
    assert committed["Blink"]["layout"] == "saga"


def test_life_totals_and_type_mix_recompute_from_the_snapshots():
    from app.scripts.guide_math import RULES_PATH, cited_rule_number

    facts = json.loads(FACTS_PATH.read_text(encoding="utf-8"))
    built = build_guide_math(facts)
    rules = RULES_PATH.read_text(encoding="utf-8")
    assert built["starting_life"] == cited_rule_number(rules, "103.4", "starting life total of 20") == 20
    assert built["commander_life"] == cited_rule_number(rules, "903.7", "life total to 40") == 40
    assert built["commander_damage"] == cited_rule_number(rules, "903.10a", "21 or more combat damage") == 21
    assert built["life_loss"] == cited_rule_number(rules, "104.3b", "life total is 0 or less") == 0
    assert built["game_changer_cap"] == 3
    assert built["bracket_ids"] == {"1": 1, "2": 2, "3": 3, "4": 4, "5": 5}
    assert built["bracket_source"] == "https://magic.wizards.com/en/formats/commander"
    assert "up to three Game Changers" in (RULES_PATH.parent / "commander-bracket-limits.txt").read_text(encoding="utf-8")
    assert built["commander_deck_size"] == cited_rule_number(rules, "903.5a", "exactly 100 cards") == 100
    assert built["types"]["land"]["median"] == built["counts"]["lands"]["median"] == facts["summary"]["lands"]["median"]
    assert built["types"]["land"]["max"] == built["counts"]["lands"]["max"]
    assert sum(row["decks"] for row in built["color_width"].values()) == built["unique_lists"] == 174
    assert built["color_width"]["3"]["decks"] == 85
    assert built["color_width"]["2"]["decks"] == 59
    assert built["types"]["creature"]["median"] == 28
    assert built["types"]["planeswalker"]["median"] == 0
    assert built["types"]["enchantment"]["median"] == 5
    assert built["types"]["instant"]["median"] == 6
    assert built["types"]["land"]["max"] == 44
    assert built["limited_cards"] == cited_rule_number(rules, "100.2b", "minimum deck size of 40") == 40
    assert built["budget_ceiling_usd"] == 50
    assert built["budget_lists"] == 31
    assert built["budget_pioneer"] == 8
    assert built["budget_commander"] == 23
    assert built["budget_pioneer"] + built["budget_commander"] == built["budget_lists"]


def test_committed_guide_math_matches_the_census_and_the_builder():
    facts = json.loads(FACTS_PATH.read_text(encoding="utf-8"))
    built = build_guide_math(facts)
    stored = json.loads(OUT_PATH.read_text(encoding="utf-8"))
    assert stored == built
    assert built["unique_lists"] == facts["summary"]["commander_precons"] == 174
    assert built["opening_hand"] == OPENING_HAND == 7
    for metric in ("lands", "ramp", "draw", "removal"):
        for stat in ("min", "p25", "median", "p75", "max", "mean"):
            assert built["counts"][metric][stat] == facts["summary"][metric][stat]
    assert built["price_median"] == facts["summary"]["price_complete"]["median"] == 75.41
    assert built["average_mana_value"]["median"] == 3.61
    assert built["curve"]["3"]["median"] == 16
    assert built["curve"]["2"]["median"] == 13
    assert built["hyper"]["constructed60"]["24"]["exactly_3"] == 30.9
    assert built["hyper"]["commander99"]["38"]["exactly_3"] == 29.6
    assert built["hyper"]["commander99"]["38"]["keep_2_to_4"] == 81.7

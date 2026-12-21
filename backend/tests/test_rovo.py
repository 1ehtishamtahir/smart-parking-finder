import re
from datetime import date

from app.engine.analysis import run_what_if
from app.engine.models import RovoSessionState
from app.engine.rovo import handle_rovo_message, resolve_date_phrase
from app.engine.sample_site import build_sample_site, default_visitor_day_demand


def test_resolve_date_phrase_weekdays_and_iso():
    monday = date(2026, 12, 21)
    assert resolve_date_phrase("Friday", monday) == date(2026, 12, 25)
    assert resolve_date_phrase("tomorrow", monday) == date(2026, 12, 22)
    assert resolve_date_phrase("2026-12-30", monday) == date(2026, 12, 30)
    # Asking "Monday" on a Monday resolves to today (never past)
    assert resolve_date_phrase("Monday", monday) == monday


def test_rovo_asks_for_missing_date_then_matches_panel_exactly():
    site = build_sample_site()
    demand = default_visitor_day_demand()
    today = date(2026, 12, 21)
    state = RovoSessionState()

    t1 = handle_rovo_message("What happens if we close row C?", state, site, 1, demand, today=today)
    assert "date" in t1.reply.lower()
    assert t1.what_if is None

    t2 = handle_rovo_message("Friday", t1.state, site, 1, demand, today=today)
    expected = run_what_if(site, 1, demand, ["C"], date(2026, 12, 25), today=today)
    assert t2.what_if is not None
    assert t2.what_if.changed.unserved_count == expected.changed.unserved_count
    assert str(expected.changed.unserved_count) in t2.reply
    assert str(demand.seed) in t2.reply

    t3 = handle_rovo_message("Which bay type runs short?", t2.state, site, 1, demand, today=today)
    for btype, cnt in expected.changed.shortfall_by_type.items():
        if cnt > 0:
            assert btype in t3.reply.lower()

    t4 = handle_rovo_message("Is there a fix?", t3.state, site, 1, demand, today=today)
    assert t4.fix_result is not None
    assert "fix" in t4.reply.lower()


def test_rovo_unknown_row_lists_valid_rows_with_zero_numbers():
    site = build_sample_site()
    demand = default_visitor_day_demand()
    t = handle_rovo_message(
        "What happens if we close row Z on Friday?",
        RovoSessionState(),
        site,
        1,
        demand,
        today=date(2026, 12, 21),
    )
    assert t.what_if is None
    assert "A, B, C, D" in t.reply
    assert re.findall(r"\d+", t.reply) == []


def test_rovo_past_date_rejected_with_zero_numbers():
    site = build_sample_site()
    demand = default_visitor_day_demand()
    t = handle_rovo_message(
        "What happens if we close row C on 2026-12-01?",
        RovoSessionState(),
        site,
        1,
        demand,
        today=date(2026, 12, 21),
    )
    assert t.what_if is None
    assert t.error is True
    assert "past" in t.reply.lower()
    assert re.findall(r"\d+", t.reply) == []


def test_rovo_invalid_site_reports_error_with_zero_numbers():
    site = build_sample_site()
    site.entrance = None
    demand = default_visitor_day_demand()
    t = handle_rovo_message(
        "What happens if we close row C on Friday?",
        RovoSessionState(),
        site,
        1,
        demand,
        today=date(2026, 12, 21),
    )
    assert t.what_if is None
    assert t.error is True
    assert "entrance" in t.reply.lower()
    assert re.findall(r"\d+", t.reply) == []


def test_rovo_can_find_bay_for_driver():
    site = build_sample_site()
    demand = default_visitor_day_demand()
    t = handle_rovo_message(
        "Find a bay for a visitor at 09:00",
        RovoSessionState(),
        site,
        1,
        demand,
        today=date(2026, 12, 21),
    )
    assert t.finder_result is not None
    assert t.finder_result.found is True
    assert t.finder_result.bay_id in t.reply

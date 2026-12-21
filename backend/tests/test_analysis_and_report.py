from datetime import date, timedelta

import pytest
from app.engine.analysis import run_what_if, test_fix
from app.engine.models import FixSpec
from app.engine.report import build_decision_report
from app.engine.sample_site import build_sample_site, default_visitor_day_demand


def test_what_if_rejects_past_date():
    site = build_sample_site()
    demand = default_visitor_day_demand()
    yesterday = date.today() - timedelta(days=1)
    with pytest.raises(ValueError, match="past"):
        run_what_if(site, 1, demand, ["C"], yesterday)


def test_what_if_compares_normal_and_changed_on_same_seed():
    site = build_sample_site()
    demand = default_visitor_day_demand()
    future = date.today() + timedelta(days=3)
    res = run_what_if(site, 1, demand, ["C"], future)
    assert res.baseline.seed == res.changed.seed == demand.seed
    assert res.added_unserved == res.changed.unserved_count - res.baseline.unserved_count
    assert res.changed.unserved_count > res.baseline.unserved_count
    assert res.accessibility_alert is True
    assert res.accessibility_warning is not None


def test_fix_rejects_standard_to_ev_reassignment():
    site = build_sample_site()
    demand = default_visitor_day_demand()
    future = date.today() + timedelta(days=3)
    fix = FixSpec(fix_type="reassign_bays", target_bay_type="ev", count=3)
    res = test_fix(site, 1, demand, ["C"], future, fix)
    assert res.applied is False
    assert res.helped is False
    assert "charger" in res.verdict.lower() or "ev" in res.verdict.lower()


def test_fix_accessible_reassignment_requires_near_door_adjacent_pairs():
    site = build_sample_site()
    demand = default_visitor_day_demand()
    future = date.today() + timedelta(days=3)
    fix = FixSpec(fix_type="reassign_bays", target_bay_type="accessible", count=2)
    res = test_fix(site, 1, demand, ["A", "B", "C"], future, fix)
    assert res.applied is False
    assert res.helped is False


def test_fix_accessible_reassignment_pairs_two_standard_bays_in_row_a_or_b():
    site = build_sample_site()
    demand = default_visitor_day_demand()
    future = date.today() + timedelta(days=3)
    fix = FixSpec(fix_type="reassign_bays", target_bay_type="accessible", count=2)
    res = test_fix(site, 1, demand, ["C"], future, fix)
    assert res.applied is True
    assert res.helped is True
    assert res.target_shortfall_after < res.target_shortfall_before
    assert len(res.reassigned_bay_ids) == 2


def test_overflow_fix_reduces_shortfall_and_reports_honestly():
    site = build_sample_site()
    demand = default_visitor_day_demand()
    future = date.today() + timedelta(days=3)
    fix = FixSpec(fix_type="overflow_bays", target_bay_type="ev", count=5)
    res = test_fix(site, 1, demand, ["C"], future, fix)
    assert res.applied is True
    assert res.helped is True
    assert res.unserved_after < res.unserved_before
    assert "mobile" in res.feasibility_note.lower() or "temporary" in res.feasibility_note.lower()


def test_fix_that_does_not_help_says_so_explicitly():
    site = build_sample_site()
    demand = default_visitor_day_demand()
    future = date.today() + timedelta(days=3)
    # Standard bays already have 0 shortfall on Row C closure, so adding standard overflow does not help
    fix = FixSpec(fix_type="overflow_bays", target_bay_type="standard", count=4)
    res = test_fix(site, 1, demand, ["C"], future, fix)
    assert res.applied is True
    assert res.helped is False
    assert "did not" in res.verdict.lower()


def test_decision_report_contains_required_traceability_and_stable_key():
    site = build_sample_site()
    demand = default_visitor_day_demand()
    future = date.today() + timedelta(days=3)
    wi = run_what_if(site, 2, demand, ["C"], future)
    p1 = build_decision_report(1, "FAC-101", "Resurface row C on Friday", wi)
    p2 = build_decision_report(1, "FAC-101", "Resurface row C on Friday", wi)
    assert p1.idempotency_key == p2.idempotency_key
    assert "Simulated" in p1.markdown
    assert str(demand.seed) in p1.markdown
    assert "v2" in p1.markdown
    assert "assumptions" in p1.markdown.lower()

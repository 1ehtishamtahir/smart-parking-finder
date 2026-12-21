import pytest
from app.engine.models import AisleBlock, DemandSettings
from app.engine.routing import compute_bay_routes, validate_site
from app.engine.sample_site import build_blank_site, build_sample_site, default_visitor_day_demand


def test_sample_site_counts_and_validity():
    site = build_sample_site()
    assert len(site.rows) == 4
    assert site.rows == ["A", "B", "C", "D"]
    assert len(site.bays) == 60
    counts = {
        t: sum(1 for b in site.bays if b.bay_type == t)
        for t in ["accessible", "ev", "visitor", "standard", "closed"]
    }
    assert counts == {"accessible": 6, "ev": 8, "visitor": 6, "standard": 40, "closed": 0}
    res = validate_site(site)
    assert res.valid is True
    assert res.errors == []
    assert res.unreachable_bays == []


def test_missing_entrance_or_door_blocks_validation():
    site = build_sample_site()
    site.entrance = None
    res = validate_site(site)
    assert res.valid is False
    assert any("entrance" in e.lower() for e in res.errors)

    site2 = build_sample_site()
    site2.building_door = None
    res2 = validate_site(site2)
    assert res2.valid is False
    assert any("door" in e.lower() for e in res2.errors)


def test_blocked_aisle_flags_exact_unreachable_bays():
    site = build_sample_site()
    site.blocked_aisles = [AisleBlock(row="C", col=10)]
    res = validate_site(site)
    assert res.valid is False
    assert "C10" in res.unreachable_bays
    assert "C15" in res.unreachable_bays
    assert "C09" not in res.unreachable_bays


def test_routes_prefer_closer_bays_deterministically():
    site = build_sample_site()
    routes = compute_bay_routes(site)
    assert len(routes) == 60
    assert routes["A01"].total_distance_m < routes["D15"].total_distance_m
    assert routes["A01"].drive_path[0] == site.entrance
    assert routes["A01"].walk_path[-1] == site.building_door


def test_blank_custom_site_supports_custom_rows():
    custom = build_blank_site(name="West Deck", rows=["North", "South"], bays_per_row=8)
    assert len(custom.bays) == 16
    assert validate_site(custom).valid is True


def test_demand_settings_rejects_shares_over_100():
    with pytest.raises(ValueError):
        DemandSettings(
            preset_name="Invalid",
            total_drivers=50,
            arrival_peak_hour=9.0,
            arrival_spread_minutes=90,
            mean_stay_minutes=180,
            visitor_share=40,
            ev_share=40,
            permit_share=30,
            seed=2026,
        )


def test_default_visitor_day_demand_is_valid():
    demand = default_visitor_day_demand()
    assert demand.employee_share == 100 - demand.visitor_share - demand.ev_share - demand.permit_share
    assert demand.employee_share > 0

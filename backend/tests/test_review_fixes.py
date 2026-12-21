from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database import Base, get_db
from app.engine.analysis import test_fix
from app.engine.finder import find_best_bay
from app.engine.models import DemandSettings, FixSpec, RovoSessionState
from app.engine.rovo import handle_rovo_message
from app.engine.sample_site import build_sample_site, default_visitor_day_demand
from app.main import app


@pytest.fixture()
def client():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine, future=True)
    Base.metadata.create_all(bind=engine)

    def _override_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_db
    with TestClient(app) as tc:
        yield tc
    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=engine)


def test_important_1_rovo_ev_word_boundary_no_collision():
    site = build_sample_site()
    demand = default_visitor_day_demand()
    today = date(2026, 12, 21)

    # "evening" must not trigger EV driver type
    t_find = handle_rovo_message(
        "Find a bay for a visitor this evening",
        RovoSessionState(),
        site,
        1,
        demand,
        today=today,
    )
    assert t_find.finder_result is not None
    assert t_find.finder_result.driver_type == "visitor"

    # "prevent accessible shortfall" must target accessible, not ev
    t1 = handle_rovo_message(
        "What happens if we close row C on Friday?",
        RovoSessionState(),
        site,
        1,
        demand,
        today=today,
    )
    t2 = handle_rovo_message(
        "Is there a fix to prevent accessible shortfall?",
        t1.state,
        site,
        1,
        demand,
        today=today,
    )
    assert t2.fix_result is not None
    assert t2.fix_result.fix.target_bay_type == "accessible"


def test_important_2_rovo_multi_row_and_clause_parsing():
    site = build_sample_site()
    demand = default_visitor_day_demand()
    today = date(2026, 12, 21)

    t1 = handle_rovo_message(
        "What happens if we close row C and row D on Friday?",
        RovoSessionState(),
        site,
        1,
        demand,
        today=today,
    )
    assert t1.error is False
    assert t1.what_if is not None
    assert t1.what_if.closed_rows == ["C", "D"]

    t2 = handle_rovo_message(
        "What happens if we close row C on Friday, is there an issue?",
        RovoSessionState(),
        site,
        1,
        demand,
        today=today,
    )
    assert t2.error is False
    assert t2.what_if is not None
    assert t2.what_if.closed_rows == ["C"]


def test_important_3_rovo_explicit_count_did_it_help_and_stale_state_no_crash():
    site = build_sample_site()
    demand = default_visitor_day_demand()
    today = date(2026, 12, 21)

    t1 = handle_rovo_message(
        "What happens if we close row C on Friday?",
        RovoSessionState(),
        site,
        1,
        demand,
        today=today,
    )
    t2 = handle_rovo_message(
        "Test 4 overflow visitor bays",
        t1.state,
        site,
        1,
        demand,
        today=today,
    )
    assert t2.fix_result is not None
    assert t2.fix_result.fix.target_bay_type == "visitor"
    assert t2.fix_result.fix.count == 4

    # "Did it help?" must quote the tested visitor fix, not overwrite with accessible
    t3 = handle_rovo_message("Did it help?", t2.state, site, 1, demand, today=today)
    assert t3.fix_result is not None
    assert t3.fix_result.fix.target_bay_type == "visitor"
    assert t3.fix_result.fix.count == 4

    # Asking for a fix after last_target_date has passed must return error=True cleanly (no ValueError crash)
    future_today = date(2026, 12, 28)
    t_stale = handle_rovo_message("Is there a fix?", t1.state, site, 1, demand, today=future_today)
    assert t_stale.error is True


def test_important_5_report_preview_and_post_respect_site_version(client: TestClient):
    s1 = client.post("/api/site/sample", headers={"X-ParkTwin-Role": "editor"}).json()["site"]
    wi = client.post("/api/work-items/demo", headers={"X-ParkTwin-Role": "editor"}).json()["item"]

    # Mutate site to v2
    layout = s1["layout"]
    layout["bays"][20]["bay_type"] = "closed"
    client.post("/api/site", json={"layout": layout}, headers={"X-ParkTwin-Role": "editor"})

    future = (date.today() + timedelta(days=4)).isoformat()
    prev = client.post(
        "/api/report-preview",
        json={"work_item_id": wi["id"], "closed_rows": ["C"], "target_date": future, "site_version": 1},
    )
    assert prev.status_code == 200
    assert prev.json()["site_version"] == 1
    assert "v1" in prev.json()["markdown"]

    post = client.post(
        f"/api/work-items/{wi['id']}/comments",
        json={"closed_rows": ["C"], "target_date": future, "site_version": 1},
        headers={"X-ParkTwin-Role": "editor"},
    )
    assert post.status_code == 200
    assert post.json()["comment"]["metadata"]["site_version"] == 1


def test_important_8_require_editor_fails_closed_and_handles_uppercase_viewer(client: TestClient):
    # Missing header must return 403 (fail closed)
    r_missing = client.post("/api/site/sample")
    assert r_missing.status_code == 403

    # Uppercase VIEWER must return 403 (not 422)
    r_upper = client.post("/api/site/sample", headers={"X-ParkTwin-Role": "VIEWER"})
    assert r_upper.status_code == 403


def test_important_10_fix_verdict_accurate_when_target_drops_but_total_unchanged():
    site = build_sample_site()
    # Tight standard-bay demand so reassigning standard -> visitor shifts shortfall to standard
    demand = DemandSettings(
        preset_name="Tight",
        total_drivers=150,
        arrival_peak_hour=9.5,
        arrival_spread_minutes=30,
        mean_stay_minutes=300,
        visitor_share=10,
        ev_share=5,
        permit_share=5,
        seed=2026,
    )
    future = date.today() + timedelta(days=3)
    res = test_fix(site, 1, demand, ["C"], future, FixSpec(fix_type="reassign_bays", target_bay_type="visitor", count=6))
    assert res.helped is False
    assert "remained 0" not in res.verdict.lower()
    assert f"{res.target_shortfall_before} to {res.target_shortfall_after}" in res.verdict


def test_important_11_validation_rejects_unknown_rows_and_duplicate_bay_ids(client: TestClient):
    s1 = client.post("/api/site/sample", headers={"X-ParkTwin-Role": "editor"}).json()["site"]

    # Unknown closed row in /api/find-bay -> 422
    r_find = client.post(
        "/api/find-bay",
        json={"driver_type": "visitor", "time_minute": 540, "closed_rows": ["Z"]},
    )
    assert r_find.status_code == 422

    # Unknown closed row in /api/scenarios -> 422
    future = (date.today() + timedelta(days=4)).isoformat()
    r_sc = client.post(
        "/api/scenarios",
        json={"name": "Bad Row", "closed_rows": ["Z"], "target_date": future},
        headers={"X-ParkTwin-Role": "editor"},
    )
    assert r_sc.status_code == 422

    # Duplicate bay ID in /api/site -> 422
    dup_layout = s1["layout"]
    dup_layout["bays"].append(dup_layout["bays"][0])
    r_dup = client.post(
        "/api/site",
        json={"layout": dup_layout},
        headers={"X-ParkTwin-Role": "editor"},
    )
    assert r_dup.status_code == 422


def test_realism_snapshots_include_by_type_utilization_and_route_steps():
    from app.engine.simulator import run_simulation

    site = build_sample_site()
    demand = default_visitor_day_demand()
    sim = run_simulation(site, demand, closed_rows=["C"])
    assert sim.first_shortfall_time is not None
    assert len(sim.snapshots) > 0
    for snap in sim.snapshots:
        assert set(snap.by_type.keys()) == {"accessible", "ev", "visitor", "standard"}
        assert snap.by_type["ev"].closed == 5
        assert snap.by_type["ev"].open == 3

    found = find_best_bay(site, demand, "visitor", 540)
    assert found.found is True
    assert len(found.route_steps) >= 3
    assert set(found.by_type.keys()) == {"accessible", "ev", "visitor", "standard"}


def test_minor_polish_case_insensitive_aisle_block_effective_count_and_rovo_time():
    import re
    from app.engine.models import AisleBlock
    from app.engine.routing import validate_site
    from app.engine.report import build_decision_report
    from app.engine.analysis import run_what_if

    site = build_sample_site()
    site.blocked_aisles = [AisleBlock(row="c", col=10)]
    val = validate_site(site)
    assert val.valid is False
    assert "C10" in val.unreachable_bays

    # Rovo invalid site message has zero digits and no mangled empty parentheses
    t_inv = handle_rovo_message(
        "What happens if we close row C on Friday?",
        RovoSessionState(),
        site,
        1,
        default_visitor_day_demand(),
        today=date(2026, 12, 21),
    )
    assert t_inv.error is True
    assert re.findall(r"\d+", t_inv.reply) == []
    assert "()" not in t_inv.reply

    # Rovo rejects "yesterday" and out-of-range time (10pm) cleanly
    clean_site = build_sample_site()
    demand = default_visitor_day_demand()
    t_yest = handle_rovo_message(
        "What happens if we close row C yesterday?",
        RovoSessionState(),
        clean_site,
        1,
        demand,
        today=date(2026, 12, 21),
    )
    assert t_yest.error is True
    assert "past" in t_yest.reply.lower()

    t_late = handle_rovo_message(
        "Find a bay for a visitor at 10pm",
        RovoSessionState(),
        clean_site,
        1,
        demand,
        today=date(2026, 12, 21),
    )
    assert t_late.error is True
    assert t_late.finder_result is None

    # Accessible overflow capped at 4 reports effective_count=4 in report markdown
    future = date(2026, 12, 25)
    wi = run_what_if(clean_site, 1, demand, ["C"], future, today=date(2026, 12, 21))
    fx = test_fix(
        clean_site,
        1,
        demand,
        ["C"],
        future,
        FixSpec(fix_type="overflow_bays", target_bay_type="accessible", count=6),
        today=date(2026, 12, 21),
    )
    assert fx.effective_count == 4
    rep = build_decision_report(1, "FAC-101", "Resurface row C", wi, fx)
    assert "4 × `Accessible` (capped from 6)" in rep.markdown

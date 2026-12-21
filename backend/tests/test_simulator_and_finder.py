import time

from app.engine.finder import find_best_bay
from app.engine.models import DemandSettings
from app.engine.sample_site import build_sample_site, default_visitor_day_demand
from app.engine.simulator import run_simulation


def test_determinism_same_seed_gives_identical_results():
    site = build_sample_site()
    demand = default_visitor_day_demand()
    r1 = run_simulation(site, demand, closed_rows=["C"])
    r2 = run_simulation(site, demand, closed_rows=["C"])
    assert r1.model_dump() == r2.model_dump()


def test_sample_visitor_day_normal_vs_row_c_closure_behavior():
    site = build_sample_site()
    demand = default_visitor_day_demand()
    normal = run_simulation(site, demand)
    changed = run_simulation(site, demand, closed_rows=["C"])
    assert normal.total_drivers == normal.parked_count + normal.unserved_count == demand.total_drivers
    assert changed.total_drivers == changed.parked_count + changed.unserved_count == demand.total_drivers
    assert normal.unserved_count == 0
    assert changed.unserved_count > 0
    # Visitor finds a bay at 09:00 on normal day
    v_normal = find_best_bay(site, demand, "visitor", 540)
    assert v_normal.found is True
    assert v_normal.bay_type == "visitor"
    assert v_normal.explanation


def test_permit_holder_never_offered_standard_bay():
    site = build_sample_site()
    for b in site.bays:
        if b.bay_type == "accessible":
            b.bay_type = "closed"
    demand = default_visitor_day_demand()
    res = find_best_bay(site, demand, "permit_holder", 540)
    assert res.found is False
    assert "accessible" in res.reason.lower()
    assert res.bay_id is None


def test_departures_processed_before_arrivals_and_finder_exact_minute():
    site = build_sample_site()
    for b in site.bays:
        if b.bay_type == "visitor" and b.id != "A05":
            b.bay_type = "closed"
    demand = DemandSettings(
        preset_name="Boundary",
        total_drivers=2,
        arrival_peak_hour=9.0,
        arrival_spread_minutes=1,
        mean_stay_minutes=60,
        visitor_share=100,
        ev_share=0,
        permit_share=0,
        seed=7,
    )
    sim = run_simulation(site, demand)
    assert len(sim.intervals) >= 1
    dep_min = sim.intervals[0].departure_minute
    finder = find_best_bay(site, demand, "visitor", dep_min)
    assert finder.found is True
    assert finder.bay_id == "A05"


def test_all_rows_closed_does_not_crash_or_divide_by_zero():
    site = build_sample_site()
    demand = default_visitor_day_demand()
    sim = run_simulation(site, demand, closed_rows=["A", "B", "C", "D"])
    assert sim.parked_count == 0
    assert sim.unserved_count == demand.total_drivers
    assert sim.peak_occupancy_pct == 0.0
    finder = find_best_bay(site, demand, "employee", 540, closed_rows=["A", "B", "C", "D"])
    assert finder.found is False


def test_scalability_60_bays_150_drivers_under_5_seconds():
    site = build_sample_site()
    demand = default_visitor_day_demand().model_copy(update={"total_drivers": 150})
    t0 = time.perf_counter()
    sim = run_simulation(site, demand, closed_rows=["C"])
    elapsed = time.perf_counter() - t0
    assert elapsed < 5.0
    assert sim.total_drivers == 150

from __future__ import annotations

import random

from app.engine.models import (
    Bay,
    BayRoute,
    BayType,
    BayTypeUtilization,
    DemandSettings,
    DriverEvent,
    DriverType,
    OccupancyInterval,
    SimulationResult,
    SiteLayout,
    TimeSnapshot,
)
from app.engine.routing import compute_bay_routes, validate_site

DAY_START_MINUTE = 420  # 07:00
DAY_END_MINUTE = 1200  # 20:00
SNAPSHOT_STEP_MINUTES = 15

COMPATIBLE_BAY_TYPES: dict[DriverType, tuple[BayType, ...]] = {
    "permit_holder": ("accessible",),
    "ev": ("ev",),
    "visitor": ("visitor",),
    "employee": ("standard",),
}

DRIVER_TO_BAY_CATEGORY: dict[DriverType, str] = {
    "permit_holder": "accessible",
    "ev": "ev",
    "visitor": "visitor",
    "employee": "standard",
}

STAY_MULTIPLIER: dict[DriverType, float] = {
    "visitor": 0.55,
    "ev": 0.90,
    "permit_holder": 1.0,
    "employee": 1.05,
}

BAY_CATEGORIES: tuple[str, ...] = ("accessible", "ev", "visitor", "standard")


def format_minute(minute: int) -> str:
    hours, mins = divmod(minute, 60)
    return f"{hours:02d}:{mins:02d}"


def compute_by_type_utilization(
    layout: SiteLayout,
    effective_bays: list[Bay],
    occupied_bay_ids: set[str],
) -> dict[str, BayTypeUtilization]:
    """Compute live per-bay-type occupied/open/closed/free counts at a point in time."""
    orig_counts = {cat: 0 for cat in BAY_CATEGORIES}
    for b in layout.bays:
        if b.bay_type in orig_counts:
            orig_counts[b.bay_type] += 1

    open_by_cat = {cat: 0 for cat in BAY_CATEGORIES}
    occ_by_cat = {cat: 0 for cat in BAY_CATEGORIES}
    for b in effective_bays:
        if b.bay_type in open_by_cat:
            open_by_cat[b.bay_type] += 1
            if b.id in occupied_bay_ids:
                occ_by_cat[b.bay_type] += 1

    out: dict[str, BayTypeUtilization] = {}
    for cat in BAY_CATEGORIES:
        op = open_by_cat[cat]
        occ = occ_by_cat[cat]
        closed = max(0, orig_counts[cat] - op)
        free = max(0, op - occ)
        pct = round((occ / op) * 100.0, 1) if op > 0 else (100.0 if closed > 0 else 0.0)
        out[cat] = BayTypeUtilization(
            bay_type=cat,
            occupied=occ,
            open=op,
            closed=closed,
            free=free,
            utilization_pct=pct,
        )
    return out


def generate_drivers(demand: DemandSettings) -> list[DriverEvent]:
    """Generate realistic, deterministic multi-wave driver arrival/departure events from demand + seed."""
    rng = random.Random(demand.seed)

    n_total = demand.total_drivers
    n_visitor = round(n_total * demand.visitor_share / 100)
    n_ev = round(n_total * demand.ev_share / 100)
    n_permit = round(n_total * demand.permit_share / 100)

    while n_visitor + n_ev + n_permit > n_total:
        if n_visitor >= n_ev and n_visitor >= n_permit and n_visitor > 0:
            n_visitor -= 1
        elif n_ev >= n_permit and n_ev > 0:
            n_ev -= 1
        elif n_permit > 0:
            n_permit -= 1

    n_employee = n_total - n_visitor - n_ev - n_permit

    driver_types: list[DriverType] = (
        ["permit_holder"] * n_permit
        + ["ev"] * n_ev
        + ["visitor"] * n_visitor
        + ["employee"] * n_employee
    )
    rng.shuffle(driver_types)

    peak_minute = demand.arrival_peak_hour * 60.0
    spread = float(demand.arrival_spread_minutes)

    events: list[DriverEvent] = []
    for idx, d_type in enumerate(driver_types, start=1):
        # Realistic driver-type arrival waves while remaining anchored to peak_minute + spread
        if d_type == "visitor" and spread >= 30:
            # Bimodal meeting waves: 65% mid-morning, 35% early afternoon
            if rng.random() < 0.65:
                raw_arrival = rng.gauss(peak_minute + 15.0, spread * 0.75)
            else:
                afternoon_center = min(930.0, peak_minute + 165.0)
                raw_arrival = rng.gauss(afternoon_center, spread * 0.55)
        elif d_type == "ev" and spread >= 30:
            raw_arrival = rng.gauss(peak_minute - 15.0, spread * 0.85)
        elif d_type == "permit_holder" and spread >= 30:
            raw_arrival = rng.gauss(peak_minute - 5.0, spread * 0.85)
        else:
            raw_arrival = rng.gauss(peak_minute, spread)

        arrival = int(round(max(DAY_START_MINUTE, min(DAY_END_MINUTE - 60, raw_arrival))))

        base_stay = demand.mean_stay_minutes * STAY_MULTIPLIER[d_type]
        stay = int(round(max(30.0, min(600.0, base_stay * rng.uniform(0.8, 1.2)))))
        departure = min(DAY_END_MINUTE, arrival + stay)
        if departure <= arrival:
            departure = min(DAY_END_MINUTE, arrival + 30)

        events.append(
            DriverEvent(
                driver_id=idx,
                driver_type=d_type,
                arrival_minute=arrival,
                departure_minute=departure,
            )
        )

    events.sort(key=lambda e: (e.arrival_minute, e.driver_id))
    return events


def _effective_bays(
    layout: SiteLayout,
    closed_rows: list[str] | None = None,
    closed_bays: list[str] | None = None,
    extra_bays: list[Bay] | None = None,
    bay_type_overrides: dict[str, BayType] | None = None,
) -> list[Bay]:
    closed_row_set = {r.lower() for r in (closed_rows or [])}
    closed_bay_set = set(closed_bays or [])
    overrides = bay_type_overrides or {}

    result: list[Bay] = []
    for b in layout.bays:
        b_type: BayType = overrides.get(b.id, b.bay_type)
        if b.row.lower() in closed_row_set or b.id in closed_bay_set:
            b_type = "closed"
        result.append(Bay(id=b.id, row=b.row, col=b.col, bay_type=b_type, is_overflow=b.is_overflow))

    if extra_bays:
        result.extend(extra_bays)
    return result


def run_simulation(
    layout: SiteLayout,
    demand: DemandSettings,
    closed_rows: list[str] | None = None,
    closed_bays: list[str] | None = None,
    extra_bays: list[Bay] | None = None,
    extra_routes: dict[str, BayRoute] | None = None,
    bay_type_overrides: dict[str, BayType] | None = None,
) -> SimulationResult:
    validation = validate_site(layout)
    if not validation.valid:
        raise ValueError("; ".join(validation.errors))

    eff_bays = _effective_bays(layout, closed_rows, closed_bays, extra_bays, bay_type_overrides)
    routes = compute_bay_routes(layout, extra_bays=extra_bays)
    if extra_routes:
        routes.update(extra_routes)

    open_bays = [b for b in eff_bays if b.bay_type != "closed" and b.id in routes]
    closed_bay_count = len(eff_bays) - len(open_bays)
    open_bay_count = len(open_bays)

    bays_by_type: dict[str, list[Bay]] = {cat: [] for cat in BAY_CATEGORIES}
    for b in open_bays:
        if b.bay_type in bays_by_type:
            bays_by_type[b.bay_type].append(b)
    for cat in bays_by_type:
        bays_by_type[cat].sort(
            key=lambda b: (routes[b.id].total_distance_m, routes[b.id].walk_distance_m, b.id)
        )

    drivers = generate_drivers(demand)
    arrivals_by_min: dict[int, list[DriverEvent]] = {}
    for ev in drivers:
        arrivals_by_min.setdefault(ev.arrival_minute, []).append(ev)

    occupied_until: dict[str, int] = {}
    departures_by_min: dict[int, list[str]] = {}

    intervals: list[OccupancyInterval] = []
    snapshots: list[TimeSnapshot] = []
    shortfall_by_type: dict[str, int] = {cat: 0 for cat in BAY_CATEGORIES}
    shortfall_by_type_and_hour: dict[str, dict[int, int]] = {
        cat: {h: 0 for h in range(7, 20)} for cat in BAY_CATEGORIES
    }
    hourly_peak: dict[int, int] = {h: 0 for h in range(7, 20)}
    hourly_unserved: dict[int, int] = {h: 0 for h in range(7, 20)}

    parked_count = 0
    unserved_count = 0
    peak_occ_count = 0
    peak_occ_minute = DAY_START_MINUTE
    first_shortfall_minute: int | None = None

    for minute in range(DAY_START_MINUTE, DAY_END_MINUTE + 1):
        # 1. Departures processed strictly BEFORE arrivals
        leaving_bays = departures_by_min.pop(minute, None)
        if leaving_bays:
            for bay_id in leaving_bays:
                occupied_until.pop(bay_id, None)

        # 2. Arrivals processed in deterministic driver_id order
        arriving = arrivals_by_min.get(minute)
        if arriving:
            hour = min(19, max(7, minute // 60))
            for driver in arriving:
                compatible_types = COMPATIBLE_BAY_TYPES[driver.driver_type]
                chosen: Bay | None = None
                for c_type in compatible_types:
                    for candidate in bays_by_type[c_type]:
                        if candidate.id not in occupied_until:
                            chosen = candidate
                            break
                    if chosen is not None:
                        break

                if chosen is not None:
                    occupied_until[chosen.id] = driver.departure_minute
                    departures_by_min.setdefault(driver.departure_minute, []).append(chosen.id)
                    parked_count += 1
                    intervals.append(
                        OccupancyInterval(
                            bay_id=chosen.id,
                            driver_id=driver.driver_id,
                            driver_type=driver.driver_type,
                            arrival_minute=minute,
                            departure_minute=driver.departure_minute,
                        )
                    )
                else:
                    if first_shortfall_minute is None:
                        first_shortfall_minute = minute
                    unserved_count += 1
                    cat = DRIVER_TO_BAY_CATEGORY[driver.driver_type]
                    shortfall_by_type[cat] += 1
                    shortfall_by_type_and_hour[cat][hour] += 1
                    hourly_unserved[hour] += 1

        occ_now = len(occupied_until)
        if occ_now > peak_occ_count:
            peak_occ_count = occ_now
            peak_occ_minute = minute

        if minute < DAY_END_MINUTE:
            h = min(19, max(7, minute // 60))
            if occ_now > hourly_peak[h]:
                hourly_peak[h] = occ_now

        if (minute - DAY_START_MINUTE) % SNAPSHOT_STEP_MINUTES == 0:
            occ_set = set(occupied_until.keys())
            pct = round((occ_now / open_bay_count) * 100.0, 1) if open_bay_count > 0 else 0.0
            snapshots.append(
                TimeSnapshot(
                    minute=minute,
                    time_label=format_minute(minute),
                    occupied_bay_ids=sorted(occ_set),
                    occupied_count=occ_now,
                    open_bay_count=open_bay_count,
                    occupancy_pct=pct,
                    by_type=compute_by_type_utilization(layout, eff_bays, occ_set),
                )
            )

    peak_occ_pct = (
        round((peak_occ_count / open_bay_count) * 100.0, 1) if open_bay_count > 0 else 0.0
    )

    hourly_occupancy: list[dict[str, int | float | str]] = []
    for h in range(7, 20):
        occ_h = hourly_peak[h]
        pct_h = round((occ_h / open_bay_count) * 100.0, 1) if open_bay_count > 0 else 0.0
        hourly_occupancy.append(
            {
                "hour": h,
                "label": f"{h:02d}:00",
                "peak_occupied": occ_h,
                "occupancy_pct": pct_h,
                "unserved": hourly_unserved[h],
            }
        )

    return SimulationResult(
        seed=demand.seed,
        total_drivers=len(drivers),
        parked_count=parked_count,
        unserved_count=unserved_count,
        open_bay_count=open_bay_count,
        closed_bay_count=closed_bay_count,
        peak_occupancy_count=peak_occ_count,
        peak_occupancy_pct=peak_occ_pct,
        peak_occupancy_time=format_minute(peak_occ_minute),
        first_shortfall_time=(
            format_minute(first_shortfall_minute) if first_shortfall_minute is not None else None
        ),
        shortfall_by_type=shortfall_by_type,
        shortfall_by_type_and_hour=shortfall_by_type_and_hour,
        hourly_occupancy=hourly_occupancy,
        accessible_shortfall_alert=shortfall_by_type["accessible"] > 0,
        intervals=intervals,
        snapshots=snapshots,
        effective_bays=eff_bays,
    )

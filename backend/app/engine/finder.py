from __future__ import annotations

from app.engine.models import BayFinderResult, DemandSettings, DriverType, SiteLayout
from app.engine.routing import compute_bay_routes, validate_site
from app.engine.simulator import (
    COMPATIBLE_BAY_TYPES,
    DAY_END_MINUTE,
    DAY_START_MINUTE,
    DRIVER_TO_BAY_CATEGORY,
    compute_by_type_utilization,
    format_minute,
    run_simulation,
)

DRIVER_LABELS_WITH_ARTICLE: dict[DriverType, str] = {
    "employee": "an employee",
    "visitor": "a visitor",
    "ev": "an EV driver",
    "permit_holder": "an accessible permit holder",
}

BAY_TYPE_LABELS: dict[str, str] = {
    "standard": "standard",
    "accessible": "accessible",
    "ev": "EV charger",
    "visitor": "visitor",
}


def find_best_bay(
    layout: SiteLayout,
    demand: DemandSettings,
    driver_type: DriverType,
    time_minute: int,
    closed_rows: list[str] | None = None,
) -> BayFinderResult:
    if time_minute < DAY_START_MINUTE or time_minute > DAY_END_MINUTE:
        raise ValueError(
            f"Time must be between {format_minute(DAY_START_MINUTE)} and {format_minute(DAY_END_MINUTE)}."
        )

    validation = validate_site(layout)
    if not validation.valid:
        raise ValueError("; ".join(validation.errors))

    canonical_closed: list[str] = []
    if closed_rows:
        row_lookup = {r.lower(): r for r in layout.rows}
        unknown: list[str] = []
        for raw in closed_rows:
            k = raw.strip().lower()
            if not k:
                continue
            if k in row_lookup:
                if row_lookup[k] not in canonical_closed:
                    canonical_closed.append(row_lookup[k])
            else:
                unknown.append(raw.strip())
        if unknown:
            raise ValueError(
                f"Unknown row(s): {', '.join(unknown)}. Valid rows for this site are: {', '.join(layout.rows)}."
            )

    sim = run_simulation(layout, demand, closed_rows=canonical_closed or None)
    routes = compute_bay_routes(layout)
    time_label = format_minute(time_minute)

    occupied_ids = sorted(
        {
            iv.bay_id
            for iv in sim.intervals
            if iv.arrival_minute <= time_minute < iv.departure_minute
        }
    )
    occupied_set = set(occupied_ids)
    by_type = compute_by_type_utilization(layout, sim.effective_bays, occupied_set)

    compatible_types = COMPATIBLE_BAY_TYPES[driver_type]
    cat = DRIVER_TO_BAY_CATEGORY[driver_type]
    bay_label = BAY_TYPE_LABELS[cat]

    total_site_compatible = sum(1 for b in layout.bays if b.bay_type in compatible_types)
    open_compatible = [
        b for b in sim.effective_bays if b.bay_type in compatible_types and b.id in routes
    ]
    closed_compatible_count = max(0, total_site_compatible - len(open_compatible))
    free_compatible = [b for b in open_compatible if b.id not in occupied_set]

    if not free_compatible:
        parts: list[str] = []
        if total_site_compatible == 0:
            parts.append(f"This site has no {bay_label} bays configured.")
        elif len(open_compatible) == 0:
            parts.append(
                f"All {total_site_compatible} {bay_label} bays are closed"
                + (f" (closed rows: {', '.join(canonical_closed)})." if canonical_closed else ".")
            )
        else:
            if closed_compatible_count > 0 and canonical_closed:
                parts.append(
                    f"{closed_compatible_count} {bay_label} bay(s) are closed in row(s) {', '.join(canonical_closed)} "
                    f"and all {len(open_compatible)} open {bay_label} bay(s) are occupied at {time_label}."
                )
            else:
                parts.append(
                    f"All {len(open_compatible)} open {bay_label} bay(s) are occupied at {time_label}."
                )

        if driver_type == "permit_holder":
            parts.append("Standard bays are never offered as accessible bays.")

        return BayFinderResult(
            found=False,
            driver_type=driver_type,
            time_minute=time_minute,
            time_label=time_label,
            reason=" ".join(parts),
            compatible_free_count=0,
            compatible_open_count=len(open_compatible),
            occupied_bay_ids=occupied_ids,
            closed_rows=canonical_closed,
            by_type=by_type,
        )

    free_compatible.sort(
        key=lambda b: (routes[b.id].total_distance_m, routes[b.id].walk_distance_m, b.id)
    )
    best = free_compatible[0]
    route = routes[best.id]
    alternatives = [b.id for b in free_compatible[1:4]]

    route_steps = [
        "Enter at the West Entry Spine (ENTRY).",
        f"Drive along the Entry Spine and turn into Row {best.row} aisle to Bay {best.id} ({route.drive_distance_m}m drive).",
        f"Walk along the pedestrian route from Bay {best.id} to the Building Door ({route.walk_distance_m}m walk).",
    ]

    explanation = (
        f"Bay {best.id} (Row {best.row}, {bay_label}) is the nearest free compatible bay for "
        f"{DRIVER_LABELS_WITH_ARTICLE[driver_type]} at {time_label}: {route.drive_distance_m}m drive + "
        f"{route.walk_distance_m}m walk = {route.total_distance_m}m total "
        f"({len(free_compatible)} of {len(open_compatible)} open {bay_label} bays free)."
    )

    return BayFinderResult(
        found=True,
        driver_type=driver_type,
        time_minute=time_minute,
        time_label=time_label,
        bay_id=best.id,
        row=best.row,
        bay_type=best.bay_type,
        drive_distance_m=route.drive_distance_m,
        walk_distance_m=route.walk_distance_m,
        total_distance_m=route.total_distance_m,
        drive_path=route.drive_path,
        walk_path=route.walk_path,
        route_steps=route_steps,
        alternative_free_bays=alternatives,
        explanation=explanation,
        compatible_free_count=len(free_compatible),
        compatible_open_count=len(open_compatible),
        occupied_bay_ids=occupied_ids,
        closed_rows=canonical_closed,
        by_type=by_type,
    )

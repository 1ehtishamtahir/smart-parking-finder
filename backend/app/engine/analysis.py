from __future__ import annotations

from datetime import date

from app.engine.models import (
    Bay,
    BayType,
    DemandSettings,
    FixSpec,
    FixTestResult,
    SiteLayout,
    WhatIfResult,
)
from app.engine.routing import compute_bay_routes
from app.engine.simulator import BAY_CATEGORIES, run_simulation


def _normalize_closed_rows(layout: SiteLayout, closed_rows: list[str]) -> list[str]:
    lookup = {r.lower(): r for r in layout.rows}
    normalized: list[str] = []
    unknown: list[str] = []
    for raw in closed_rows:
        key = raw.strip().lower()
        if not key:
            continue
        if key in lookup:
            canonical = lookup[key]
            if canonical not in normalized:
                normalized.append(canonical)
        else:
            unknown.append(raw.strip())
    if unknown:
        valid_str = ", ".join(layout.rows)
        raise ValueError(
            f"Unknown row(s): {', '.join(unknown)}. Valid rows for this site are: {valid_str}."
        )
    return normalized


def _validate_target_date(target_date: date, today: date | None, allow_past_date: bool) -> None:
    ref_today = today or date.today()
    if not allow_past_date and target_date < ref_today:
        raise ValueError(
            f"Target date {target_date.isoformat()} is in the past (today is {ref_today.isoformat()}). "
            "Choose today or a future date."
        )


def run_what_if(
    layout: SiteLayout,
    site_version: int,
    demand: DemandSettings,
    closed_rows: list[str],
    target_date: date,
    today: date | None = None,
    allow_past_date: bool = False,
) -> WhatIfResult:
    _validate_target_date(target_date, today, allow_past_date)
    canonical_rows = _normalize_closed_rows(layout, closed_rows)

    baseline = run_simulation(layout, demand, closed_rows=[])
    changed = run_simulation(layout, demand, closed_rows=canonical_rows)

    added_unserved = changed.unserved_count - baseline.unserved_count
    added_by_type = {
        cat: changed.shortfall_by_type[cat] - baseline.shortfall_by_type[cat]
        for cat in BAY_CATEGORIES
    }

    acc_unserved = changed.shortfall_by_type["accessible"]
    acc_alert = acc_unserved > 0
    acc_warning = (
        f"Accessibility First Alert: {acc_unserved} accessible permit holder(s) could not find a "
        f"compatible accessible bay under this change. Standard bays are never substituted for accessible bays."
        if acc_alert
        else None
    )

    return WhatIfResult(
        site_version=site_version,
        target_date=target_date,
        closed_rows=canonical_rows,
        demand=demand,
        baseline=baseline,
        changed=changed,
        added_unserved=added_unserved,
        added_unserved_by_type=added_by_type,
        accessibility_alert=acc_alert,
        accessibility_warning=acc_warning,
    )


def test_fix(
    layout: SiteLayout,
    site_version: int,
    demand: DemandSettings,
    closed_rows: list[str],
    target_date: date,
    fix: FixSpec,
    today: date | None = None,
    allow_past_date: bool = False,
) -> FixTestResult:
    what_if = run_what_if(
        layout=layout,
        site_version=site_version,
        demand=demand,
        closed_rows=closed_rows,
        target_date=target_date,
        today=today,
        allow_past_date=allow_past_date,
    )
    before = what_if.changed
    target = fix.target_bay_type
    target_before = before.shortfall_by_type[target]
    unserved_before = before.unserved_count

    extra_bays: list[Bay] = []
    overrides: dict[str, BayType] = {}
    reassigned_ids: list[str] = []
    feasibility_note = ""
    effective_count = 0

    closed_row_set = {r.lower() for r in what_if.closed_rows}
    routes = compute_bay_routes(layout)

    if fix.fix_type == "reassign_bays":
        if target == "ev":
            return FixTestResult(
                fix=fix,
                applied=False,
                helped=False,
                resolved_all_shortfall=False,
                unserved_before=unserved_before,
                unserved_after=unserved_before,
                unserved_reduced=0,
                target_shortfall_before=target_before,
                target_shortfall_after=target_before,
                side_effect_standard_shortfall_delta=0,
                feasibility_note="Standard bays lack EV charging hardware and cannot be reassigned as EV charger bays.",
                verdict=(
                    "Fix cannot be applied: standard bays lack EV chargers. "
                    "Test temporary mobile EV overflow bays or reschedule the row closure instead."
                ),
            )
        if target == "standard":
            return FixTestResult(
                fix=fix,
                applied=False,
                helped=False,
                resolved_all_shortfall=False,
                unserved_before=unserved_before,
                unserved_after=unserved_before,
                unserved_reduced=0,
                target_shortfall_before=target_before,
                target_shortfall_after=target_before,
                side_effect_standard_shortfall_delta=0,
                feasibility_note="Protected accessible, EV, and visitor bays are never reassigned away to standard bays.",
                verdict="Fix cannot be applied: protected bay types are not reassigned into standard bays. Test temporary overflow standard bays instead.",
            )

        if target == "visitor":
            candidates = [
                b
                for b in layout.bays
                if b.bay_type == "standard"
                and b.row.lower() not in closed_row_set
                and b.id in routes
            ]
            candidates.sort(
                key=lambda b: (routes[b.id].walk_distance_m, routes[b.id].total_distance_m, b.id)
            )
            chosen = candidates[: fix.count]
            if not chosen:
                return FixTestResult(
                    fix=fix,
                    applied=False,
                    helped=False,
                    resolved_all_shortfall=False,
                    unserved_before=unserved_before,
                    unserved_after=unserved_before,
                    unserved_reduced=0,
                    target_shortfall_before=target_before,
                    target_shortfall_after=target_before,
                    side_effect_standard_shortfall_delta=0,
                    feasibility_note="No open standard bays are available to reassign.",
                    verdict="Fix could not be applied: no open standard bays are available to reassign to visitor bays.",
                )
            for b in chosen:
                overrides[b.id] = "visitor"
                reassigned_ids.append(b.id)
            effective_count = len(chosen)
            feasibility_note = (
                f"Temporarily reassigned {len(chosen)} near-door standard bay(s) ({', '.join(reassigned_ids)}) "
                "to visitor signage."
            )

        elif target == "accessible":
            near_rows = {r.lower() for r in layout.rows[:2]}
            # Group open standard bays in Rows A/B by row and find adjacent pairs (col, col+1)
            by_row: dict[str, dict[int, Bay]] = {}
            for b in layout.bays:
                if (
                    b.bay_type == "standard"
                    and b.row.lower() in near_rows
                    and b.row.lower() not in closed_row_set
                    and b.id in routes
                ):
                    by_row.setdefault(b.row, {})[b.col] = b

            pairs: list[tuple[Bay, Bay]] = []
            for row_name in layout.rows[:2]:
                col_map = by_row.get(row_name, {})
                used_cols: set[int] = set()
                for col in sorted(col_map.keys()):
                    if col in used_cols:
                        continue
                    if (col + 1) in col_map and (col + 1) not in used_cols:
                        pairs.append((col_map[col], col_map[col + 1]))
                        used_cols.add(col)
                        used_cols.add(col + 1)

            chosen_pairs = pairs[: fix.count]
            if not chosen_pairs:
                return FixTestResult(
                    fix=fix,
                    applied=False,
                    helped=False,
                    resolved_all_shortfall=False,
                    unserved_before=unserved_before,
                    unserved_after=unserved_before,
                    unserved_reduced=0,
                    target_shortfall_before=target_before,
                    target_shortfall_after=target_before,
                    side_effect_standard_shortfall_delta=0,
                    feasibility_note=(
                        "Temporary accessible reassignment requires 2 adjacent open near-door standard bays "
                        f"(in {', '.join(layout.rows[:2])}) per bay to achieve compliant width."
                    ),
                    verdict=(
                        "Fix could not be applied: no adjacent near-door standard bay pairs are available "
                        "to create compliant double-width accessible bays."
                    ),
                )
            pair_labels: list[str] = []
            for primary, buffer_bay in chosen_pairs:
                overrides[primary.id] = "accessible"
                overrides[buffer_bay.id] = "closed"
                reassigned_ids.append(primary.id)
                pair_labels.append(f"{primary.id}+{buffer_bay.id}")
            effective_count = len(chosen_pairs)
            feasibility_note = (
                f"Paired {len(chosen_pairs)} adjacent near-door standard bay pair(s) ({', '.join(pair_labels)}) "
                "for temporary accessible width and signage."
            )

    else:  # overflow_bays
        effective_count = min(fix.count, 4) if target == "accessible" else fix.count
        prefix_map = {"accessible": "ACC", "ev": "EV", "visitor": "VIS", "standard": "STD"}
        for i in range(1, effective_count + 1):
            extra_bays.append(
                Bay(
                    id=f"OVF-{prefix_map[target]}-{i:02d}",
                    row="OVERFLOW",
                    col=i,
                    bay_type=target,
                    is_overflow=True,
                )
            )
        if target == "accessible":
            feasibility_note = (
                f"Added {effective_count} temporary accessible bay(s) in the near-door drop-off zone "
                "(capped at 4; requires compliant width and signage)."
            )
        elif target == "ev":
            feasibility_note = (
                f"Added {effective_count} temporary overflow EV bay(s) — requires temporary mobile EV chargers."
            )
        else:
            feasibility_note = (
                f"Added {effective_count} temporary overflow {target} bay(s) in the perimeter overflow zone "
                "(longer walk to the building door)."
            )

    after = run_simulation(
        layout=layout,
        demand=demand,
        closed_rows=what_if.closed_rows,
        extra_bays=extra_bays or None,
        bay_type_overrides=overrides or None,
    )

    unserved_after = after.unserved_count
    unserved_reduced = unserved_before - unserved_after
    target_after = after.shortfall_by_type[target]
    std_delta = after.shortfall_by_type["standard"] - before.shortfall_by_type["standard"]

    helped = unserved_after < unserved_before and target_after < target_before
    resolved_all = unserved_after == 0

    BAY_DISPLAY = {"accessible": "Accessible", "ev": "EV", "visitor": "Visitor", "standard": "Standard"}
    target_label = BAY_DISPLAY.get(target, target.capitalize())

    if not helped:
        verdict = (
            f"This fix did not reduce total unserved drivers ({unserved_before} -> {unserved_after}); "
            f"{target_label} shortfall went from {target_before} to {target_after}."
        )
        if std_delta > 0:
            verdict += f" It also introduced {std_delta} new standard-bay shortfall(s)."
    elif resolved_all:
        verdict = (
            f"Fix eliminated all shortfall: unserved drivers dropped from {unserved_before} to 0."
        )
    else:
        verdict = (
            f"Fix reduced {target_label} shortfall from {target_before} to {target_after} "
            f"(total unserved {unserved_before} -> {unserved_after}), "
            f"but {unserved_after} driver(s) still remain unserved."
        )
        if std_delta > 0:
            verdict += f" Warning: reassigning standard bays created {std_delta} new employee shortfall(s)."

    return FixTestResult(
        fix=fix,
        effective_count=effective_count,
        applied=True,
        helped=helped,
        resolved_all_shortfall=resolved_all,
        unserved_before=unserved_before,
        unserved_after=unserved_after,
        unserved_reduced=unserved_reduced,
        target_shortfall_before=target_before,
        target_shortfall_after=target_after,
        side_effect_standard_shortfall_delta=std_delta,
        feasibility_note=feasibility_note,
        verdict=verdict,
        reassigned_bay_ids=reassigned_ids,
        overflow_bays=extra_bays,
        with_fix=after,
    )


test_fix.__test__ = False


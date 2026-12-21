from __future__ import annotations

import hashlib
import json
from datetime import date

from app.engine.models import DemandSettings, FixSpec, FixTestResult, ReportPreview, WhatIfResult
from app.engine.simulator import BAY_CATEGORIES


def compute_idempotency_key(
    work_item_id: int,
    site_version: int,
    closed_rows: list[str],
    target_date: date,
    demand: DemandSettings,
    fix: FixSpec | None = None,
) -> str:
    payload = {
        "work_item_id": work_item_id,
        "site_version": site_version,
        "closed_rows": sorted(r.upper() for r in closed_rows),
        "target_date": target_date.isoformat(),
        "demand": demand.model_dump(mode="json"),
        "fix": fix.model_dump(mode="json") if fix else None,
    }
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


BAY_DISPLAY_NAME: dict[str, str] = {
    "accessible": "Accessible",
    "ev": "EV",
    "visitor": "Visitor",
    "standard": "Standard",
}


def _format_shortfall_hours(shortfall_by_type_and_hour: dict[str, dict[int, int]]) -> list[str]:
    lines: list[str] = []
    for cat in BAY_CATEGORIES:
        hour_map = shortfall_by_type_and_hour.get(cat, {})
        nonzero = [(h, cnt) for h, cnt in sorted(hour_map.items()) if cnt > 0]
        if nonzero:
            breakdown = ", ".join(f"{h:02d}:00 ({cnt})" for h, cnt in nonzero)
            lines.append(f"- **{BAY_DISPLAY_NAME[cat]}**: {breakdown}")
    if not lines:
        lines.append("- None (0 simulated shortfall across all bay types and hours).")
    return lines


def build_decision_report(
    work_item_id: int,
    work_item_key: str,
    work_item_title: str,
    what_if: WhatIfResult,
    fix_result: FixTestResult | None = None,
) -> ReportPreview:
    demand = what_if.demand
    rows_str = ", ".join(what_if.closed_rows) if what_if.closed_rows else "None"
    idem_key = compute_idempotency_key(
        work_item_id=work_item_id,
        site_version=what_if.site_version,
        closed_rows=what_if.closed_rows,
        target_date=what_if.target_date,
        demand=demand,
        fix=fix_result.fix if fix_result else None,
    )

    lines: list[str] = [
        f"### ParkTwin Simulation Report — {work_item_key}: {work_item_title}",
        "",
        "> **Simulated Estimate — Not Live Sensor Data.** Results are deterministic estimates under stated assumptions and require human review. ParkTwin does not close or alter physical bays.",
        "",
        "#### Scenario & Traceability",
        f"- **Site Version:** `v{what_if.site_version}`",
        f"- **Planned Date:** `{what_if.target_date.isoformat()}`",
        f"- **Closed Row(s):** `{rows_str}`",
        f"- **Random Seed:** `{demand.seed}`",
        "",
        "#### Assumed Demand Inputs (Not Measured Facts)",
        f"- **Preset:** {demand.preset_name}",
        f"- **Total Drivers:** {demand.total_drivers} | **Arrival Peak:** {demand.arrival_peak_hour:.1f}h (±{demand.arrival_spread_minutes}m) | **Mean Stay:** {demand.mean_stay_minutes}m",
        f"- **Driver Mix:** Employee {demand.employee_share}%, Visitor {demand.visitor_share}%, EV {demand.ev_share}%, Accessible Permit {demand.permit_share}%",
        "",
    ]

    if what_if.accessibility_alert and what_if.accessibility_warning:
        lines.extend(
            [
                f"> **ACCESSIBILITY FIRST ALERT:** {what_if.accessibility_warning}",
                "",
            ]
        )

    b = what_if.baseline
    c = what_if.changed
    lines.extend(
        [
            "#### Normal Day vs. Changed Day (Same Seed)",
            "| Metric | Normal Day | Changed Day | Delta |",
            "| :--- | :---: | :---: | :---: |",
            f"| Open Bays | {b.open_bay_count} | {c.open_bay_count} | {c.open_bay_count - b.open_bay_count:+d} |",
            f"| Parked Drivers | {b.parked_count} | {c.parked_count} | {c.parked_count - b.parked_count:+d} |",
            f"| Unserved Drivers | {b.unserved_count} | {c.unserved_count} | {what_if.added_unserved:+d} |",
            f"| Peak Occupancy | {b.peak_occupancy_count} ({b.peak_occupancy_pct}%) at {b.peak_occupancy_time} | {c.peak_occupancy_count} ({c.peak_occupancy_pct}%) at {c.peak_occupancy_time} | — |",
            "",
            "#### Changed-Day Shortfall by Bay Type & Hour",
            *_format_shortfall_hours(c.shortfall_by_type_and_hour),
            "",
        ]
    )

    if fix_result is not None:
        fix_label = (
            "Temporary Overflow Bays"
            if fix_result.fix.fix_type == "overflow_bays"
            else "Reassign Suitable Standard Bays"
        )
        shown_count = fix_result.effective_count if fix_result.applied else fix_result.fix.count
        cap_suffix = (
            f" (capped from {fix_result.fix.count})"
            if fix_result.applied and fix_result.effective_count != fix_result.fix.count
            else ""
        )
        target_disp = BAY_DISPLAY_NAME.get(fix_result.fix.target_bay_type, fix_result.fix.target_bay_type)
        lines.extend(
            [
                "#### Tested Fix",
                f"- **Proposed Fix:** {fix_label} — {shown_count} × `{target_disp}`{cap_suffix}",
                f"- **Outcome:** {fix_result.verdict}",
                f"- **Feasibility Note:** {fix_result.feasibility_note}",
                "",
            ]
        )

    lines.append(f"_Report Trace Key: `{idem_key[:12]}`_")

    return ReportPreview(
        idempotency_key=idem_key,
        work_item_id=work_item_id,
        work_item_key=work_item_key,
        site_version=what_if.site_version,
        target_date=what_if.target_date,
        closed_rows=what_if.closed_rows,
        seed=demand.seed,
        markdown="\n".join(lines),
    )

from __future__ import annotations

import re
from datetime import date, timedelta

from app.engine.analysis import run_what_if, test_fix
from app.engine.finder import find_best_bay
from app.engine.models import (
    DemandSettings,
    DriverType,
    FixSpec,
    RovoSessionState,
    RovoTurnResult,
    SiteLayout,
    TargetBayType,
)
from app.engine.routing import validate_site
from app.engine.simulator import BAY_CATEGORIES

WEEKDAYS: dict[str, int] = {
    "monday": 0,
    "mon": 0,
    "tuesday": 1,
    "tue": 1,
    "tues": 1,
    "wednesday": 2,
    "wed": 2,
    "thursday": 3,
    "thu": 3,
    "thur": 3,
    "thurs": 3,
    "friday": 4,
    "fri": 4,
    "saturday": 5,
    "sat": 5,
    "sunday": 6,
    "sun": 6,
}

CLAUSE_STOP_WORDS = {
    "on",
    "for",
    "next",
    "this",
    "today",
    "tomorrow",
    "yesterday",
    "is",
    "are",
    "was",
    "will",
    "would",
    "can",
    "could",
    "does",
    "do",
    "what",
    "which",
    "how",
    "when",
    "if",
    "to",
    "in",
    "at",
    "with",
    "without",
    "there",
    "then",
}


def resolve_date_phrase(text: str, today: date) -> date | None:
    iso_match = re.search(r"\b(\d{4})-(\d{2})-(\d{2})\b", text)
    if iso_match:
        try:
            return date(int(iso_match.group(1)), int(iso_match.group(2)), int(iso_match.group(3)))
        except ValueError:
            return None

    lower = text.lower()
    if re.search(r"\byesterday\b", lower):
        return today - timedelta(days=1)
    if re.search(r"\btomorrow\b", lower):
        return today + timedelta(days=1)
    if re.search(r"\btoday\b", lower):
        return today

    for name, target_wd in WEEKDAYS.items():
        if re.search(rf"\b{name}\b", lower):
            delta = (target_wd - today.weekday()) % 7
            return today + timedelta(days=delta)

    return None


def _extract_rows(text: str, valid_rows: list[str]) -> tuple[list[str], list[str]]:
    """Return (matched_valid_rows, unknown_row_tokens)."""
    lookup = {r.lower(): r for r in valid_rows}
    matched: list[str] = []
    unknown: list[str] = []

    # Normalize repeated "row X and row Y" -> "row X and Y"
    normalized = re.sub(r"\b(?:and|&|,)\s+rows?\s+", " and ", text, flags=re.IGNORECASE)

    for m in re.finditer(
        r"\brows?\s+([A-Za-z][A-Za-z0-9_-]*(?:\s*(?:,|and|&)\s*[A-Za-z][A-Za-z0-9_-]*)*)",
        normalized,
        re.IGNORECASE,
    ):
        chunk = m.group(1)
        # Split on comma or conjunction, stopping once a clause/date word is encountered
        parts = re.split(r"\s*(?:,|and|&)\s*", chunk)
        for idx, raw_tok in enumerate(parts):
            tok = raw_tok.strip()
            if not tok:
                continue
            low = tok.lower()
            if low in WEEKDAYS or low in CLAUSE_STOP_WORDS:
                if idx > 0:
                    break
                continue
            if low in lookup:
                canon = lookup[low]
                if canon not in matched:
                    matched.append(canon)
            else:
                if idx == 0 or (len(tok) == 1 and tok.isalpha()):
                    if tok not in unknown:
                        unknown.append(tok)
                else:
                    break

    # Handle short single-token replies like "C" when answering a missing-row prompt
    stripped = text.strip().rstrip("?.!")
    if not matched and not unknown and stripped.lower() in lookup:
        matched.append(lookup[stripped.lower()])

    return matched, unknown


def _extract_time_minute(text: str) -> tuple[int, bool]:
    """Return (time_minute, out_of_range_flag)."""
    m = re.search(r"\b(\d{1,2}):(\d{2})\b", text)
    if m:
        h, mins = int(m.group(1)), int(m.group(2))
        if 0 <= mins < 60:
            total = h * 60 + mins
            if 420 <= total <= 1200:
                return total, False
            return 540, True
    m2 = re.search(r"\b(\d{1,2})\s*(am|pm)\b", text, re.IGNORECASE)
    if m2:
        h = int(m2.group(1))
        mer = m2.group(2).lower()
        if mer == "pm" and h != 12:
            h += 12
        if mer == "am" and h == 12:
            h = 0
        total = h * 60
        if 420 <= total <= 1200:
            return total, False
        return 540, True
    return 540, False  # Default 09:00


def _extract_driver_type(text: str) -> DriverType | None:
    low = text.lower()
    if re.search(r"\b(permit|accessible|disabled|wheelchair)\b", low):
        return "permit_holder"
    if re.search(r"\b(ev|evs|electric|charger|chargers)\b", low):
        return "ev"
    if re.search(r"\b(visitor|visitors|guest|guests)\b", low):
        return "visitor"
    if re.search(r"\b(employee|employees|staff|standard)\b", low):
        return "employee"
    return None


def _extract_explicit_target_bay_type(text: str) -> TargetBayType | None:
    low = text.lower()
    if re.search(r"\b(accessible|permit|disabled|wheelchair)\b", low):
        return "accessible"
    if re.search(r"\b(ev|evs|electric|charger|chargers)\b", low):
        return "ev"
    if re.search(r"\b(visitor|visitors|guest|guests)\b", low):
        return "visitor"
    if re.search(r"\b(standard|employee|employees)\b", low):
        return "standard"
    return None


def _extract_explicit_count(text: str) -> int | None:
    m = re.search(r"\b(\d{1,2})\b", text)
    if m:
        val = int(m.group(1))
        return max(1, min(20, val))
    return None


BAY_DISPLAY_NAME: dict[str, str] = {
    "accessible": "Accessible",
    "ev": "EV",
    "visitor": "Visitor",
    "standard": "Standard",
}


def _format_what_if_reply(what_if) -> str:
    c = what_if.changed
    b = what_if.baseline
    rows_str = ", ".join(what_if.closed_rows)
    shortfall_parts = [
        f"{BAY_DISPLAY_NAME[cat]}: {cnt}"
        for cat in BAY_CATEGORIES
        if (cnt := c.shortfall_by_type.get(cat, 0)) > 0
    ]
    shortfall_summary = ", ".join(shortfall_parts) if shortfall_parts else "none"

    peak_hours: list[str] = []
    for cat in BAY_CATEGORIES:
        for h, cnt in sorted(c.shortfall_by_type_and_hour.get(cat, {}).items()):
            if cnt > 0:
                peak_hours.append(f"{BAY_DISPLAY_NAME[cat]} at {h:02d}:00 ({cnt})")
    hours_line = "; ".join(peak_hours) if peak_hours else "No hourly shortfall"

    lines = [
        f"**Simulated What-If Result** (Site `v{what_if.site_version}`, closing Row {rows_str} on `{what_if.target_date.isoformat()}`):",
        f"- **Unserved drivers:** {c.unserved_count} (Normal day: {b.unserved_count}; delta: {what_if.added_unserved:+d})",
        f"- **Shortfall by bay type:** {shortfall_summary}",
        f"- **Shortfall hours:** {hours_line}",
        f"- **Peak occupancy:** {c.peak_occupancy_count} of {c.open_bay_count} open bays ({c.peak_occupancy_pct}%) at {c.peak_occupancy_time}",
    ]
    if what_if.accessibility_alert and what_if.accessibility_warning:
        lines.append(f"- **Accessibility Warning:** {what_if.accessibility_warning}")
    d = what_if.demand
    lines.append(
        f"- **Stated Assumptions (Simulated, not measured facts):** {d.preset_name}, {d.total_drivers} drivers, "
        f"peak {d.arrival_peak_hour:.1f}h, stay {d.mean_stay_minutes}m, mix {d.employee_share}% employee / "
        f"{d.visitor_share}% visitor / {d.ev_share}% EV / {d.permit_share}% permit, seed `{d.seed}`."
    )
    return "\n".join(lines)


def _choose_auto_fix(what_if) -> FixSpec:
    sf = what_if.changed.shortfall_by_type
    if sf.get("accessible", 0) > 0:
        return FixSpec(fix_type="reassign_bays", target_bay_type="accessible", count=min(4, max(2, sf["accessible"])))
    worst_cat: TargetBayType = "ev"
    worst_val = -1
    for cat in ("ev", "visitor", "standard"):
        if sf.get(cat, 0) > worst_val:
            worst_val = sf.get(cat, 0)
            worst_cat = cat  # type: ignore[assignment]
    if worst_cat == "visitor":
        return FixSpec(fix_type="reassign_bays", target_bay_type="visitor", count=max(2, min(6, worst_val)))
    return FixSpec(fix_type="overflow_bays", target_bay_type=worst_cat, count=max(2, min(8, worst_val)))


def _strip_digits(text: str) -> str:
    return re.sub(r"\d+", "", text).strip()


def handle_rovo_message(
    message: str,
    state: RovoSessionState,
    layout: SiteLayout | None,
    site_version: int | None,
    demand: DemandSettings | None,
    today: date | None = None,
) -> RovoTurnResult:
    ref_today = today or date.today()
    next_state = state.model_copy(deep=True)

    if layout is None or site_version is None or demand is None:
        return RovoTurnResult(
            reply="No car park site is loaded yet. Please load the sample site or save a site in Site Builder first.",
            state=next_state,
            error=True,
        )

    validation = validate_site(layout)
    if not validation.valid:
        reasons: list[str] = []
        if layout.entrance is None:
            reasons.append("missing entrance")
        if layout.building_door is None:
            reasons.append("missing building door")
        if validation.unreachable_bays:
            reasons.append("unreachable bays blocked by an aisle obstruction")
        if not reasons:
            reasons.append("no open bays configured")
        return RovoTurnResult(
            reply=f"Cannot run simulation because the site layout has: {', '.join(reasons)}. Fix the layout in Site Builder first.",
            state=next_state,
            error=True,
        )

    text = message.strip()
    low = text.lower()

    # 1. Bay finder intent
    if any(k in low for k in ("find a bay", "find bay", "best bay", "where can a", "where should a", "free bay")):
        driver_type = _extract_driver_type(text) or "visitor"
        t_min, out_of_range = _extract_time_minute(text)
        if out_of_range:
            return RovoTurnResult(
                reply="That time is outside the simulated car park operating hours. Please ask for a morning, midday, or afternoon time during open hours.",
                state=next_state,
                error=True,
            )
        explicit_rows, unknown_rows = _extract_rows(text, layout.rows)
        if unknown_rows:
            return RovoTurnResult(
                reply=f"I don't recognize row {', '.join(unknown_rows)}. Valid rows for this site are: {', '.join(layout.rows)}.",
                state=next_state,
                error=True,
            )
        try:
            finder = find_best_bay(
                layout=layout,
                demand=demand,
                driver_type=driver_type,
                time_minute=t_min,
                closed_rows=explicit_rows or None,
            )
        except ValueError as exc:
            return RovoTurnResult(
                reply="Unable to run bay finder: " + _strip_digits(str(exc)),
                state=next_state,
                error=True,
            )
        if finder.found:
            reply = f"**Simulated Bay Finder Result:** {finder.explanation}"
        else:
            reply = f"**Simulated Bay Finder Result:** No compatible bay free. {finder.reason}"
        return RovoTurnResult(reply=reply, state=next_state, finder_result=finder)

    # 2. Follow-up: "Which bay type runs short?"
    if any(k in low for k in ("which bay", "what bay", "runs short", "run short", "shortfall breakdown")):
        if next_state.last_what_if is None or next_state.last_target_date is None:
            return RovoTurnResult(
                reply="Run a closure scenario first (for example, ask what happens if we close a row on Friday).",
                state=next_state,
            )
        # Re-run against current site/demand if site version or demand changed since last turn
        wi = next_state.last_what_if
        if wi.site_version != site_version or wi.demand != demand:
            try:
                wi = run_what_if(
                    layout=layout,
                    site_version=site_version,
                    demand=demand,
                    closed_rows=next_state.last_closed_rows,
                    target_date=next_state.last_target_date,
                    today=ref_today,
                )
                next_state.last_what_if = wi
            except ValueError as exc:
                return RovoTurnResult(
                    reply="Previous scenario is no longer valid for the current site or date: " + _strip_digits(str(exc)),
                    state=next_state,
                    error=True,
                )
        c = wi.changed
        lines = [f"**Shortfall Breakdown** (Site `v{wi.site_version}`, Row {', '.join(wi.closed_rows)}, seed `{wi.demand.seed}`):"]
        any_short = False
        for cat in BAY_CATEGORIES:
            cnt = c.shortfall_by_type.get(cat, 0)
            if cnt > 0:
                any_short = True
                hrs = [
                    f"{h:02d}:00 ({n})"
                    for h, n in sorted(c.shortfall_by_type_and_hour.get(cat, {}).items())
                    if n > 0
                ]
                lines.append(f"- **{BAY_DISPLAY_NAME[cat]}:** {cnt} unserved ({', '.join(hrs)})")
        if not any_short:
            lines.append("- No bay type runs short under the stated assumptions.")
        if wi.accessibility_alert and wi.accessibility_warning:
            lines.append(f"- **Accessibility Alert:** {wi.accessibility_warning}")
        return RovoTurnResult(reply="\n".join(lines), state=next_state, what_if=wi)

    # 3. Follow-up: "Is there a fix?" / "Did it help?" / "Test 4 overflow visitor bays"
    if any(k in low for k in ("fix", "remedy", "did it help", "did the fix help", "overflow", "reassign")):
        if next_state.last_what_if is None or next_state.last_target_date is None:
            return RovoTurnResult(
                reply="Please run a row closure scenario first so I can test a fix against the simulated shortfall.",
                state=next_state,
            )

        explicit_type = _extract_explicit_target_bay_type(text)
        explicit_count = _extract_explicit_count(text)
        explicit_mode = "overflow" in low or "reassign" in low
        is_status_question = (
            ("did the fix help" in low or "did it help" in low)
            and not explicit_type
            and explicit_count is None
            and not explicit_mode
        )
        if is_status_question and next_state.last_fix is not None:
            fx = next_state.last_fix
            return RovoTurnResult(
                reply=f"**Tested Fix Summary:** {fx.verdict} ({fx.feasibility_note})",
                state=next_state,
                fix_result=fx,
            )

        fix_spec = _choose_auto_fix(next_state.last_what_if)
        if "overflow" in low:
            fix_spec = fix_spec.model_copy(update={"fix_type": "overflow_bays"})
        elif "reassign" in low:
            fix_spec = fix_spec.model_copy(update={"fix_type": "reassign_bays"})
        if explicit_type is not None:
            fix_spec = fix_spec.model_copy(update={"target_bay_type": explicit_type})
        if explicit_count is not None:
            fix_spec = fix_spec.model_copy(update={"count": explicit_count})

        try:
            fx = test_fix(
                layout=layout,
                site_version=site_version,
                demand=demand,
                closed_rows=next_state.last_closed_rows,
                target_date=next_state.last_target_date,
                fix=fix_spec,
                today=ref_today,
            )
        except ValueError as exc:
            return RovoTurnResult(
                reply="Cannot test fix against the previous scenario: " + _strip_digits(str(exc)),
                state=next_state,
                error=True,
            )
        next_state.last_fix = fx
        fix_kind = "temporary overflow bays" if fx.fix.fix_type == "overflow_bays" else "reassigning suitable standard bays"
        shown_count = fx.effective_count if fx.applied else fx.fix.count
        target_disp = BAY_DISPLAY_NAME.get(fx.fix.target_bay_type, fx.fix.target_bay_type)
        reply = (
            f"**Simulated Fix Test** ({fix_kind}: {shown_count} × `{target_disp}`, seed `{demand.seed}`):\n"
            f"- **Result:** {fx.verdict}\n"
            f"- **Before -> After Unserved:** {fx.unserved_before} -> {fx.unserved_after}\n"
            f"- **Feasibility Note:** {fx.feasibility_note}"
        )
        return RovoTurnResult(reply=reply, state=next_state, fix_result=fx)

    # 4. What-if closure intent (or answering pending slot prompt)
    matched_rows, unknown_rows = _extract_rows(text, layout.rows)
    if unknown_rows:
        valid_str = ", ".join(layout.rows)
        return RovoTurnResult(
            reply=f"I don't recognize row {', '.join(unknown_rows)}. Valid rows for this site are: {valid_str}. Which row would you like to test?",
            state=next_state,
            error=True,
        )

    parsed_date = resolve_date_phrase(text, ref_today)
    if parsed_date is not None and parsed_date < ref_today:
        return RovoTurnResult(
            reply="That date is in the past. Please choose today or a future date to run a what-if simulation.",
            state=next_state,
            error=True,
        )

    rows_to_use = matched_rows or next_state.pending_closed_rows
    date_to_use = parsed_date or next_state.pending_target_date

    is_closure_query = bool(matched_rows or parsed_date or "close" in low or "resurface" in low or "what happens" in low)
    if is_closure_query:
        if not rows_to_use:
            next_state.pending_target_date = date_to_use
            valid_str = ", ".join(layout.rows)
            return RovoTurnResult(
                reply=f"Which row(s) are you planning to close? Valid rows for this site are: {valid_str}.",
                state=next_state,
            )
        if date_to_use is None:
            next_state.pending_closed_rows = rows_to_use
            return RovoTurnResult(
                reply=f"Which date would you like me to test closing Row {', '.join(rows_to_use)} on? (For example, Friday or tomorrow.)",
                state=next_state,
            )

        try:
            wi = run_what_if(
                layout=layout,
                site_version=site_version,
                demand=demand,
                closed_rows=rows_to_use,
                target_date=date_to_use,
                today=ref_today,
            )
        except ValueError as exc:
            return RovoTurnResult(
                reply="Cannot run simulation: " + _strip_digits(str(exc)),
                state=next_state,
                error=True,
            )

        next_state.pending_closed_rows = []
        next_state.pending_target_date = None
        next_state.last_closed_rows = wi.closed_rows
        next_state.last_target_date = wi.target_date
        next_state.last_what_if = wi
        next_state.last_fix = None

        return RovoTurnResult(reply=_format_what_if_reply(wi), state=next_state, what_if=wi)

    valid_str = ", ".join(layout.rows)
    return RovoTurnResult(
        reply=(
            f"I'm the ParkTwin Parking Planner. Ask me a what-if question (for example: "
            f"'What happens if we close row C on Friday?'), ask 'Which bay type runs short?', "
            f"'Is there a fix?', or 'Find a bay for a visitor'. Valid rows: {valid_str}."
        ),
        state=next_state,
    )

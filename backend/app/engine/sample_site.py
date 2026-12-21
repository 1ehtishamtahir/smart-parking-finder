from __future__ import annotations

from app.engine.models import Bay, BayType, DemandSettings, GridPoint, SiteLayout

SAMPLE_ACCESSIBLE_IDS = {"A01", "A02", "A03", "A04", "C01", "C02"}
SAMPLE_EV_IDS = {"B01", "B02", "B03", "C03", "C04", "C05", "C06", "C07"}
SAMPLE_VISITOR_IDS = {"A05", "A06", "C08", "C09", "C10", "C11"}


def make_bay_id(row: str, col: int) -> str:
    prefix = row.strip()
    if len(prefix) == 1:
        return f"{prefix}{col:02d}"
    return f"{prefix}-{col:02d}"


def build_sample_site() -> SiteLayout:
    """Build the 60-bay, 4-row MVP sample site (6 accessible, 8 EV, 6 visitor, 40 standard)."""
    rows = ["A", "B", "C", "D"]
    bays_per_row = 15
    bays: list[Bay] = []

    for row in rows:
        for col in range(1, bays_per_row + 1):
            bay_id = make_bay_id(row, col)
            bay_type: BayType = "standard"
            if bay_id in SAMPLE_ACCESSIBLE_IDS:
                bay_type = "accessible"
            elif bay_id in SAMPLE_EV_IDS:
                bay_type = "ev"
            elif bay_id in SAMPLE_VISITOR_IDS:
                bay_type = "visitor"
            bays.append(Bay(id=bay_id, row=row, col=col, bay_type=bay_type))

    return SiteLayout(
        name="HQ North Car Park (Sample 60-Bay Site)",
        rows=rows,
        bays_per_row=bays_per_row,
        bays=bays,
        entrance=GridPoint(x=0, y=1),
        building_door=GridPoint(x=1, y=0),
        blocked_aisles=[],
    )


def build_blank_site(
    name: str = "Custom Car Park",
    rows: list[str] | None = None,
    bays_per_row: int = 15,
) -> SiteLayout:
    row_names = rows or ["A", "B", "C", "D"]
    bays: list[Bay] = []
    for row in row_names:
        for col in range(1, bays_per_row + 1):
            bays.append(Bay(id=make_bay_id(row, col), row=row, col=col, bay_type="standard"))
    return SiteLayout(
        name=name,
        rows=row_names,
        bays_per_row=bays_per_row,
        bays=bays,
        entrance=GridPoint(x=0, y=1),
        building_door=GridPoint(x=1, y=0),
        blocked_aisles=[],
    )


def default_visitor_day_demand() -> DemandSettings:
    """Assumed Visitor Day demand tuned so Normal Day has 0 shortfall and Row C closure creates multi-type shortages."""
    return DemandSettings(
        preset_name="Visitor Day",
        total_drivers=84,
        arrival_peak_hour=10.0,
        arrival_spread_minutes=145,
        mean_stay_minutes=170,
        visitor_share=14,
        ev_share=17,
        permit_share=12,
        seed=2026,
    )


def default_normal_weekday_demand() -> DemandSettings:
    return DemandSettings(
        preset_name="Normal Weekday",
        total_drivers=62,
        arrival_peak_hour=9.5,
        arrival_spread_minutes=150,
        mean_stay_minutes=180,
        visitor_share=6,
        ev_share=12,
        permit_share=8,
        seed=2026,
    )

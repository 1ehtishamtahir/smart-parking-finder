from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, computed_field, model_validator

BayType = Literal["standard", "accessible", "ev", "visitor", "closed"]
DriverType = Literal["employee", "visitor", "ev", "permit_holder"]
FixType = Literal["overflow_bays", "reassign_bays"]
TargetBayType = Literal["standard", "accessible", "ev", "visitor"]


class GridPoint(BaseModel):
    x: int
    y: int


class Bay(BaseModel):
    id: str
    row: str
    col: int = Field(ge=1)
    bay_type: BayType = "standard"
    is_overflow: bool = False


class AisleBlock(BaseModel):
    row: str
    col: int = Field(ge=1)


class SiteLayout(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    rows: list[str] = Field(min_length=1, max_length=6)
    bays_per_row: int = Field(ge=5, le=20)
    bays: list[Bay]
    entrance: GridPoint | None = None
    building_door: GridPoint | None = None
    blocked_aisles: list[AisleBlock] = Field(default_factory=list)

    @model_validator(mode="after")
    def _validate_row_names(self) -> "SiteLayout":
        cleaned = [r.strip() for r in self.rows if r.strip()]
        if len(cleaned) != len(self.rows):
            raise ValueError("Row names cannot be empty.")
        if len(set(r.lower() for r in cleaned)) != len(cleaned):
            raise ValueError("Row names must be unique.")
        self.rows = cleaned

        seen_ids: set[str] = set()
        seen_coords: set[tuple[str, int]] = set()
        valid_row_set = set(cleaned)
        for bay in self.bays:
            if bay.id in seen_ids:
                raise ValueError(f"Duplicate bay ID '{bay.id}' is not allowed.")
            seen_ids.add(bay.id)
            coord = (bay.row, bay.col)
            if coord in seen_coords:
                raise ValueError(f"Duplicate bay coordinates ({bay.row}, col {bay.col}) are not allowed.")
            seen_coords.add(coord)
            if bay.row not in valid_row_set and not bay.is_overflow:
                raise ValueError(f"Bay '{bay.id}' references unknown row '{bay.row}'.")
        return self


class DemandSettings(BaseModel):
    preset_name: str = "Visitor Day"
    total_drivers: int = Field(ge=1, le=300, default=80)
    arrival_peak_hour: float = Field(ge=6.0, le=18.0, default=9.5)
    arrival_spread_minutes: int = Field(ge=1, le=300, default=150)
    mean_stay_minutes: int = Field(ge=30, le=600, default=180)
    visitor_share: int = Field(ge=0, le=100, default=12)
    ev_share: int = Field(ge=0, le=100, default=15)
    permit_share: int = Field(ge=0, le=100, default=9)
    seed: int = 2026

    @model_validator(mode="after")
    def _validate_shares(self) -> "DemandSettings":
        total_special = self.visitor_share + self.ev_share + self.permit_share
        if total_special > 100:
            raise ValueError(
                f"Visitor ({self.visitor_share}%), EV ({self.ev_share}%), and permit ({self.permit_share}%) "
                f"shares sum to {total_special}%, which exceeds 100%."
            )
        return self

    @computed_field
    @property
    def employee_share(self) -> int:
        return 100 - self.visitor_share - self.ev_share - self.permit_share


class ValidationResult(BaseModel):
    valid: bool
    errors: list[str] = Field(default_factory=list)
    unreachable_bays: list[str] = Field(default_factory=list)


class BayRoute(BaseModel):
    bay_id: str
    drive_distance_m: int
    walk_distance_m: int
    total_distance_m: int
    drive_path: list[GridPoint]
    walk_path: list[GridPoint]


class DriverEvent(BaseModel):
    driver_id: int
    driver_type: DriverType
    arrival_minute: int
    departure_minute: int


class OccupancyInterval(BaseModel):
    bay_id: str
    driver_id: int
    driver_type: DriverType
    arrival_minute: int
    departure_minute: int


class BayTypeUtilization(BaseModel):
    bay_type: str
    occupied: int
    open: int
    closed: int
    free: int
    utilization_pct: float


class TimeSnapshot(BaseModel):
    minute: int
    time_label: str
    occupied_bay_ids: list[str]
    occupied_count: int
    open_bay_count: int
    occupancy_pct: float
    by_type: dict[str, BayTypeUtilization] = Field(default_factory=dict)


class SimulationResult(BaseModel):
    is_simulation: bool = True
    simulation_label: str = "Simulated estimate under stated assumptions — not live sensor data"
    seed: int
    total_drivers: int
    parked_count: int
    unserved_count: int
    open_bay_count: int
    closed_bay_count: int
    peak_occupancy_count: int
    peak_occupancy_pct: float
    peak_occupancy_time: str
    first_shortfall_time: str | None = None
    shortfall_by_type: dict[str, int]
    shortfall_by_type_and_hour: dict[str, dict[int, int]]
    hourly_occupancy: list[dict[str, int | float | str]]
    accessible_shortfall_alert: bool
    intervals: list[OccupancyInterval]
    snapshots: list[TimeSnapshot]
    effective_bays: list[Bay]


class BayFinderResult(BaseModel):
    is_simulation: bool = True
    simulation_label: str = "Simulated estimate under stated assumptions — not live sensor data"
    found: bool
    driver_type: DriverType
    time_minute: int
    time_label: str
    bay_id: str | None = None
    row: str | None = None
    bay_type: BayType | None = None
    drive_distance_m: int | None = None
    walk_distance_m: int | None = None
    total_distance_m: int | None = None
    drive_path: list[GridPoint] = Field(default_factory=list)
    walk_path: list[GridPoint] = Field(default_factory=list)
    route_steps: list[str] = Field(default_factory=list)
    alternative_free_bays: list[str] = Field(default_factory=list)
    explanation: str = ""
    reason: str = ""
    compatible_free_count: int = 0
    compatible_open_count: int = 0
    occupied_bay_ids: list[str] = Field(default_factory=list)
    closed_rows: list[str] = Field(default_factory=list)
    by_type: dict[str, BayTypeUtilization] = Field(default_factory=dict)


class FixSpec(BaseModel):
    fix_type: FixType
    target_bay_type: TargetBayType
    count: int = Field(ge=1, le=20)


class WhatIfResult(BaseModel):
    is_simulation: bool = True
    simulation_label: str = "Simulated estimate under stated assumptions — not live sensor data"
    site_version: int
    target_date: date
    closed_rows: list[str]
    demand: DemandSettings
    baseline: SimulationResult
    changed: SimulationResult
    added_unserved: int
    added_unserved_by_type: dict[str, int]
    accessibility_alert: bool
    accessibility_warning: str | None = None


class FixTestResult(BaseModel):
    is_simulation: bool = True
    simulation_label: str = "Simulated estimate under stated assumptions — not live sensor data"
    fix: FixSpec
    effective_count: int = 0
    applied: bool
    helped: bool
    resolved_all_shortfall: bool
    unserved_before: int
    unserved_after: int
    unserved_reduced: int
    target_shortfall_before: int
    target_shortfall_after: int
    side_effect_standard_shortfall_delta: int
    feasibility_note: str
    verdict: str
    reassigned_bay_ids: list[str] = Field(default_factory=list)
    overflow_bays: list[Bay] = Field(default_factory=list)
    with_fix: SimulationResult | None = None


class ReportPreview(BaseModel):
    idempotency_key: str
    work_item_id: int
    work_item_key: str
    site_version: int
    target_date: date
    closed_rows: list[str]
    seed: int
    markdown: str


class RovoSessionState(BaseModel):
    pending_closed_rows: list[str] = Field(default_factory=list)
    pending_target_date: date | None = None
    last_closed_rows: list[str] = Field(default_factory=list)
    last_target_date: date | None = None
    last_what_if: WhatIfResult | None = None
    last_fix: FixTestResult | None = None


class RovoTurnResult(BaseModel):
    reply: str
    state: RovoSessionState
    what_if: WhatIfResult | None = None
    fix_result: FixTestResult | None = None
    finder_result: BayFinderResult | None = None
    error: bool = False

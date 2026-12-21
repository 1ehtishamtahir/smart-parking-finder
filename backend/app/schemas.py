from __future__ import annotations

from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, Field

from app.engine.models import (
    DemandSettings,
    DriverType,
    FixSpec,
    FixTestResult,
    SimulationResult,
    SiteLayout,
    ValidationResult,
    WhatIfResult,
)


class SiteRecordOut(BaseModel):
    version: int
    name: str
    layout: SiteLayout
    default_demand: DemandSettings
    validation: ValidationResult
    created_at: datetime


class SiteResponse(BaseModel):
    site: SiteRecordOut | None
    baseline: SimulationResult | None = None


class SaveSiteRequest(BaseModel):
    layout: SiteLayout
    default_demand: DemandSettings | None = None


class UpdateDemandRequest(BaseModel):
    demand: DemandSettings


class FindBayRequest(BaseModel):
    driver_type: DriverType
    time_minute: int = Field(ge=420, le=1200)
    closed_rows: list[str] = Field(default_factory=list)
    demand: DemandSettings | None = None


class WhatIfRequest(BaseModel):
    closed_rows: list[str] = Field(default_factory=list)
    target_date: date
    demand: DemandSettings | None = None
    site_version: int | None = None


class TestFixRequest(BaseModel):
    closed_rows: list[str] = Field(default_factory=list)
    target_date: date
    fix: FixSpec
    demand: DemandSettings | None = None
    site_version: int | None = None


class ReportPreviewRequest(BaseModel):
    work_item_id: int
    closed_rows: list[str] = Field(default_factory=list)
    target_date: date
    demand: DemandSettings | None = None
    fix: FixSpec | None = None
    site_version: int | None = None


class CreateWorkItemRequest(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    description: str = ""
    default_rows: list[str] = Field(default_factory=list)
    target_date: date


class PostCommentRequest(BaseModel):
    closed_rows: list[str] = Field(default_factory=list)
    target_date: date
    demand: DemandSettings | None = None
    fix: FixSpec | None = None
    site_version: int | None = None


class WorkItemCommentOut(BaseModel):
    id: int
    work_item_id: int
    idempotency_key: str
    author_role: str
    body_markdown: str
    metadata: dict[str, Any]
    created_at: datetime


class WorkItemOut(BaseModel):
    id: int
    key: str
    title: str
    description: str
    status: str
    default_rows: list[str]
    target_date: date
    created_at: datetime
    comments: list[WorkItemCommentOut] = Field(default_factory=list)


class PostCommentResponse(BaseModel):
    created: bool
    duplicate_prevented: bool
    comment: WorkItemCommentOut


class SaveScenarioRequest(BaseModel):
    name: str = Field(min_length=2, max_length=160)
    work_item_id: int | None = None
    closed_rows: list[str] = Field(default_factory=list)
    target_date: date
    demand: DemandSettings | None = None
    fix: FixSpec | None = None
    site_version: int | None = None


class SavedScenarioOut(BaseModel):
    id: int
    name: str
    work_item_id: int | None
    site_version: int
    closed_rows: list[str]
    target_date: date
    demand: DemandSettings
    fix: FixSpec | None
    created_at: datetime


class ScenarioReplayResponse(BaseModel):
    scenario: SavedScenarioOut
    layout: SiteLayout
    latest_site_version: int | None
    is_historical_site: bool
    what_if: WhatIfResult
    fix_result: FixTestResult | None = None


class RovoChatRequest(BaseModel):
    session_id: str = Field(min_length=1, max_length=64)
    message: str = Field(min_length=1, max_length=600)
    demand_override: DemandSettings | None = None

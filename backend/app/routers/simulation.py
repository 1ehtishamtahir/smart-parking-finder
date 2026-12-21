from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import get_active_site_row, get_site_row_by_version
from app.engine.analysis import run_what_if, test_fix
from app.engine.finder import find_best_bay
from app.engine.models import (
    BayFinderResult,
    DemandSettings,
    FixTestResult,
    ReportPreview,
    SiteLayout,
    WhatIfResult,
)
from app.engine.report import build_decision_report
from app.models import WorkItem
from app.schemas import FindBayRequest, ReportPreviewRequest, TestFixRequest, WhatIfRequest

router = APIRouter(prefix="/api", tags=["simulation"])


def _resolve_site_and_demand(
    db: Session,
    demand_override: DemandSettings | None,
    site_version: int | None = None,
) -> tuple[SiteLayout, int, DemandSettings]:
    row = (
        get_site_row_by_version(db, site_version)
        if site_version is not None
        else get_active_site_row(db)
    )
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No car park site is loaded yet. Load the sample site or build one in Site Builder first.",
        )
    layout = SiteLayout.model_validate_json(row.layout_json)
    demand = demand_override or DemandSettings.model_validate_json(row.default_demand_json)
    return layout, row.version, demand


@router.post("/find-bay", response_model=BayFinderResult)
def api_find_bay(payload: FindBayRequest, db: Session = Depends(get_db)):
    layout, _version, demand = _resolve_site_and_demand(db, payload.demand)
    try:
        return find_best_bay(
            layout=layout,
            demand=demand,
            driver_type=payload.driver_type,
            time_minute=payload.time_minute,
            closed_rows=payload.closed_rows or None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc


@router.post("/what-if", response_model=WhatIfResult)
def api_what_if(payload: WhatIfRequest, db: Session = Depends(get_db)):
    layout, version, demand = _resolve_site_and_demand(db, payload.demand, payload.site_version)
    try:
        return run_what_if(
            layout=layout,
            site_version=version,
            demand=demand,
            closed_rows=payload.closed_rows,
            target_date=payload.target_date,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc


@router.post("/test-fix", response_model=FixTestResult)
def api_test_fix(payload: TestFixRequest, db: Session = Depends(get_db)):
    layout, version, demand = _resolve_site_and_demand(db, payload.demand, payload.site_version)
    try:
        return test_fix(
            layout=layout,
            site_version=version,
            demand=demand,
            closed_rows=payload.closed_rows,
            target_date=payload.target_date,
            fix=payload.fix,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc


@router.post("/report-preview", response_model=ReportPreview)
def api_report_preview(payload: ReportPreviewRequest, db: Session = Depends(get_db)):
    item = db.query(WorkItem).filter(WorkItem.id == payload.work_item_id).first()
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Work item not found.")

    layout, version, demand = _resolve_site_and_demand(db, payload.demand, payload.site_version)
    try:
        wi = run_what_if(
            layout=layout,
            site_version=version,
            demand=demand,
            closed_rows=payload.closed_rows,
            target_date=payload.target_date,
        )
        fx = (
            test_fix(
                layout=layout,
                site_version=version,
                demand=demand,
                closed_rows=payload.closed_rows,
                target_date=payload.target_date,
                fix=payload.fix,
            )
            if payload.fix is not None
            else None
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc

    return build_decision_report(
        work_item_id=item.id,
        work_item_key=item.key,
        work_item_title=item.title,
        what_if=wi,
        fix_result=fx,
    )

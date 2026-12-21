from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import get_active_site_row, get_site_row_by_version, require_editor, site_row_to_out
from app.engine.models import DemandSettings, SiteLayout
from app.engine.routing import validate_site
from app.engine.sample_site import build_sample_site, default_visitor_day_demand
from app.engine.simulator import run_simulation
from app.models import RovoSession, SavedScenario, SiteVersion
from app.schemas import SaveSiteRequest, SiteResponse, UpdateDemandRequest

router = APIRouter(prefix="/api/site", tags=["site"])


def _next_site_version(db: Session) -> int:
    max_v = db.query(func.max(SiteVersion.version)).scalar()
    return (max_v or 0) + 1


@router.get("", response_model=SiteResponse)
def get_site(db: Session = Depends(get_db)):
    row = get_active_site_row(db)
    if row is None:
        return SiteResponse(site=None, baseline=None)
    out = site_row_to_out(row)
    baseline = run_simulation(out.layout, out.default_demand) if out.validation.valid else None
    return SiteResponse(site=out, baseline=baseline)


@router.get("/versions/{version}", response_model=SiteResponse)
def get_site_version(version: int, db: Session = Depends(get_db)):
    row = get_site_row_by_version(db, version)
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Site version v{version} not found.")
    out = site_row_to_out(row)
    baseline = run_simulation(out.layout, out.default_demand) if out.validation.valid else None
    return SiteResponse(site=out, baseline=baseline)


@router.post("/sample", response_model=SiteResponse)
def load_sample_site(db: Session = Depends(get_db), _role: str = Depends(require_editor)):
    layout = build_sample_site()
    demand = default_visitor_day_demand()

    db.query(SiteVersion).update({SiteVersion.is_active: False})
    version = _next_site_version(db)
    row = SiteVersion(
        version=version,
        name=layout.name,
        layout_json=layout.model_dump_json(),
        default_demand_json=demand.model_dump_json(),
        is_active=True,
    )
    db.add(row)
    db.commit()
    db.refresh(row)

    out = site_row_to_out(row)
    baseline = run_simulation(layout, demand)
    return SiteResponse(site=out, baseline=baseline)


@router.post("", response_model=SiteResponse)
def save_site(
    payload: SaveSiteRequest,
    db: Session = Depends(get_db),
    _role: str = Depends(require_editor),
):
    validation = validate_site(payload.layout)
    if not validation.valid:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="; ".join(validation.errors),
        )

    active = get_active_site_row(db)
    if payload.default_demand is not None:
        demand = payload.default_demand
    elif active is not None:
        demand = DemandSettings.model_validate_json(active.default_demand_json)
    else:
        demand = default_visitor_day_demand()

    db.query(SiteVersion).update({SiteVersion.is_active: False})
    version = _next_site_version(db)
    row = SiteVersion(
        version=version,
        name=payload.layout.name,
        layout_json=payload.layout.model_dump_json(),
        default_demand_json=demand.model_dump_json(),
        is_active=True,
    )
    db.add(row)
    db.commit()
    db.refresh(row)

    out = site_row_to_out(row)
    baseline = run_simulation(payload.layout, demand)
    return SiteResponse(site=out, baseline=baseline)


@router.put("/demand", response_model=SiteResponse)
def update_site_demand(
    payload: UpdateDemandRequest,
    db: Session = Depends(get_db),
    _role: str = Depends(require_editor),
):
    active = get_active_site_row(db)
    if active is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No active car park site found. Load the sample site or build one first.",
        )
    active.default_demand_json = payload.demand.model_dump_json()
    db.commit()
    db.refresh(active)

    out = site_row_to_out(active)
    baseline = run_simulation(out.layout, payload.demand) if out.validation.valid else None
    return SiteResponse(site=out, baseline=baseline)


@router.delete("")
def delete_saved_site(db: Session = Depends(get_db), _role: str = Depends(require_editor)):
    """Delete all saved site versions and saved scenarios while preserving Jira work items & comments."""
    db.query(SavedScenario).delete()
    db.query(SiteVersion).delete()
    db.query(RovoSession).delete()
    db.commit()
    return {"deleted": True, "message": "Saved car park site and scenarios deleted."}

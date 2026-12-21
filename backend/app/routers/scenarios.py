from __future__ import annotations

import json
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import get_active_site_row, get_site_row_by_version, parse_json_list, require_editor
from app.engine.analysis import run_what_if, test_fix
from app.engine.models import DemandSettings, FixSpec, SiteLayout
from app.models import SavedScenario
from app.schemas import SavedScenarioOut, SaveScenarioRequest, ScenarioReplayResponse

router = APIRouter(prefix="/api/scenarios", tags=["scenarios"])


def _scenario_to_out(row: SavedScenario) -> SavedScenarioOut:
    return SavedScenarioOut(
        id=row.id,
        name=row.name,
        work_item_id=row.work_item_id,
        site_version=row.site_version,
        closed_rows=parse_json_list(row.closed_rows_json),
        target_date=date.fromisoformat(row.target_date),
        demand=DemandSettings.model_validate_json(row.demand_json),
        fix=FixSpec.model_validate_json(row.fix_json) if row.fix_json else None,
        created_at=row.created_at,
    )


@router.get("")
def list_scenarios(db: Session = Depends(get_db)):
    rows = db.query(SavedScenario).order_by(SavedScenario.created_at.desc()).all()
    return {"scenarios": [_scenario_to_out(r) for r in rows]}


@router.post("")
def save_scenario(
    payload: SaveScenarioRequest,
    db: Session = Depends(get_db),
    _role: str = Depends(require_editor),
):
    site_row = (
        get_site_row_by_version(db, payload.site_version)
        if payload.site_version is not None
        else get_active_site_row(db)
    )
    if site_row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No car park site is loaded. Load or build a site before saving a scenario.",
        )
    if payload.target_date < date.today():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Cannot save a new scenario with a past date.",
        )

    layout = SiteLayout.model_validate_json(site_row.layout_json)
    row_lookup = {r.lower(): r for r in layout.rows}
    canonical_rows: list[str] = []
    unknown: list[str] = []
    for raw in payload.closed_rows:
        k = raw.strip().lower()
        if not k:
            continue
        if k in row_lookup:
            if row_lookup[k] not in canonical_rows:
                canonical_rows.append(row_lookup[k])
        else:
            unknown.append(raw.strip())
    if unknown:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Unknown row(s): {', '.join(unknown)}. Valid rows for this site are: {', '.join(layout.rows)}.",
        )

    demand = payload.demand or DemandSettings.model_validate_json(site_row.default_demand_json)
    row = SavedScenario(
        name=payload.name.strip(),
        work_item_id=payload.work_item_id,
        site_version=site_row.version,
        closed_rows_json=json.dumps(canonical_rows),
        target_date=payload.target_date.isoformat(),
        demand_json=demand.model_dump_json(),
        fix_json=payload.fix.model_dump_json() if payload.fix else None,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"scenario": _scenario_to_out(row)}


@router.get("/{scenario_id}/replay", response_model=ScenarioReplayResponse)
def replay_scenario(
    scenario_id: int,
    use_latest_site: bool = False,
    db: Session = Depends(get_db),
):
    row = db.query(SavedScenario).filter(SavedScenario.id == scenario_id).first()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Saved scenario not found.")

    latest_site = get_active_site_row(db)
    site_row = latest_site if use_latest_site else get_site_row_by_version(db, row.site_version)
    if site_row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Site version v{row.site_version} is no longer available.",
        )

    sc_out = _scenario_to_out(row)
    layout = SiteLayout.model_validate_json(site_row.layout_json)
    try:
        wi = run_what_if(
            layout=layout,
            site_version=site_row.version,
            demand=sc_out.demand,
            closed_rows=sc_out.closed_rows,
            target_date=sc_out.target_date,
            allow_past_date=True,
        )
        fx = (
            test_fix(
                layout=layout,
                site_version=site_row.version,
                demand=sc_out.demand,
                closed_rows=sc_out.closed_rows,
                target_date=sc_out.target_date,
                fix=sc_out.fix,
                allow_past_date=True,
            )
            if sc_out.fix is not None
            else None
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc

    latest_ver = latest_site.version if latest_site is not None else None
    return ScenarioReplayResponse(
        scenario=sc_out,
        layout=layout,
        latest_site_version=latest_ver,
        is_historical_site=(latest_ver is not None and site_row.version != latest_ver),
        what_if=wi,
        fix_result=fx,
    )


@router.delete("/{scenario_id}")
def delete_scenario(
    scenario_id: int,
    db: Session = Depends(get_db),
    _role: str = Depends(require_editor),
):
    row = db.query(SavedScenario).filter(SavedScenario.id == scenario_id).first()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Saved scenario not found.")
    db.delete(row)
    db.commit()
    return {"deleted": True}

from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import get_active_site_row
from app.engine.models import DemandSettings, RovoSessionState, RovoTurnResult, SiteLayout
from app.engine.rovo import handle_rovo_message
from app.models import RovoSession
from app.schemas import RovoChatRequest

router = APIRouter(prefix="/api/rovo", tags=["rovo"])


@router.post("/chat", response_model=RovoTurnResult)
def rovo_chat(payload: RovoChatRequest, db: Session = Depends(get_db)):
    sess_row = db.query(RovoSession).filter(RovoSession.id == payload.session_id).first()
    if sess_row is not None:
        try:
            state = RovoSessionState.model_validate_json(sess_row.state_json)
        except Exception:
            state = RovoSessionState()
    else:
        state = RovoSessionState()

    site_row = get_active_site_row(db)
    layout = SiteLayout.model_validate_json(site_row.layout_json) if site_row else None
    site_version = site_row.version if site_row else None
    demand = (
        payload.demand_override
        or (DemandSettings.model_validate_json(site_row.default_demand_json) if site_row else None)
    )

    result = handle_rovo_message(
        message=payload.message,
        state=state,
        layout=layout,
        site_version=site_version,
        demand=demand,
    )

    serialized = result.state.model_dump_json()
    if sess_row is None:
        sess_row = RovoSession(id=payload.session_id, state_json=serialized)
        db.add(sess_row)
    else:
        sess_row.state_json = serialized
    db.commit()

    return result


@router.delete("/sessions/{session_id}")
def reset_rovo_session(session_id: str, db: Session = Depends(get_db)):
    db.query(RovoSession).filter(RovoSession.id == session_id).delete()
    db.commit()
    return {"reset": True}

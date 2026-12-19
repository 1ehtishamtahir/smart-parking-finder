from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.auth import require_operator
from app.database import get_db
from app.models import OccupancySnapshot, ParkingLot, User
from app.schemas import SimEventRequest
from app.services.simulator import simulator
from app.store import realtime_store

router = APIRouter(prefix="/sim", tags=["simulator"])


@router.get("/status")
def sim_status():
    return {
        "enabled": simulator.enabled,
        "events_emitted": simulator.events_emitted,
        "tracked_lots": len(realtime_store.get_all_states()),
    }


@router.post("/toggle")
def toggle_simulator(_: User = Depends(require_operator)):
    simulator.enabled = not simulator.enabled
    return {"enabled": simulator.enabled}


@router.post("/event")
def inject_sim_event(
    body: SimEventRequest,
    _: User = Depends(require_operator),
    db: Session = Depends(get_db),
):
    lot = db.query(ParkingLot).filter(ParkingLot.id == body.lot_id).first()
    if not lot:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Parking lot not found")

    if body.free_spots is not None:
        updated = realtime_store.set_lot_state(
            lot_id=lot.id,
            free_spots=body.free_spots,
            total_spots=lot.total_spots,
            price_per_hour=lot.price_per_hour,
            is_active=lot.is_active,
            broadcast=True,
        )
    elif body.delta is not None:
        updated = realtime_store.adjust_free_spots(lot.id, body.delta, broadcast=True)
    else:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide either free_spots or delta",
        )

    if updated:
        db.add(OccupancySnapshot(lot_id=lot.id, free_spots=updated.free_spots, ts=datetime.now(timezone.utc)))
        db.commit()
    return {
        "lot_id": lot.id,
        "free_spots": updated.free_spots if updated else 0,
        "total_spots": lot.total_spots,
    }

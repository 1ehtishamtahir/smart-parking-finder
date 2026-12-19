from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.auth import require_operator
from app.database import get_db
from app.models import OccupancySnapshot, ParkingLot, Reservation, User
from app.routers.lots import _lot_to_summary
from app.schemas import HourlyStat, LotSummary, OperatorLotStats, OperatorLotUpdate
from app.seed import rush_hour_occupancy_ratio
from app.store import realtime_store

router = APIRouter(prefix="/operator", tags=["operator"])


@router.get("/lots", response_model=list[LotSummary])
def get_operator_lots(
    operator: User = Depends(require_operator),
    db: Session = Depends(get_db),
):
    query = db.query(ParkingLot)
    if operator.role != "admin":
        query = query.filter(ParkingLot.operator_id == operator.id)
    lots = query.order_by(ParkingLot.id.asc()).all()
    return [_lot_to_summary(lot) for lot in lots]


@router.patch("/lots/{lot_id}", response_model=LotSummary)
def update_operator_lot(
    lot_id: int,
    body: OperatorLotUpdate,
    operator: User = Depends(require_operator),
    db: Session = Depends(get_db),
):
    lot = db.query(ParkingLot).filter(ParkingLot.id == lot_id).first()
    if not lot:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Parking lot not found")
    if operator.role != "admin" and lot.operator_id != operator.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You do not manage this lot")

    if body.total_spots is not None:
        lot.total_spots = body.total_spots
    if body.price_per_hour is not None:
        lot.price_per_hour = round(body.price_per_hour, 2)
    if body.open_time is not None:
        lot.open_time = body.open_time
    if body.close_time is not None:
        lot.close_time = body.close_time
    if body.is_active is not None:
        lot.is_active = body.is_active

    # Atomically update realtime store without clobbering concurrent holds/simulator ticks
    updated_state = realtime_store.update_lot_metadata(
        lot.id,
        total_spots=body.total_spots,
        free_spots=body.free_spots,
        price_per_hour=lot.price_per_hour,
        is_active=lot.is_active,
        broadcast=True,
    )
    now = datetime.now(timezone.utc)
    snapshot_free = updated_state.free_spots if updated_state else max(0, lot.total_spots // 2)
    db.add(OccupancySnapshot(lot_id=lot.id, free_spots=snapshot_free, ts=now))
    db.commit()
    db.refresh(lot)
    return _lot_to_summary(lot)


@router.get("/lots/{lot_id}/stats", response_model=OperatorLotStats)
def get_operator_lot_stats(
    lot_id: int,
    operator: User = Depends(require_operator),
    db: Session = Depends(get_db),
):
    lot = db.query(ParkingLot).filter(ParkingLot.id == lot_id).first()
    if not lot:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Parking lot not found")
    if operator.role != "admin" and lot.operator_id != operator.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You do not manage this lot")

    state = realtime_store.get_lot_state(lot.id)
    free_spots = state.free_spots if state else max(0, lot.total_spots // 2)
    total_spots = state.total_spots if state else lot.total_spots
    occupied = max(0, total_spots - free_spots)
    occ_pct = round((occupied / max(total_spots, 1)) * 100)

    since_today = (datetime.now(timezone.utc) - timedelta(hours=24)).replace(tzinfo=None)
    confirmed_today = (
        db.query(Reservation)
        .filter(
            Reservation.lot_id == lot.id,
            Reservation.status == "confirmed",
            Reservation.created_at >= since_today,
        )
        .count()
    )
    active_holds = realtime_store.active_holds_for_lot(lot.id)

    # Build 12-hour operational breakdown (8 AM - 7 PM) for peak-hour & revenue bar charts
    hourly_stats: list[HourlyStat] = []
    total_rev = 0.0
    for hr in range(8, 20):
        occ_ratio = rush_hour_occupancy_ratio(hr, lot.id)
        hr_occ_pct = round(occ_ratio * 100)
        avg_occupied_spots = round(total_spots * occ_ratio)
        # Estimate hourly revenue assuming ~45% billable turnover per hour
        hr_rev = round(avg_occupied_spots * lot.price_per_hour * 0.45, 2)
        total_rev += hr_rev
        label = datetime(2026, 1, 1, hr, 0).strftime("%I %p").lstrip("0")
        hourly_stats.append(HourlyStat(hour=label, occupancy_pct=hr_occ_pct, revenue=hr_rev))

    peak_entry = max(hourly_stats, key=lambda h: h.occupancy_pct)
    return OperatorLotStats(
        lot_id=lot.id,
        lot_name=lot.name,
        total_spots=total_spots,
        free_spots=free_spots,
        occupied_spots=occupied,
        occupancy_pct=occ_pct,
        price_per_hour=lot.price_per_hour,
        active_holds=active_holds,
        confirmed_bookings_today=confirmed_today,
        estimated_daily_revenue=round(total_rev, 2),
        peak_hour=peak_entry.hour,
        hourly_stats=hourly_stats,
    )

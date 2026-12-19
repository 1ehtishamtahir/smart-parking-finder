from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.auth import get_current_user
from app.config import settings
from app.database import get_db
from app.models import OccupancySnapshot, ParkingLot, Reservation, User
from app.schemas import HoldRequest, ReservationOut
from app.store import realtime_store

router = APIRouter(tags=["reservations"])


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _to_reservation_out(res: Reservation, lot: ParkingLot) -> ReservationOut:
    now = datetime.now(timezone.utc)
    exp = _as_utc(res.hold_expires_at)
    seconds_remaining = None
    if res.status == "held" and exp:
        seconds_remaining = max(0, int((exp - now).total_seconds()))
    return ReservationOut(
        id=res.id,
        user_id=res.user_id,
        lot_id=res.lot_id,
        lot_name=lot.name,
        lot_address=lot.address,
        lot_lat=lot.lat,
        lot_lng=lot.lng,
        start_time=_as_utc(res.start_time),
        end_time=_as_utc(res.end_time),
        plate=res.plate,
        status=res.status,
        price_total=res.price_total,
        hold_expires_at=exp,
        seconds_remaining=seconds_remaining,
        created_at=_as_utc(res.created_at),
    )


@router.post("/reservations/hold", response_model=ReservationOut, status_code=status.HTTP_201_CREATED)
def create_hold(
    body: HoldRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ip = request.client.host if request.client else "unknown"
    if not realtime_store.check_rate_limit(f"hold:{user.id}:{ip}", max_requests=20, window_seconds=60):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many reservation requests. Please wait a moment.",
        )

    lot = db.query(ParkingLot).filter(ParkingLot.id == body.lot_id).first()
    if not lot or not lot.is_active:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Parking lot unavailable")

    now = datetime.now(timezone.utc)
    start_utc = body.start_time if body.start_time.tzinfo else body.start_time.replace(tzinfo=timezone.utc)
    end_utc = body.end_time if body.end_time.tzinfo else body.end_time.replace(tzinfo=timezone.utc)
    if start_utc < now - timedelta(minutes=5):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Start time cannot be in the past",
        )
    duration_hours = (end_utc - start_utc).total_seconds() / 3600.0
    if duration_hours < 0.25 or duration_hours > 24:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Reservation duration must be between 15 minutes and 24 hours",
        )

    # Prevent duplicate active hold for the same user at the same lot
    existing_hold = (
        db.query(Reservation)
        .filter(
            Reservation.user_id == user.id,
            Reservation.lot_id == lot.id,
            Reservation.status == "held",
        )
        .first()
    )
    if existing_hold:
        exp = existing_hold.hold_expires_at
        if exp and exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp and exp > datetime.now(timezone.utc):
            return _to_reservation_out(existing_hold, lot)
        existing_hold.status = "expired"
        db.commit()

    now = datetime.now(timezone.utc)
    hold_expires = now + timedelta(seconds=settings.HOLD_TTL_SECONDS)
    state = realtime_store.get_lot_state(lot.id)
    unit_price = state.price_per_hour if state else lot.price_per_hour
    price_total = round(max(0.5, duration_hours) * unit_price, 2)

    reservation = Reservation(
        user_id=user.id,
        lot_id=lot.id,
        start_time=start_utc,
        end_time=end_utc,
        plate=body.plate.upper().strip(),
        status="held",
        price_total=price_total,
        hold_expires_at=hold_expires,
    )
    db.add(reservation)
    db.flush()

    acquired, updated_state, duplicate_id = realtime_store.acquire_hold(
        reservation_id=reservation.id,
        lot_id=lot.id,
        user_id=user.id,
        ttl_seconds=settings.HOLD_TTL_SECONDS,
    )
    if not acquired:
        db.rollback()
        if duplicate_id is not None:
            dup = db.query(Reservation).filter(Reservation.id == duplicate_id).first()
            if dup:
                return _to_reservation_out(dup, lot)
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="No free spots available in this lot right now",
        )

    if updated_state:
        db.add(OccupancySnapshot(lot_id=lot.id, free_spots=updated_state.free_spots, ts=now))

    db.commit()
    db.refresh(reservation)
    return _to_reservation_out(reservation, lot)


@router.post("/reservations/{reservation_id}/confirm", response_model=ReservationOut)
def confirm_reservation(
    reservation_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    res = db.query(Reservation).filter(Reservation.id == reservation_id, Reservation.user_id == user.id).first()
    if not res:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reservation not found")

    lot = db.query(ParkingLot).filter(ParkingLot.id == res.lot_id).first()
    if res.status == "confirmed":
        return _to_reservation_out(res, lot)
    if res.status != "held":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Reservation cannot be confirmed (current status: {res.status})",
        )

    now = datetime.now(timezone.utc)
    exp = res.hold_expires_at
    if exp and exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp and now > exp:
        res.status = "expired"
        realtime_store.release_hold(res.id, restore_spot=True)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="Your 10-minute hold has expired. Please start a new hold.",
        )

    realtime_store.confirm_hold(res.id)
    res.status = "confirmed"
    res.hold_expires_at = None
    db.commit()
    db.refresh(res)
    return _to_reservation_out(res, lot)


@router.delete("/reservations/{reservation_id}", response_model=ReservationOut)
def cancel_reservation(
    reservation_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    res = db.query(Reservation).filter(Reservation.id == reservation_id, Reservation.user_id == user.id).first()
    if not res:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reservation not found")

    lot = db.query(ParkingLot).filter(ParkingLot.id == res.lot_id).first()
    if res.status in ("cancelled", "expired"):
        return _to_reservation_out(res, lot)

    now = datetime.now(timezone.utc)
    end_utc = res.end_time if res.end_time.tzinfo else res.end_time.replace(tzinfo=timezone.utc)
    if res.status == "confirmed" and end_utc <= now:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Completed past reservations cannot be cancelled",
        )

    was_held = res.status == "held"
    res.status = "cancelled"
    res.hold_expires_at = None

    if was_held:
        updated = realtime_store.release_hold(res.id, restore_spot=True)
        if updated is None:
            updated = realtime_store.adjust_free_spots(res.lot_id, +1, broadcast=True)
    else:
        updated = realtime_store.adjust_free_spots(res.lot_id, +1, broadcast=True)

    if updated:
        db.add(OccupancySnapshot(lot_id=res.lot_id, free_spots=updated.free_spots, ts=datetime.now(timezone.utc)))

    db.commit()
    db.refresh(res)
    return _to_reservation_out(res, lot)


@router.get("/me/reservations", response_model=list[ReservationOut])
def my_reservations(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    rows = (
        db.query(Reservation, ParkingLot)
        .join(ParkingLot, Reservation.lot_id == ParkingLot.id)
        .filter(Reservation.user_id == user.id)
        .order_by(Reservation.created_at.desc())
        .all()
    )
    results: list[ReservationOut] = []
    dirty = False
    for res, lot in rows:
        if res.status == "held" and res.hold_expires_at:
            exp = res.hold_expires_at
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if now > exp:
                res.status = "expired"
                realtime_store.release_hold(res.id, restore_spot=True)
                dirty = True
        results.append(_to_reservation_out(res, lot))
    if dirty:
        db.commit()
    return results

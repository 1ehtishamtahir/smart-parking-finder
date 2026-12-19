from datetime import datetime, timezone
from typing import Literal, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.auth import get_current_user, get_optional_user
from app.database import get_db
from app.models import Favorite, ParkingLot, User
from app.schemas import ForecastResponse, LotDetail, LotListResponse, LotSummary
from app.services.forecast import build_lot_forecast
from app.services.ranking import (
    compute_dynamic_price_hint,
    compute_recommendation_score,
    estimate_walk_minutes,
    haversine_km,
)
from app.store import compute_availability_tier, is_state_stale, realtime_store

router = APIRouter(prefix="/lots", tags=["lots"])

# Default center: Downtown San Francisco (Union Square / Market St)
DEFAULT_LAT = 37.7879
DEFAULT_LNG = -122.4075


def _lot_to_summary(
    lot: ParkingLot,
    *,
    distance_km: Optional[float] = None,
    walk_minutes: Optional[int] = None,
    score: Optional[float] = None,
    recommendation_reason: Optional[str] = None,
    is_favorite: bool = False,
) -> LotSummary:
    state = realtime_store.get_lot_state(lot.id)
    if state:
        free_spots = state.free_spots
        total_spots = state.total_spots
        price = state.price_per_hour
        is_active = state.is_active
        last_updated = state.last_updated
    else:
        free_spots = max(0, lot.total_spots // 2)
        total_spots = lot.total_spots
        price = lot.price_per_hour
        is_active = lot.is_active
        last_updated = datetime.now(timezone.utc)

    occ_pct = round(((total_spots - free_spots) / max(total_spots, 1)) * 100)
    tier = compute_availability_tier(free_spots, total_spots, is_active)

    return LotSummary(
        id=lot.id,
        operator_id=lot.operator_id,
        name=lot.name,
        neighborhood=lot.neighborhood,
        address=lot.address,
        lat=lot.lat,
        lng=lot.lng,
        total_spots=total_spots,
        free_spots=free_spots,
        occupancy_pct=occ_pct,
        availability_tier=tier,
        price_per_hour=price,
        dynamic_price_hint=compute_dynamic_price_hint(price, free_spots, total_spots),
        open_time=lot.open_time,
        close_time=lot.close_time,
        amenities=lot.amenities or {},
        is_active=is_active,
        rating=lot.rating,
        distance_km=round(distance_km, 2) if distance_km is not None else None,
        walk_minutes=walk_minutes,
        score=score,
        recommendation_reason=recommendation_reason,
        last_updated=last_updated,
        is_stale=is_state_stale(last_updated),
        is_simulated=True,
        is_favorite=is_favorite,
    )


@router.get("", response_model=LotListResponse)
def list_lots(
    lat: float = Query(DEFAULT_LAT, ge=-90, le=90),
    lng: float = Query(DEFAULT_LNG, ge=-180, le=180),
    radius_km: float = Query(10.0, ge=0.2, le=50.0),
    q: Optional[str] = Query(None, max_length=120),
    max_price: Optional[float] = Query(None, ge=0),
    ev: bool = Query(False),
    covered: bool = Query(False),
    open_24_7: bool = Query(False),
    available_only: bool = Query(False),
    preset: Literal["balanced", "closest", "cheapest", "safest"] = Query("balanced"),
    user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    lots = db.query(ParkingLot).all()
    fav_ids: set[int] = set()
    if user:
        fav_ids = {
            f.lot_id for f in db.query(Favorite).filter(Favorite.user_id == user.id).all()
        }

    search_term = q.lower().strip() if q else ""
    requested_amenities = [
        k for k, active in (("ev", ev), ("covered", covered), ("open_24_7", open_24_7)) if active
    ]

    candidates: list[tuple[ParkingLot, float, int, float, int]] = []
    for lot in lots:
        dist = haversine_km(lat, lng, lot.lat, lot.lng)
        if not search_term and dist > radius_km:
            continue
        if search_term:
            haystack = f"{lot.name} {lot.neighborhood} {lot.address}".lower()
            if search_term not in haystack:
                continue

        state = realtime_store.get_lot_state(lot.id)
        price = state.price_per_hour if state else lot.price_per_hour
        free_spots = state.free_spots if state else max(0, lot.total_spots // 2)
        total_spots = state.total_spots if state else lot.total_spots
        is_active = state.is_active if state else lot.is_active

        if max_price is not None and price > max_price:
            continue
        amenities = lot.amenities or {}
        if ev and not amenities.get("ev"):
            continue
        if covered and not amenities.get("covered"):
            continue
        if open_24_7 and not amenities.get("open_24_7"):
            continue
        if available_only and (not is_active or free_spots <= 0):
            continue

        candidates.append((lot, dist, free_spots, price, total_spots))

    if not candidates:
        return LotListResponse(lots=[], total=0, center_lat=lat, center_lng=lng, preset=preset)

    min_price = min(c[3] for c in candidates)
    max_p = max(c[3] for c in candidates)

    scored: list[LotSummary] = []
    for lot, dist, free_spots, price, total_spots in candidates:
        walk_mins = estimate_walk_minutes(dist)
        score, reason = compute_recommendation_score(
            distance_km=dist,
            max_radius_km=max(radius_km, dist, 1.0),
            price_per_hour=price,
            min_price=min_price,
            max_price=max_p,
            free_spots=free_spots,
            total_spots=total_spots,
            amenities=lot.amenities or {},
            requested_amenities=requested_amenities,
            preset=preset,
        )
        scored.append(
            _lot_to_summary(
                lot,
                distance_km=dist,
                walk_minutes=walk_mins,
                score=score,
                recommendation_reason=reason,
                is_favorite=lot.id in fav_ids,
            )
        )

    scored.sort(key=lambda item: (item.is_active, item.score or 0.0), reverse=True)
    return LotListResponse(
        lots=scored,
        total=len(scored),
        center_lat=lat,
        center_lng=lng,
        preset=preset,
    )


@router.get("/{lot_id}", response_model=LotDetail)
def get_lot_detail(
    lot_id: int,
    lat: Optional[float] = Query(None, ge=-90, le=90),
    lng: Optional[float] = Query(None, ge=-180, le=180),
    user: Optional[User] = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    lot = db.query(ParkingLot).filter(ParkingLot.id == lot_id).first()
    if not lot:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Parking lot not found")

    dist = haversine_km(lat or DEFAULT_LAT, lng or DEFAULT_LNG, lot.lat, lot.lng)
    walk_mins = estimate_walk_minutes(dist)
    is_fav = False
    if user:
        is_fav = (
            db.query(Favorite)
            .filter(Favorite.user_id == user.id, Favorite.lot_id == lot.id)
            .first()
            is not None
        )

    summary = _lot_to_summary(lot, distance_km=dist, walk_minutes=walk_mins, is_favorite=is_fav)
    forecast = build_lot_forecast(db, lot, hours_ahead=6)
    return LotDetail(**summary.model_dump(), forecast=forecast.points)


@router.get("/{lot_id}/forecast", response_model=ForecastResponse)
def get_lot_forecast(lot_id: int, db: Session = Depends(get_db)):
    lot = db.query(ParkingLot).filter(ParkingLot.id == lot_id).first()
    if not lot:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Parking lot not found")
    return build_lot_forecast(db, lot, hours_ahead=6)


@router.post("/{lot_id}/favorite", status_code=status.HTTP_200_OK)
def add_favorite(
    lot_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    lot = db.query(ParkingLot).filter(ParkingLot.id == lot_id).first()
    if not lot:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Parking lot not found")
    existing = db.query(Favorite).filter(Favorite.user_id == user.id, Favorite.lot_id == lot_id).first()
    if not existing:
        db.add(Favorite(user_id=user.id, lot_id=lot_id))
        db.commit()
    return {"favorited": True, "lot_id": lot_id}


@router.delete("/{lot_id}/favorite", status_code=status.HTTP_200_OK)
def remove_favorite(
    lot_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    db.query(Favorite).filter(Favorite.user_id == user.id, Favorite.lot_id == lot_id).delete()
    db.commit()
    return {"favorited": False, "lot_id": lot_id}

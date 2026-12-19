from datetime import datetime, timedelta, timezone
from sqlalchemy.orm import Session

from app.models import OccupancySnapshot, ParkingLot
from app.schemas import ForecastPoint, ForecastResponse
from app.seed import rush_hour_occupancy_ratio
from app.store import realtime_store


def build_lot_forecast(db: Session, lot: ParkingLot, hours_ahead: int = 6) -> ForecastResponse:
    """
    Spec Section 3.5:
      Seasonal hour-of-week baseline blended with recent 30-minute occupancy trend.
      Predicts occupancy for the next 6 hours with honest confidence labels.
    """
    now = datetime.now(timezone.utc)
    state = realtime_store.get_lot_state(lot.id)
    current_free = state.free_spots if state else max(0, lot.total_spots // 2)
    current_occ_ratio = 1.0 - (current_free / max(lot.total_spots, 1))

    # Measure recent trend from last 30-90 minutes of snapshots
    recent_snaps = (
        db.query(OccupancySnapshot)
        .filter(OccupancySnapshot.lot_id == lot.id)
        .order_by(OccupancySnapshot.ts.desc())
        .limit(4)
        .all()
    )
    trend_delta = 0.0
    if len(recent_snaps) >= 2:
        newest_occ = 1.0 - (recent_snaps[0].free_spots / max(lot.total_spots, 1))
        older_occ = 1.0 - (recent_snaps[-1].free_spots / max(lot.total_spots, 1))
        trend_delta = max(-0.15, min(0.15, newest_occ - older_occ))

    baseline_now = rush_hour_occupancy_ratio(now.hour, lot.id)
    current_offset = current_occ_ratio - baseline_now

    points: list[ForecastPoint] = []
    for offset in range(1, hours_ahead + 1):
        target_dt = now + timedelta(hours=offset)
        seasonal = rush_hour_occupancy_ratio(target_dt.hour, lot.id)
        # Decay live offset and recent trend smoothly over the 6-hour horizon
        decay = max(0.15, 1.0 - (offset * 0.16))
        predicted_occ = seasonal + (current_offset * decay) + (trend_delta * decay * 0.5)
        predicted_occ = max(0.05, min(0.98, predicted_occ))

        predicted_free = max(0, min(lot.total_spots, round(lot.total_spots * (1.0 - predicted_occ))))
        occ_pct = round(predicted_occ * 100)

        if offset <= 2:
            confidence = "High"
        elif offset <= 4:
            confidence = "Medium"
        else:
            confidence = "Low"

        label = target_dt.strftime("%I %p").lstrip("0")
        points.append(
            ForecastPoint(
                hour_offset=offset,
                timestamp=target_dt,
                label=label,
                predicted_free_spots=predicted_free,
                predicted_occupancy_pct=occ_pct,
                confidence=confidence,
            )
        )

    best_point = max(points, key=lambda p: p.predicted_free_spots)
    busiest_point = max(points, key=lambda p: p.predicted_occupancy_pct)
    summary = (
        f"Busiest around {busiest_point.label} ({busiest_point.predicted_occupancy_pct}% full). "
        f"Best availability expected around {best_point.label} (~{best_point.predicted_free_spots} free spots)."
    )

    return ForecastResponse(
        lot_id=lot.id,
        lot_name=lot.name,
        total_spots=lot.total_spots,
        current_free_spots=current_free,
        model_name="Seasonal + Recent Trend Blend",
        summary=summary,
        points=points,
    )

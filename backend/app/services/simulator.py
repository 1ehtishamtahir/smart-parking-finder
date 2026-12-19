import asyncio
from datetime import datetime, timedelta, timezone
import random
from sqlalchemy.orm import Session

from app.config import settings
from app.database import SessionLocal
from app.models import OccupancySnapshot, Reservation
from app.seed import rush_hour_occupancy_ratio
from app.store import realtime_store


class SensorSimulator:
    """
    Background sensor simulator emitting realistic occupancy changes every few seconds,
    and an expiry worker releasing expired 10-minute reservation holds.
    """

    def __init__(self) -> None:
        self.enabled: bool = True
        self._rng = random.Random()
        self._sim_task: asyncio.Task | None = None
        self._expiry_task: asyncio.Task | None = None
        self._events_emitted: int = 0
        self._last_prune: datetime = datetime.now(timezone.utc)

    @property
    def events_emitted(self) -> int:
        return self._events_emitted

    def start(self) -> None:
        if self._sim_task is None or self._sim_task.done():
            self._sim_task = asyncio.create_task(self._run_simulator())
        if self._expiry_task is None or self._expiry_task.done():
            self._expiry_task = asyncio.create_task(self._run_expiry_worker())

    async def stop(self) -> None:
        for task in (self._sim_task, self._expiry_task):
            if task and not task.done():
                task.cancel()
                try:
                    await task
                except asyncio.CancelledError:
                    pass

    async def _run_simulator(self) -> None:
        while True:
            try:
                await asyncio.sleep(settings.SIMULATOR_INTERVAL_SECONDS)
                if not self.enabled:
                    continue
                self.emit_random_tick()
            except asyncio.CancelledError:
                break
            except Exception:
                await asyncio.sleep(2.0)

    def emit_random_tick(self) -> int:
        states = realtime_store.get_all_states()
        active_ids = [lid for lid, st in states.items() if st.is_active]
        if not active_ids:
            return 0

        # Pick 2-4 random lots to update per tick so the map visibly breathes
        chosen = self._rng.sample(active_ids, k=min(len(active_ids), self._rng.randint(2, 4)))
        now = datetime.now(timezone.utc)
        db: Session = SessionLocal()
        try:
            for lot_id in chosen:
                st = states[lot_id]
                target_occ = rush_hour_occupancy_ratio(now.hour, lot_id)
                target_free = round(st.total_spots * (1.0 - target_occ))
                # Drift gently toward rush-hour target with random arrival/departure noise
                drift = 1 if st.free_spots < target_free else (-1 if st.free_spots > target_free else 0)
                noise = self._rng.choice([-3, -2, -1, 1, 2, 3])
                delta = drift + noise
                if delta == 0:
                    delta = self._rng.choice([-1, 1])
                updated = realtime_store.adjust_free_spots(lot_id, delta, broadcast=True)
                if updated:
                    self._events_emitted += 1
                    db.add(OccupancySnapshot(lot_id=lot_id, free_spots=updated.free_spots, ts=now))
            # Prune snapshots older than 48 hours once per hour to keep SQLite lean
            if (now - self._last_prune).total_seconds() >= 3600:
                cutoff = now - timedelta(hours=48)
                db.query(OccupancySnapshot).filter(OccupancySnapshot.ts < cutoff).delete()
                self._last_prune = now
            db.commit()
        finally:
            db.close()
        return len(chosen)

    async def _run_expiry_worker(self) -> None:
        while True:
            try:
                await asyncio.sleep(5.0)
                expired_holds = realtime_store.pop_expired_holds()
                if expired_holds:
                    db: Session = SessionLocal()
                    try:
                        res_ids = [h.reservation_id for h in expired_holds]
                        db.query(Reservation).filter(
                            Reservation.id.in_(res_ids),
                            Reservation.status == "held",
                        ).update({"status": "expired"}, synchronize_session=False)
                        db.commit()
                    finally:
                        db.close()
            except asyncio.CancelledError:
                break
            except Exception:
                await asyncio.sleep(5.0)


simulator = SensorSimulator()

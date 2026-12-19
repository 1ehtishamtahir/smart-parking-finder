import asyncio
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Optional

from app.config import settings


@dataclass
class LotLiveState:
    lot_id: int
    free_spots: int
    total_spots: int
    price_per_hour: float
    is_active: bool
    last_updated: datetime


@dataclass
class HoldEntry:
    reservation_id: int
    lot_id: int
    user_id: int
    expires_at_mono: float
    expires_at_utc: datetime


class InMemoryRealtimeStore:
    """
    Redis-compatible in-memory atomic store for local zero-Docker execution.
    Provides:
      - Thread-safe atomic spot counters (simulating Redis DECR/INCR)
      - TTL-based reservation holds (simulating Redis SETEX + expiry)
      - Async pub/sub fan-out to WebSocket clients
      - Simple sliding-window rate limiter
    """

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._lots: dict[int, LotLiveState] = {}
        self._holds: dict[int, HoldEntry] = {}  # reservation_id -> HoldEntry
        self._subscribers: set[asyncio.Queue] = set()
        self._loop: Optional[asyncio.AbstractEventLoop] = None
        self._rate_limits: dict[str, list[float]] = {}

    def bind_loop(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop

    def clear(self) -> None:
        with self._lock:
            self._lots.clear()
            self._holds.clear()
            self._rate_limits.clear()

    def set_lot_state(
        self,
        lot_id: int,
        free_spots: int,
        total_spots: int,
        price_per_hour: float,
        is_active: bool = True,
        last_updated: Optional[datetime] = None,
        broadcast: bool = False,
    ) -> LotLiveState:
        now = last_updated or datetime.now(timezone.utc)
        clamped_free = max(0, min(free_spots, total_spots))
        state = LotLiveState(
            lot_id=lot_id,
            free_spots=clamped_free,
            total_spots=total_spots,
            price_per_hour=price_per_hour,
            is_active=is_active,
            last_updated=now,
        )
        with self._lock:
            self._lots[lot_id] = state
        if broadcast:
            self.publish_lot_update(state)
        return state

    def update_lot_metadata(
        self,
        lot_id: int,
        *,
        total_spots: Optional[int] = None,
        free_spots: Optional[int] = None,
        price_per_hour: Optional[float] = None,
        is_active: Optional[bool] = None,
        broadcast: bool = True,
    ) -> Optional[LotLiveState]:
        """Atomically update operator-controlled fields without clobbering concurrent spot changes."""
        with self._lock:
            current = self._lots.get(lot_id)
            if not current:
                return None
            new_total = total_spots if total_spots is not None else current.total_spots
            new_free = current.free_spots
            if total_spots is not None:
                delta_cap = total_spots - current.total_spots
                new_free = max(0, min(new_total, new_free + delta_cap))
            if free_spots is not None:
                new_free = max(0, min(new_total, free_spots))
            updated = LotLiveState(
                lot_id=lot_id,
                free_spots=new_free,
                total_spots=new_total,
                price_per_hour=price_per_hour if price_per_hour is not None else current.price_per_hour,
                is_active=is_active if is_active is not None else current.is_active,
                last_updated=datetime.now(timezone.utc),
            )
            self._lots[lot_id] = updated
        if broadcast:
            self.publish_lot_update(updated)
        return updated

    def get_lot_state(self, lot_id: int) -> Optional[LotLiveState]:
        with self._lock:
            return self._lots.get(lot_id)

    def get_all_states(self) -> dict[int, LotLiveState]:
        with self._lock:
            return dict(self._lots)

    def adjust_free_spots(self, lot_id: int, delta: int, broadcast: bool = True) -> Optional[LotLiveState]:
        with self._lock:
            current = self._lots.get(lot_id)
            if not current:
                return None
            new_free = max(0, min(current.total_spots, current.free_spots + delta))
            updated = LotLiveState(
                lot_id=lot_id,
                free_spots=new_free,
                total_spots=current.total_spots,
                price_per_hour=current.price_per_hour,
                is_active=current.is_active,
                last_updated=datetime.now(timezone.utc),
            )
            self._lots[lot_id] = updated
        if broadcast:
            self.publish_lot_update(updated)
        return updated

    def acquire_hold(
        self,
        reservation_id: int,
        lot_id: int,
        user_id: int,
        ttl_seconds: int = settings.HOLD_TTL_SECONDS,
    ) -> tuple[bool, Optional[LotLiveState], Optional[int]]:
        """Atomically decrement a free spot and register a TTL hold.
        Returns (acquired, updated_state, existing_reservation_id_if_duplicate).
        """
        with self._lock:
            now_mono = time.monotonic()
            # Prevent concurrent double-hold for same user & lot
            for existing in self._holds.values():
                if existing.user_id == user_id and existing.lot_id == lot_id and existing.expires_at_mono > now_mono:
                    return False, self._lots.get(lot_id), existing.reservation_id

            current = self._lots.get(lot_id)
            if not current or not current.is_active or current.free_spots <= 0:
                return False, current, None
            now_utc = datetime.now(timezone.utc)
            updated = LotLiveState(
                lot_id=lot_id,
                free_spots=current.free_spots - 1,
                total_spots=current.total_spots,
                price_per_hour=current.price_per_hour,
                is_active=current.is_active,
                last_updated=now_utc,
            )
            self._lots[lot_id] = updated
            from datetime import timedelta
            self._holds[reservation_id] = HoldEntry(
                reservation_id=reservation_id,
                lot_id=lot_id,
                user_id=user_id,
                expires_at_mono=now_mono + ttl_seconds,
                expires_at_utc=now_utc + timedelta(seconds=ttl_seconds),
            )
        self.publish_lot_update(updated)
        return True, updated, None

    def restore_hold(
        self,
        reservation_id: int,
        lot_id: int,
        user_id: int,
        expires_at_utc: datetime,
    ) -> None:
        """Re-hydrate an active hold from DB on server startup without decrementing again."""
        now_utc = datetime.now(timezone.utc)
        if expires_at_utc.tzinfo is None:
            expires_at_utc = expires_at_utc.replace(tzinfo=timezone.utc)
        remaining = max(0.0, (expires_at_utc - now_utc).total_seconds())
        with self._lock:
            self._holds[reservation_id] = HoldEntry(
                reservation_id=reservation_id,
                lot_id=lot_id,
                user_id=user_id,
                expires_at_mono=time.monotonic() + remaining,
                expires_at_utc=expires_at_utc,
            )

    def confirm_hold(self, reservation_id: int) -> bool:
        """Remove hold tracking upon confirmation (spot stays occupied)."""
        with self._lock:
            entry = self._holds.pop(reservation_id, None)
            if not entry:
                return False
            return time.monotonic() <= entry.expires_at_mono

    def release_hold(self, reservation_id: int, restore_spot: bool = True) -> Optional[LotLiveState]:
        """Release a hold or cancelled reservation and restore the spot."""
        updated = None
        with self._lock:
            entry = self._holds.pop(reservation_id, None)
            if entry and restore_spot:
                current = self._lots.get(entry.lot_id)
                if current:
                    updated = LotLiveState(
                        lot_id=entry.lot_id,
                        free_spots=min(current.total_spots, current.free_spots + 1),
                        total_spots=current.total_spots,
                        price_per_hour=current.price_per_hour,
                        is_active=current.is_active,
                        last_updated=datetime.now(timezone.utc),
                    )
                    self._lots[entry.lot_id] = updated
        if updated:
            self.publish_lot_update(updated)
        return updated

    def pop_expired_holds(self) -> list[HoldEntry]:
        now_mono = time.monotonic()
        expired: list[HoldEntry] = []
        updated_states: list[LotLiveState] = []
        with self._lock:
            for res_id, entry in list(self._holds.items()):
                if now_mono >= entry.expires_at_mono:
                    expired.append(self._holds.pop(res_id))
                    current = self._lots.get(entry.lot_id)
                    if current:
                        updated = LotLiveState(
                            lot_id=entry.lot_id,
                            free_spots=min(current.total_spots, current.free_spots + 1),
                            total_spots=current.total_spots,
                            price_per_hour=current.price_per_hour,
                            is_active=current.is_active,
                            last_updated=datetime.now(timezone.utc),
                        )
                        self._lots[entry.lot_id] = updated
                        updated_states.append(updated)
        for st in updated_states:
            self.publish_lot_update(st)
        return expired

    def active_holds_for_lot(self, lot_id: int) -> int:
        now_mono = time.monotonic()
        with self._lock:
            return sum(
                1 for h in self._holds.values()
                if h.lot_id == lot_id and h.expires_at_mono > now_mono
            )

    def check_rate_limit(self, key: str, max_requests: int, window_seconds: int) -> bool:
        now = time.monotonic()
        with self._lock:
            # Periodically prune stale keys so memory stays bounded
            if len(self._rate_limits) > 500:
                for k in list(self._rate_limits.keys()):
                    active = [t for t in self._rate_limits[k] if now - t < window_seconds]
                    if active:
                        self._rate_limits[k] = active
                    else:
                        del self._rate_limits[k]

            timestamps = [t for t in self._rate_limits.get(key, []) if now - t < window_seconds]
            if len(timestamps) >= max_requests:
                self._rate_limits[key] = timestamps
                return False
            timestamps.append(now)
            self._rate_limits[key] = timestamps
            return True

    def subscribe(self) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=100)
        self._subscribers.add(q)
        return q

    def unsubscribe(self, q: asyncio.Queue) -> None:
        self._subscribers.discard(q)

    def publish_event(self, payload: dict[str, Any]) -> None:
        if not self._subscribers:
            return
        if self._loop and self._loop.is_running():
            for q in list(self._subscribers):
                def _put(queue=q, data=payload):
                    if queue.full():
                        try:
                            queue.get_nowait()
                        except asyncio.QueueEmpty:
                            pass
                    try:
                        queue.put_nowait(data)
                    except asyncio.QueueFull:
                        pass
                self._loop.call_soon_threadsafe(_put)

    def publish_lot_update(self, state: LotLiveState) -> None:
        tier = compute_availability_tier(state.free_spots, state.total_spots, state.is_active)
        occ = round(((state.total_spots - state.free_spots) / max(state.total_spots, 1)) * 100)
        self.publish_event({
            "type": "availability_update",
            "lot_id": state.lot_id,
            "free_spots": state.free_spots,
            "total_spots": state.total_spots,
            "occupancy_pct": occ,
            "availability_tier": tier,
            "price_per_hour": state.price_per_hour,
            "is_active": state.is_active,
            "last_updated": state.last_updated.isoformat(),
        })


def compute_availability_tier(free_spots: int, total_spots: int, is_active: bool) -> str:
    if not is_active or total_spots <= 0:
        return "closed"
    ratio = free_spots / total_spots
    if ratio > 0.40:
        return "plenty"
    if ratio >= 0.10:
        return "filling"
    return "almost_full"


def is_state_stale(last_updated: datetime) -> bool:
    now = datetime.now(timezone.utc)
    if last_updated.tzinfo is None:
        last_updated = last_updated.replace(tzinfo=timezone.utc)
    return (now - last_updated).total_seconds() > settings.STALE_THRESHOLD_SECONDS


realtime_store = InMemoryRealtimeStore()

import asyncio
from contextlib import asynccontextmanager
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import Base, SessionLocal, engine
from app.routers import auth, lots, operator, reservations, sim
from app.seed import seed_database
from app.services.simulator import simulator
from app.store import compute_availability_tier, realtime_store


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()

    realtime_store.bind_loop(asyncio.get_running_loop())
    simulator.start()
    try:
        yield
    finally:
        await simulator.stop()


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(lots.router)
app.include_router(reservations.router)
app.include_router(operator.router)
app.include_router(sim.router)


@app.get("/health")
def health():
    return {
        "status": "ok",
        "lots_tracked": len(realtime_store.get_all_states()),
        "simulator_enabled": simulator.enabled,
    }


@app.websocket("/ws/availability")
async def ws_availability(websocket: WebSocket):
    await websocket.accept()
    queue = realtime_store.subscribe()
    try:
        # Send initial snapshot so client is immediately synchronized
        states = realtime_store.get_all_states()
        initial = [
            {
                "lot_id": st.lot_id,
                "free_spots": st.free_spots,
                "total_spots": st.total_spots,
                "occupancy_pct": round(((st.total_spots - st.free_spots) / max(st.total_spots, 1)) * 100),
                "availability_tier": compute_availability_tier(st.free_spots, st.total_spots, st.is_active),
                "price_per_hour": st.price_per_hour,
                "is_active": st.is_active,
                "last_updated": st.last_updated.isoformat(),
            }
            for st in states.values()
        ]
        await asyncio.wait_for(websocket.send_json({"type": "snapshot", "lots": initial}), timeout=5.0)

        while True:
            try:
                event = await asyncio.wait_for(queue.get(), timeout=25.0)
                await asyncio.wait_for(websocket.send_json(event), timeout=5.0)
            except asyncio.TimeoutError:
                # Heartbeat ping
                await asyncio.wait_for(websocket.send_json({"type": "ping"}), timeout=5.0)
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        realtime_store.unsubscribe(queue)

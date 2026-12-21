from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import Base, engine
from app.routers import rovo, scenarios, simulation, site, work_items


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description="ParkTwin — Smart Parking Finder & What-If Facilities Simulator for Jira",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(site.router)
app.include_router(simulation.router)
app.include_router(work_items.router)
app.include_router(scenarios.router)
app.include_router(rovo.router)


@app.get("/api/health")
def health():
    return {"status": "ok", "app": "ParkTwin", "simulation_only": True}

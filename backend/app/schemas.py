from datetime import datetime
from typing import Literal, Optional
from pydantic import BaseModel, EmailStr, Field


# --- Auth ---
class RegisterRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(..., min_length=6, max_length=128)
    role: Literal["driver", "operator"] = "driver"


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=128)


class RefreshRequest(BaseModel):
    refresh_token: str


class UserOut(BaseModel):
    id: int
    name: str
    email: str
    role: str
    created_at: datetime

    model_config = {"from_attributes": True}


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: UserOut


# --- Lots & Availability ---
class ForecastPoint(BaseModel):
    hour_offset: int
    timestamp: datetime
    label: str
    predicted_free_spots: int
    predicted_occupancy_pct: int
    confidence: Literal["High", "Medium", "Low"]


class LotSummary(BaseModel):
    id: int
    operator_id: int
    name: str
    neighborhood: str
    address: str
    lat: float
    lng: float
    total_spots: int
    free_spots: int
    occupancy_pct: int
    availability_tier: Literal["plenty", "filling", "almost_full", "closed"]
    price_per_hour: float
    dynamic_price_hint: Optional[str] = None
    open_time: str
    close_time: str
    amenities: dict
    is_active: bool
    rating: float
    distance_km: Optional[float] = None
    walk_minutes: Optional[int] = None
    score: Optional[float] = None
    recommendation_reason: Optional[str] = None
    last_updated: datetime
    is_stale: bool = False
    is_simulated: bool = True
    is_favorite: bool = False


class LotDetail(LotSummary):
    forecast: list[ForecastPoint] = []


class LotListResponse(BaseModel):
    lots: list[LotSummary]
    total: int
    center_lat: float
    center_lng: float
    preset: str
    is_simulated: bool = True


class ForecastResponse(BaseModel):
    lot_id: int
    lot_name: str
    total_spots: int
    current_free_spots: int
    model_name: str
    summary: str
    points: list[ForecastPoint]


# --- Reservations ---
class HoldRequest(BaseModel):
    lot_id: int
    start_time: datetime
    end_time: datetime
    plate: str = Field(..., min_length=2, max_length=24)


class ReservationOut(BaseModel):
    id: int
    user_id: int
    lot_id: int
    lot_name: str
    lot_address: str
    lot_lat: float
    lot_lng: float
    start_time: datetime
    end_time: datetime
    plate: str
    status: Literal["held", "confirmed", "cancelled", "expired"]
    price_total: float
    hold_expires_at: Optional[datetime] = None
    seconds_remaining: Optional[int] = None
    created_at: datetime


# --- Operator ---
class OperatorLotUpdate(BaseModel):
    total_spots: Optional[int] = Field(None, ge=1, le=5000)
    price_per_hour: Optional[float] = Field(None, ge=0.0, le=200.0)
    open_time: Optional[str] = Field(None, pattern=r"^\d{2}:\d{2}$")
    close_time: Optional[str] = Field(None, pattern=r"^\d{2}:\d{2}$")
    is_active: Optional[bool] = None
    free_spots: Optional[int] = Field(None, ge=0, le=5000)


class HourlyStat(BaseModel):
    hour: str
    occupancy_pct: int
    revenue: float


class OperatorLotStats(BaseModel):
    lot_id: int
    lot_name: str
    total_spots: int
    free_spots: int
    occupied_spots: int
    occupancy_pct: int
    price_per_hour: float
    active_holds: int
    confirmed_bookings_today: int
    estimated_daily_revenue: float
    peak_hour: str
    hourly_stats: list[HourlyStat]


# --- Simulator ---
class SimEventRequest(BaseModel):
    lot_id: int
    free_spots: Optional[int] = Field(None, ge=0)
    delta: Optional[int] = None

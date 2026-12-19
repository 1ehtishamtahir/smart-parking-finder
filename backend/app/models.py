from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), nullable=False)
    email = Column(String(255), unique=True, index=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(20), nullable=False, default="driver")  # driver | operator | admin
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    lots = relationship("ParkingLot", back_populates="operator")
    reservations = relationship("Reservation", back_populates="user")
    favorites = relationship("Favorite", back_populates="user")


class ParkingLot(Base):
    __tablename__ = "parking_lots"

    id = Column(Integer, primary_key=True, index=True)
    operator_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    name = Column(String(160), nullable=False)
    neighborhood = Column(String(100), nullable=False, default="Downtown")
    address = Column(String(255), nullable=False)
    lat = Column(Float, nullable=False, index=True)
    lng = Column(Float, nullable=False, index=True)
    total_spots = Column(Integer, nullable=False)
    price_per_hour = Column(Float, nullable=False)
    open_time = Column(String(10), nullable=False, default="00:00")
    close_time = Column(String(10), nullable=False, default="23:59")
    amenities = Column(JSON, nullable=False, default=dict)
    is_active = Column(Boolean, nullable=False, default=True)
    rating = Column(Float, nullable=False, default=4.5)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    operator = relationship("User", back_populates="lots")
    snapshots = relationship("OccupancySnapshot", back_populates="lot", cascade="all, delete-orphan")
    reservations = relationship("Reservation", back_populates="lot")


class OccupancySnapshot(Base):
    __tablename__ = "occupancy_snapshots"

    id = Column(Integer, primary_key=True, index=True)
    lot_id = Column(Integer, ForeignKey("parking_lots.id", ondelete="CASCADE"), nullable=False)
    free_spots = Column(Integer, nullable=False)
    ts = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    lot = relationship("ParkingLot", back_populates="snapshots")

    __table_args__ = (
        Index("ix_occupancy_snapshots_lot_ts", "lot_id", "ts"),
    )


class Reservation(Base):
    __tablename__ = "reservations"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    lot_id = Column(Integer, ForeignKey("parking_lots.id"), nullable=False, index=True)
    start_time = Column(DateTime(timezone=True), nullable=False)
    end_time = Column(DateTime(timezone=True), nullable=False)
    plate = Column(String(24), nullable=False)
    status = Column(String(20), nullable=False, default="held")  # held | confirmed | cancelled | expired
    price_total = Column(Float, nullable=False)
    hold_expires_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    user = relationship("User", back_populates="reservations")
    lot = relationship("ParkingLot", back_populates="reservations")


class Favorite(Base):
    __tablename__ = "favorites"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    lot_id = Column(Integer, ForeignKey("parking_lots.id", ondelete="CASCADE"), primary_key=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    user = relationship("User", back_populates="favorites")
    __table_args__ = (
        UniqueConstraint("user_id", "lot_id", name="uq_favorites_user_lot"),
    )

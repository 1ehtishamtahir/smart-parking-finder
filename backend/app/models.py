from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import relationship

from app.database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class SiteVersion(Base):
    __tablename__ = "site_versions"

    id = Column(Integer, primary_key=True, index=True)
    version = Column(Integer, nullable=False, unique=True, index=True)
    name = Column(String(120), nullable=False)
    layout_json = Column(Text, nullable=False)
    default_demand_json = Column(Text, nullable=False)
    is_active = Column(Boolean, nullable=False, default=True, index=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)


class WorkItem(Base):
    __tablename__ = "work_items"

    id = Column(Integer, primary_key=True, index=True)
    key = Column(String(32), nullable=False, unique=True, index=True)
    title = Column(String(200), nullable=False)
    description = Column(Text, nullable=False, default="")
    status = Column(String(40), nullable=False, default="In Review")
    default_rows_json = Column(Text, nullable=False, default="[]")
    target_date = Column(String(16), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)

    comments = relationship(
        "WorkItemComment",
        back_populates="work_item",
        cascade="all, delete-orphan",
        order_by="WorkItemComment.created_at.desc()",
    )


class WorkItemComment(Base):
    __tablename__ = "work_item_comments"

    id = Column(Integer, primary_key=True, index=True)
    work_item_id = Column(Integer, ForeignKey("work_items.id", ondelete="CASCADE"), nullable=False, index=True)
    idempotency_key = Column(String(64), nullable=False, unique=True, index=True)
    author_role = Column(String(40), nullable=False, default="Facilities Manager")
    body_markdown = Column(Text, nullable=False)
    metadata_json = Column(Text, nullable=False, default="{}")
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)

    work_item = relationship("WorkItem", back_populates="comments")


class SavedScenario(Base):
    __tablename__ = "saved_scenarios"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(160), nullable=False)
    work_item_id = Column(Integer, ForeignKey("work_items.id", ondelete="SET NULL"), nullable=True)
    site_version = Column(Integer, nullable=False)
    closed_rows_json = Column(Text, nullable=False)
    target_date = Column(String(16), nullable=False)
    demand_json = Column(Text, nullable=False)
    fix_json = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow)


class RovoSession(Base):
    __tablename__ = "rovo_sessions"

    id = Column(String(64), primary_key=True, index=True)
    state_json = Column(Text, nullable=False, default="{}")
    updated_at = Column(DateTime(timezone=True), nullable=False, default=_utcnow, onupdate=_utcnow)

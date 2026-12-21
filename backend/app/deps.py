from __future__ import annotations

import json
from typing import Literal

from fastapi import Header, HTTPException, status
from sqlalchemy.orm import Session

from app.engine.models import DemandSettings, SiteLayout
from app.engine.routing import validate_site
from app.models import SiteVersion
from app.schemas import SiteRecordOut

UserRole = Literal["editor", "viewer"]


def get_user_role(x_parktwin_role: str | None = Header(default="editor")) -> UserRole:
    normalized = (x_parktwin_role or "editor").strip().lower()
    if normalized == "viewer":
        return "viewer"
    return "editor"


def require_editor(
    role: str | None = Header(default=None, alias="X-ParkTwin-Role"),
) -> UserRole:
    normalized = (role or "").strip().lower()
    if normalized != "editor":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Editor permission required: read-only Viewer role (or missing role header) cannot modify the site, save scenarios, or post reports to Jira work items.",
        )
    return "editor"


def get_active_site_row(db: Session) -> SiteVersion | None:
    return (
        db.query(SiteVersion)
        .filter(SiteVersion.is_active.is_(True))
        .order_by(SiteVersion.version.desc())
        .first()
    )


def get_site_row_by_version(db: Session, version: int) -> SiteVersion | None:
    return db.query(SiteVersion).filter(SiteVersion.version == version).first()


def site_row_to_out(row: SiteVersion) -> SiteRecordOut:
    layout = SiteLayout.model_validate_json(row.layout_json)
    demand = DemandSettings.model_validate_json(row.default_demand_json)
    return SiteRecordOut(
        version=row.version,
        name=row.name,
        layout=layout,
        default_demand=demand,
        validation=validate_site(layout),
        created_at=row.created_at,
    )


def parse_json_list(raw: str) -> list[str]:
    try:
        data = json.loads(raw)
        return list(data) if isinstance(data, list) else []
    except Exception:
        return []

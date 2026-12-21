from __future__ import annotations

import json
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import get_active_site_row, get_site_row_by_version, parse_json_list, require_editor
from app.engine.analysis import run_what_if, test_fix
from app.engine.models import DemandSettings, SiteLayout
from app.engine.report import build_decision_report
from app.models import WorkItem, WorkItemComment
from app.schemas import (
    CreateWorkItemRequest,
    PostCommentRequest,
    PostCommentResponse,
    WorkItemCommentOut,
    WorkItemOut,
)

router = APIRouter(prefix="/api/work-items", tags=["work-items"])


def _next_friday(ref: date | None = None) -> date:
    today = ref or date.today()
    delta = (4 - today.weekday()) % 7
    return today + timedelta(days=delta)


def _comment_to_out(c: WorkItemComment) -> WorkItemCommentOut:
    try:
        meta = json.loads(c.metadata_json)
    except Exception:
        meta = {}
    return WorkItemCommentOut(
        id=c.id,
        work_item_id=c.work_item_id,
        idempotency_key=c.idempotency_key,
        author_role=c.author_role,
        body_markdown=c.body_markdown,
        metadata=meta,
        created_at=c.created_at,
    )


def _item_to_out(item: WorkItem) -> WorkItemOut:
    return WorkItemOut(
        id=item.id,
        key=item.key,
        title=item.title,
        description=item.description,
        status=item.status,
        default_rows=parse_json_list(item.default_rows_json),
        target_date=date.fromisoformat(item.target_date),
        created_at=item.created_at,
        comments=[_comment_to_out(c) for c in item.comments],
    )


def _next_work_item_key(db: Session) -> str:
    existing_keys = {row[0] for row in db.query(WorkItem.key).all()}
    num = 101
    while f"FAC-{num}" in existing_keys:
        num += 1
    return f"FAC-{num}"


@router.get("")
def list_work_items(db: Session = Depends(get_db)):
    items = db.query(WorkItem).order_by(WorkItem.id.desc()).all()
    return {"items": [_item_to_out(i) for i in items]}


@router.post("/demo")
def create_demo_work_item(db: Session = Depends(get_db), _role: str = Depends(require_editor)):
    existing = db.query(WorkItem).filter(WorkItem.key == "FAC-101").first()
    if existing is not None:
        return {"created": False, "item": _item_to_out(existing)}

    item = WorkItem(
        key="FAC-101",
        title="Resurface row C on Friday",
        description=(
            "Contractors requested a full-day closure of Row C on Friday for asphalt resurfacing and line repainting. "
            "Use ParkTwin below to test shortfall by bay type and hour before approving the closure."
        ),
        status="In Review",
        default_rows_json=json.dumps(["C"]),
        target_date=_next_friday().isoformat(),
    )
    db.add(item)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.query(WorkItem).filter(WorkItem.key == "FAC-101").first()
        if existing is not None:
            return {"created": False, "item": _item_to_out(existing)}
        raise
    db.refresh(item)
    return {"created": True, "item": _item_to_out(item)}


@router.post("")
def create_work_item(
    payload: CreateWorkItemRequest,
    db: Session = Depends(get_db),
    _role: str = Depends(require_editor),
):
    if payload.target_date < date.today():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Work item planned date cannot be in the past.",
        )

    item = WorkItem(
        key=_next_work_item_key(db),
        title=payload.title.strip(),
        description=payload.description.strip(),
        status="In Review",
        default_rows_json=json.dumps(payload.default_rows),
        target_date=payload.target_date.isoformat(),
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return {"item": _item_to_out(item)}


@router.get("/{work_item_id}")
def get_work_item(work_item_id: int, db: Session = Depends(get_db)):
    item = db.query(WorkItem).filter(WorkItem.id == work_item_id).first()
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Work item not found.")
    return {"item": _item_to_out(item)}


@router.post("/{work_item_id}/comments", response_model=PostCommentResponse)
def post_work_item_report_comment(
    work_item_id: int,
    payload: PostCommentRequest,
    db: Session = Depends(get_db),
    _role: str = Depends(require_editor),
):
    item = db.query(WorkItem).filter(WorkItem.id == work_item_id).first()
    if item is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Work item not found.")

    site_row = (
        get_site_row_by_version(db, payload.site_version)
        if payload.site_version is not None
        else get_active_site_row(db)
    )
    if site_row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Requested car park site version was not found. Load or build a site before posting a report.",
        )

    layout = SiteLayout.model_validate_json(site_row.layout_json)
    demand = payload.demand or DemandSettings.model_validate_json(site_row.default_demand_json)

    try:
        wi = run_what_if(
            layout=layout,
            site_version=site_row.version,
            demand=demand,
            closed_rows=payload.closed_rows,
            target_date=payload.target_date,
        )
        fx = (
            test_fix(
                layout=layout,
                site_version=site_row.version,
                demand=demand,
                closed_rows=payload.closed_rows,
                target_date=payload.target_date,
                fix=payload.fix,
            )
            if payload.fix is not None
            else None
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc

    preview = build_decision_report(
        work_item_id=item.id,
        work_item_key=item.key,
        work_item_title=item.title,
        what_if=wi,
        fix_result=fx,
    )

    existing_comment = (
        db.query(WorkItemComment)
        .filter(WorkItemComment.idempotency_key == preview.idempotency_key)
        .first()
    )
    if existing_comment is not None:
        return PostCommentResponse(
            created=False,
            duplicate_prevented=True,
            comment=_comment_to_out(existing_comment),
        )

    metadata = {
        "site_version": preview.site_version,
        "target_date": preview.target_date.isoformat(),
        "closed_rows": preview.closed_rows,
        "seed": preview.seed,
        "unserved_changed": wi.changed.unserved_count,
        "accessibility_alert": wi.accessibility_alert,
        "fix_helped": fx.helped if fx is not None else None,
    }
    comment = WorkItemComment(
        work_item_id=item.id,
        idempotency_key=preview.idempotency_key,
        author_role="Facilities Manager",
        body_markdown=preview.markdown,
        metadata_json=json.dumps(metadata),
    )
    db.add(comment)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing_comment = (
            db.query(WorkItemComment)
            .filter(WorkItemComment.idempotency_key == preview.idempotency_key)
            .first()
        )
        if existing_comment is not None:
            return PostCommentResponse(
                created=False,
                duplicate_prevented=True,
                comment=_comment_to_out(existing_comment),
            )
        raise
    db.refresh(comment)

    return PostCommentResponse(
        created=True,
        duplicate_prevented=False,
        comment=_comment_to_out(comment),
    )

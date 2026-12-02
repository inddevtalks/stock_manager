"""Workspace-wide activity log (audit trail)."""

from fastapi import APIRouter, Depends
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .db import get_db
from .models import ActivityLog, User
from .security import get_current_user
from .serializers import iso

router = APIRouter(prefix="/api/activity", tags=["activity"])


def log_action(
    db: Session,
    action: str,
    summary: str,
    actor: str | None = None,
    entity: str | None = None,
    entity_id: int | None = None,
) -> None:
    """Best-effort audit write: never breaks the action being recorded."""
    try:
        db.add(
            ActivityLog(
                action=action[:60],
                entity=(entity or "")[:60] or None,
                entity_id=entity_id,
                summary=(summary or "")[:300] or None,
                actor=(actor or "")[:160] or None,
            )
        )
        db.commit()
    except Exception:
        try:
            db.rollback()
        except Exception:
            pass


def activity_to_dict(row: ActivityLog) -> dict:
    return {
        "id": row.id,
        "action": row.action,
        "entity": row.entity,
        "entity_id": row.entity_id,
        "summary": row.summary,
        "actor": row.actor,
        "created_at": iso(row.created_at),
    }


@router.get("")
def list_activity(
    search: str | None = None,
    action: str | None = None,
    limit: int = 500,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if limit < 1 or limit > 2000:
        limit = 500
    stmt = select(ActivityLog)
    if action and action != "all":
        stmt = stmt.where(ActivityLog.action == action)
    if search and search.strip():
        term = f"%{search.strip().lower()}%"
        stmt = stmt.where(
            or_(
                func.lower(func.coalesce(ActivityLog.summary, "")).like(term),
                func.lower(func.coalesce(ActivityLog.actor, "")).like(term),
                func.lower(func.coalesce(ActivityLog.action, "")).like(term),
                func.lower(func.coalesce(ActivityLog.entity, "")).like(term),
            )
        )
    rows = db.scalars(
        stmt.order_by(ActivityLog.created_at.desc(), ActivityLog.id.desc()).limit(limit)
    ).all()
    records = [activity_to_dict(row) for row in rows]
    return {
        "records": records,
        "summary": {
            "events": len(records),
            "actors": len({row["actor"] for row in records if row["actor"]}),
            "actions": len({row["action"] for row in records}),
        },
    }

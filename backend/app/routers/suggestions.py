"""Staff suggestions/comments for the NGO workspace."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..activity import log_action
from ..db import get_db
from ..models import Suggestion, User, utcnow
from ..schemas import SuggestionIn, SuggestionStatusIn
from ..security import get_current_user
from ..serializers import iso

router = APIRouter(prefix="/api/suggestions", tags=["suggestions"])

STATUSES = ("pending", "reviewed", "implemented", "rejected")


def suggestion_to_dict(row: Suggestion) -> dict:
    return {
        "id": row.id,
        "user_id": row.user_id,
        "author": row.author,
        "message": row.message,
        "status": row.status or "pending",
        "admin_note": row.admin_note,
        "reviewed_by": row.reviewed_by,
        "reviewed_at": iso(row.reviewed_at) if row.reviewed_at else None,
        "created_at": iso(row.created_at),
        "updated_at": iso(row.updated_at),
    }


@router.get("")
def list_suggestions(
    status: str | None = None,
    search: str | None = None,
    limit: int = 300,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Admins see every suggestion; everyone else sees only their own."""
    if limit < 1 or limit > 2000:
        limit = 300
    is_admin = getattr(user, "role", "staff") == "admin"
    stmt = select(Suggestion)
    if not is_admin:
        stmt = stmt.where(Suggestion.user_id == user.id)
    if status and status != "all":
        stmt = stmt.where(Suggestion.status == status)
    if search and search.strip():
        term = f"%{search.strip().lower()}%"
        stmt = stmt.where(
            or_(
                func.lower(Suggestion.message).like(term),
                func.lower(Suggestion.author).like(term),
            )
        )
    rows = db.scalars(
        stmt.order_by(Suggestion.created_at.desc(), Suggestion.id.desc()).limit(limit)
    ).all()
    records = [suggestion_to_dict(row) for row in rows]
    return {
        "records": records,
        "summary": {
            "total": len(records),
            "pending": sum(1 for row in records if row["status"] == "pending"),
        },
    }


@router.post("", status_code=201)
def create_suggestion(
    payload: SuggestionIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    message = (payload.message or "").strip()
    if not message:
        raise HTTPException(status_code=400, detail="Write your suggestion first.")
    row = Suggestion(
        user_id=user.id,
        author=user.name,
        message=message[:2000],
        status="pending",
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    log_action(
        db,
        "suggestion.add",
        f"{user.name} added a suggestion",
        actor=user.name,
        entity="suggestion",
        entity_id=row.id,
    )
    return suggestion_to_dict(row)


@router.put("/{suggestion_id}/status")
def update_suggestion_status(
    suggestion_id: int,
    payload: SuggestionStatusIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if getattr(user, "role", "staff") != "admin":
        raise HTTPException(
            status_code=403, detail="Only admins can review suggestions."
        )
    status = (payload.status or "").strip().lower()
    if status not in STATUSES:
        raise HTTPException(
            status_code=400,
            detail="Status must be pending, reviewed, implemented or rejected.",
        )
    row = db.get(Suggestion, suggestion_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Suggestion not found.")
    row.status = status
    row.admin_note = (payload.admin_note or "").strip()[:2000] or None
    row.reviewed_by = user.name
    row.reviewed_at = utcnow()
    db.commit()
    db.refresh(row)
    log_action(
        db,
        "suggestion.status",
        f"{user.name} marked {row.author}'s suggestion as {status}",
        actor=user.name,
        entity="suggestion",
        entity_id=row.id,
    )
    return suggestion_to_dict(row)

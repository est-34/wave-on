from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import (
    Action,
    AgentSuggestion,
    Context,
    Execution,
    Feedback,
    GestureObservation,
    GesturePattern,
    User,
)

DEMO_USER_ID = "demo-user"
DEMO_USER_NAME = "수영"


def ensure_demo_user(db: Session) -> User:
    user = db.get(User, DEMO_USER_ID)
    if user is None:
        user = User(id=DEMO_USER_ID, name=DEMO_USER_NAME)
        db.add(user)
        db.commit()
    return user


def reset_demo_user(db: Session) -> tuple[User, dict[str, int]]:
    """Delete the demo user and recreate it atomically via ON DELETE CASCADE."""
    try:
        deleted_counts = {
            model.__table__.name: db.scalar(
                select(func.count()).select_from(model).where(model.user_id == DEMO_USER_ID)
            )
            for model in (
                Context,
                GestureObservation,
                Action,
                GesturePattern,
                AgentSuggestion,
                Execution,
                Feedback,
            )
        }
        existing = db.get(User, DEMO_USER_ID)
        if existing is not None:
            db.delete(existing)
            db.flush()
        user = User(id=DEMO_USER_ID, name=DEMO_USER_NAME)
        db.add(user)
        db.commit()
        return user, deleted_counts
    except Exception:
        db.rollback()
        raise

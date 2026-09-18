from datetime import UTC, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    false,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def utcnow() -> datetime:
    return datetime.now(UTC)


# Existing SQLite tables lack server defaults, so ORM inserts also supply them.
class User(Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint("length(trim(name)) > 0"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, server_default=func.now(), nullable=False
    )

    contexts: Mapped[list["Context"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )


class Context(Base):
    __tablename__ = "contexts"
    __table_args__ = (
        CheckConstraint("activity IN ('presentation','music')", name="ck_context_activity"),
        Index("ix_contexts_user_activity", "user_id", "activity"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    active_app: Mapped[str] = mapped_column(String(100), nullable=False)
    activity: Mapped[str] = mapped_column(String(32), nullable=False)
    space: Mapped[str] = mapped_column(
        String(100), default="unspecified", server_default="unspecified", nullable=False
    )
    device: Mapped[str] = mapped_column(
        String(100), default="laptop", server_default="laptop", nullable=False
    )
    captured_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, server_default=func.now(), nullable=False
    )

    user: Mapped[User] = relationship(back_populates="contexts")
    observations: Mapped[list["GestureObservation"]] = relationship(
        back_populates="context", cascade="all, delete-orphan"
    )


class GestureObservation(Base):
    __tablename__ = "gesture_observations"
    __table_args__ = (
        CheckConstraint("json_valid(gesture_embedding)").ddl_if(dialect="sqlite"),
        CheckConstraint("duration_ms >= 0", name="ck_observation_duration"),
        CheckConstraint("frame_stored = false", name="ck_raw_frame_never_stored"),
        CheckConstraint(
            "(speed IS NULL) = (amplitude IS NULL)", name="ck_observation_features_paired"
        ),
        Index("ix_observations_user_gesture", "user_id", "gesture_key"),
        Index("ix_observations_detected_at", "detected_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    context_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("contexts.id", ondelete="CASCADE"), nullable=False
    )
    gesture_key: Mapped[str] = mapped_column(String(120), nullable=False)
    gesture_embedding: Mapped[list[float]] = mapped_column(
        JSON,
        nullable=False,
    )
    motion_type: Mapped[str] = mapped_column(String(50), nullable=False)
    direction: Mapped[str] = mapped_column(
        String(30), default="none", server_default="none", nullable=False
    )
    duration_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    speed: Mapped[float | None] = mapped_column(Float, nullable=True)
    amplitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    frame_stored: Mapped[bool] = mapped_column(
        Boolean(create_constraint=True), default=False, server_default=false(), nullable=False
    )
    detected_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, server_default=func.now(), nullable=False
    )

    context: Mapped[Context] = relationship(back_populates="observations")
    action: Mapped["Action | None"] = relationship(
        back_populates="observation", uselist=False, cascade="all, delete-orphan"
    )


class Action(Base):
    __tablename__ = "actions"
    __table_args__ = (
        CheckConstraint("json_valid(parameters)").ddl_if(dialect="sqlite"),
        CheckConstraint("executed_by IN ('USER','AGENT')", name="ck_action_executor"),
        Index("ix_actions_user_type", "user_id", "action_type"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    observation_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("gesture_observations.id", ondelete="CASCADE"),
        unique=True,
        nullable=False,
    )
    action_type: Mapped[str] = mapped_column(String(64), nullable=False)
    target: Mapped[str] = mapped_column(String(100), nullable=False)
    parameters: Mapped[dict] = mapped_column(
        JSON,
        default=dict,
        server_default="{}",
        nullable=False,
    )
    executed_by: Mapped[str] = mapped_column(
        String(16), default="USER", server_default="USER", nullable=False
    )
    executed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, server_default=func.now(), nullable=False
    )

    observation: Mapped[GestureObservation] = relationship(back_populates="action")


class GesturePattern(Base):
    __tablename__ = "gesture_patterns"
    __table_args__ = (
        CheckConstraint("json_valid(gesture_embedding)").ddl_if(dialect="sqlite"),
        CheckConstraint("confidence >= 0 AND confidence <= 1", name="ck_pattern_confidence"),
        CheckConstraint("positive_feedback_count >= 0"),
        CheckConstraint("negative_feedback_count >= 0"),
        CheckConstraint("observation_count >= 0", name="ck_pattern_count"),
        CheckConstraint("status IN ('CANDIDATE','ACTIVE','REJECTED')", name="ck_pattern_status"),
        CheckConstraint("context_scope IN ('presentation','music')", name="ck_pattern_context"),
        UniqueConstraint(
            "user_id", "gesture_key", "context_scope", "intent", name="uq_personal_gesture_memory"
        ),
        Index("ix_patterns_memory_lookup", "user_id", "context_scope", "status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    gesture_key: Mapped[str] = mapped_column(String(120), nullable=False)
    gesture_embedding: Mapped[list[float]] = mapped_column(
        JSON,
        nullable=False,
    )
    motion_type: Mapped[str] = mapped_column(String(50), nullable=False)
    direction: Mapped[str] = mapped_column(String(30), nullable=False)
    intent: Mapped[str] = mapped_column(String(64), nullable=False)
    context_scope: Mapped[str] = mapped_column(String(32), nullable=False)
    target: Mapped[str] = mapped_column(String(100), nullable=False)
    confidence: Mapped[float] = mapped_column(
        Float, default=0.0, server_default="0.0", nullable=False
    )
    observation_count: Mapped[int] = mapped_column(
        Integer, default=0, server_default="0", nullable=False
    )
    positive_feedback_count: Mapped[int] = mapped_column(
        Integer, default=0, server_default="0", nullable=False
    )
    negative_feedback_count: Mapped[int] = mapped_column(
        Integer, default=0, server_default="0", nullable=False
    )
    auto_execute: Mapped[bool] = mapped_column(
        Boolean(create_constraint=True), default=False, server_default=false(), nullable=False
    )
    status: Mapped[str] = mapped_column(
        String(16), default="CANDIDATE", server_default="CANDIDATE", nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=utcnow,
        server_default=func.now(),
        onupdate=utcnow,
        nullable=False,
    )

    suggestions: Mapped[list["AgentSuggestion"]] = relationship(
        back_populates="pattern", cascade="all, delete-orphan"
    )
    executions: Mapped[list["Execution"]] = relationship(
        back_populates="pattern", cascade="all, delete-orphan"
    )


class AgentSuggestion(Base):
    __tablename__ = "agent_suggestions"
    __table_args__ = (
        CheckConstraint(
            "status IN ('PENDING','ACCEPTED','REJECTED','MODIFIED')",
            name="ck_suggestion_status",
        ),
        CheckConstraint("confidence >= 0 AND confidence <= 1", name="ck_suggestion_confidence"),
        Index("ix_suggestions_user_status", "user_id", "status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    gesture_pattern_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("gesture_patterns.id", ondelete="CASCADE"), nullable=False
    )
    suggested_intent: Mapped[str] = mapped_column(String(64), nullable=False)
    modified_intent: Mapped[str | None] = mapped_column(String(64), nullable=True)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    confidence: Mapped[float] = mapped_column(Float, nullable=False)
    status: Mapped[str] = mapped_column(
        String(16), default="PENDING", server_default="PENDING", nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, server_default=func.now(), nullable=False
    )
    responded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    pattern: Mapped[GesturePattern] = relationship(back_populates="suggestions")


class Execution(Base):
    __tablename__ = "executions"
    __table_args__ = (
        CheckConstraint("json_valid(parameters)").ddl_if(dialect="sqlite"),
        CheckConstraint("confidence >= 0 AND confidence <= 1", name="ck_execution_confidence"),
        CheckConstraint("execution_mode IN ('DRY_RUN','OS')", name="ck_execution_mode"),
        CheckConstraint("status IN ('SIMULATED','SUCCEEDED','FAILED')", name="ck_execution_status"),
        Index("ix_executions_user_time", "user_id", "executed_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    gesture_pattern_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("gesture_patterns.id", ondelete="CASCADE"), nullable=False
    )
    observation_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("gesture_observations.id", ondelete="CASCADE"), nullable=False
    )
    intent: Mapped[str] = mapped_column(String(64), nullable=False)
    target: Mapped[str] = mapped_column(String(100), nullable=False)
    parameters: Mapped[dict] = mapped_column(
        JSON,
        default=dict,
        server_default="{}",
        nullable=False,
    )
    confidence: Mapped[float] = mapped_column(Float, nullable=False)
    execution_mode: Mapped[str] = mapped_column(
        String(16), default="DRY_RUN", server_default="DRY_RUN", nullable=False
    )
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    executed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, server_default=func.now(), nullable=False
    )

    pattern: Mapped[GesturePattern] = relationship(back_populates="executions")
    feedback: Mapped[list["Feedback"]] = relationship(
        back_populates="execution", cascade="all, delete-orphan"
    )


class Feedback(Base):
    __tablename__ = "feedback"
    __table_args__ = (
        CheckConstraint(
            "feedback_type IN ('CORRECT','WRONG_ACTION','ACCIDENTAL_GESTURE','IGNORE')",
            name="ck_feedback_type",
        ),
        Index("ix_feedback_pattern_time", "gesture_pattern_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    gesture_pattern_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("gesture_patterns.id", ondelete="CASCADE"), nullable=False
    )
    execution_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("executions.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    feedback_type: Mapped[str] = mapped_column(String(32), nullable=False)
    corrected_intent: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, server_default=func.now(), nullable=False
    )

    execution: Mapped[Execution] = relationship(back_populates="feedback")

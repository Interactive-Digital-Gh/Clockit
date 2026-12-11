"""Pseudonymous activity. No raw account IDs, payloads or private URLs."""
import uuid
from datetime import datetime
from sqlalchemy import DateTime, Index, Integer, String, text
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import Mapped, mapped_column
from .database import Base


class TelemetryEvent(Base):
    __tablename__ = 'telemetry_events'
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text('now()'), nullable=False)
    source: Mapped[str] = mapped_column(String(8), nullable=False)
    event: Mapped[str] = mapped_column(String(32), nullable=False)
    session_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    flow_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    user_key: Mapped[str | None] = mapped_column(String(64))
    user_role: Mapped[str | None] = mapped_column(String(16))
    page: Mapped[str] = mapped_column(String(80), nullable=False)
    feature: Mapped[str] = mapped_column(String(40), nullable=False)
    code: Mapped[str] = mapped_column(String(32), nullable=False)
    route: Mapped[str] = mapped_column(String(120), nullable=False)
    status: Mapped[int | None] = mapped_column(Integer)
    elapsed_ms: Mapped[int | None] = mapped_column(Integer)
    device: Mapped[str] = mapped_column(String(16), nullable=False)
    browser: Mapped[str] = mapped_column(String(16), nullable=False)
    build: Mapped[str] = mapped_column(String(40), nullable=False)
    frames: Mapped[list] = mapped_column(JSONB, nullable=False)
    __table_args__ = (Index('ix_telemetry_created', 'created_at'), Index('ix_telemetry_session', 'session_id', 'created_at'), Index('ix_telemetry_flow', 'flow_id'), Index('ix_telemetry_user_created', 'user_key', 'created_at'))

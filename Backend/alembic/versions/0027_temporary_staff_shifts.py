"""Snapshot temporary shift times and record security check-ins."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0027_temporary_staff_shifts"
down_revision = "0026_ritevizor_staff_sync"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("attendance_records", sa.Column("scheduled_start_at", sa.DateTime(timezone=True)))
    op.add_column("attendance_records", sa.Column("scheduled_end_at", sa.DateTime(timezone=True)))
    op.add_column("attendance_records", sa.Column("shift_check_ins", postgresql.JSONB()))


def downgrade() -> None:
    op.drop_column("attendance_records", "shift_check_ins")
    op.drop_column("attendance_records", "scheduled_end_at")
    op.drop_column("attendance_records", "scheduled_start_at")

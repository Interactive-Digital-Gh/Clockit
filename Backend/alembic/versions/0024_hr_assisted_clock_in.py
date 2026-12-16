"""Record who clocked in an employee and why on each assisted session."""

import sqlalchemy as sa
from alembic import op

revision = "0024_hr_assisted_clock_in"
down_revision = "0023_telemetry_distinct_users"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("attendance_sessions", sa.Column("clocked_in_by", sa.String(), nullable=True))
    op.add_column("attendance_sessions", sa.Column("clock_in_reason", sa.String(500), nullable=True))


def downgrade() -> None:
    op.drop_column("attendance_sessions", "clock_in_reason")
    op.drop_column("attendance_sessions", "clocked_in_by")

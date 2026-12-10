"""Store an optional employee explanation on a late attendance day."""

import sqlalchemy as sa
from alembic import op

revision = "0018_attendance_late_reason"
down_revision = "0017_require_qr_interval"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("attendance_records", sa.Column("late_reason", sa.String(500), nullable=True))


def downgrade():
    op.drop_column("attendance_records", "late_reason")

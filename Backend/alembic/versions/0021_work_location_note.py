"""Store an optional staff note about the work location on an attendance day."""

import sqlalchemy as sa
from alembic import op

revision = "0021_work_location_note"
down_revision = "0020_application_telemetry"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("attendance_records", sa.Column("work_location_note", sa.String(500), nullable=True))


def downgrade():
    op.drop_column("attendance_records", "work_location_note")

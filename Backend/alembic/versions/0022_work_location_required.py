"""Record whether an attendance day requires a work location note."""

import sqlalchemy as sa
from alembic import op

revision = "0022_work_location_required"
down_revision = "0021_work_location_note"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("attendance_records", sa.Column(
        "work_location_note_required", sa.Boolean(), nullable=False, server_default=sa.false(),
    ))


def downgrade():
    op.drop_column("attendance_records", "work_location_note_required")

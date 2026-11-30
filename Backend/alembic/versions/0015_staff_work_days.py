"""Store dated work assignments and reconciliations with their last editor."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "0015_staff_work_days"
down_revision = "0014_agency_logos"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "staff_work_days",
        sa.Column("employee_id", UUID(as_uuid=True), sa.ForeignKey("employees.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("planned_location", sa.String(24)),
        sa.Column("assignment_detail", sa.String(120)),
        sa.Column("reconciled_location", sa.String(24)),
        sa.Column("reconciliation_note", sa.String(500)),
        sa.Column("updated_by", UUID(as_uuid=True), sa.ForeignKey("profiles.id", ondelete="SET NULL")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
    )


def downgrade():
    op.drop_table("staff_work_days")

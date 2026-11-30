"""Allow temporary handovers of Traffic duties."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "0016_traffic_delegations"
down_revision = "0015_staff_work_days"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "traffic_delegations",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("owner_id", UUID(as_uuid=True), sa.ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False),
        sa.Column("delegate_id", UUID(as_uuid=True), sa.ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("start_date <= end_date", name="traffic_delegations_date_order"),
        sa.CheckConstraint("owner_id <> delegate_id", name="traffic_delegations_distinct_profiles"),
    )
    op.create_index("ix_traffic_delegations_delegate_id", "traffic_delegations", ["delegate_id"])


def downgrade():
    op.drop_index("ix_traffic_delegations_delegate_id", table_name="traffic_delegations")
    op.drop_table("traffic_delegations")

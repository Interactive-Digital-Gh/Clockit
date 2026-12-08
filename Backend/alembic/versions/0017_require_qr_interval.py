"""Give manual QR settings an automatic refresh interval."""
import sqlalchemy as sa
from alembic import op

revision = "0017_require_qr_interval"
down_revision = "0016_traffic_delegations"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("UPDATE attendance_qr_settings SET rotation_seconds = 30 WHERE rotation_seconds IS NULL")
    op.alter_column("attendance_qr_settings", "rotation_seconds", existing_type=sa.Integer(),
                    nullable=False, server_default=sa.text("30"))


def downgrade():
    op.alter_column("attendance_qr_settings", "rotation_seconds", existing_type=sa.Integer(),
                    nullable=True, server_default=None)

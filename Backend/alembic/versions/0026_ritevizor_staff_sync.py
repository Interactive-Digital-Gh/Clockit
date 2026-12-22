"""Link Clockit employees to stable identities from the RiteVizor directory."""

import sqlalchemy as sa
from alembic import op

revision = "0026_ritevizor_staff_sync"
down_revision = "0025_temporary_staff_accounts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("employees", sa.Column("ritevizor_id", sa.String(length=128)))
    op.add_column("employees", sa.Column("ritevizor_updated_at", sa.DateTime(timezone=True)))
    op.create_unique_constraint("employees_ritevizor_id_key", "employees", ["ritevizor_id"])


def downgrade() -> None:
    op.drop_constraint("employees_ritevizor_id_key", "employees", type_="unique")
    op.drop_column("employees", "ritevizor_updated_at")
    op.drop_column("employees", "ritevizor_id")

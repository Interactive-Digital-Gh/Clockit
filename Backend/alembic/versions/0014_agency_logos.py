"""Store a normalized logo for each agency."""
import sqlalchemy as sa
from alembic import op

revision = "0014_agency_logos"
down_revision = "0013_traffic_workspace"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("agencies", sa.Column("logo_png", sa.LargeBinary(), nullable=True))
    op.add_column("agencies", sa.Column("logo_version", sa.String(64), nullable=True))


def downgrade():
    op.drop_column("agencies", "logo_version")
    op.drop_column("agencies", "logo_png")

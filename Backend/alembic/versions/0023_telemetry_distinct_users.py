"""Count distinct authenticated work accounts without storing raw identity."""
from alembic import op
import sqlalchemy as sa

revision = '0023_telemetry_distinct_users'
down_revision = '0022_work_location_required'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('telemetry_events', sa.Column('user_key', sa.String(64), nullable=True))
    op.add_column('telemetry_events', sa.Column('user_role', sa.String(16), nullable=True))
    op.create_index('ix_telemetry_user_created', 'telemetry_events', ['user_key','created_at'])


def downgrade():
    op.drop_index('ix_telemetry_user_created', table_name='telemetry_events')
    op.drop_column('telemetry_events','user_role')
    op.drop_column('telemetry_events','user_key')

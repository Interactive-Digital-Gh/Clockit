"""Anonymous application usage and reliability events."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql as pg
revision = '0020_application_telemetry'
down_revision = '0019_hr_work_planning'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('telemetry_events',
        sa.Column('id', pg.UUID(as_uuid=True), primary_key=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('source', sa.String(8), nullable=False), sa.Column('event', sa.String(32), nullable=False),
        sa.Column('session_id', pg.UUID(as_uuid=True)), sa.Column('flow_id', pg.UUID(as_uuid=True)),
        *[sa.Column(name, sa.String(size), nullable=False) for name, size in [('page',80),('feature',40),('code',32),('route',120),('device',16),('browser',16),('build',40)]],
        sa.Column('status', sa.Integer()), sa.Column('elapsed_ms', sa.Integer()), sa.Column('frames', pg.JSONB(), nullable=False))
    op.create_index('ix_telemetry_created', 'telemetry_events', ['created_at'])
    op.create_index('ix_telemetry_session', 'telemetry_events', ['session_id','created_at'])
    op.create_index('ix_telemetry_flow', 'telemetry_events', ['flow_id'])


def downgrade():
    op.drop_table('telemetry_events')

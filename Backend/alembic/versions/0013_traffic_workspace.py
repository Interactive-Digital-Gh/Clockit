"""Add the read-only Traffic role and record the start of new agency assignments."""
import sqlalchemy as sa
from alembic import op

revision = "0013_traffic_workspace"
down_revision = "0012_employee_password"
branch_labels = None
depends_on = None

EXISTING = "'super_admin', 'it', 'hr', 'front_desk', 'employee'"


def upgrade():
    op.drop_constraint("profiles_role_check", "profiles", type_="check")
    op.create_check_constraint("profiles_role_check", "profiles", f"role in ({EXISTING}, 'traffic')")
    op.add_column("employees", sa.Column("agency_assigned_at", sa.DateTime(timezone=True)))
    op.execute("""
        CREATE FUNCTION clockit_agency_assignment_changed() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            NEW.agency_assigned_at := clock_timestamp();
            RETURN NEW;
        END
        $$
    """)
    op.execute("""
        CREATE TRIGGER clockit_track_agency_assignment BEFORE UPDATE OF agency_id ON employees
        FOR EACH ROW WHEN (OLD.agency_id IS DISTINCT FROM NEW.agency_id)
        EXECUTE FUNCTION clockit_agency_assignment_changed()
    """)


def downgrade():
    op.execute("DROP TRIGGER clockit_track_agency_assignment ON employees")
    op.execute("DROP FUNCTION clockit_agency_assignment_changed()")
    op.drop_column("employees", "agency_assigned_at")
    op.execute("UPDATE profiles SET role = 'employee' WHERE role = 'traffic'")
    op.drop_constraint("profiles_role_check", "profiles", type_="check")
    op.create_check_constraint("profiles_role_check", "profiles", f"role in ({EXISTING})")

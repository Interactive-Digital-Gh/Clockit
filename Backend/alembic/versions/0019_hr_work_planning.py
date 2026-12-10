"""Move work planning to HR and retire the Traffic role."""

from alembic import op

revision = "0019_hr_work_planning"
down_revision = "0018_attendance_late_reason"
branch_labels = None
depends_on = None

ROLES = "'super_admin', 'it', 'hr', 'front_desk', 'employee'"


def upgrade():
    op.drop_constraint("profiles_role_check", "profiles", type_="check")
    # A former planner's handovers must not reactivate after a later HR promotion.
    op.execute("""
        UPDATE traffic_delegations SET revoked_at = CURRENT_TIMESTAMP
        WHERE revoked_at IS NULL AND end_date >= CURRENT_DATE
          AND owner_id IN (SELECT id FROM profiles WHERE role = 'traffic')
    """)
    op.execute("UPDATE profiles SET role = 'employee' WHERE role = 'traffic'")
    op.create_check_constraint("profiles_role_check", "profiles", f"role IN ({ROLES})")


def downgrade():
    # Restore the role option. Reassigning people or reissuing handovers is explicit.
    op.drop_constraint("profiles_role_check", "profiles", type_="check")
    op.create_check_constraint("profiles_role_check", "profiles", f"role IN ({ROLES}, 'traffic')")

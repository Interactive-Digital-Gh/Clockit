"""Add personal-email temporary staff invitations and account expiry."""

import sqlalchemy as sa
from alembic import op

revision = "0025_temporary_staff_accounts"
down_revision = "0024_hr_assisted_clock_in"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("employees", sa.Column("temporary_access_ends_on", sa.Date()))
    op.add_column("employees", sa.Column("temporary_password_hash", sa.String()))
    op.add_column("employees", sa.Column("temporary_setup_hash", sa.String()))
    op.add_column("employees", sa.Column("temporary_setup_expires_at", sa.DateTime(timezone=True)))
    op.add_column("employees", sa.Column("temporary_auth_version", sa.Integer(), server_default="0", nullable=False))
    op.drop_index("uq_employees_password_email", table_name="employees")
    op.create_index(
        "uq_employees_password_email", "employees", [sa.text("lower(trim(email))")], unique=True,
        postgresql_where=sa.text("password_hash IS NOT NULL OR temporary_access_ends_on IS NOT NULL"),
    )

    op.add_column("profiles", sa.Column("temporary_employee_id", sa.Uuid()))
    op.create_foreign_key(
        "profiles_temporary_employee_id_fkey", "profiles", "employees",
        ["temporary_employee_id"], ["id"], ondelete="CASCADE",
    )
    op.create_unique_constraint("profiles_temporary_employee_id_key", "profiles", ["temporary_employee_id"])
    op.create_check_constraint(
        "profiles_temporary_staff_role_check", "profiles",
        "temporary_employee_id IS NULL OR role = 'employee'",
    )


def downgrade() -> None:
    # Keep the roster and attendance, but revoke temporary credentials and remove linked profiles.
    op.execute("DELETE FROM profiles WHERE temporary_employee_id IS NOT NULL")
    op.execute("UPDATE employees SET is_active = FALSE WHERE temporary_access_ends_on IS NOT NULL")
    op.drop_constraint("profiles_temporary_staff_role_check", "profiles")
    op.drop_constraint("profiles_temporary_employee_id_key", "profiles")
    op.drop_constraint("profiles_temporary_employee_id_fkey", "profiles")
    op.drop_column("profiles", "temporary_employee_id")
    op.drop_index("uq_employees_password_email", table_name="employees")
    op.create_index(
        "uq_employees_password_email", "employees", [sa.text("lower(trim(email))")], unique=True,
        postgresql_where=sa.text("password_hash IS NOT NULL"),
    )
    op.drop_column("employees", "temporary_auth_version")
    op.drop_column("employees", "temporary_setup_expires_at")
    op.drop_column("employees", "temporary_setup_hash")
    op.drop_column("employees", "temporary_password_hash")
    op.drop_column("employees", "temporary_access_ends_on")

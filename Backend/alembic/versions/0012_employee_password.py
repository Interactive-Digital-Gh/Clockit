"""Add optional passwords for employee mobile sign-in."""

from alembic import op
import sqlalchemy as sa

revision = "0012_employee_password"
down_revision = "0011_employee_work_schedule"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("employees", sa.Column("password_hash", sa.String(), nullable=True))
    op.create_index(
        "uq_employees_password_email",
        "employees",
        [sa.text("lower(trim(email))")],
        unique=True,
        postgresql_where=sa.text("password_hash IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_employees_password_email", table_name="employees")
    op.drop_column("employees", "password_hash")

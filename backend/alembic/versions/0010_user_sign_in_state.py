"""Support disabling logins without deleting account data."""

from alembic import op
import sqlalchemy as sa

revision = "0010_user_sign_in_state"
down_revision = "0009_feedback_requests"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "users",
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
    )


def downgrade():
    op.drop_column("users", "is_active")

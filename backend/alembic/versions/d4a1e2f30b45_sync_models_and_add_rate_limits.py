"""Sync all ORM models and add persistent rate_limits table

Revision ID: d4a1e2f30b45
Revises: c9f623910ab1
Create Date: 2026-12-13 11:10:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "d4a1e2f30b45"
down_revision: Union[str, None] = "c9f623910ab1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _col_names(inspector: sa.Inspector, table_name: str) -> set[str]:
    return {col["name"] for col in inspector.get_columns(table_name)}


def _index_names(inspector: sa.Inspector, table_name: str) -> set[str]:
    return {idx["name"] for idx in inspector.get_indexes(table_name)}


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    # 1. quality_inspections: add is_rule_based_estimate
    if "quality_inspections" in tables:
        qi_cols = _col_names(inspector, "quality_inspections")
        if "is_rule_based_estimate" not in qi_cols:
            op.add_column(
                "quality_inspections",
                sa.Column(
                    "is_rule_based_estimate",
                    sa.Boolean(),
                    nullable=False,
                    server_default=sa.false(),
                ),
            )

    # 2. image_analyses: add is_rule_based_estimate
    if "image_analyses" in tables:
        ia_cols = _col_names(inspector, "image_analyses")
        if "is_rule_based_estimate" not in ia_cols:
            op.add_column(
                "image_analyses",
                sa.Column(
                    "is_rule_based_estimate",
                    sa.Boolean(),
                    nullable=False,
                    server_default=sa.false(),
                ),
            )

    # 3. notification_preferences: align columns with NotificationPreference model
    if "notification_preferences" in tables:
        np_cols = _col_names(inspector, "notification_preferences")
        with op.batch_alter_table("notification_preferences") as batch_op:
            if "push_enabled" not in np_cols:
                batch_op.add_column(
                    sa.Column(
                        "push_enabled",
                        sa.Boolean(),
                        nullable=False,
                        server_default=sa.true(),
                    )
                )
            if "storage_alerts_enabled" not in np_cols:
                batch_op.add_column(
                    sa.Column(
                        "storage_alerts_enabled",
                        sa.Boolean(),
                        nullable=False,
                        server_default=sa.true(),
                    )
                )
            if "created_at" not in np_cols:
                batch_op.add_column(
                    sa.Column(
                        "created_at",
                        sa.DateTime(),
                        nullable=False,
                        server_default=sa.text("CURRENT_TIMESTAMP"),
                    )
                )

        if "in_app_enabled" in np_cols:
            op.execute("UPDATE notification_preferences SET push_enabled = in_app_enabled")
        if "updated_at" in np_cols:
            op.execute("UPDATE notification_preferences SET created_at = updated_at")

        with op.batch_alter_table("notification_preferences") as batch_op:
            if "in_app_enabled" in np_cols:
                batch_op.drop_column("in_app_enabled")
            if "updated_at" in np_cols:
                batch_op.drop_column("updated_at")

    # 4. system_logs: align columns (id, action, user_id, details JSON, timestamp) with SystemLog model
    if "system_logs" in tables:
        sl_cols = _col_names(inspector, "system_logs")
        sl_indexes = _index_names(inspector, "system_logs")

        if "event_type" in sl_cols or "role" in sl_cols or "action" not in sl_cols:
            op.rename_table("system_logs", "system_logs_legacy")
            op.create_table(
                "system_logs",
                sa.Column("id", sa.UUID(), nullable=False),
                sa.Column("action", sa.String(), nullable=False),
                sa.Column("user_id", sa.String(), nullable=True),
                sa.Column("details", sa.JSON(), nullable=False),
                sa.Column("timestamp", sa.DateTime(), nullable=False),
                sa.PrimaryKeyConstraint("id"),
            )
            op.create_index(op.f("ix_system_logs_user_id"), "system_logs", ["user_id"], unique=False)
            op.drop_table("system_logs_legacy")
        elif op.f("ix_system_logs_user_id") not in sl_indexes:
            op.create_index(op.f("ix_system_logs_user_id"), "system_logs", ["user_id"], unique=False)

    # 5. rate_limits: persistent shared rate limiter table
    if "rate_limits" not in tables:
        op.create_table(
            "rate_limits",
            sa.Column("key", sa.String(), nullable=False),
            sa.Column("count", sa.Integer(), nullable=False),
            sa.Column("expires_at", sa.Float(), nullable=False),
            sa.PrimaryKeyConstraint("key"),
        )
        op.create_index(op.f("ix_rate_limits_expires_at"), "rate_limits", ["expires_at"], unique=False)

    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;")
        op.execute(
            """
            DO $$
            BEGIN
                IF to_regprocedure('auth.role()') IS NOT NULL AND NOT EXISTS (
                    SELECT 1 FROM pg_policies
                    WHERE tablename = 'rate_limits' AND policyname = 'rate_limits_postgrest_block'
                ) THEN
                    CREATE POLICY rate_limits_postgrest_block ON rate_limits
                    FOR ALL USING (auth.role() = 'service_role')
                    WITH CHECK (auth.role() = 'service_role');
                END IF;
            END $$;
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    if "rate_limits" in tables:
        op.drop_index(op.f("ix_rate_limits_expires_at"), table_name="rate_limits")
        op.drop_table("rate_limits")

    if "image_analyses" in tables and "is_rule_based_estimate" in _col_names(inspector, "image_analyses"):
        op.drop_column("image_analyses", "is_rule_based_estimate")

    if "quality_inspections" in tables and "is_rule_based_estimate" in _col_names(inspector, "quality_inspections"):
        op.drop_column("quality_inspections", "is_rule_based_estimate")

"""Enforce timezone-aware UTC datetimes and RLS on all public tables

Revision ID: e5b2f1a8c901
Revises: d4a1e2f30b45
Create Date: 2026-12-13 15:00:00.000000

"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e5b2f1a8c901"
down_revision: Union[str, None] = "d4a1e2f30b45"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return

    # 1. Convert any naive TIMESTAMP WITHOUT TIME ZONE columns in public schema
    #    to TIMESTAMP WITH TIME ZONE, interpreting stored values as UTC.
    op.execute(
        """
        DO $$
        DECLARE
            col record;
        BEGIN
            FOR col IN
                SELECT table_name, column_name
                FROM information_schema.columns
                WHERE table_schema = 'public'
                  AND data_type = 'timestamp without time zone'
            LOOP
                EXECUTE format(
                    'ALTER TABLE public.%I ALTER COLUMN %I TYPE TIMESTAMPTZ USING %I AT TIME ZONE ''UTC'';',
                    col.table_name,
                    col.column_name,
                    col.column_name
                );
            END LOOP;
        END $$;
        """
    )

    # 2. Enable RLS and attach PostgREST block policy (when Supabase auth.role() exists)
    #    on every table in the public schema, including system_logs, alembic_version, and legacy tables.
    op.execute(
        """
        DO $$
        DECLARE
            tbl record;
            has_auth_role boolean := (to_regprocedure('auth.role()') IS NOT NULL);
            pol_name text;
        BEGIN
            FOR tbl IN
                SELECT tablename
                FROM pg_tables
                WHERE schemaname = 'public'
            LOOP
                EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl.tablename);
                pol_name := tbl.tablename || '_postgrest_block';
                IF has_auth_role AND NOT EXISTS (
                    SELECT 1
                    FROM pg_policies
                    WHERE schemaname = 'public'
                      AND tablename = tbl.tablename
                      AND policyname = pol_name
                ) THEN
                    EXECUTE format(
                        'CREATE POLICY %I ON public.%I FOR ALL USING (auth.role() = ''service_role'') WITH CHECK (auth.role() = ''service_role'');',
                        pol_name,
                        tbl.tablename
                    );
                END IF;
            END LOOP;
        END $$;
        """
    )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return

    op.execute(
        """
        DO $$
        DECLARE
            tbl record;
            pol_name text;
        BEGIN
            FOR tbl IN
                SELECT tablename
                FROM pg_tables
                WHERE schemaname = 'public'
                  AND tablename IN ('alembic_version', 'system_logs')
            LOOP
                pol_name := tbl.tablename || '_postgrest_block';
                EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I;', pol_name, tbl.tablename);
                EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY;', tbl.tablename);
            END LOOP;
        END $$;
        """
    )

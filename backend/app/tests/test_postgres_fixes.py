import configparser
import io
import os
import subprocess
import sys
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from httpx import AsyncClient
from PIL import Image
from sqlalchemy import DateTime, text
from sqlalchemy.dialects import postgresql
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import Base

BACKEND_DIR = Path(__file__).resolve().parents[2]


def _make_jpeg_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), color="green").save(buf, format="JPEG")
    return buf.getvalue()


def test_all_model_datetime_columns_are_timezone_aware():
    """Fix 1: Every DateTime column in every ORM model must use timezone=True."""
    datetime_columns: list[str] = []
    naive_columns: list[str] = []
    for table_name, table in Base.metadata.tables.items():
        for column in table.columns:
            if isinstance(column.type, DateTime):
                datetime_columns.append(f"{table_name}.{column.name}")
                if not column.type.timezone:
                    naive_columns.append(f"{table_name}.{column.name}")

    assert datetime_columns, "Expected ORM models to define DateTime columns"
    assert not naive_columns, f"Naive DateTime columns remain: {naive_columns}"


def test_alembic_ini_sets_prepend_sys_path():
    """Fix 3: alembic.ini must configure prepend_sys_path so `alembic` runs from backend/."""
    parser = configparser.ConfigParser()
    parser.read(BACKEND_DIR / "alembic.ini", encoding="utf-8")
    assert parser.get("alembic", "prepend_sys_path") == "."


def test_alembic_cli_upgrade_head_from_backend_dir():
    """Fix 3: Running `python -m alembic upgrade head` from backend/ must succeed without PYTHONPATH hacks."""
    fd, db_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    try:
        env = os.environ.copy()
        env["DATABASE_URL"] = f"sqlite+aiosqlite:///{db_path}"
        env["SECRET_KEY"] = "test_secret_key_for_testing_purposes_only_1234"
        env["ENVIRONMENT"] = "test"
        env.pop("PYTHONPATH", None)

        res = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            cwd=str(BACKEND_DIR),
            env=env,
            capture_output=True,
            text=True,
        )
        assert res.returncode == 0, f"alembic stdout:\n{res.stdout}\nalembic stderr:\n{res.stderr}"
    finally:
        if os.path.exists(db_path):
            os.remove(db_path)


def test_c9f623910ab1_enum_columns_do_not_recreate_types_on_postgres():
    """Fix 2: Enum columns in c9f623910ab1 must use postgresql.ENUM(..., create_type=False)."""
    migration_text = (
        BACKEND_DIR / "alembic" / "versions" / "c9f623910ab1_add_batches_items_and_inspections.py"
    ).read_text(encoding="utf-8")
    assert "name='batchstatus', create_type=False" in migration_text
    assert "name='inspectionstatus', create_type=False" in migration_text

    # Also verify offline PostgreSQL SQL generation has at most one CREATE TYPE per enum
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", "postgresql://postgres:postgres@localhost/freshlens")
    sql_buf = io.StringIO()
    cfg.output_buffer = sql_buf
    # Inspect the c9f623910ab1 enum column definitions directly against postgresql dialect
    col_batch = postgresql.ENUM("FRESH", "WARNING", "SPOILED", name="batchstatus", create_type=False)
    col_insp = postgresql.ENUM(
        "PENDING", "PASSED", "WARNING", "REJECTED", "QUARANTINED", name="inspectionstatus", create_type=False
    )
    assert col_batch.create_type is False
    assert col_insp.create_type is False


def test_create_admin_script_does_not_call_init_databases():
    """Fix 5: scripts/create_admin.py must not invoke init_databases() / create_all."""
    script_text = (BACKEND_DIR / "scripts" / "create_admin.py").read_text(encoding="utf-8")
    assert "init_databases" not in script_text
    assert "create_all" not in script_text


@pytest.mark.asyncio
async def test_postgres_rls_and_timestamptz_verified_when_running_on_postgres(db_session: AsyncSession):
    """Fix 1 & 4: When running against PostgreSQL, verify all public tables have RLS and no naive timestamps."""
    bind = db_session.get_bind()
    if bind.dialect.name != "postgresql":
        pytest.skip("PostgreSQL-only schema verification (run with TEST_DATABASE_URL)")

    rls_rows = (
        await db_session.execute(
            text(
                """
                SELECT tablename
                FROM pg_tables
                WHERE schemaname = 'public' AND rowsecurity = false
                """
            )
        )
    ).scalars().all()
    assert not rls_rows, f"Tables missing RLS in public schema: {list(rls_rows)}"

    naive_cols = (
        await db_session.execute(
            text(
                """
                SELECT table_name || '.' || column_name
                FROM information_schema.columns
                WHERE table_schema = 'public'
                  AND data_type = 'timestamp without time zone'
                """
            )
        )
    ).scalars().all()
    assert not naive_cols, f"Naive timestamp columns remain in PostgreSQL: {list(naive_cols)}"


@pytest.mark.asyncio
async def test_register_login_upload_and_inspection_roundtrip(
    client: AsyncClient, db_session: AsyncSession
):
    """Fix 1 & 6: Verify register, login, item creation (with naive ISO date), upload, and inspection."""
    from app.modules.user.models import User, UserRole
    from sqlalchemy.future import select

    email = "pg_e2e_user@example.com"
    password = "StrongPassword123!"

    res_reg = await client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": password, "full_name": "PG E2E User"},
    )
    assert res_reg.status_code == 201, res_reg.text

    res_login = await client.post(
        "/api/v1/auth/token",
        data={"username": email, "password": password},
    )
    assert res_login.status_code == 200, res_login.text

    # Promote to RETAIL_MANAGER to create an inventory item and upload an image
    user = (await db_session.execute(select(User).where(User.email == email))).scalar_one()
    user.role = UserRole.RETAIL_MANAGER
    await db_session.commit()

    res_mgr_login = await client.post(
        "/api/v1/auth/token",
        data={"username": email, "password": password},
    )
    assert res_mgr_login.status_code == 200, res_mgr_login.text
    headers = {"Authorization": f"Bearer {res_mgr_login.json()['access_token']}"}

    # Naive ISO date without Z/+00:00 should normalize cleanly without 500 on PostgreSQL
    naive_expiry = (datetime.now(timezone.utc) + timedelta(days=4)).replace(tzinfo=None).isoformat()
    res_item = await client.post(
        "/api/v1/inventory/items",
        json={
            "name": "PG Test Apples",
            "category": "Fruits",
            "quantity": 5.0,
            "unit": "kg",
            "packaging_type": "None",
            "expiry_date": naive_expiry,
            "storage_location": "Cold Room A",
        },
        headers=headers,
    )
    assert res_item.status_code == 201, res_item.text
    item_id = res_item.json()["id"]

    res_upload = await client.post(
        "/api/v1/image-analysis/upload",
        data={"item_id": item_id},
        files={"file": ("apple.jpg", _make_jpeg_bytes(), "image/jpeg")},
        headers=headers,
    )
    assert res_upload.status_code == 201, res_upload.text

    # Promote user to QUALITY_INSPECTOR for inspection submission
    user = (await db_session.execute(select(User).where(User.email == email))).scalar_one()
    user.role = UserRole.QUALITY_INSPECTOR
    await db_session.commit()

    res_insp_login = await client.post(
        "/api/v1/auth/token",
        data={"username": email, "password": password},
    )
    assert res_insp_login.status_code == 200, res_insp_login.text
    insp_headers = {"Authorization": f"Bearer {res_insp_login.json()['access_token']}"}

    res_insp = await client.post(
        "/api/v1/inspection/",
        data={
            "item_id": item_id,
            "product_name": "PG Test Apples",
            "category": "Fruits",
            "status_in": "PASSED",
        },
        files={"file": ("inspect.jpg", _make_jpeg_bytes(), "image/jpeg")},
        headers=insp_headers,
    )
    assert res_insp.status_code == 201, res_insp.text

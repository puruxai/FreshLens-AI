import asyncio
import io
import json
import os
import tempfile
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from alembic import command
from alembic.config import Config
from fastapi import HTTPException
from httpx import AsyncClient
from PIL import Image
from sqlalchemy import create_engine, inspect, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import Base
from app.core.rate_limit import (
    RateLimit,
    SimpleRateLimiter,
    auth_rate_limiter,
    extract_client_ip,
)
from app.core.security import get_password_hash
from app.modules.image_analysis.models import ImageAnalysis
from app.modules.inspection.models import QualityInspection
from app.modules.inventory.models import InventoryItem
from app.modules.user.models import User, UserRole

REPO_ROOT = Path(__file__).resolve().parents[3]
BACKEND_DIR = REPO_ROOT / "backend"


def _make_png_bytes(color: str = "green") -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (64, 64), color=color).save(buf, format="PNG")
    return buf.getvalue()


async def _create_user_and_token(
    client: AsyncClient,
    db_session: AsyncSession,
    email: str,
    role: UserRole,
    password: str = "TestPass123!",
) -> tuple[User, dict[str, str]]:
    user = User(
        email=email,
        full_name=f"{role.value} User",
        hashed_password=get_password_hash(password),
        role=role,
        is_active=True,
    )
    db_session.add(user)
    await db_session.commit()
    await db_session.refresh(user)

    res = await client.post(
        "/api/v1/auth/token",
        data={"username": email, "password": password},
    )
    assert res.status_code == 200, res.text
    token = res.json()["access_token"]
    return user, {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_storage_failure_returns_error_and_saves_no_local_link(
    client: AsyncClient, db_session: AsyncSession
):
    """Phase 3.1: failed object storage upload must return 502 and not persist a /static/uploads link."""
    mgr, mgr_headers = await _create_user_and_token(
        client, db_session, "p3_mgr@example.com", UserRole.RETAIL_MANAGER
    )
    _, insp_headers = await _create_user_and_token(
        client, db_session, "p3_insp@example.com", UserRole.QUALITY_INSPECTOR
    )

    item = InventoryItem(
        name="Phase 3 Apples",
        category="Fruits",
        quantity=10.0,
        unit="kg",
        entry_date=datetime.now(timezone.utc),
        expiry_date=datetime.now(timezone.utc) + timedelta(days=5),
        created_by_id=mgr.id,
    )
    db_session.add(item)
    await db_session.commit()
    await db_session.refresh(item)

    with patch(
        "app.core.storage.SupabaseStorageService.upload_image",
        new=AsyncMock(side_effect=RuntimeError("Supabase bucket unreachable")),
    ):
        res_upload = await client.post(
            "/api/v1/image-analysis/upload",
            headers=mgr_headers,
            data={"item_id": str(item.id)},
            files={"file": ("apples.png", _make_png_bytes(), "image/png")},
        )
        assert res_upload.status_code == 502

        res_insp = await client.post(
            "/api/v1/inspection/",
            headers=insp_headers,
            data={"product_name": "Phase 3 Apples", "category": "Fruits"},
            files={"file": ("apples.png", _make_png_bytes(), "image/png")},
        )
        assert res_insp.status_code == 502

    analyses = (await db_session.execute(select(ImageAnalysis))).scalars().all()
    inspections = (await db_session.execute(select(QualityInspection))).scalars().all()
    assert len(analyses) == 0
    assert len(inspections) == 0

    for rel in [
        "backend/app/main.py",
        "backend/app/modules/image_analysis/router.py",
        "backend/app/modules/inspection/router.py",
    ]:
        text = (REPO_ROOT / rel).read_text(encoding="utf-8")
        assert "static/uploads" not in text, f"static/uploads still referenced in {rel}"


@pytest.mark.asyncio
async def test_single_vercel_layout_and_openapi_route(client: AsyncClient):
    """Phase 3.2: two-project Vercel layout (backend + frontend) and aligned OpenAPI routes."""
    assert (BACKEND_DIR / "vercel.json").exists()
    assert (BACKEND_DIR / "requirements.txt").exists()
    assert (BACKEND_DIR / "app" / "main.py").exists()
    assert not (REPO_ROOT / "api" / "index.py").exists()
    assert not (REPO_ROOT / "requirements.txt").exists()
    assert not (REPO_ROOT / "frontend" / "api").exists()
    assert not (REPO_ROOT / "frontend" / "requirements.txt").exists()

    backend_vercel_cfg = json.loads((BACKEND_DIR / "vercel.json").read_text(encoding="utf-8"))
    assert backend_vercel_cfg.get("framework") == "fastapi"
    assert "app/main.py" in backend_vercel_cfg.get("functions", {})

    next_cfg = (REPO_ROOT / "frontend" / "next.config.ts").read_text(encoding="utf-8")
    assert "skipTrailingSlashRedirect: true" in next_cfg
    assert 'destination: "/api/v1/openapi.json"' in next_cfg
    assert "process.env.BACKEND_URL" in next_cfg
    assert "/api/index" not in next_cfg
    assert "/static/uploads" not in next_cfg

    res_openapi = await client.get("/api/v1/openapi.json")
    assert res_openapi.status_code == 200
    assert "openapi" in res_openapi.json()


def test_four_mb_upload_limit_everywhere():
    """Phase 3 upload limit: backend and frontend enforce 4 MB limit for Vercel 4.5 MB body cap."""
    assert settings.MAX_IMAGE_SIZE_BYTES == 4 * 1024 * 1024

    upload_ts = (REPO_ROOT / "frontend" / "src" / "lib" / "upload.ts").read_text(encoding="utf-8")
    assert "4 * 1024 * 1024" in upload_ts
    for page in ["consumer", "inspector", "retail"]:
        text = (REPO_ROOT / "frontend" / "src" / "app" / "dashboard" / page / "page.tsx").read_text(
            encoding="utf-8"
        )
        assert "validateImageUploadSize" in text, f"validateImageUploadSize missing in {page}"


def test_alembic_migrations_match_models_and_no_startup_create_all():
    """Phase 3.4: FastAPI startup skips create_all and Alembic migrations match all ORM models."""
    main_text = (BACKEND_DIR / "app" / "main.py").read_text(encoding="utf-8")
    assert "init_databases" not in main_text
    assert "create_all" not in main_text

    fd, db_path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    sync_engine = None
    try:
        cfg = Config(str(BACKEND_DIR / "alembic.ini"))
        cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
        with patch.object(settings, "DATABASE_URL", f"sqlite+aiosqlite:///{db_path}"):
            command.upgrade(cfg, "head")

        sync_engine = create_engine(f"sqlite:///{db_path}")
        insp = inspect(sync_engine)
        db_tables = set(insp.get_table_names()) - {"alembic_version"}

        model_tables = set(Base.metadata.tables.keys())
        assert db_tables == model_tables
        for table_name in model_tables:
            model_cols = set(Base.metadata.tables[table_name].columns.keys())
            db_cols = {c["name"] for c in insp.get_columns(table_name)}
            assert model_cols == db_cols, f"Column mismatch on {table_name}"
    finally:
        if sync_engine is not None:
            sync_engine.dispose()
        if os.path.exists(db_path):
            os.remove(db_path)


def test_rate_limiter_extracts_vercel_client_ip_headers():
    """Phase 3.5: rate limiter reads client IP from Vercel/proxy headers rather than request.client.host."""
    req1 = SimpleNamespace(
        headers={"x-vercel-forwarded-for": "203.0.113.10, 10.0.0.1", "x-forwarded-for": "198.51.100.2"},
        client=SimpleNamespace(host="127.0.0.1"),
    )
    assert extract_client_ip(req1) == "203.0.113.10"

    req2 = SimpleNamespace(
        headers={"x-forwarded-for": "198.51.100.5, 198.51.100.6"},
        client=SimpleNamespace(host="127.0.0.1"),
    )
    assert extract_client_ip(req2) == "198.51.100.5"

    req3 = SimpleNamespace(
        headers={"x-real-ip": "192.0.2.44"},
        client=SimpleNamespace(host="127.0.0.1"),
    )
    assert extract_client_ip(req3) == "192.0.2.44"


@pytest.mark.asyncio
async def test_postgres_rate_limiter_atomic_upsert_expiry_and_429(
    client: AsyncClient, db_session: AsyncSession, db_engine
):
    """Phase 3.5: shared DB rate limiter handles parallel calls, expired cleanup, and 429 on failed logins."""
    from sqlalchemy.ext.asyncio import async_sessionmaker

    limiter = SimpleRateLimiter(requests_limit=3, window_seconds=60)
    now = time.time()

    # Seed an already-expired entry to verify automatic cleanup
    db_session.add(RateLimit(key="stale-ip:/api/v1/test", count=99, expires_at=now - 10))
    await db_session.commit()

    session_factory = async_sessionmaker(
        bind=db_engine, class_=AsyncSession, expire_on_commit=False
    )

    # Concurrent requests using separate DB sessions must serialize atomically and never slip past limit
    async def attempt():
        async with session_factory() as s:
            try:
                await limiter.check_and_increment(s, key="burst-ip:/api/v1/test", now=now)
                return 200
            except HTTPException as exc:
                return exc.status_code

    results = await asyncio.gather(*[attempt() for _ in range(5)])
    assert results.count(200) == 3
    assert results.count(429) == 2

    stale_row = (
        await db_session.execute(select(RateLimit).where(RateLimit.key == "stale-ip:/api/v1/test"))
    ).scalar_one_or_none()
    assert stale_row is None

    # After window expiry, count resets atomically to 1
    count_after_expiry = await limiter.check_and_increment(
        db_session, key="burst-ip:/api/v1/test", now=now + 61
    )
    assert count_after_expiry == 1

    # End-to-end HTTP check: failed logins still increment and trip 429 for distinct X-Forwarded-For IP
    auth_rate_limiter.enforce_in_tests = True
    try:
        headers = {"X-Forwarded-For": "203.0.113.77"}
        for _ in range(10):
            res = await client.post(
                "/api/v1/auth/token",
                data={"username": "nobody@example.com", "password": "wrong"},
                headers=headers,
            )
            assert res.status_code == 401
        res_limited = await client.post(
            "/api/v1/auth/token",
            data={"username": "nobody@example.com", "password": "wrong"},
            headers=headers,
        )
        assert res_limited.status_code == 429
    finally:
        auth_rate_limiter.enforce_in_tests = False


def test_ci_env_and_deployment_docs_configured():
    """Phase 3.7/3.8: CI includes lint + audits; .env.example and docs/DEPLOYMENT.md document variables."""
    ci_text = (REPO_ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert "npm run lint" in ci_text
    assert "npm audit" in ci_text
    assert "pip-audit" in ci_text

    env_text = (REPO_ROOT / ".env.example").read_text(encoding="utf-8")
    assert "MAX_IMAGE_SIZE_BYTES=4194304" in env_text
    assert "SUPABASE_URL" in env_text
    assert "SUPABASE_SECRET_KEY" in env_text

    deploy_doc = (REPO_ROOT / "docs" / "DEPLOYMENT.md").read_text(encoding="utf-8")
    assert "alembic upgrade head" in deploy_doc
    assert "MAX_IMAGE_SIZE_BYTES" in deploy_doc
    assert "4 MB" in deploy_doc


@pytest.mark.asyncio
async def test_trailing_slash_routes_return_direct_responses_without_3xx(
    client: AsyncClient, db_session: AsyncSession
):
    """Ensure /notification, /notification/, /inspection, and /inspection/ never return 3xx redirects."""
    _, consumer_headers = await _create_user_and_token(
        client, db_session, "slash_consumer@example.com", UserRole.CONSUMER
    )

    for path in ("/api/v1/notification", "/api/v1/notification/"):
        unauth = await client.get(path, follow_redirects=False)
        assert unauth.status_code == 401, f"{path} unauth returned {unauth.status_code}"

        authed = await client.get(path, headers=consumer_headers, follow_redirects=False)
        assert authed.status_code == 200, f"{path} auth returned {authed.status_code}"
        assert isinstance(authed.json(), list)

    for path in ("/api/v1/inspection", "/api/v1/inspection/"):
        unauth = await client.post(
            path,
            data={"product_name": "Apples", "category": "Fruits"},
            follow_redirects=False,
        )
        assert unauth.status_code == 401, f"{path} unauth returned {unauth.status_code}"

        authed = await client.post(
            path,
            headers=consumer_headers,
            data={"product_name": "Apples", "category": "Fruits"},
            follow_redirects=False,
        )
        assert authed.status_code == 403, f"{path} consumer returned {authed.status_code}"

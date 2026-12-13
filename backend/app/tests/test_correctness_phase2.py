import io
from pathlib import Path
from unittest.mock import patch

import pytest
from httpx import AsyncClient
from PIL import Image
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_password_hash
from app.modules.image_analysis.cv_pipeline import (
    FoodFreshnessModel,
    RULE_BASED_DISCLAIMER,
)
from app.modules.user.models import User, UserRole


REPO_ROOT = Path(__file__).resolve().parents[3]


def _make_png_bytes(color: str = "green", size: tuple[int, int] = (120, 120)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color=color).save(buf, format="PNG")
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
async def test_failed_inspection_analysis_marks_manual_review(
    client: AsyncClient, db_session: AsyncSession
):
    """Phase 2.1: failed inspection analysis must save as PENDING / Needs Manual Review, not FRESH 90.0."""
    _, headers = await _create_user_and_token(
        client, db_session, "inspector@test.com", UserRole.QUALITY_INSPECTOR
    )

    from app.modules.image_analysis import router as ia_router

    with patch.object(
        ia_router.model_pipeline,
        "analyze_image",
        side_effect=RuntimeError("model weights unavailable"),
    ):
        res = await client.post(
            "/api/v1/inspection/",
            headers=headers,
            data={
                "product_name": "Strawberries",
                "category": "Fruits",
                "status_in": "PASSED",
            },
            files={"file": ("sample.png", _make_png_bytes(), "image/png")},
        )

    assert res.status_code == 201, res.text
    body = res.json()
    assert body["needs_manual_review"] is True
    assert body["status"] == "PENDING"
    assert body["ai_predicted_class"] == "MANUAL_REVIEW_REQUIRED"
    assert body["quality_classification"] == "Needs Manual Review"
    assert body["ai_confidence"] is None
    assert body["freshness_score"] != 90.0
    assert body["action_taken"] == "MANUAL REVIEW REQUIRED"


@pytest.mark.asyncio
async def test_demo_mode_rule_based_estimate_labels_and_null_confidence(
    client: AsyncClient, db_session: AsyncSession, tmp_path: Path
):
    """Phase 2.2: DEMO_MODE=True must label rule-based estimates, disallow mold claims, and omit hardcoded confidence."""
    _, mgr_headers = await _create_user_and_token(
        client, db_session, "mgr@test.com", UserRole.RETAIL_MANAGER
    )

    img_file = tmp_path / "demo_apple.png"
    img_file.write_bytes(_make_png_bytes(color="red"))

    with patch("app.modules.image_analysis.cv_pipeline.settings.DEMO_MODE", True), patch(
        "app.core.config.settings.DEMO_MODE", True
    ):
        model = FoodFreshnessModel(model_path="/nonexistent/weights.pt")
        direct = model.analyze_image(str(img_file))
        assert direct["is_rule_based_estimate"] is True
        assert direct["mold_detection_supported"] is False
        assert direct["is_food_safety_check"] is False
        assert direct["mold_detected"] is False
        assert direct["confidence"] is None
        assert direct["mold_confidence"] is None
        assert direct["bruising_confidence"] is None
        assert direct["damage_confidence"] is None
        assert direct["analysis_disclaimer"] == RULE_BASED_DISCLAIMER

        # Also exercise /scan and /model-status with real FoodFreshnessModel.analyze_image
        from app.modules.image_analysis import router as ia_router

        with patch.object(
            ia_router.model_pipeline, "analyze_image", side_effect=model.analyze_image
        ):
            scan_res = await client.post(
                "/api/v1/image-analysis/scan",
                headers=mgr_headers,
                files={"file": ("demo_apple.png", _make_png_bytes("red"), "image/png")},
            )
            assert scan_res.status_code == 200, scan_res.text
            scan_data = scan_res.json()
            assert scan_data["is_rule_based_estimate"] is True
            assert scan_data["mold_detection_supported"] is False
            assert scan_data["is_food_safety_check"] is False
            assert scan_data["mold_detected"] is False
            assert scan_data["confidence"] is None
            assert scan_data["mold_confidence"] is None
            assert RULE_BASED_DISCLAIMER in scan_data["analysis_disclaimer"]

        status_res = await client.get(
            "/api/v1/image-analysis/model-status", headers=mgr_headers
        )
        assert status_res.status_code == 200, status_res.text
        status_data = status_res.json()
        assert status_data["demo_mode"] is True
        assert status_data["analysis_mode"] == "rule_based_estimate"
        assert status_data["mold_detection_supported"] is False
        assert "does not detect mold" in status_data["reason"].lower()
        assert "not a food safety check" in status_data["reason"].lower()


@pytest.mark.asyncio
async def test_health_endpoint_postgres_only_and_503_when_down(client: AsyncClient):
    """Phase 2.3: /health reports only Postgres (no MongoDB) and returns 503 if DB is down."""
    res_ok = await client.get("/health")
    assert res_ok.status_code == 200, res_ok.text
    payload_ok = res_ok.json()
    assert payload_ok["status"] == "healthy"
    assert payload_ok["services"] == {"postgres": "up"}
    assert "mongodb" not in payload_ok["services"]

    class BrokenDB:
        async def execute(self, *args, **kwargs):
            raise RuntimeError("db unreachable")

    from app.core.database import get_db
    from app.main import app

    orig_override = app.dependency_overrides.get(get_db)

    async def _broken_db():
        yield BrokenDB()

    app.dependency_overrides[get_db] = _broken_db
    try:
        res_down = await client.get("/health")
        assert res_down.status_code == 503, res_down.text
        payload_down = res_down.json()
        assert payload_down["status"] == "unhealthy"
        assert payload_down["services"] == {"postgres": "down"}
    finally:
        if orig_override is not None:
            app.dependency_overrides[get_db] = orig_override


@pytest.mark.asyncio
async def test_admin_and_storage_endpoints_connected_and_role_protected(
    client: AsyncClient, db_session: AsyncSession
):
    """Phase 2.4: admin overview/users and storage readings endpoints enforce RBAC and return real DB records."""
    _, admin_headers = await _create_user_and_token(
        client, db_session, "admin@test.com", UserRole.ADMIN
    )
    consumer, consumer_headers = await _create_user_and_token(
        client, db_session, "consumer@test.com", UserRole.CONSUMER
    )
    _, warehouse_headers = await _create_user_and_token(
        client, db_session, "warehouse@test.com", UserRole.WAREHOUSE_OPERATOR
    )

    # Consumer forbidden on admin endpoints & storage readings
    assert (await client.get("/api/v1/admin/overview", headers=consumer_headers)).status_code == 403
    assert (await client.get("/api/v1/admin/users", headers=consumer_headers)).status_code == 403
    assert (await client.get("/api/v1/storage/readings", headers=consumer_headers)).status_code == 403

    # Admin can fetch real overview & users
    overview_res = await client.get("/api/v1/admin/overview", headers=admin_headers)
    assert overview_res.status_code == 200, overview_res.text
    overview = overview_res.json()
    assert overview["counts"]["total_users"] == 3
    assert "recent_logs" in overview

    users_res = await client.get("/api/v1/admin/users", headers=admin_headers)
    assert users_res.status_code == 200, users_res.text
    emails = {u["email"] for u in users_res.json()}
    assert {"admin@test.com", "consumer@test.com", "warehouse@test.com"} <= emails

    # Warehouse operator creates an item + reading and sees it in /storage/readings
    item_res = await client.post(
        "/api/v1/inventory/items",
        headers=warehouse_headers,
        json={
            "name": "Cold Storage Carrots",
            "category": "Vegetables",
            "quantity": 40,
            "unit": "kg",
            "packaging_type": "Plastic Wrap",
            "expiry_date": "2030-01-01T00:00:00Z",
            "storage_location": "Cold Room 2",
        },
    )
    assert item_res.status_code == 201, item_res.text
    item_id = item_res.json()["id"]

    reading_res = await client.post(
        "/api/v1/storage/reading",
        headers=warehouse_headers,
        json={
            "item_id": item_id,
            "temperature": 4.2,
            "humidity": 90.0,
            "air_circulation": "Medium",
            "light_exposure": "Low",
        },
    )
    assert reading_res.status_code == 201, reading_res.text

    readings_list = await client.get("/api/v1/storage/readings", headers=warehouse_headers)
    assert readings_list.status_code == 200, readings_list.text
    rows = readings_list.json()
    assert len(rows) == 1
    assert rows[0]["item_id"] == item_id
    assert rows[0]["warehouse_zone"] == "Cold Room 2"

    # Admin role update works & logs to SystemLog
    patch_res = await client.patch(
        f"/api/v1/admin/users/{consumer.id}/role",
        headers=admin_headers,
        json={"role": "WAREHOUSE_OPERATOR"},
    )
    assert patch_res.status_code == 200
    overview_after = (await client.get("/api/v1/admin/overview", headers=admin_headers)).json()
    assert any(log["action"] == "USER_ROLE_UPDATED" for log in overview_after["recent_logs"])


def test_no_mongodb_or_stale_role_names_or_mock_dashboards():
    """Phase 2.3/2.4/2.5/2.6: verify MongoDB removed, dashboards have no mock constants, and role names aligned."""
    # Backend config, docker-compose, env example must not reference MongoDB / Motor
    for rel in [
        "backend/app/core/config.py",
        "backend/app/main.py",
        "docker-compose.yml",
        ".env.example",
        "backend/.env.example",
    ]:
        text = (REPO_ROOT / rel).read_text(encoding="utf-8")
        assert "MONGODB_" not in text, f"MONGODB_ found in {rel}"
        assert "AsyncIOMotorClient" not in text, f"AsyncIOMotorClient found in {rel}"
        assert "mongo:" not in text.lower(), f"mongo image found in {rel}"

    # Dashboards must not keep hardcoded mock datasets
    for rel in [
        "frontend/src/app/dashboard/admin/page.tsx",
        "frontend/src/app/dashboard/warehouse/page.tsx",
        "frontend/src/app/dashboard/retail/page.tsx",
        "frontend/src/app/dashboard/reports/page.tsx",
    ]:
        text = (REPO_ROOT / rel).read_text(encoding="utf-8")
        for forbidden in [
            "INITIAL_USERS",
            "INITIAL_BATCHES",
            "INITIAL_ITEMS",
            "INITIAL_ANALYSES",
            "MOCK_ITEMS",
            "SENSOR_HISTORY",
            "mockAlerts",
        ]:
            assert forbidden not in text, f"{forbidden} still present in {rel}"

    # Docs must use ADMIN and QUALITY_INSPECTOR (not stale ADMINISTRATOR / FOOD_QUALITY_INSPECTOR)
    for rel in [
        "README.md",
        "docs/ROLE_PERMISSIONS.md",
        "docs/API.md",
        "docs/ARCHITECTURE.md",
        "docs/PROJECT_STATUS.md",
        "docs/MODEL.md",
        "docs/PREDICTION_PIPELINE.md",
        "docs/DEPLOYMENT.md",
    ]:
        text = (REPO_ROOT / rel).read_text(encoding="utf-8")
        assert "FOOD_QUALITY_INSPECTOR" not in text, f"Stale role in {rel}"
        assert "ADMINISTRATOR" not in text, f"Stale role in {rel}"
        assert "mongodb" not in text.lower(), f"Stale mongodb reference in {rel}"

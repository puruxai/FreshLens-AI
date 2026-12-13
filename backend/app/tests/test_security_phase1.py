import io
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient
from PIL import Image
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.security import create_access_token, get_password_hash
from app.modules.image_analysis.models import ImageAnalysis
from app.modules.inspection.models import InspectionStatus, QualityInspection
from app.modules.inventory.models import Batch, InventoryItem
from app.modules.notification.models import Notification
from app.modules.user.models import User, UserRole


async def _create_user_and_token(
    db_session: AsyncSession, email: str, role: UserRole, full_name: str = "Test User"
) -> tuple[User, str]:
    user = User(
        id=uuid.uuid4(),
        email=email,
        hashed_password=get_password_hash("StrongPass!123"),
        full_name=full_name,
        role=role,
        is_active=True,
    )
    db_session.add(user)
    await db_session.commit()
    await db_session.refresh(user)
    token = create_access_token(subject=user.id, role=user.role.value)
    return user, token


# --- 1. Public registration cannot assign privileged roles; admin role-change endpoint; create_admin script ---

@pytest.mark.asyncio
async def test_public_register_always_creates_consumer(client: AsyncClient):
    res = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "attacker@example.com",
            "password": "Password123!",
            "full_name": "Attacker",
            "role": "ADMIN",
        },
    )
    assert res.status_code == 201
    data = res.json()
    assert data["role"] == "CONSUMER"


@pytest.mark.asyncio
async def test_admin_can_change_user_role_but_non_admin_forbidden(
    client: AsyncClient, db_session: AsyncSession
):
    _, admin_token = await _create_user_and_token(db_session, "admin_p1@example.com", UserRole.ADMIN)
    _, mgr_token = await _create_user_and_token(db_session, "mgr_p1@example.com", UserRole.RETAIL_MANAGER)
    target, _ = await _create_user_and_token(db_session, "target_p1@example.com", UserRole.CONSUMER)

    # Non-admin must receive 403
    res_forbidden = await client.patch(
        f"/api/v1/admin/users/{target.id}/role",
        json={"role": "QUALITY_INSPECTOR"},
        headers={"Authorization": f"Bearer {mgr_token}"},
    )
    assert res_forbidden.status_code == 403

    # Admin can promote user
    res_ok = await client.patch(
        f"/api/v1/admin/users/{target.id}/role",
        json={"role": "QUALITY_INSPECTOR"},
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert res_ok.status_code == 200
    assert res_ok.json()["role"] == "QUALITY_INSPECTOR"


@pytest.mark.asyncio
async def test_create_admin_script_exists_and_creates_admin(db_session: AsyncSession, monkeypatch):
    from scripts.create_admin import ensure_admin_from_env

    monkeypatch.setenv("ADMIN_EMAIL", "first_admin@example.com")
    monkeypatch.setenv("ADMIN_PASSWORD", "SuperSecureAdmin#99")
    monkeypatch.setenv("ADMIN_FULL_NAME", "First Admin")

    created_user = await ensure_admin_from_env(db_session)
    assert created_user.email == "first_admin@example.com"
    assert created_user.role == UserRole.ADMIN


# --- 2. Report & Notification authentication, token identity, and /notification/trigger restriction ---

@pytest.mark.asyncio
async def test_reports_require_auth_and_forbid_consumer(
    client: AsyncClient, db_session: AsyncSession
):
    _, consumer_token = await _create_user_and_token(db_session, "cons_rep@example.com", UserRole.CONSUMER)
    _, mgr_token = await _create_user_and_token(db_session, "mgr_rep@example.com", UserRole.RETAIL_MANAGER)

    for url in [
        "/api/v1/report/preview?report_type=freshness",
        "/api/v1/report/export?report_type=freshness&format=pdf",
    ]:
        unauth = await client.get(url)
        assert unauth.status_code == 401

        cons = await client.get(url, headers={"Authorization": f"Bearer {consumer_token}"})
        assert cons.status_code == 403

        mgr = await client.get(url, headers={"Authorization": f"Bearer {mgr_token}"})
        assert mgr.status_code == 200


@pytest.mark.asyncio
async def test_notifications_require_auth_and_enforce_token_identity(
    client: AsyncClient, db_session: AsyncSession
):
    user_a, token_a = await _create_user_and_token(db_session, "notif_a@example.com", UserRole.CONSUMER)
    user_b, _ = await _create_user_and_token(db_session, "notif_b@example.com", UserRole.CONSUMER)
    _, admin_token = await _create_user_and_token(db_session, "notif_admin@example.com", UserRole.ADMIN)

    n_a = Notification(
        user_id=str(user_a.id),
        title="Alert A",
        message="Private for A",
        type="freshness",
        is_read=False,
    )
    n_b = Notification(
        user_id=str(user_b.id),
        title="Alert B",
        message="Private for B",
        type="freshness",
        is_read=False,
    )
    db_session.add_all([n_a, n_b])
    await db_session.commit()
    await db_session.refresh(n_a)
    await db_session.refresh(n_b)

    # Unauthenticated calls must fail with 401
    assert (await client.get("/api/v1/notification/")).status_code == 401
    assert (await client.patch(f"/api/v1/notification/{n_a.id}/read")).status_code == 401
    assert (await client.post("/api/v1/notification/read-all")).status_code == 401
    assert (await client.get("/api/v1/notification/preference")).status_code == 401
    assert (await client.put("/api/v1/notification/preference", json={"email_enabled": False})).status_code == 401

    # Passing another user_id or role in query params must NOT return user B's notifications to user A
    res_list = await client.get(
        f"/api/v1/notification/?user_id={user_b.id}&role=ADMIN",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_list.status_code == 200
    titles = [n["title"] for n in res_list.json()]
    assert "Alert A" in titles
    assert "Alert B" not in titles

    # User A cannot mark User B's notification as read
    res_cross_read = await client.patch(
        f"/api/v1/notification/{n_b.id}/read",
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_cross_read.status_code == 403

    # Preferences use token user_id only
    res_pref = await client.put(
        f"/api/v1/notification/preference?user_id={user_b.id}",
        json={"email_enabled": False},
        headers={"Authorization": f"Bearer {token_a}"},
    )
    assert res_pref.status_code == 200
    assert res_pref.json()["user_id"] == str(user_a.id)

    # /notification/trigger restricted to ADMIN
    payload = {"role": "RETAIL_MANAGER", "title": "Test", "message": "Msg", "type": "storage"}
    assert (await client.post("/api/v1/notification/trigger", json=payload)).status_code == 401
    assert (
        await client.post(
            "/api/v1/notification/trigger",
            json=payload,
            headers={"Authorization": f"Bearer {token_a}"},
        )
    ).status_code == 403
    assert (
        await client.post(
            "/api/v1/notification/trigger",
            json=payload,
            headers={"Authorization": f"Bearer {admin_token}"},
        )
    ).status_code == 201


# --- 3. Consumer ownership checks across items, analyses, storage, scores, recommendations, shelf-life ---

@pytest.mark.asyncio
async def test_consumer_cannot_access_another_users_item_endpoints(
    client: AsyncClient, db_session: AsyncSession
):
    owner, _ = await _create_user_and_token(db_session, "owner@example.com", UserRole.CONSUMER)
    _, other_token = await _create_user_and_token(db_session, "other@example.com", UserRole.CONSUMER)

    batch = Batch(batch_number="LOT-OWN-1", supplier_name="Owner Farm")
    db_session.add(batch)
    await db_session.flush()

    item = InventoryItem(
        name="Owner Apples",
        category="Fruits",
        batch_id=batch.id,
        quantity=2.0,
        unit="kg",
        entry_date=datetime.now(timezone.utc),
        expiry_date=datetime.now(timezone.utc) + timedelta(days=5),
        created_by_id=owner.id,
    )
    db_session.add(item)
    await db_session.commit()
    await db_session.refresh(item)

    other_headers = {"Authorization": f"Bearer {other_token}"}

    for url in [
        f"/api/v1/inventory/items/{item.id}",
        f"/api/v1/image-analysis/item/{item.id}",
        f"/api/v1/storage/item/{item.id}",
        f"/api/v1/storage/item/{item.id}/history",
        f"/api/v1/scoring/item/{item.id}",
        f"/api/v1/recommendation/item/{item.id}",
        f"/api/v1/freshness/item/{item.id}",
        f"/api/v1/shelf-life/item/{item.id}",
    ]:
        res = await client.get(url, headers=other_headers)
        assert res.status_code == 403, f"Expected 403 on GET {url}, got {res.status_code}"

    res_predict = await client.post(
        "/api/v1/shelf-life/predict",
        json={"item_id": str(item.id)},
        headers=other_headers,
    )
    assert res_predict.status_code == 403

    img = Image.new("RGB", (64, 64), color="green")
    img_io = io.BytesIO()
    img.save(img_io, format="JPEG")
    img_io.seek(0)
    res_upload = await client.post(
        "/api/v1/image-analysis/upload",
        data={"item_id": str(item.id)},
        files={"file": ("apple.jpg", img_io, "image/jpeg")},
        headers=other_headers,
    )
    assert res_upload.status_code == 403


# --- 4. Frontend must not contain Password123! auto-login or Sandbox Role Simulator ---

def test_frontend_has_no_auto_login_or_role_simulators_and_has_auth_pages():
    frontend_src = Path(__file__).resolve().parents[3] / "frontend" / "src"
    assert (frontend_src / "app" / "login" / "page.tsx").exists()
    assert (frontend_src / "app" / "register" / "page.tsx").exists()

    for tsx_file in frontend_src.rglob("*.tsx"):
        text = tsx_file.read_text(encoding="utf-8")
        assert "Password123!" not in text, f"Hardcoded Password123! found in {tsx_file}"
        assert "Sandbox Role Simulator" not in text, f"Role simulator found in {tsx_file}"


# --- 5. Storage image path validation and authorization ---

@pytest.mark.asyncio
async def test_storage_image_path_validation_and_ownership(
    client: AsyncClient, db_session: AsyncSession
):
    owner, owner_token = await _create_user_and_token(db_session, "img_owner@example.com", UserRole.CONSUMER)
    _, other_token = await _create_user_and_token(db_session, "img_other@example.com", UserRole.CONSUMER)
    inspector, insp_token = await _create_user_and_token(
        db_session, "img_insp@example.com", UserRole.QUALITY_INSPECTOR
    )

    owner_item = InventoryItem(
        name="Owner Berries",
        category="Fruits",
        quantity=1.0,
        unit="box",
        entry_date=datetime.now(timezone.utc),
        expiry_date=datetime.now(timezone.utc) + timedelta(days=3),
        created_by_id=owner.id,
    )
    db_session.add(owner_item)
    await db_session.flush()

    item_path = f"uploads/{uuid.uuid4()}.jpg"
    analysis = ImageAnalysis(
        item_id=str(owner_item.id),
        filename="berries.jpg",
        file_url=f"/api/v1/storage/image/{item_path}",
        freshness_score=90.0,
        color_degradation=0.1,
        texture_roughness=0.1,
    )
    insp_path = f"uploads/{uuid.uuid4()}.jpg"
    inspection = QualityInspection(
        inspector_id=inspector.id,
        product_name="Wholesale Pears",
        category="Fruits",
        image_url=f"/api/v1/storage/image/{insp_path}",
        status=InspectionStatus.PASSED,
    )
    db_session.add_all([analysis, inspection])
    await db_session.commit()

    with patch(
        "app.core.storage.SupabaseStorageService.download_image",
        new=AsyncMock(return_value=(b"fake-image-bytes", "image/jpeg")),
    ) as mock_download:
        # Traversal / non-matching format must be rejected with 400 and never reach Supabase
        for bad_path in ["%2e%2e/secret.jpg", "uploads/%2e%2e/secret.jpg", "uploads/not-a-uuid.jpg", "other/file.jpg", "uploads/..%2Ftest.jpg"]:
            res_bad = await client.get(
                f"/api/v1/storage/image/{bad_path}",
                headers={"Authorization": f"Bearer {owner_token}"},
            )
            assert res_bad.status_code == 400, f"Expected 400 for {bad_path}, got {res_bad.status_code}"
        assert mock_download.call_count == 0

        # Other consumer cannot view owner's image
        res_other = await client.get(
            f"/api/v1/storage/image/{item_path}",
            headers={"Authorization": f"Bearer {other_token}"},
        )
        assert res_other.status_code == 403

        # Owner can view their own image
        res_owner = await client.get(
            f"/api/v1/storage/image/{item_path}",
            headers={"Authorization": f"Bearer {owner_token}"},
        )
        assert res_owner.status_code == 200

        # Consumer cannot view an inspection image
        res_cons_insp = await client.get(
            f"/api/v1/storage/image/{insp_path}",
            headers={"Authorization": f"Bearer {owner_token}"},
        )
        assert res_cons_insp.status_code == 403

        # Inspector can view inspection image
        res_insp = await client.get(
            f"/api/v1/storage/image/{insp_path}",
            headers={"Authorization": f"Bearer {insp_token}"},
        )
        assert res_insp.status_code == 200


# --- 6. Upload content + size validation on both routes & no /static mount ---

@pytest.mark.asyncio
async def test_upload_content_and_size_validation_and_no_static_route(
    client: AsyncClient, db_session: AsyncSession
):
    _, insp_token = await _create_user_and_token(db_session, "up_insp@example.com", UserRole.QUALITY_INSPECTOR)
    mgr, mgr_token = await _create_user_and_token(db_session, "up_mgr@example.com", UserRole.RETAIL_MANAGER)

    item = InventoryItem(
        name="Upload Item",
        category="Fruits",
        quantity=1.0,
        unit="kg",
        entry_date=datetime.now(timezone.utc),
        expiry_date=datetime.now(timezone.utc) + timedelta(days=5),
        created_by_id=mgr.id,
    )
    db_session.add(item)
    await db_session.commit()
    await db_session.refresh(item)

    # Fake text payload disguised as .jpg / image/jpeg
    fake_bytes = b"<html><script>alert(1)</script></html>"

    res_fake_scan = await client.post(
        "/api/v1/image-analysis/scan",
        files={"file": ("evil.jpg", io.BytesIO(fake_bytes), "image/jpeg")},
        headers={"Authorization": f"Bearer {mgr_token}"},
    )
    assert res_fake_scan.status_code == 400

    res_fake_insp = await client.post(
        "/api/v1/inspection/",
        data={"product_name": "Apples", "category": "Fruits"},
        files={"file": ("evil.jpg", io.BytesIO(fake_bytes), "image/jpeg")},
        headers={"Authorization": f"Bearer {insp_token}"},
    )
    assert res_fake_insp.status_code == 400

    # Oversized file must be rejected on both upload and inspection routes
    img = Image.new("RGB", (64, 64), color="red")
    valid_io = io.BytesIO()
    img.save(valid_io, format="PNG")
    valid_bytes = valid_io.getvalue()

    with patch("app.core.config.settings.MAX_IMAGE_SIZE_BYTES", 100):
        res_big_upload = await client.post(
            "/api/v1/image-analysis/upload",
            data={"item_id": str(item.id)},
            files={"file": ("big.png", io.BytesIO(valid_bytes), "image/png")},
            headers={"Authorization": f"Bearer {mgr_token}"},
        )
        assert res_big_upload.status_code == 400

        res_big_insp = await client.post(
            "/api/v1/inspection/",
            data={"product_name": "Apples", "category": "Fruits"},
            files={"file": ("big.png", io.BytesIO(valid_bytes), "image/png")},
            headers={"Authorization": f"Bearer {insp_token}"},
        )
        assert res_big_insp.status_code == 400

    # /static must not be mounted
    res_static = await client.get("/static/uploads/test.jpg")
    assert res_static.status_code == 404


# --- 7. Refuse production startup with placeholder SECRET_KEY or wildcard CORS, and no default secrets in docker-compose ---

def test_production_config_validation_and_docker_compose_secrets():
    with pytest.raises(ValueError):
        Settings(
            ENVIRONMENT="production",
            SECRET_KEY="replace_with_a_secure_random_secret",
            CORS_ORIGINS=["https://freshlens.example.com"],
        )

    with pytest.raises(ValueError):
        Settings(
            ENVIRONMENT="production",
            SECRET_KEY="freshlens_secret_key_for_development_purposes_only",
            CORS_ORIGINS=["https://freshlens.example.com"],
        )

    with pytest.raises(ValueError):
        Settings(
            ENVIRONMENT="production",
            SECRET_KEY="A" * 64,
            CORS_ORIGINS=["*"],
        )

    compose_path = Path(__file__).resolve().parents[3] / "docker-compose.yml"
    compose_text = compose_path.read_text(encoding="utf-8")
    for default_secret in ["postgres_password", "mongo_password", "your_secure_secret_key"]:
        assert default_secret not in compose_text


# --- 8. Do not return raw exception text to clients ---

@pytest.mark.asyncio
async def test_no_raw_exception_text_returned_to_clients(
    client: AsyncClient, db_session: AsyncSession
):
    mgr, mgr_token = await _create_user_and_token(db_session, "err_mgr@example.com", UserRole.RETAIL_MANAGER)
    headers = {"Authorization": f"Bearer {mgr_token}"}
    secret_marker = "SECRET_INTERNAL_TRACE_MARKER_9911"

    item = InventoryItem(
        name="Error Test Item",
        category="Fruits",
        quantity=1.0,
        unit="kg",
        entry_date=datetime.now(timezone.utc),
        expiry_date=datetime.now(timezone.utc) + timedelta(days=3),
        created_by_id=mgr.id,
    )
    db_session.add(item)
    await db_session.flush()

    img_path = f"uploads/{uuid.uuid4()}.jpg"
    analysis = ImageAnalysis(
        item_id=str(item.id),
        filename="err.jpg",
        file_url=f"/api/v1/storage/image/{img_path}",
        freshness_score=90.0,
        color_degradation=0.1,
        texture_roughness=0.1,
    )
    db_session.add(analysis)
    await db_session.commit()

    with patch(
        "app.modules.report.service.ReportService.generate_report_data",
        side_effect=RuntimeError(secret_marker),
    ):
        res_rep = await client.get("/api/v1/report/preview?report_type=freshness", headers=headers)
        assert res_rep.status_code == 500
        assert secret_marker not in res_rep.text

    with patch(
        "app.core.storage.SupabaseStorageService.download_image",
        side_effect=RuntimeError(secret_marker),
    ):
        res_img = await client.get(
            f"/api/v1/storage/image/{img_path}",
            headers=headers,
        )
        assert res_img.status_code == 404
        assert secret_marker not in res_img.text

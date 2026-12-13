import uuid
import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import create_access_token, get_password_hash
from app.modules.notification.schemas import NotificationCreate, PreferenceUpdate
from app.modules.notification.service import NotificationService
from app.modules.user.models import User, UserRole


async def _make_user(db_session: AsyncSession, email: str, role: UserRole) -> tuple[User, str]:
    user = User(
        id=uuid.uuid4(),
        email=email,
        hashed_password=get_password_hash("StrongPass!123"),
        full_name=role.value,
        role=role,
        is_active=True,
    )
    db_session.add(user)
    await db_session.commit()
    await db_session.refresh(user)
    token = create_access_token(subject=user.id, role=user.role.value)
    return user, token


@pytest.mark.asyncio
async def test_notifications_crud_and_gating(client: AsyncClient, db_session: AsyncSession):
    _, op_token = await _make_user(db_session, "op_notif@example.com", UserRole.WAREHOUSE_OPERATOR)
    _, mgr_token = await _make_user(db_session, "mgr_notif@example.com", UserRole.RETAIL_MANAGER)

    # 1. Create a notification for WAREHOUSE_OPERATOR
    n1 = await NotificationService.create_notification(
        db_session,
        NotificationCreate(
            role="WAREHOUSE_OPERATOR",
            title="Critical Temp Spill",
            message="Fridge Unit 3 temperature rose above threshold.",
            type="storage",
        ),
    )

    # 2. Create a notification for RETAIL_MANAGER
    await NotificationService.create_notification(
        db_session,
        NotificationCreate(
            role="RETAIL_MANAGER",
            title="FEFO Overrun Action",
            message="Salmon batch shows kinetic decay rates.",
            type="shelf-life",
        ),
    )
    await db_session.commit()

    # 3. Query as WAREHOUSE_OPERATOR role (derived from JWT)
    res_operator = await client.get(
        "/api/v1/notification/",
        headers={"Authorization": f"Bearer {op_token}"},
    )
    assert res_operator.status_code == 200
    data_op = res_operator.json()
    assert len(data_op) == 1
    assert data_op[0]["title"] == "Critical Temp Spill"
    assert data_op[0]["is_read"] is False

    # 4. Query as RETAIL_MANAGER role (derived from JWT)
    res_manager = await client.get(
        "/api/v1/notification/",
        headers={"Authorization": f"Bearer {mgr_token}"},
    )
    assert res_manager.status_code == 200
    data_mg = res_manager.json()
    assert len(data_mg) == 1
    assert data_mg[0]["title"] == "FEFO Overrun Action"

    # 5. Mark as read
    res_read = await client.patch(
        f"/api/v1/notification/{n1.id}/read",
        headers={"Authorization": f"Bearer {op_token}"},
    )
    assert res_read.status_code == 200

    # Confirm it is read
    res_operator_read = await client.get(
        "/api/v1/notification/?unread_only=true",
        headers={"Authorization": f"Bearer {op_token}"},
    )
    assert res_operator_read.status_code == 200
    assert len(res_operator_read.json()) == 0


@pytest.mark.asyncio
async def test_notification_preferences(client: AsyncClient, db_session: AsyncSession):
    user, token = await _make_user(db_session, "pref_user@example.com", UserRole.CONSUMER)
    headers = {"Authorization": f"Bearer {token}"}

    # 1. Get default preference (auto-creates for token user)
    res_get = await client.get("/api/v1/notification/preference", headers=headers)
    assert res_get.status_code == 200
    data = res_get.json()
    assert data["user_id"] == str(user.id)
    assert data["email_enabled"] is True
    assert data["min_freshness_threshold"] == 50.0

    # 2. Update preferences
    update_data = PreferenceUpdate(
        email_enabled=False,
        min_freshness_threshold=70.0,
    )
    res_put = await client.put(
        "/api/v1/notification/preference",
        json=update_data.model_dump(exclude_unset=True),
        headers=headers,
    )
    assert res_put.status_code == 200
    updated_data = res_put.json()
    assert updated_data["email_enabled"] is False
    assert updated_data["min_freshness_threshold"] == 70.0

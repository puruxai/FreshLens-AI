import uuid
from typing import Any, Dict, List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.core.database import get_db
from app.core.dependencies import RoleChecker
from app.modules.image_analysis.models import ImageAnalysis
from app.modules.inspection.models import QualityInspection
from app.modules.inventory.models import Batch, InventoryItem
from app.modules.storage.models import StorageReading
from app.modules.system.models import SystemLog
from app.modules.user.models import User, UserRole
from app.modules.user.schemas import UserResponse, UserRoleUpdate
from app.modules.user.service import get_user_by_id

router = APIRouter()

ADMIN_ONLY = RoleChecker([UserRole.ADMIN])


@router.get("/")
async def get_status(current_user: User = Depends(ADMIN_ONLY)) -> dict[str, str]:
    return {"module": "admin", "status": "ok"}


@router.get("/users", response_model=List[UserResponse])
async def list_users(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(ADMIN_ONLY),
) -> Any:
    """
    List all registered user accounts. Restricted to ADMIN.
    """
    result = await db.execute(select(User).order_by(User.created_at.desc()))
    return list(result.scalars().all())


@router.get("/overview")
async def get_admin_overview(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(ADMIN_ONLY),
) -> Dict[str, Any]:
    """
    Return real database counts and recent audit log entries. Restricted to ADMIN.
    """
    await db.execute(text("SELECT 1"))

    counts = {}
    for key, model in [
        ("total_users", User),
        ("total_batches", Batch),
        ("total_items", InventoryItem),
        ("total_image_analyses", ImageAnalysis),
        ("total_storage_readings", StorageReading),
        ("total_inspections", QualityInspection),
    ]:
        res = await db.execute(select(func.count()).select_from(model))
        counts[key] = int(res.scalar() or 0)

    logs_res = await db.execute(
        select(SystemLog).order_by(SystemLog.timestamp.desc()).limit(25)
    )
    logs = [
        {
            "id": str(log.id),
            "action": log.action,
            "user_id": log.user_id,
            "details": log.details,
            "timestamp": log.timestamp.isoformat(),
        }
        for log in logs_res.scalars().all()
    ]

    return {
        "database_status": "up",
        "counts": counts,
        "recent_logs": logs,
    }


@router.patch("/users/{user_id}/role", response_model=UserResponse)
async def update_user_role(
    user_id: uuid.UUID,
    payload: UserRoleUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(ADMIN_ONLY),
) -> Any:
    """
    Update a user's role and record an audit log entry. Restricted to ADMIN.
    """
    user = await get_user_by_id(db, user_id=user_id)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found",
        )

    previous_role = user.role.value if hasattr(user.role, "value") else str(user.role)
    user.role = payload.role
    db.add(user)
    db.add(
        SystemLog(
            action="USER_ROLE_UPDATED",
            user_id=str(current_user.id),
            details={
                "target_user_id": str(user.id),
                "target_email": user.email,
                "previous_role": previous_role,
                "new_role": payload.role.value,
            },
        )
    )
    await db.commit()
    await db.refresh(user)
    return user

import uuid
from typing import Any
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.dependencies import RoleChecker
from app.modules.user.models import User, UserRole
from app.modules.user.schemas import UserResponse, UserRoleUpdate
from app.modules.user.service import get_user_by_id

router = APIRouter()

ADMIN_ONLY = RoleChecker([UserRole.ADMIN])


@router.get("/")
async def get_status(current_user: User = Depends(ADMIN_ONLY)) -> dict[str, str]:
    return {"module": "admin", "status": "healthy_stub"}


@router.patch("/users/{user_id}/role", response_model=UserResponse)
async def update_user_role(
    user_id: uuid.UUID,
    payload: UserRoleUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(ADMIN_ONLY),
) -> Any:
    """
    Update a user's role. Restricted to ADMIN.
    """
    user = await get_user_by_id(db, user_id=user_id)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found",
        )

    user.role = payload.role
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user

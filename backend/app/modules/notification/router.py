from typing import Any, List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.dependencies import RoleChecker, get_current_user
from app.modules.notification.schemas import (
    NotificationCreate,
    NotificationResponse,
    PreferenceResponse,
    PreferenceUpdate,
)
from app.modules.notification.service import NotificationService
from app.modules.user.models import User, UserRole

router = APIRouter()


@router.get("/", response_model=List[NotificationResponse])
@router.get("", response_model=List[NotificationResponse], include_in_schema=False)
async def list_notifications(
    unread_only: bool = False,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Any:
    """
    List alerts belonging to the authenticated user or their role.
    """
    user_id = str(current_user.id)
    role = current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role)

    results = await NotificationService.get_notifications_for_user(
        db=db,
        user_id=user_id,
        role=role,
        unread_only=unread_only,
    )

    return [
        NotificationResponse(
            id=str(n.id),
            user_id=n.user_id,
            role=n.role,
            title=n.title,
            message=n.message,
            type=n.type,
            is_read=n.is_read,
            created_at=n.created_at,
        )
        for n in results
    ]


@router.post("/trigger", response_model=NotificationResponse, status_code=status.HTTP_201_CREATED)
async def trigger_notification(
    data: NotificationCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(RoleChecker([UserRole.ADMIN])),
) -> Any:
    """
    Manually dispatch a notification. Restricted to ADMIN.
    """
    n = await NotificationService.create_notification(db, data)
    return NotificationResponse(
        id=str(n.id),
        user_id=n.user_id,
        role=n.role,
        title=n.title,
        message=n.message,
        type=n.type,
        is_read=n.is_read,
        created_at=n.created_at,
    )


@router.patch("/{id}/read")
async def mark_notification_read(
    id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Any:
    """
    Mark a single alert owned by the authenticated user as read.
    """
    user_id = str(current_user.id)
    role = current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role)

    outcome = await NotificationService.mark_as_read(db, id, user_id=user_id, role=role)
    if outcome == "forbidden":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied.",
        )
    if outcome == "not_found":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Alert not found",
        )
    return {"status": "success", "message": "Alert marked as read"}


@router.post("/read-all")
async def mark_all_notifications_read(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Any:
    """
    Mark all unread alerts belonging to the authenticated user as read.
    """
    user_id = str(current_user.id)
    role = current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role)

    count = await NotificationService.mark_all_read(db, user_id=user_id, role=role)
    return {"status": "success", "count": count}


@router.get("/preference", response_model=PreferenceResponse)
async def get_user_preference(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Any:
    """
    Fetch notification thresholds and preferences for the authenticated user.
    """
    pref = await NotificationService.get_or_create_preference(db, str(current_user.id))
    return PreferenceResponse(
        user_id=pref.user_id,
        email_enabled=pref.email_enabled,
        push_enabled=pref.push_enabled,
        min_freshness_threshold=pref.min_freshness_threshold,
        storage_alerts_enabled=pref.storage_alerts_enabled,
    )


@router.put("/preference", response_model=PreferenceResponse)
async def update_user_preference(
    data: PreferenceUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Any:
    """
    Update alert configuration preferences for the authenticated user.
    """
    pref = await NotificationService.update_preference(db, str(current_user.id), data)
    return PreferenceResponse(
        user_id=pref.user_id,
        email_enabled=pref.email_enabled,
        push_enabled=pref.push_enabled,
        min_freshness_threshold=pref.min_freshness_threshold,
        storage_alerts_enabled=pref.storage_alerts_enabled,
    )

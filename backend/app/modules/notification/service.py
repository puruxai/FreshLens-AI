import uuid
from datetime import datetime, timezone
from typing import List, Optional
from sqlalchemy import and_, or_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.modules.notification.models import Notification, NotificationPreference
from app.modules.notification.schemas import NotificationCreate, PreferenceUpdate


def _ownership_filter(user_id: str, role: str):
    """
    A user sees notifications directly addressed to their user_id,
    or broadcast to their role without a specific user_id.
    """
    return or_(
        Notification.user_id == user_id,
        and_(Notification.user_id.is_(None), Notification.role == role),
    )


class NotificationService:
    @staticmethod
    async def create_notification(db: AsyncSession, payload: NotificationCreate) -> Notification:
        notification = Notification(
            user_id=payload.user_id,
            role=payload.role,
            title=payload.title,
            message=payload.message,
            type=payload.type,
            is_read=False,
            created_at=datetime.now(timezone.utc),
        )
        db.add(notification)
        await db.flush()
        return notification

    @staticmethod
    async def get_notifications_for_user(
        db: AsyncSession,
        user_id: str,
        role: str,
        unread_only: bool = False,
    ) -> List[Notification]:
        stmt = select(Notification).where(_ownership_filter(user_id, role))

        if unread_only:
            stmt = stmt.where(Notification.is_read.is_(False))

        stmt = stmt.order_by(Notification.created_at.desc())
        res = await db.execute(stmt)
        return res.scalars().all()

    @staticmethod
    async def mark_as_read(
        db: AsyncSession,
        notification_id: str,
        user_id: str,
        role: str,
    ) -> str:
        """
        Returns 'updated', 'not_found', or 'forbidden'.
        """
        try:
            n_uuid = uuid.UUID(notification_id)
        except ValueError:
            return "not_found"

        res = await db.execute(select(Notification).where(Notification.id == n_uuid))
        notification = res.scalars().first()
        if not notification:
            return "not_found"

        is_owner = (notification.user_id == user_id) or (
            notification.user_id is None and notification.role == role
        )
        if not is_owner:
            return "forbidden"

        notification.is_read = True
        db.add(notification)
        await db.flush()
        return "updated"

    @staticmethod
    async def mark_all_read(db: AsyncSession, user_id: str, role: str) -> int:
        stmt = select(Notification).where(
            and_(
                Notification.is_read.is_(False),
                _ownership_filter(user_id, role),
            )
        )

        res = await db.execute(stmt)
        notifications = res.scalars().all()
        count = 0
        for n in notifications:
            n.is_read = True
            db.add(n)
            count += 1
        await db.flush()
        return count

    @staticmethod
    async def get_or_create_preference(db: AsyncSession, user_id: str) -> NotificationPreference:
        stmt = select(NotificationPreference).where(NotificationPreference.user_id == user_id)
        res = await db.execute(stmt)
        pref = res.scalars().first()

        if not pref:
            pref = NotificationPreference(
                user_id=user_id,
                email_enabled=True,
                push_enabled=True,
                min_freshness_threshold=50.0,
                storage_alerts_enabled=True,
                created_at=datetime.now(timezone.utc),
            )
            db.add(pref)
            await db.flush()

        return pref

    @staticmethod
    async def update_preference(
        db: AsyncSession, user_id: str, data: PreferenceUpdate
    ) -> NotificationPreference:
        pref = await NotificationService.get_or_create_preference(db, user_id)
        if data.email_enabled is not None:
            pref.email_enabled = data.email_enabled
        if data.push_enabled is not None:
            pref.push_enabled = data.push_enabled
        if data.min_freshness_threshold is not None:
            pref.min_freshness_threshold = data.min_freshness_threshold
        if data.storage_alerts_enabled is not None:
            pref.storage_alerts_enabled = data.storage_alerts_enabled

        db.add(pref)
        await db.flush()
        return pref

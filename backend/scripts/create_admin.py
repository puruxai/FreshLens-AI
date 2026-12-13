"""
CLI script to create or promote the initial ADMIN user from environment variables.

Required environment variables:
  ADMIN_EMAIL
  ADMIN_PASSWORD
Optional environment variables:
  ADMIN_FULL_NAME (default: "System Administrator")
"""

import asyncio
import os
import sys
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession

# Ensure backend/ is importable when executed directly from repo root or backend/
BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.database import SessionLocal, init_databases  # noqa: E402
from app.core.security import get_password_hash  # noqa: E402
from app.modules.user.models import User, UserRole  # noqa: E402
from app.modules.user.service import get_user_by_email  # noqa: E402


async def ensure_admin_from_env(db: AsyncSession) -> User:
    email = (os.environ.get("ADMIN_EMAIL") or "").strip()
    password = os.environ.get("ADMIN_PASSWORD") or ""
    full_name = (os.environ.get("ADMIN_FULL_NAME") or "System Administrator").strip()

    if not email:
        raise ValueError("ADMIN_EMAIL environment variable is required.")
    if len(password) < 8:
        raise ValueError("ADMIN_PASSWORD environment variable must be at least 8 characters long.")

    existing = await get_user_by_email(db, email=email)
    if existing:
        existing.role = UserRole.ADMIN
        existing.is_active = True
        existing.hashed_password = get_password_hash(password)
        if full_name:
            existing.full_name = full_name
        db.add(existing)
        await db.commit()
        await db.refresh(existing)
        return existing

    admin_user = User(
        email=email,
        hashed_password=get_password_hash(password),
        full_name=full_name,
        role=UserRole.ADMIN,
        is_active=True,
    )
    db.add(admin_user)
    await db.commit()
    await db.refresh(admin_user)
    return admin_user


async def _main() -> int:
    await init_databases()
    async with SessionLocal() as db:
        try:
            user = await ensure_admin_from_env(db)
            print(f"Admin account ready for {user.email} (id={user.id}).")
            return 0
        except Exception as exc:
            print(f"Error creating admin user: {exc}", file=sys.stderr)
            return 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(_main()))

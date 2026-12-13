import time
import sys
from typing import Optional

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import Float, Integer, String, delete, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, get_db


class RateLimit(Base):
    __tablename__ = "rate_limits"

    key: Mapped[str] = mapped_column(String, primary_key=True)
    count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    expires_at: Mapped[float] = mapped_column(Float, nullable=False, index=True)


def extract_client_ip(request: Request) -> str:
    """
    Read the real client IP from Vercel / reverse-proxy headers before falling back.
    """
    vercel_forwarded = request.headers.get("x-vercel-forwarded-for")
    if vercel_forwarded:
        first_ip = vercel_forwarded.split(",")[0].strip()
        if first_ip:
            return first_ip

    forwarded_for = request.headers.get("x-forwarded-for")
    if forwarded_for:
        first_ip = forwarded_for.split(",")[0].strip()
        if first_ip:
            return first_ip

    real_ip = request.headers.get("x-real-ip")
    if real_ip and real_ip.strip():
        return real_ip.strip()

    return request.client.host if request.client else "unknown"


class SimpleRateLimiter:
    def __init__(self, requests_limit: int = 30, window_seconds: int = 60):
        self.requests_limit = requests_limit
        self.window_seconds = window_seconds
        self.enforce_in_tests = False

    async def check_and_increment(
        self,
        db: AsyncSession,
        key: str,
        now: Optional[float] = None,
    ) -> int:
        current_time = now if now is not None else time.time()
        new_expires_at = current_time + self.window_seconds

        # Delete expired rows so stale keys do not accumulate in PostgreSQL.
        await db.execute(delete(RateLimit).where(RateLimit.expires_at <= current_time))

        # Single atomic upsert so concurrent requests serialize on the row lock
        # and cannot slip past requests_limit.
        upsert_stmt = text(
            """
            INSERT INTO rate_limits (key, count, expires_at)
            VALUES (:key, 1, :new_expires_at)
            ON CONFLICT (key) DO UPDATE SET
                count = CASE
                    WHEN rate_limits.expires_at <= :now THEN 1
                    ELSE rate_limits.count + 1
                END,
                expires_at = CASE
                    WHEN rate_limits.expires_at <= :now THEN :new_expires_at
                    ELSE rate_limits.expires_at
                END
            RETURNING count
            """
        )
        result = await db.execute(
            upsert_stmt,
            {
                "key": key,
                "now": current_time,
                "new_expires_at": new_expires_at,
            },
        )
        current_count = int(result.scalar_one())

        # Commit immediately so downstream HTTP 401/400 errors do not roll back the counter.
        await db.commit()

        if current_count > self.requests_limit:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many requests. Rate limit exceeded. Please wait before retrying.",
            )

        return current_count

    async def __call__(
        self,
        request: Request,
        db: AsyncSession = Depends(get_db),
    ) -> None:
        if "pytest" in sys.modules and not self.enforce_in_tests:
            return

        client_ip = extract_client_ip(request)
        if client_ip == "testclient" and not self.enforce_in_tests:
            return

        endpoint = request.url.path
        key = f"{client_ip}:{endpoint}"
        await self.check_and_increment(db, key=key)


auth_rate_limiter = SimpleRateLimiter(requests_limit=10, window_seconds=60)
upload_rate_limiter = SimpleRateLimiter(requests_limit=5, window_seconds=60)

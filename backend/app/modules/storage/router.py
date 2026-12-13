import logging
import re
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.core.database import get_db
from app.core.dependencies import RoleChecker, ensure_item_access, get_current_user
from app.core.storage import SupabaseStorageService
from app.modules.image_analysis.models import ImageAnalysis
from app.modules.inspection.models import QualityInspection
from app.modules.user.models import User, UserRole
from app.modules.inventory.service import get_item_by_id
from app.modules.storage.models import StorageReading
from app.modules.storage.schemas import StorageReadingCreate, StorageComplianceReport
from app.modules.storage.service import evaluate_storage_compliance

router = APIRouter()
logger = logging.getLogger("freshlens.storage")

STORAGE_PATH_PATTERN = re.compile(
    r"^uploads/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp|bmp)$",
    re.IGNORECASE,
)

STORAGE_STAFF_ROLES = [
    UserRole.ADMIN,
    UserRole.RETAIL_MANAGER,
    UserRole.WAREHOUSE_OPERATOR,
    UserRole.QUALITY_INSPECTOR,
]


@router.get("/readings", response_model=List[Dict[str, Any]])
async def list_storage_readings(
    warehouse_zone: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(RoleChecker(STORAGE_STAFF_ROLES)),
) -> Any:
    """
    List recent storage telemetry readings across warehouse zones.
    Restricted to operational staff and admins.
    """
    stmt = select(StorageReading)
    if warehouse_zone:
        stmt = stmt.where(StorageReading.warehouse_zone == warehouse_zone)
    stmt = stmt.order_by(StorageReading.recorded_at.desc()).limit(limit)
    res = await db.execute(stmt)
    readings = res.scalars().all()

    return [
        {
            "id": str(r.id),
            "item_id": r.item_id,
            "warehouse_zone": r.warehouse_zone,
            "temperature": r.temperature,
            "humidity": r.humidity,
            "air_circulation": r.air_circulation,
            "light_exposure": r.light_exposure,
            "recorded_at": r.recorded_at,
        }
        for r in readings
    ]


@router.post("/reading", response_model=StorageComplianceReport, status_code=status.HTTP_201_CREATED)
async def record_storage_reading(
    req: StorageReadingCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
) -> Any:
    """
    Ingest a new storage environment telemetry reading.
    Validates compliance against food category guidelines and returns advisories.
    """
    # 1. Verify item exists in database
    item_id = uuid.UUID(req.item_id)
    item = await get_item_by_id(db, item_id=item_id)
    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Inventory item not found"
        )

    # 2. Check Role-based authorization
    if current_user.role not in ("RETAIL_MANAGER", "WAREHOUSE_OPERATOR", "ADMIN"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operation restricted to warehouse managers or admins."
        )

    # 3. Create SQLAlchemy model
    reading = StorageReading(
        item_id=str(item.id),
        warehouse_zone=item.storage_location or "Warehouse Zone Alpha",
        temperature=req.temperature,
        humidity=req.humidity,
        air_circulation=req.air_circulation,
        light_exposure=req.light_exposure,
        recorded_at=datetime.now(timezone.utc)
    )
    db.add(reading)
    await db.flush()

    # 4. Generate Compliance report
    report = evaluate_storage_compliance(item, reading)

    if report.compliance_status in ("WARNING", "CRITICAL"):
        from app.modules.notification.service import NotificationService
        from app.modules.notification.schemas import NotificationCreate
        
        # Dispatch to WAREHOUSE_OPERATOR and RETAIL_MANAGER
        await NotificationService.create_notification(
            db=db,
            payload=NotificationCreate(
                role="WAREHOUSE_OPERATOR",
                title=f"Climate Deviation Alert: {report.compliance_status}",
                message=f"Zone '{reading.warehouse_zone}' for item '{item.name}' reports temp={reading.temperature}°C, hum={reading.humidity}% RH.",
                type="storage"
            )
        )
        await NotificationService.create_notification(
            db=db,
            payload=NotificationCreate(
                role="RETAIL_MANAGER",
                title=f"Climate Deviation Alert: {report.compliance_status}",
                message=f"Item '{item.name}' in zone '{reading.warehouse_zone}' has non-compliant storage metrics.",
                type="storage"
            )
        )

    return report

@router.get("/item/{item_id}", response_model=StorageComplianceReport)
async def get_item_storage_report(
    item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
) -> Any:
    """
    Get the latest telemetry reading and compliance report for an inventory item.
    """
    item = await get_item_by_id(db, item_id=item_id)
    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Inventory item not found"
        )

    ensure_item_access(item, current_user)

    # Fetch latest reading from PostgreSQL
    from sqlalchemy.future import select
    res = await db.execute(
        select(StorageReading)
        .filter(StorageReading.item_id == str(item.id))
        .order_by(StorageReading.recorded_at.desc())
    )
    latest = res.scalars().first()

    if not latest:
        # Generate default compliant report if no manual logs registered yet
        from app.modules.shelf_life.service import FOOD_CATEGORY_CONSTANTS, get_environmental_defaults_by_location
        consts = FOOD_CATEGORY_CONSTANTS.get(item.category, FOOD_CATEGORY_CONSTANTS["Fruits"])
        t_def, h_def = get_environmental_defaults_by_location(item.storage_location)
        
        latest = StorageReading(
            item_id=str(item.id),
            warehouse_zone=item.storage_location or "General Zone",
            temperature=t_def,
            humidity=h_def,
            air_circulation="Medium",
            light_exposure="Low",
            recorded_at=datetime.now(timezone.utc)
        )

    report = evaluate_storage_compliance(item, latest)
    return report

@router.get("/item/{item_id}/history", response_model=List[Dict[str, Any]])
async def get_item_storage_history(
    item_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
) -> Any:
    """
    Get the past 10 telemetry readings recorded for this inventory item.
    """
    item = await get_item_by_id(db, item_id=item_id)
    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Inventory item not found"
        )

    ensure_item_access(item, current_user)

    res = await db.execute(
        select(StorageReading)
        .filter(StorageReading.item_id == str(item.id))
        .order_by(StorageReading.recorded_at.desc())
        .limit(10)
    )
    readings = res.scalars().all()

    return [
        {
            "id": str(r.id),
            "temperature": r.temperature,
            "humidity": r.humidity,
            "air_circulation": r.air_circulation,
            "light_exposure": r.light_exposure,
            "recorded_at": r.recorded_at
        }
        for r in readings
    ]

@router.get("/image/{path:path}")
async def get_storage_image(
    path: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Response:
    """
    Retrieve/download an image from the private Supabase Storage 'food-images' bucket.
    Restricted to authorized users who have permission to view the referenced record.
    """
    if ".." in path or "\\" in path or path.startswith("/") or not STORAGE_PATH_PATTERN.match(path):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid image path format.",
        )

    expected_url = f"/api/v1/storage/image/{path}"

    analysis_res = await db.execute(
        select(ImageAnalysis).filter(ImageAnalysis.file_url == expected_url)
    )
    analysis = analysis_res.scalars().first()
    if analysis:
        try:
            item = await get_item_by_id(db, item_id=uuid.UUID(analysis.item_id))
        except ValueError:
            item = None
        if current_user.role == UserRole.CONSUMER:
            if not item or item.created_by_id != current_user.id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied.",
                )
    else:
        insp_res = await db.execute(
            select(QualityInspection).filter(QualityInspection.image_url == expected_url)
        )
        inspection = insp_res.scalars().first()
        if inspection:
            if current_user.role not in (UserRole.QUALITY_INSPECTOR, UserRole.ADMIN):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied.",
                )
        else:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Image file not found or inaccessible.",
            )

    try:
        file_bytes, content_type = await SupabaseStorageService.download_image(path)
        return Response(content=file_bytes, media_type=content_type)
    except Exception:
        logger.exception("Failed to download image from storage")
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Image file not found or inaccessible.",
        )


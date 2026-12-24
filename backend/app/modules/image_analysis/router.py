import logging
import uuid
from typing import Any, List, Optional, Dict
from fastapi import APIRouter, UploadFile, File, Form, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.dependencies import ensure_item_access, get_current_user
from app.core.storage import (
    SupabaseStorageService,
    cleanup_temp_file,
    save_upload_to_tmp,
)
from app.modules.user.models import User
from app.modules.inventory.service import get_item_by_id
from app.modules.inventory.models import BatchStatus
from app.modules.image_analysis.models import ImageAnalysis
from app.modules.image_analysis.cv_pipeline import FoodFreshnessModel, ModelUnavailableError
from app.modules.image_analysis.utils import validate_image_file

router = APIRouter()
logger = logging.getLogger("freshlens.image_analysis")

model_pipeline = FoodFreshnessModel()

from app.core.rate_limit import upload_rate_limiter
from app.modules.image_analysis.cv_pipeline import RULE_BASED_DISCLAIMER
from pydantic import BaseModel, ConfigDict, model_validator
from datetime import datetime

class ImageAnalysisResponse(BaseModel):
    id: uuid.UUID
    item_id: str
    filename: str
    file_url: str
    freshness_score: float
    color_degradation: float
    texture_roughness: float
    mold_detected: bool
    mold_confidence: Optional[float] = None
    bruising_detected: bool
    bruising_confidence: Optional[float] = None
    damage_detected: bool
    damage_confidence: Optional[float] = None
    classification_label: str
    status_message: str
    confidence: Optional[float] = None
    methodology: str = "Rule-based estimate"
    is_rule_based_estimate: bool = False
    mold_detection_supported: bool = True
    is_food_safety_check: bool = True
    analysis_disclaimer: Optional[str] = None
    analyzed_at: datetime

    model_config = ConfigDict(from_attributes=True)

    @model_validator(mode="after")
    def sanitize_rule_based_fields(self) -> "ImageAnalysisResponse":
        if self.is_rule_based_estimate or "rule-based estimate" in (self.status_message or "").lower():
            self.is_rule_based_estimate = True
            self.mold_detection_supported = False
            self.is_food_safety_check = False
            self.confidence = None
            self.methodology = "Rule-based estimate"
            self.mold_confidence = None
            self.bruising_confidence = None
            self.damage_confidence = None
            self.analysis_disclaimer = RULE_BASED_DISCLAIMER
        return self

@router.post("/upload", response_model=ImageAnalysisResponse, status_code=status.HTTP_201_CREATED, dependencies=[Depends(upload_rate_limiter)])
async def upload_food_image(
    *,
    db: AsyncSession = Depends(get_db),
    item_id: str = Form(..., description="UUID of the relational inventory item"),
    file: UploadFile = File(..., description="Food item image file"),
    current_user: User = Depends(get_current_user)
) -> Any:

    """
    Upload a food item image, execute OpenCV + ML freshness extraction,
    update the item's relational status, and save metrics in MongoDB.
    """
    # 1. Verify item exists in PostgreSQL
    try:
        item_uuid = uuid.UUID(item_id)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid item ID UUID format."
        )

    item = await get_item_by_id(db, item_id=item_uuid)
    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Inventory item ID '{item_id}' not found."
        )

    ensure_item_access(item, current_user)

    # Validate image file properties
    validate_image_file(file)

    # 2. Save uploaded file temporarily to /tmp for CV processing and upload
    file_path: Optional[str] = None
    try:
        try:
            file_path = save_upload_to_tmp(file)
        except Exception:
            logger.exception("Failed to write uploaded image file to temporary directory")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to process uploaded image file."
            )

        # 3. Analyze Image
        try:
            analysis_results = model_pipeline.analyze_image(file_path)
        except ModelUnavailableError:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Image analysis service is currently unavailable."
            )
        except Exception:
            logger.exception("Computer Vision pipeline analysis failed")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Image analysis failed."
            )

        # 4. Upload kept image to Supabase Storage; fail instead of saving a local link
        try:
            with open(file_path, "rb") as f:
                f_bytes = f.read()
            _, file_url = await SupabaseStorageService.upload_image(
                file_bytes=f_bytes,
                filename=file.filename or "unknown.jpg",
                content_type=file.content_type or "image/jpeg",
            )
        except Exception:
            logger.exception("Supabase Storage upload failed for item image")
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Failed to store uploaded image in object storage. Please try again."
            )
    finally:
        cleanup_temp_file(file_path)

    # 5. Update PostgreSQL Item Status based on visual freshness (skip if Unsure)
    raw_score = analysis_results.get("freshness_score")
    is_moldy = analysis_results.get("mold_detected", False)
    classification_label = analysis_results.get("classification_label", "unknown/uncertain")
    db_score = (
        float(raw_score)
        if raw_score is not None
        else (50.0 if classification_label == "Unsure" else (15.0 if classification_label == "SPOILED" else 95.0))
    )

    if classification_label != "Unsure":
        new_status = BatchStatus.FRESH
        if is_moldy or db_score < 45.0 or classification_label == "SPOILED":
            new_status = BatchStatus.SPOILED
        elif db_score < 75.0:
            new_status = BatchStatus.WARNING

        if item.status != new_status:
            item.status = new_status
            db.add(item)
            await db.flush()

    is_rule_based = bool(analysis_results.get("is_rule_based_estimate", False))
    methodology = "Rule-based estimate" if is_rule_based else analysis_results.get("methodology", "Rule-based estimate")
    analysis_doc = ImageAnalysis(
        item_id=str(item.id),
        filename=file.filename or "unknown",
        file_url=file_url,
        freshness_score=db_score,
        color_degradation=analysis_results.get("color_degradation") or 0.0,
        texture_roughness=analysis_results.get("texture_roughness") or 0.0,
        mold_detected=is_moldy,
        mold_confidence=analysis_results.get("mold_confidence") or 0.0,
        bruising_detected=analysis_results.get("bruising_detected", False),
        bruising_confidence=analysis_results.get("bruising_confidence") or 0.0,
        damage_detected=analysis_results.get("damage_detected", False),
        damage_confidence=analysis_results.get("damage_confidence") or 0.0,
        classification_label=classification_label,
        status_message=analysis_results.get("status_message", "Normal classification"),
        is_rule_based_estimate=is_rule_based,
    )
    db.add(analysis_doc)
    await db.commit()
    await db.refresh(analysis_doc)

    # Auto-generate freshness alert if score is low or mold is detected
    if is_moldy or (classification_label != "Unsure" and db_score < 60.0):
        from app.modules.notification.service import NotificationService
        from app.modules.notification.schemas import NotificationCreate
        
        title = "Spoilage Alarm!" if is_moldy else "Freshness Decay Warning"
        msg = f"Visual analysis detected mold on '{item.name}'!" if is_moldy else f"'{item.name}' freshness score dropped to {db_score}%."
        
        # Dispatch to RETAIL_MANAGER
        await NotificationService.create_notification(db, NotificationCreate(
            role="RETAIL_MANAGER",
            title=title,
            message=msg,
            type="spoilage" if is_moldy else "freshness"
        ))

    return ImageAnalysisResponse(
        id=analysis_doc.id,
        item_id=analysis_doc.item_id,
        filename=analysis_doc.filename,
        file_url=analysis_doc.file_url,
        freshness_score=analysis_doc.freshness_score,
        color_degradation=analysis_doc.color_degradation,
        texture_roughness=analysis_doc.texture_roughness,
        mold_detected=analysis_doc.mold_detected,
        mold_confidence=None if is_rule_based else analysis_doc.mold_confidence,
        bruising_detected=analysis_doc.bruising_detected,
        bruising_confidence=None if is_rule_based else analysis_doc.bruising_confidence,
        damage_detected=analysis_doc.damage_detected,
        damage_confidence=None if is_rule_based else analysis_doc.damage_confidence,
        classification_label=analysis_doc.classification_label,
        status_message=analysis_doc.status_message,
        confidence=None if is_rule_based else analysis_results.get("confidence"),
        methodology=methodology,
        is_rule_based_estimate=is_rule_based,
        mold_detection_supported=bool(analysis_results.get("mold_detection_supported", False)),
        is_food_safety_check=bool(analysis_results.get("is_food_safety_check", False)),
        analysis_disclaimer=analysis_results.get("analysis_disclaimer"),
        analyzed_at=analysis_doc.analyzed_at,
    )

from pydantic import BaseModel

class ImageScanResponse(BaseModel):
    filename: str
    freshness_score: Optional[float] = None
    color_degradation: Optional[float] = None
    texture_roughness: Optional[float] = None
    mold_detected: bool
    mold_confidence: Optional[float] = None
    bruising_detected: bool
    bruising_confidence: Optional[float] = None
    damage_detected: bool
    damage_confidence: Optional[float] = None
    classification_label: str
    status_message: str
    confidence: Optional[float] = None
    methodology: str = "Rule-based estimate"
    is_rule_based_estimate: bool = False
    mold_detection_supported: bool = True
    is_food_safety_check: bool = True
    analysis_disclaimer: Optional[str] = None

@router.post("/scan", response_model=ImageScanResponse, status_code=status.HTTP_200_OK, dependencies=[Depends(upload_rate_limiter)])
async def scan_food_image(
    *,
    file: UploadFile = File(..., description="Food item image file"),
    current_user: User = Depends(get_current_user)
) -> Any:
    """
    Scan a food item image dynamically using CV/ML pipeline, returning predictions
    without linking to an inventory item.
    """
    # 1. Validate image file properties
    validate_image_file(file)

    # 2. Save temporary file to /tmp for processing
    file_path: Optional[str] = None
    try:
        try:
            file_path = save_upload_to_tmp(file, prefix="scan_")
        except Exception:
            logger.exception("Failed to write scanned image file to temporary directory")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to process uploaded image file."
            )

        # 3. Analyze Image
        try:
            analysis_results = model_pipeline.analyze_image(file_path)
        except ModelUnavailableError:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Image analysis service is currently unavailable."
            )
        except Exception:
            logger.exception("Computer Vision scan analysis failed")
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Image analysis failed."
            )
    finally:
        cleanup_temp_file(file_path)

    is_rule_based = bool(analysis_results.get("is_rule_based_estimate", False))
    return ImageScanResponse(
        filename=file.filename or "unknown",
        freshness_score=analysis_results.get("freshness_score") if is_rule_based else None,
        color_degradation=analysis_results.get("color_degradation") if is_rule_based else None,
        texture_roughness=analysis_results.get("texture_roughness") if is_rule_based else None,
        mold_detected=analysis_results.get("mold_detected", False),
        mold_confidence=None if is_rule_based else analysis_results.get("mold_confidence"),
        bruising_detected=analysis_results.get("bruising_detected", False),
        bruising_confidence=None if is_rule_based else analysis_results.get("bruising_confidence"),
        damage_detected=analysis_results.get("damage_detected", False),
        damage_confidence=None if is_rule_based else analysis_results.get("damage_confidence"),
        classification_label=analysis_results.get("classification_label", "unknown/uncertain"),
        status_message=analysis_results.get("status_message", "Normal classification"),
        confidence=None if is_rule_based else analysis_results.get("confidence"),
        methodology="Rule-based estimate" if is_rule_based else analysis_results.get("methodology", "Rule-based estimate"),
        is_rule_based_estimate=is_rule_based,
        mold_detection_supported=bool(analysis_results.get("mold_detection_supported", not is_rule_based)),
        is_food_safety_check=bool(analysis_results.get("is_food_safety_check", not is_rule_based)),
        analysis_disclaimer=analysis_results.get("analysis_disclaimer"),
    )
class ModelStatusResponse(BaseModel):
    available: bool
    analysis_mode: str = "ml_model"
    demo_mode: bool = False
    mold_detection_supported: bool = True
    model_name: Optional[str] = None
    model_version: Optional[str] = None
    device: Optional[str] = None
    classes: Optional[List[str]] = None
    reason: Optional[str] = None

@router.get("/model-status", response_model=ModelStatusResponse)
async def get_model_status() -> Any:
    """
    Returns AI/ML model deployment details, availability status, and configuration.
    """
    import os
    from app.core.config import settings
    from app.ml.classifier import get_onnx_classifier

    if not settings.DEMO_MODE and settings.MODEL_ENABLED and os.path.exists(settings.ONNX_MODEL_PATH):
        try:
            clf = get_onnx_classifier()
            return ModelStatusResponse(
                available=True,
                analysis_mode="onnx_classifier",
                demo_mode=False,
                mold_detection_supported=False,
                model_name=clf.backbone,
                model_version=settings.MODEL_VERSION,
                device="cpu",
                classes=clf.classes,
            )
        except Exception as exc:
            return ModelStatusResponse(
                available=True,
                analysis_mode="rule_based_estimate",
                demo_mode=bool(settings.DEMO_MODE),
                mold_detection_supported=False,
                model_version="rule-based-cv",
                device="cpu",
                reason=f"ONNX model load failed ({exc}); using rule-based estimate.",
            )

    return ModelStatusResponse(
        available=bool(settings.DEMO_MODE),
        analysis_mode="rule_based_estimate",
        demo_mode=bool(settings.DEMO_MODE),
        mold_detection_supported=False,
        model_name=None,
        model_version="rule-based-cv",
        device="cpu",
        reason="Running in DEMO_MODE using color and texture rules only. Does not detect mold and is not a food safety check."
        if settings.DEMO_MODE
        else "ONNX classifier is disabled or model weights are not present; using rule-based estimate.",
    )

@router.get("/item/{item_id}", response_model=List[ImageAnalysisResponse])
async def get_item_analyses(
    item_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
) -> Any:
    """
    Retrieve all computer vision image reports for an inventory item.
    """
    # Verify item exists first
    try:
        item_uuid = uuid.UUID(item_id)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid item ID UUID format."
        )

    item = await get_item_by_id(db, item_id=item_uuid)
    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Inventory item ID '{item_id}' not found."
        )

    ensure_item_access(item, current_user)

    # Query PostgreSQL model
    from sqlalchemy.future import select
    result = await db.execute(
        select(ImageAnalysis)
        .filter(ImageAnalysis.item_id == str(item_uuid))
        .order_by(ImageAnalysis.analyzed_at.desc())
    )
    analyses = result.scalars().all()
    return analyses


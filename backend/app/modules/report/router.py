import logging
from typing import Any, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.dependencies import RoleChecker
from app.modules.report.schemas import ReportFilterRequest, ReportPreviewResponse
from app.modules.report.service import ReportService
from app.modules.user.models import User, UserRole

router = APIRouter()
logger = logging.getLogger("freshlens.report")

REPORT_ROLES = [
    UserRole.ADMIN,
    UserRole.RETAIL_MANAGER,
    UserRole.WAREHOUSE_OPERATOR,
    UserRole.QUALITY_INSPECTOR,
]


@router.get("/preview", response_model=ReportPreviewResponse)
async def get_report_preview(
    report_type: str = Query(..., description="Type of report: freshness, shelf-life, quality, waste, storage"),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    storage_location: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(RoleChecker(REPORT_ROLES)),
) -> Any:
    filters = ReportFilterRequest(
        report_type=report_type,
        start_date=start_date,
        end_date=end_date,
        category=category,
        storage_location=storage_location,
    )
    try:
        report_data = await ReportService.generate_report_data(db, filters)
        return report_data
    except Exception:
        logger.exception("Failed to generate report preview")
        raise HTTPException(status_code=500, detail="Failed to generate report preview.")


@router.get("/export")
async def export_report(
    report_type: str = Query(..., description="Type of report: freshness, shelf-life, quality, waste, storage"),
    format: str = Query("pdf", description="Format: pdf, excel"),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    storage_location: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(RoleChecker(REPORT_ROLES)),
) -> Any:
    if format.lower() not in ("pdf", "excel"):
        raise HTTPException(status_code=400, detail="Invalid export format. Supported formats: pdf, excel")

    filters = ReportFilterRequest(
        report_type=report_type,
        start_date=start_date,
        end_date=end_date,
        category=category,
        storage_location=storage_location,
    )
    try:
        report_data = await ReportService.generate_report_data(db, filters)

        if format.lower() == "pdf":
            pdf_bytes = ReportService.generate_pdf(report_type, report_data)
            return Response(
                content=pdf_bytes,
                media_type="application/pdf",
                headers={
                    "Content-Disposition": f"attachment; filename=freshlens_{report_type}_report.pdf"
                },
            )
        excel_bytes = ReportService.generate_excel(report_type, report_data)
        return Response(
            content=excel_bytes,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={
                "Content-Disposition": f"attachment; filename=freshlens_{report_type}_report.xlsx"
            },
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Failed to export report")
        raise HTTPException(status_code=500, detail="Failed to export report.")

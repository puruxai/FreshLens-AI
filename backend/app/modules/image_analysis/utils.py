import logging
import os
from PIL import Image
from fastapi import UploadFile, HTTPException, status
from app.core.config import settings

logger = logging.getLogger("freshlens.upload")

ALLOWED_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}
ALLOWED_MIME_TYPES = {"image/jpeg", "image/png", "image/webp", "image/bmp", "image/x-ms-bmp"}
EXTENSION_TO_FORMAT = {
    ".jpg": "JPEG",
    ".jpeg": "JPEG",
    ".png": "PNG",
    ".webp": "WEBP",
    ".bmp": "BMP",
}


def validate_image_file(file: UploadFile) -> None:
    """
    Validates file extension, MIME type, file size, real image format/content, and dimensions.
    """
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file extension '{ext}'. Allowed extensions: {', '.join(sorted(ALLOWED_EXTENSIONS))}",
        )

    mime_type = file.content_type
    if mime_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported MIME type '{mime_type}'. Allowed types: {', '.join(sorted(ALLOWED_MIME_TYPES))}",
        )

    max_size = settings.MAX_IMAGE_SIZE_BYTES
    try:
        file.file.seek(0)
        chunk = file.file.read(max_size + 1)
        size = len(chunk)
        file.file.seek(0)
    except Exception:
        logger.exception("Unable to read uploaded file stream")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unable to read uploaded image file.",
        )

    if size == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is empty.",
        )

    if size > max_size:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File size exceeds the limit of {max_size / (1024*1024):.1f} MB.",
        )

    try:
        with Image.open(file.file) as img:
            detected_format = img.format
            img.verify()

        expected_format = EXTENSION_TO_FORMAT[ext]
        if detected_format != expected_format:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="File content does not match its declared image type.",
            )

        file.file.seek(0)
        with Image.open(file.file) as img_loaded:
            img_loaded.load()
            width, height = img_loaded.size
            if width < 32 or height < 32:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Image dimensions are too small (must be at least 32x32).",
                )
        file.file.seek(0)
    except HTTPException:
        raise
    except Exception:
        logger.warning("Rejected invalid or corrupted uploaded image")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is not a valid or uncorrupted image.",
        )

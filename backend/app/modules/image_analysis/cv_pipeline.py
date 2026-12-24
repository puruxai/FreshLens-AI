import logging
import os
from typing import Any, Dict, Optional
from app.core.config import settings
from app.ml.classifier import get_onnx_classifier

logger = logging.getLogger("freshlens.cv_pipeline")


class ModelUnavailableError(Exception):
    """Raised when model weights or execution environment are unavailable."""
    pass


RULE_BASED_DISCLAIMER = (
    "Rule-based estimate using color and texture rules only. "
    "Does not detect mold and is not a food safety check."
)


class FoodFreshnessModel:
    """
    Image analysis pipeline executing either ONNX image classification or,
    when DEMO_MODE=true / MODEL_ENABLED=false / model unavailable,
    a rule-based color and texture estimate.
    """
    def __init__(self, model_path: Optional[str] = None):
        self.model_path = model_path or settings.ONNX_MODEL_PATH
        self.is_loaded = False

    def load_model(self) -> None:
        get_onnx_classifier(model_path=self.model_path)
        self.is_loaded = True

    def _compute_cv_indices(self, image_path: str) -> tuple[float, float]:
        browning_idx = 0.0
        roughness_idx = 0.0
        try:
            import cv2
            import numpy as np
            img = cv2.imread(image_path)
            if img is not None:
                hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
                lower_brown = np.array([10, 40, 40])
                upper_brown = np.array([25, 255, 230])
                brown_mask = cv2.inRange(hsv, lower_brown, upper_brown)
                brown_pixels = np.sum(brown_mask > 0)

                lower_green = np.array([35, 40, 40])
                upper_green = np.array([85, 255, 255])
                green_mask = cv2.inRange(hsv, lower_green, upper_green)
                green_pixels = np.sum(green_mask > 0)

                total_color_pixels = brown_pixels + green_pixels + 1
                browning_idx = float(brown_pixels / total_color_pixels)

                gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
                laplacian = cv2.Laplacian(gray, cv2.CV_64F)
                variance = float(np.var(laplacian))
                roughness_idx = float(min(max(1.0 - (variance / 1500.0), 0.0), 1.0))
        except Exception:
            pass
        return browning_idx, roughness_idx

    def _rule_based_result(self, browning_idx: float, roughness_idx: float) -> Dict[str, Any]:
        if browning_idx > 0.60:
            predicted_class = "SPOILED"
            status_message = f"High color degradation (rule-based estimate). {RULE_BASED_DISCLAIMER}"
            freshness_score = 15.0
        elif roughness_idx > 0.50:
            predicted_class = "BRUISED/DAMAGED"
            status_message = f"Elevated surface texture variance (rule-based estimate). {RULE_BASED_DISCLAIMER}"
            freshness_score = 55.0
            if roughness_idx > 0.4:
                freshness_score = float(max(55.0 - roughness_idx * 15.0, 30.0))
        else:
            predicted_class = "FRESH"
            status_message = f"Low color/texture degradation (rule-based estimate). {RULE_BASED_DISCLAIMER}"
            penalty = (browning_idx * 15.0) + (roughness_idx * 10.0)
            freshness_score = float(max(95.0 - penalty, 0.0))

        bruising_detected = predicted_class == "BRUISED/DAMAGED" and roughness_idx > 0.4
        damage_detected = predicted_class == "BRUISED/DAMAGED" and not bruising_detected

        return {
            "freshness_score": round(freshness_score, 1),
            "color_degradation": round(browning_idx, 3),
            "texture_roughness": round(roughness_idx, 3),
            "mold_detected": False,
            "mold_confidence": None,
            "bruising_detected": bruising_detected,
            "bruising_confidence": None,
            "damage_detected": damage_detected,
            "damage_confidence": None,
            "classification_label": predicted_class,
            "status_message": status_message,
            "confidence": None,
            "methodology": "Rule-based estimate",
            "is_rule_based_estimate": True,
            "mold_detection_supported": False,
            "is_food_safety_check": False,
            "analysis_disclaimer": RULE_BASED_DISCLAIMER,
            "model_version": "rule-based-cv",
        }

    def analyze_image(self, image_path: str) -> Dict[str, Any]:
        """
        Executes ONNX image classification when enabled and available, otherwise
        falls back to rule-based color/texture heuristics.
        """
        if not os.path.exists(image_path):
            raise FileNotFoundError(f"Target image path '{image_path}' not found.")

        browning_idx, roughness_idx = self._compute_cv_indices(image_path)
        onnx_path = self.model_path or settings.ONNX_MODEL_PATH

        use_onnx = (
            not settings.DEMO_MODE
            and bool(settings.MODEL_ENABLED)
            and bool(onnx_path)
            and os.path.exists(onnx_path)
        )
        if not use_onnx:
            return self._rule_based_result(browning_idx, roughness_idx)

        try:
            clf = get_onnx_classifier(model_path=onnx_path)
            pred = clf.predict(image_path)
        except Exception:
            logger.exception("ONNX image classification failed; falling back to rule-based estimate")
            return self._rule_based_result(browning_idx, roughness_idx)

        confidence = float(pred["confidence"])
        entropy = pred.get("entropy")
        max_entropy = float(pred.get("max_entropy", settings.MODEL_MAX_ENTROPY))
        threshold = float(pred.get("threshold", settings.MODEL_CONFIDENCE_THRESHOLD))
        backbone = pred.get("backbone", "unknown")
        dataset_name = pred.get("dataset_name", "Fresh and Rotten Fruits Dataset")
        methodology = f"Image classifier ({backbone}, ONNX), trained on {dataset_name}"

        abstain = (float(entropy) > max_entropy) if entropy is not None else (confidence < threshold)
        if abstain:
            predicted_class = "Unsure"
            status_message = (
                "The photo is not clear enough to classify. "
                "Retake it in daylight on a plain background."
            )
            penalty = (browning_idx * 65.0) + (roughness_idx * 35.0)
            freshness_score = float(max(100.0 - penalty, 0.0))
        else:
            predicted_class = str(pred["label"]).upper()
            if predicted_class == "SPOILED":
                status_message = "Produce appears spoiled."
                freshness_score = 15.0
            else:
                predicted_class = "FRESH"
                status_message = "Produce appears fresh."
                penalty = (browning_idx * 15.0) + (roughness_idx * 10.0)
                freshness_score = float(max(95.0 - penalty, 0.0))

        return {
            "freshness_score": round(freshness_score, 1),
            "color_degradation": round(browning_idx, 3),
            "texture_roughness": round(roughness_idx, 3),
            "mold_detected": False,
            "mold_confidence": 0.0,
            "bruising_detected": False,
            "bruising_confidence": 0.0,
            "damage_detected": False,
            "damage_confidence": 0.0,
            "classification_label": predicted_class,
            "status_message": status_message,
            "confidence": round(confidence, 2),
            "methodology": methodology,
            "is_rule_based_estimate": False,
            "mold_detection_supported": False,
            "is_food_safety_check": False,
            "analysis_disclaimer": None,
            "model_version": settings.MODEL_VERSION,
        }

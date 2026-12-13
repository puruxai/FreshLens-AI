import logging
import os
from typing import Any, Dict, Optional
from app.core.config import settings
from ml.preprocessing import preprocess_image
from ml.inference import load_global_model, check_model_availability
from ml.postprocessing import process_prediction


class ModelUnavailableError(Exception):
    """Raised when model weights or execution environment are unavailable."""
    pass


RULE_BASED_DISCLAIMER = (
    "Rule-based estimate using color and texture rules only. "
    "Does not detect mold and is not a food safety check."
)


class FoodFreshnessModel:
    """
    Image analysis pipeline executing either trained CNN inference or,
    when DEMO_MODE=true, a rule-based color and texture estimate.
    """
    def __init__(self, model_path: Optional[str] = None):
        self.model_path = model_path or settings.MODEL_PATH
        self.is_loaded = False
        try:
            self.load_model()
        except Exception:
            pass

    def load_model(self) -> None:
        load_global_model()
        self.is_loaded = True

    def analyze_image(self, image_path: str) -> Dict[str, Any]:
        """
        Executes preprocessing and either ML inference or DEMO_MODE color/texture heuristics.
        """
        if not os.path.exists(image_path):
            raise FileNotFoundError(f"Target image path '{image_path}' not found.")

        available, reason = check_model_availability()
        if not available:
            raise ModelUnavailableError(f"AI model is currently unavailable: {reason}")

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

        is_rule_based = bool(settings.DEMO_MODE)

        if is_rule_based:
            # Rule-based estimate cannot detect mold and has no real confidence score.
            if browning_idx > 0.60:
                pred_results = {
                    "class": "SPOILED",
                    "confidence": None,
                    "status_message": f"High color degradation (rule-based estimate). {RULE_BASED_DISCLAIMER}",
                }
            elif roughness_idx > 0.50:
                pred_results = {
                    "class": "BRUISED/DAMAGED",
                    "confidence": None,
                    "status_message": f"Elevated surface texture variance (rule-based estimate). {RULE_BASED_DISCLAIMER}",
                }
            else:
                pred_results = {
                    "class": "FRESH",
                    "confidence": None,
                    "status_message": f"Low color/texture degradation (rule-based estimate). {RULE_BASED_DISCLAIMER}",
                }
        else:
            try:
                tensor = preprocess_image(image_path)
                model = load_global_model()
                probs = model.predict(tensor)
                pred_results = process_prediction(probs, settings.MODEL_CONFIDENCE_THRESHOLD)
            except Exception:
                logging.getLogger("freshlens.cv_pipeline").exception("AI model inference failed")
                raise ModelUnavailableError("AI model inference failed.")

        predicted_class = pred_results["class"]
        confidence = pred_results["confidence"]
        status_message = pred_results["status_message"]

        if predicted_class == "MOLD":
            freshness_score = 0.0
        elif predicted_class == "SPOILED":
            freshness_score = 15.0
        elif predicted_class == "BRUISED/DAMAGED":
            freshness_score = 55.0
            if roughness_idx > 0.4:
                freshness_score = float(max(55.0 - roughness_idx * 15.0, 30.0))
        elif predicted_class == "UNKNOWN":
            penalty = (browning_idx * 65.0) + (roughness_idx * 35.0)
            freshness_score = float(max(100.0 - penalty, 0.0))
        else:
            base = 95.0
            penalty = (browning_idx * 15.0) + (roughness_idx * 10.0)
            freshness_score = float(max(base - penalty, 0.0))

        mold_detected = False if is_rule_based else (predicted_class == "MOLD")
        bruising_detected = predicted_class == "BRUISED/DAMAGED" and roughness_idx > 0.4
        damage_detected = predicted_class == "BRUISED/DAMAGED" and not bruising_detected

        if is_rule_based:
            conf_out = None
            mold_conf = None
            bruising_conf = None
            damage_conf = None
        else:
            conf_out = round(confidence, 2) if confidence is not None else None
            mold_conf = round(confidence, 2) if (mold_detected and confidence is not None) else 0.0
            bruising_conf = round(confidence, 2) if (bruising_detected and confidence is not None) else 0.0
            damage_conf = round(confidence, 2) if (damage_detected and confidence is not None) else 0.0

        return {
            "freshness_score": round(freshness_score, 1),
            "color_degradation": round(browning_idx, 3),
            "texture_roughness": round(roughness_idx, 3),
            "mold_detected": mold_detected,
            "mold_confidence": mold_conf,
            "bruising_detected": bruising_detected,
            "bruising_confidence": bruising_conf,
            "damage_detected": damage_detected,
            "damage_confidence": damage_conf,
            "classification_label": predicted_class,
            "status_message": status_message,
            "confidence": conf_out,
            "is_rule_based_estimate": is_rule_based,
            "mold_detection_supported": not is_rule_based,
            "is_food_safety_check": not is_rule_based,
            "analysis_disclaimer": RULE_BASED_DISCLAIMER if is_rule_based else None,
            "model_version": "rule-based-cv" if is_rule_based else settings.MODEL_VERSION,
        }

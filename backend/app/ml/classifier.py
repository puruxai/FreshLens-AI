import json
import logging
import os
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
from PIL import Image

from app.core.config import settings

logger = logging.getLogger("freshlens.onnx_classifier")

IMAGENET_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
IMAGENET_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)
DEFAULT_CLASSES = ["FRESH", "SPOILED"]
DEFAULT_DATASET_NAME = "Fresh and Rotten Fruits Dataset"


def preprocess_for_onnx(image_path: str, resize_short: int = 256, crop_size: int = 224) -> np.ndarray:
    """
    Preprocesses an image identically to validation/test transforms:
    Resize(256) -> CenterCrop(224) -> RGB / 255.0 -> ImageNet mean/std normalization -> (1, 3, 224, 224) float32.
    """
    if not os.path.exists(image_path):
        raise FileNotFoundError(f"Image not found at path: {image_path}")

    with Image.open(image_path) as img:
        rgb = img.convert("RGB")
        w, h = rgb.size
        if w < 32 or h < 32:
            raise ValueError("Image dimensions are too small (must be at least 32x32).")

        if w < h:
            new_w = resize_short
            new_h = int(round(h * resize_short / w))
        else:
            new_h = resize_short
            new_w = int(round(w * resize_short / h))

        resized = rgb.resize((new_w, new_h), Image.Resampling.BILINEAR)
        left = (new_w - crop_size) // 2
        top = (new_h - crop_size) // 2
        cropped = resized.crop((left, top, left + crop_size, top + crop_size))

        arr = np.asarray(cropped, dtype=np.float32) / 255.0
        arr = (arr - IMAGENET_MEAN) / IMAGENET_STD
        arr = arr.transpose(2, 0, 1)
        return np.expand_dims(arr, axis=0).astype(np.float32)


def _softmax(logits: np.ndarray) -> np.ndarray:
    shifted = logits - np.max(logits, axis=-1, keepdims=True)
    exps = np.exp(shifted)
    return exps / np.sum(exps, axis=-1, keepdims=True)


class ONNXFreshnessClassifier:
    """
    Process-singleton ONNX Runtime classifier for produce freshness (FRESH vs SPOILED).
    """

    def __init__(
        self,
        model_path: Optional[str] = None,
        labels_path: Optional[str] = None,
        model_card_path: Optional[str] = None,
    ) -> None:
        self.model_path = model_path or settings.ONNX_MODEL_PATH
        self.labels_path = labels_path or settings.ONNX_LABELS_PATH
        self.model_card_path = model_card_path or settings.ONNX_MODEL_CARD_PATH
        self.session: Any = None
        self.input_name: str = "input"
        self.classes: List[str] = list(DEFAULT_CLASSES)
        self.backbone: str = "unknown"
        self.dataset_name: str = DEFAULT_DATASET_NAME
        self.threshold: float = float(settings.MODEL_CONFIDENCE_THRESHOLD)
        self.max_entropy: float = float(settings.MODEL_MAX_ENTROPY)
        self.temperature: float = 1.0
        self._loaded: bool = False

    def load(self) -> None:
        if self._loaded:
            return
        if not os.path.exists(self.model_path):
            raise FileNotFoundError(f"ONNX model not found at '{self.model_path}'")

        import onnxruntime as ort

        self.session = ort.InferenceSession(
            self.model_path,
            providers=["CPUExecutionProvider"],
        )
        self.input_name = self.session.get_inputs()[0].name

        if self.labels_path and os.path.exists(self.labels_path):
            with open(self.labels_path, "r", encoding="utf-8") as f:
                labels_data = json.load(f)
            if isinstance(labels_data.get("classes"), list) and labels_data["classes"]:
                self.classes = [str(c) for c in labels_data["classes"]]

        if self.model_card_path and os.path.exists(self.model_card_path):
            with open(self.model_card_path, "r", encoding="utf-8") as f:
                card = json.load(f)
            self.backbone = str(card.get("backbone") or self.backbone)
            self.dataset_name = str(card.get("dataset_name") or DEFAULT_DATASET_NAME)
            if card.get("confidence_threshold") is not None:
                self.threshold = max(float(settings.MODEL_CONFIDENCE_THRESHOLD), float(card["confidence_threshold"]))
            elif card.get("threshold") is not None:
                self.threshold = max(float(settings.MODEL_CONFIDENCE_THRESHOLD), float(card["threshold"]))
            if card.get("max_entropy") is not None:
                self.max_entropy = float(card["max_entropy"])
            if card.get("temperature") is not None:
                self.temperature = max(float(card["temperature"]), 1e-6)

        self._loaded = True
        logger.info(
            "Loaded ONNX freshness classifier from %s (backbone=%s, threshold=%.2f)",
            self.model_path,
            self.backbone,
            self.threshold,
        )

    def predict(self, image_path: str) -> Dict[str, Any]:
        self.load()
        tensor = preprocess_for_onnx(image_path)
        outputs = self.session.run(None, {self.input_name: tensor})
        logits = np.asarray(outputs[0], dtype=np.float32)
        if logits.ndim == 2:
            logits = logits[0]
        scaled_logits = logits / np.float32(self.temperature)
        probs = _softmax(scaled_logits)

        prob_map = {
            self.classes[i] if i < len(self.classes) else f"CLASS_{i}": float(probs[i])
            for i in range(len(probs))
        }
        top_idx = int(np.argmax(probs))
        top_label = self.classes[top_idx] if top_idx < len(self.classes) else "Unsure"
        confidence = float(probs[top_idx])
        entropy = float(-np.sum(probs * np.log(np.clip(probs, 1e-12, 1.0))))

        return {
            "label": top_label,
            "confidence": confidence,
            "entropy": entropy,
            "max_entropy": self.max_entropy,
            "temperature": self.temperature,
            "probabilities": prob_map,
            "backbone": self.backbone,
            "dataset_name": self.dataset_name,
            "threshold": self.threshold,
        }


_CLASSIFIER_CACHE: Dict[Tuple[str, str, str], ONNXFreshnessClassifier] = {}


def get_onnx_classifier(
    model_path: Optional[str] = None,
    labels_path: Optional[str] = None,
    model_card_path: Optional[str] = None,
) -> ONNXFreshnessClassifier:
    m_path = model_path or settings.ONNX_MODEL_PATH
    l_path = labels_path or settings.ONNX_LABELS_PATH
    c_path = model_card_path or settings.ONNX_MODEL_CARD_PATH
    key = (m_path, l_path, c_path)
    if key not in _CLASSIFIER_CACHE:
        clf = ONNXFreshnessClassifier(m_path, l_path, c_path)
        clf.load()
        _CLASSIFIER_CACHE[key] = clf
    return _CLASSIFIER_CACHE[key]

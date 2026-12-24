import base64
import json
from pathlib import Path
from unittest.mock import patch

import numpy as np
import pytest
from PIL import Image

from app.ml.classifier import ONNXFreshnessClassifier, preprocess_for_onnx
from app.modules.image_analysis.cv_pipeline import FoodFreshnessModel

FIXTURES_DIR = Path(__file__).resolve().parent / "fixtures"

# Minimal 2-class ONNX model (GlobalAveragePool -> Squeeze -> MatMul) exported with opset 17:
# Green-dominant inputs -> FRESH (index 0); red/brown-dominant inputs -> SPOILED (index 1).
_TINY_ONNX_B64 = (
    "CAg62wEKIAoFaW5wdXQSBHBvb2wiEUdsb2JhbEF2ZXJhZ2VQb29sCiEKBHBvb2wSA3ZlYyIH"
    "RmxhdHRlbioLCgRheGlzGAGgAQIKGAoDdmVjCgFXEgZsb2dpdHMiBk1hdE11bBIOdGlueV9m"
    "cmVzaG5lc3MqIwgDCAIQAUIBV0oYAACgwAAAoEAAAABBAAAAwQAAAMAAAABAWiYKBWlucHV0"
    "Eh0KGwgBEhcKBxIFYmF0Y2gKAggDCgMI4AEKAwjgAWIdCgZsb2dpdHMSEwoRCAESDQoHEgVi"
    "YXRjaAoCCAJCBAoAEBE="
)


def _write_test_onnx_bundle(
    tmp_path: Path,
    threshold: float = 0.60,
    temperature: float = 1.0,
) -> tuple[Path, Path, Path]:
    model_path = tmp_path / "freshness.onnx"
    labels_path = tmp_path / "labels.json"
    card_path = tmp_path / "model_card.json"

    model_path.write_bytes(base64.b64decode(_TINY_ONNX_B64))
    labels_path.write_text(
        json.dumps({"classes": ["FRESH", "SPOILED"]}),
        encoding="utf-8",
    )
    card_path.write_text(
        json.dumps(
            {
                "backbone": "mobilenet_v3_small",
                "dataset_name": "Fresh and Rotten Fruits Dataset",
                "confidence_threshold": threshold,
                "temperature": temperature,
            }
        ),
        encoding="utf-8",
    )
    return model_path, labels_path, card_path


def test_preprocess_for_onnx_shape_and_range():
    fresh_img = FIXTURES_DIR / "fresh_green.png"
    assert fresh_img.exists()
    assert fresh_img.stat().st_size < 100 * 1024

    arr = preprocess_for_onnx(str(fresh_img))
    assert arr.shape == (1, 3, 224, 224)
    assert arr.dtype == np.float32
    assert np.isfinite(arr).all()
    # ImageNet-normalized values stay within roughly [-3.0, 3.0]
    assert float(arr.min()) >= -3.0
    assert float(arr.max()) <= 3.0


def test_onnx_classifier_probabilities_and_labels(tmp_path: Path):
    model_path, labels_path, card_path = _write_test_onnx_bundle(tmp_path)
    clf = ONNXFreshnessClassifier(
        model_path=str(model_path),
        labels_path=str(labels_path),
        model_card_path=str(card_path),
    )

    fresh_pred = clf.predict(str(FIXTURES_DIR / "fresh_green.png"))
    spoiled_pred = clf.predict(str(FIXTURES_DIR / "spoiled_brown.png"))

    assert fresh_pred["label"] == "FRESH"
    assert spoiled_pred["label"] == "SPOILED"
    assert pytest.approx(sum(fresh_pred["probabilities"].values()), abs=1e-5) == 1.0
    assert pytest.approx(sum(spoiled_pred["probabilities"].values()), abs=1e-5) == 1.0
    assert 0.0 <= fresh_pred["confidence"] <= 1.0
    assert fresh_pred["entropy"] <= fresh_pred["max_entropy"]
    assert fresh_pred["backbone"] == "mobilenet_v3_small"
    assert fresh_pred["dataset_name"] == "Fresh and Rotten Fruits Dataset"


def test_cv_pipeline_low_entropy_returns_label(tmp_path: Path):
    model_path, labels_path, card_path = _write_test_onnx_bundle(tmp_path)
    with (
        patch("app.modules.image_analysis.cv_pipeline.settings.DEMO_MODE", False),
        patch("app.modules.image_analysis.cv_pipeline.settings.MODEL_ENABLED", True),
        patch("app.modules.image_analysis.cv_pipeline.settings.ONNX_MODEL_PATH", str(model_path)),
        patch("app.core.config.settings.ONNX_LABELS_PATH", str(labels_path)),
        patch("app.core.config.settings.ONNX_MODEL_CARD_PATH", str(card_path)),
    ):
        pipeline = FoodFreshnessModel(model_path=str(model_path))
        res = pipeline.analyze_image(str(FIXTURES_DIR / "fresh_green.png"))

    assert res["classification_label"] == "FRESH"
    assert isinstance(res["confidence"], float)
    assert res["confidence"] >= 0.85
    assert res["is_rule_based_estimate"] is False
    assert res["mold_detected"] is False
    assert res["methodology"] == "Image classifier (mobilenet_v3_small, ONNX), trained on Fresh and Rotten Fruits Dataset"


def test_cv_pipeline_missing_model_falls_back_to_rule_based(tmp_path: Path):
    missing_path = tmp_path / "does_not_exist.onnx"
    with (
        patch("app.modules.image_analysis.cv_pipeline.settings.DEMO_MODE", False),
        patch("app.modules.image_analysis.cv_pipeline.settings.MODEL_ENABLED", True),
        patch("app.modules.image_analysis.cv_pipeline.settings.ONNX_MODEL_PATH", str(missing_path)),
    ):
        pipeline = FoodFreshnessModel(model_path=str(missing_path))
        res = pipeline.analyze_image(str(FIXTURES_DIR / "fresh_green.png"))

    assert res["is_rule_based_estimate"] is True
    assert res["confidence"] is None
    assert res["methodology"] == "Rule-based estimate"
    assert "Image classifier" not in res["methodology"]
    assert res["mold_detected"] is False


def test_cv_pipeline_low_confidence_returns_unsure(tmp_path: Path):
    # High threshold (0.9999) + neutral gray image forces confidence < threshold -> "Unsure"
    model_path, labels_path, card_path = _write_test_onnx_bundle(tmp_path, threshold=0.9999)
    gray_img = tmp_path / "unclear_gray.png"
    Image.new("RGB", (260, 260), (128, 128, 128)).save(gray_img)

    with (
        patch("app.modules.image_analysis.cv_pipeline.settings.DEMO_MODE", False),
        patch("app.modules.image_analysis.cv_pipeline.settings.MODEL_ENABLED", True),
        patch("app.modules.image_analysis.cv_pipeline.settings.ONNX_MODEL_PATH", str(model_path)),
        patch("app.core.config.settings.ONNX_LABELS_PATH", str(labels_path)),
        patch("app.core.config.settings.ONNX_MODEL_CARD_PATH", str(card_path)),
    ):
        pipeline = FoodFreshnessModel(model_path=str(model_path))
        res = pipeline.analyze_image(str(gray_img))

    assert res["classification_label"] == "Unsure"
    assert "Retake it in daylight on a plain background" in res["status_message"]
    assert res["mold_detected"] is False
    assert res["is_rule_based_estimate"] is False
    assert res["methodology"] == "Image classifier (mobilenet_v3_small, ONNX), trained on Fresh and Rotten Fruits Dataset"


def test_real_onnx_model_fixtures_and_unsure(tmp_path: Path):
    real_model = Path("app/ml/models/freshness.onnx")
    if not real_model.exists():
        pytest.skip("Real ONNX model not present")

    gray_img = tmp_path / "blank_gray.png"
    Image.new("RGB", (128, 128), (128, 128, 128)).save(gray_img)

    with (
        patch("app.modules.image_analysis.cv_pipeline.settings.DEMO_MODE", False),
        patch("app.modules.image_analysis.cv_pipeline.settings.MODEL_ENABLED", True),
    ):
        pipeline = FoodFreshnessModel()
        fresh_res = pipeline.analyze_image(str(FIXTURES_DIR / "fresh_green.png"))
        spoiled_res = pipeline.analyze_image(str(FIXTURES_DIR / "spoiled_brown.png"))
        gray_res = pipeline.analyze_image(str(gray_img))

    assert fresh_res["classification_label"] == "Unsure"
    assert "Retake it in daylight on a plain background" in fresh_res["status_message"]
    assert fresh_res["methodology"] == "Image classifier (efficientnet_b0, ONNX), trained on Fresh and Rotten Fruits Dataset"
    assert fresh_res["freshness_score"] is None
    assert fresh_res["color_degradation"] is None
    assert fresh_res["texture_roughness"] is None
    assert spoiled_res["classification_label"] == "Unsure"
    assert spoiled_res["methodology"] == "Image classifier (efficientnet_b0, ONNX), trained on Fresh and Rotten Fruits Dataset"
    assert gray_res["classification_label"] == "Unsure"
    assert "Retake it in daylight on a plain background" in gray_res["status_message"]


def test_onnx_temperature_scaling_shifts_softmax_and_entropy(tmp_path: Path):
    t1_dir = tmp_path / "t1"
    t1_dir.mkdir(exist_ok=True)
    m1, l1, c1 = _write_test_onnx_bundle(t1_dir, temperature=1.0)

    t_high_dir = tmp_path / "t_high"
    t_high_dir.mkdir(exist_ok=True)
    m2, l2, c2 = _write_test_onnx_bundle(t_high_dir, temperature=5.0)

    clf_t1 = ONNXFreshnessClassifier(str(m1), str(l1), str(c1))
    clf_t5 = ONNXFreshnessClassifier(str(m2), str(l2), str(c2))

    res_t1 = clf_t1.predict(str(FIXTURES_DIR / "fresh_green.png"))
    res_t5 = clf_t5.predict(str(FIXTURES_DIR / "fresh_green.png"))

    assert res_t1["temperature"] == 1.0
    assert res_t5["temperature"] == 5.0
    assert res_t5["confidence"] < res_t1["confidence"]
    assert res_t5["entropy"] > res_t1["entropy"]


@pytest.mark.asyncio
async def test_scan_endpoint_onnx_omits_cv_scores(client, tmp_path: Path):
    from app.modules.image_analysis import router as ia_router

    await client.post(
        "/api/v1/auth/register",
        json={"email": "onnx_scan@example.com", "password": "pass123", "full_name": "ONNX Scan"},
    )
    res_tok = await client.post(
        "/api/v1/auth/token",
        data={"username": "onnx_scan@example.com", "password": "pass123"},
    )
    headers = {"Authorization": f"Bearer {res_tok.json()['access_token']}"}

    model_path, labels_path, card_path = _write_test_onnx_bundle(tmp_path)
    with (
        patch("app.modules.image_analysis.cv_pipeline.settings.DEMO_MODE", False),
        patch("app.modules.image_analysis.cv_pipeline.settings.MODEL_ENABLED", True),
        patch("app.modules.image_analysis.cv_pipeline.settings.ONNX_MODEL_PATH", str(model_path)),
        patch("app.core.config.settings.ONNX_LABELS_PATH", str(labels_path)),
        patch("app.core.config.settings.ONNX_MODEL_CARD_PATH", str(card_path)),
    ):
        real_pipeline = FoodFreshnessModel(model_path=str(model_path))
        with patch.object(ia_router.model_pipeline, "analyze_image", side_effect=real_pipeline.analyze_image):
            img_bytes = (FIXTURES_DIR / "fresh_green.png").read_bytes()
            scan_res = await client.post(
                "/api/v1/image-analysis/scan",
                headers=headers,
                files={"file": ("fresh_green.png", img_bytes, "image/png")},
            )

    assert scan_res.status_code == 200, scan_res.text
    body = scan_res.json()
    assert body["classification_label"] == "FRESH"
    assert body["is_rule_based_estimate"] is False
    assert body["freshness_score"] is None
    assert body["color_degradation"] is None
    assert body["texture_roughness"] is None
    assert body["methodology"].startswith("Image classifier")

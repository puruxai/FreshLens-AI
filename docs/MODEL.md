# Photo check and shelf-life estimation

This document describes how photo freshness checks, shelf-life estimates, and combined item scoring work in the codebase (`backend/app/modules/image_analysis/cv_pipeline.py`, `backend/app/modules/image_analysis/router.py`, `backend/app/modules/shelf_life/pipeline.py`, and `backend/app/modules/scoring/service.py`).

## What the photo check does today

In production (`DEMO_MODE=true`), no trained neural network weights are loaded. `FoodFreshnessModel.analyze_image` in `backend/app/modules/image_analysis/cv_pipeline.py` runs OpenCV color and texture rules:

- Converts the image to HSV and computes a browning ratio from brown vs. green pixels.
- Converts the image to grayscale and computes Laplacian variance to estimate surface roughness.
- Maps browning > 0.60 to `SPOILED` (score 15.0), roughness > 0.50 to `BRUISED/DAMAGED` (score 30.0 to 55.0), and otherwise `FRESH` (score 70.0 to 95.0).
- Returns `confidence: null` for all confidence fields, `is_rule_based_estimate: true`, `mold_detection_supported: false`, and `is_food_safety_check: false`.

The upload router (`backend/app/modules/image_analysis/router.py`) maps scores below 45.0 to `SPOILED`, scores below 75.0 to `WARNING` (shown in the UI as Use soon), and 75.0 or above to `FRESH`.

## What the photo check cannot do

- It cannot detect mold (`mold_detected` is forced to `false` in rule-based mode).
- It cannot judge food safety or replace a physical inspection.
- It cannot identify which food item is in the photo.

## Trained-weight code path

`backend/ml/inference/freshness_model.py` defines `FoodFreshnessCNN`, a three-block convolutional network outputting five classes (`FRESH`, `SPOILED`, `MOLD`, `BRUISED/DAMAGED`, `UNKNOWN` below `MODEL_CONFIDENCE_THRESHOLD` 0.60). When `DEMO_MODE=false`, `cv_pipeline.py` attempts to load weights from `MODEL_PATH` (`ml/models/freshness_model.pt`) and returns HTTP 503 if PyTorch or weights are missing.

No trained weights file (`freshness_model.pt` or `shelf_life_regressor.pt`) and no training dataset ship with this repository.

## Shelf-life estimation and scoring weights

`ShelfLifePredictorModel` in `backend/app/modules/shelf_life/pipeline.py` uses category baselines (ideal temperature, ideal humidity, base shelf life, and packaging, airflow, and light modifiers) scaled by visual freshness and elapsed storage days. When `DEMO_MODE=true` or `ml/models/shelf_life_regressor.pt` is absent, it returns `"Rule-based estimate"` as the methodology.

Combined item health scores in `backend/app/modules/scoring/service.py` (configured in `backend/app/core/config.py`) use four weights:

- Visual condition accounts for 40% (`FRESHNESS_VISUAL_WEIGHT = 0.40`).
- Storage compliance accounts for 25% (`FRESHNESS_STORAGE_WEIGHT = 0.25`).
- Shelf-life ratio accounts for 20% (`FRESHNESS_SHELF_WEIGHT = 0.20`).
- Product age accounts for 15% (`FRESHNESS_AGE_WEIGHT = 0.15`).

Both `scoring/service.py` and `shelf_life/pipeline.py` include a mold override that sets the combined score and remaining days to `0.0` when `mold_detected` is `true`. Because rule-based photo checks always return `mold_detected: false`, that override cannot trigger from a photo check in demo mode.

## Local evaluation script

To measure the rule-based photo check on your own labeled images, place `.jpg`, `.jpeg`, `.png`, or `.webp` files in `eval_images/fresh/` and `eval_images/spoiled/` and run:

```bash
cd backend
python scripts/evaluate_photo_check.py
```

The script calls `FoodFreshnessModel.analyze_image` and prints a confusion matrix, overall accuracy, and per-class recall. No benchmark numbers are published here because no labeled dataset is included yet.

## Limitations and next steps

1. Collect a labeled dataset of fresh, bruised, moldy, and spoiled food photos under varied lighting.
2. Run `backend/scripts/evaluate_photo_check.py` on a held-out set and record the rule-based baseline metrics here.
3. Train `FoodFreshnessCNN` with `backend/ml/training/train.py`, evaluate with `backend/ml/training/evaluate.py`, and publish held-out accuracy and per-class recall before enabling `DEMO_MODE=false`.
4. Replace the placeholder regression branch in `backend/app/modules/shelf_life/pipeline.py` with real model inference once a shelf-life dataset is available.

# Vision model

This document describes the image classification code in `backend/ml` and how `backend/app/modules/image_analysis/cv_pipeline.py` runs in demo mode versus trained-weight mode.

## Model architecture

`FoodFreshnessCNN` in `backend/ml/inference/freshness_model.py` defines a small convolutional network:

- Three convolution blocks (`3 -> 16`, `16 -> 32`, `32 -> 64` channels, `3x3` kernels with padding `1`, batch normalization, ReLU, and `2x2` max pooling on the first two blocks) followed by global average pooling.
- Two linear layers (`64 -> 32` with ReLU, then `32 -> 5` logits).

The five output classes are `FRESH`, `SPOILED`, `MOLD`, `BRUISED/DAMAGED`, and `UNKNOWN` (when max probability is below `MODEL_CONFIDENCE_THRESHOLD`, default `0.60`).

## Input preprocessing and validation

1. `validate_image_file` in `backend/app/modules/image_analysis/utils.py` checks extension, MIME type, 4 MB max size (`4194304` bytes), image header/pixel integrity with Pillow, and minimum `32x32` dimensions.
2. `preprocess_image` converts images to RGB, resizes to `224x224`, scales to `[0, 1]`, and applies ImageNet mean/std normalization into `(1, 3, 224, 224)`.

## Training and evaluation scripts

`backend/ml/training/train.py` and `backend/ml/training/evaluate.py` expect an ImageFolder directory with `train/` and `val/` subdirectories (`FRESH`, `SPOILED`, `MOLD`, `BRUISED_DAMAGED`) and save state-dict weights to `backend/ml/models/freshness_model.pt`.

## Limitations

- No trained weights file (`freshness_model.pt`) or labeled dataset is included in the repository.
- When `DEMO_MODE=true`, image analysis uses OpenCV HSV browning ratios and grayscale Laplacian variance thresholds only. It does not detect mold, omits confidence values (`null`), and is labeled as a rule-based estimate rather than a food safety check.
- When `DEMO_MODE=false` without PyTorch and valid weights installed, image analysis returns HTTP 503 (`Image analysis service is currently unavailable.`) on `/image-analysis/*` or marks inspections as needing manual review.

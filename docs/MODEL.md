# FreshLens Produce Freshness Model Card

This model card documents the trained `EfficientNet-B0` ONNX image classifier (`backend/app/ml/models/freshness.onnx`), its training and evaluation data, baselines, calibration, leave-one-produce-out (LOPO) generalization, and the rule-based fallback used when the ONNX model is disabled or unavailable.

## Intended use

The classifier predicts binary visual freshness (`FRESH` vs `SPOILED`) for single-item produce photos across 8 fruit types (`Apple`, `Banana`, `Grape`, `Guava`, `Jujube`, `Orange`, `Pomegranate`, `Strawberry`). It is designed as a decision-support signal inside the FreshLens consumer, retail, and inspection workflows (`backend/app/ml/classifier.py`, `backend/app/modules/image_analysis/cv_pipeline.py`).

When `DEMO_MODE=false` and `MODEL_ENABLED=true` and `backend/app/ml/models/freshness.onnx` is present, the API runs ONNX Runtime inference and returns `methodology: "Image classifier (efficientnet_b0, ONNX), trained on Fresh and Rotten Fruits Dataset"` along with the softmax confidence. If top-class probability falls below the configured confidence threshold, the API returns `classification_label: "Unsure"` and prompts the user to retake the photo in daylight on a plain background. When `DEMO_MODE=true`, `MODEL_ENABLED=false`, or the model file is missing, the API falls back to the OpenCV HSV/Laplacian rule-based estimate (`confidence: null`, `methodology: "Rule-based estimate"`).

## Out-of-scope use

- Food safety decisions: The model is not a food-safety test and must not be used to decide whether food is safe to eat or sell.
- Mold detection: The training dataset has only `Fresh` (`FRESH`) and `Rotten` (`SPOILED`) labels per fruit; `mold_detected` is always `false` from image classification.
- Unseen produce or multi-item scenes: Produce outside the 8 training fruits, cooked meals, packaged goods, and cluttered multi-item fridge photos are out of scope.
- Shelf-life day prediction: Remaining days are still estimated from category baselines and storage conditions in `backend/app/modules/shelf_life/pipeline.py`, not by a neural regressor.

## Data

- Dataset name: Fresh and Rotten Fruits Dataset for Machine-Based Evaluation of Fruit Quality (`Original Image.zip` only)
- Authors and year: Nusrat Sultana, Musfika Jahan, and Mohammad Shorif Uddin (2022)
- Repository and DOI: [Mendeley Data `bdd69gyhv8` V1](https://data.mendeley.com/datasets/bdd69gyhv8/1) (`10.17632/bdd69gyhv8.1`)
- Licence: CC BY 4.0 (full attribution in [NOTICE](../NOTICE))
- Total originals: 3,200 images (1,600 `FRESH`, 1,600 `SPOILED`, 0 corrupt skipped) — 400 images per fruit (200 `FRESH`, 200 `SPOILED`) across Apple, Banana, Grape, Guava, Jujube, Orange, Pomegranate, and Strawberry. `Augmented Image.zip` was excluded; all augmentation is applied online during training.
- Near-duplicate clustering: Images were grouped within `(produce_type, label)` using D4-canonical minimum `phash` (Hamming <= 4) and 8x8 D4 orientation-max `MobileNetV3-Small` cosine similarity (>= 0.95). Complete-linkage clustering was selected automatically after single-linkage exceeded the 1% cluster-size cap, producing 1,986 unique groups (753 multi-item groups, 1,214 redundant images; cluster sizes min=1, median=1, p95=3, max=14).
- Grouped stratified split (seed `42`): `train` = 2,242 (1,122 `FRESH`, 1,120 `SPOILED`), `val` = 477 (238 `FRESH`, 239 `SPOILED`), `test` = 481 (240 `FRESH`, 241 `SPOILED`).
- Leakage audit (`ml/DATA_AUDIT.md`, `ml/results/leakage_hist.png`, `ml/results/leakage_top12_pairs.png`): Using 8x8 D4 `MobileNetV3-Small` cosine similarity, `test` vs `train` had max=0.9948, mean=0.9456, median=0.9467, with 191 test images (39.71%) >= 0.95; `test` vs `val` had max=0.9919, mean=0.9226, median=0.9281, with 67 test images (13.93%) >= 0.95. This occurs because the dataset consists of studio-photographed specimens of the same 8 fruits and complete linkage intentionally caps cluster diameter rather than chaining distinct specimens into megaclusters.

## Model and training setup

Two ImageNet-pretrained backbones were trained on Kaggle GPU (`ml/train.py`, seed `42`) with online data augmentation (`RandomResizedCrop(224)`, `RandomHorizontalFlip`, `RandomRotation(15)`, `ColorJitter(0.2, 0.2, 0.2, 0.05)`, `GaussianBlur(3)`), inverse-frequency class weights, label smoothing `0.1`, `AdamW` (`weight_decay=1e-4`), and cosine annealing across two stages: Stage 1 (classifier head only, 5 epochs, `lr=1e-3`) and Stage 2 (classifier + last 3 feature blocks, up to 15 epochs, `lr=1e-4`, early stopping patience `4`).

| Backbone | Best epoch | Best val macro-F1 | Final epoch | Final val acc | Final val macro-F1 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `mobilenet_v3_small` | 10 | 0.98952 | 14 | 0.98742 | 0.98742 |
| `efficientnet_b0` | 16 | 0.99790 | 20 | 0.99371 | 0.99371 |

`efficientnet_b0` was selected for export (`ml/export_onnx.py`) to ONNX opset 17 (`backend/app/ml/models/freshness.onnx`, FP32, 15.288 MB, `parity_max_abs_diff_50_imgs=3.58e-06`). Dynamic INT8 quantization was evaluated (`4.354 MB`) and rejected because test accuracy dropped from `0.98129` (FP32) to `0.4948` (INT8).

## Results

### Public test split (`n=481`, `ml/results/metrics.json`)

| Model / Baseline | Accuracy | Macro Precision | Macro Recall | Macro F1 | ROC AUC | PR AUC |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `efficientnet_b0` (ONNX FP32) | 0.98129 | 0.98129 | 0.98129 | 0.98129 | 0.99765 | 0.99815 |
| OpenCV rule-based baseline | 0.50104 | 0.25052 | 0.50000 | 0.33380 | — | — |
| Majority class baseline (`FRESH`) | 0.49896 | 0.24948 | 0.50000 | 0.33287 | — | — |

Per-class test performance for `efficientnet_b0`:

| Class | Precision | Recall | F1 | Support |
| --- | ---: | ---: | ---: | ---: |
| `FRESH` | 0.97925 | 0.98333 | 0.98129 | 240 |
| `SPOILED` | 0.98333 | 0.97925 | 0.98129 | 241 |

### Calibration and confidence threshold

- Expected Calibration Error (10 bins): `ece = 0.0591` (`ml/results/reliability_diagram.png`).
- Validation-selected 90%-precision threshold (`ml/results/metrics.json`): `0.50` (`coverage = 1.0`, `accepted_count = 481`, `accepted_accuracy = 0.98129`). Because a 0.50 floor on 2-class softmax never rejects any prediction, `backend/app/ml/classifier.py` enforces `MODEL_CONFIDENCE_THRESHOLD` (`0.60` minimum) so low-confidence or blank images return `Unsure`.

### Leave-One-Produce-Out (LOPO) generalization (`mobilenet_v3_small`)

Each LOPO run trains on 7 fruits and evaluates on the held-out fruit's test split (`ml/results/lopo_*_metrics.json`):

| Held-out fruit | Test count | Accuracy | Macro F1 | ROC AUC | Threshold (90% val prec.) | Coverage | Accepted acc. |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `Apple` | 58 | 0.87931 | 0.87753 | 0.98930 | 0.50 | 1.00 | 0.87931 |
| `Banana` | 60 | 0.83333 | 0.82857 | 0.95667 | 0.50 | 1.00 | 0.83333 |
| `Strawberry` | 58 | 0.51724 | 0.34091 | 0.82143 | 0.50 | 1.00 | 0.51724 |

### External out-of-distribution test

Not yet run (`ml/results/metrics.json` reports `"status": "skipped"` because `ml/external_test/{fresh,spoiled}` has no phone photos yet).

## Failure cases with images

Evaluation artifacts in `ml/results/` document model errors and attribution:

- Confusion matrix: `ml/results/confusion_matrix.png`
- Reliability diagram: `ml/results/reliability_diagram.png`
- Most confident errors grid: `ml/results/most_confident_errors.png`
- Grad-CAM overlays: `ml/results/gradcam/correct_01.png` through `correct_08.png` and `ml/results/gradcam/wrong_01.png` through `wrong_08.png`
- Duplicate leakage audit plots: `ml/results/leakage_hist.png` and `ml/results/leakage_top12_pairs.png`

## Limitations

1. Studio dataset domain: The Mendeley dataset consists of controlled studio-photographed fruit specimens; real-world kitchen lighting, cluttered backgrounds, and partial occlusion can lower accuracy.
2. Unseen-fruit drop: LOPO evaluation shows strong transfer on Apple (`0.87931` acc) and Banana (`0.83333` acc) but sharp degradation on Strawberry (`0.51724` acc, `0.34091` macro-F1), confirming the model should only be relied upon for the 8 supported fruits.
3. No mold class: Binary `FRESH`/`SPOILED` labels cannot isolate mold.
4. No real-world phone benchmark yet: `ml/external_test/` awaits labeled phone photos before publishing out-of-distribution accuracy.

## How to reproduce

```bash
# 1. Install ML dependencies
pip install -r ml/requirements.txt

# 2. Download Original Image.zip, deduplicate, split (70/15/15), and audit leakage
python ml/download_data.py

# 3. Train backbones (or run ml/train_kaggle.ipynb / ml/train_colab.ipynb on GPU)
python ml/train.py --backbone mobilenet_v3_small
python ml/train.py --backbone efficientnet_b0

# 4. Evaluate best checkpoint, baselines, Grad-CAM, and LOPO
python ml/evaluate.py
python ml/train.py --backbone mobilenet_v3_small --lopo-fruit Apple
python ml/evaluate.py --lopo-fruit Apple

# 5. Export self-contained ONNX (opset 17)
python ml/export_onnx.py
```

## Next steps

1. Add labeled real-world phone photos to `ml/external_test/fresh/` and `ml/external_test/spoiled/` and run `python ml/evaluate.py` to measure out-of-distribution accuracy.
2. Expand training data beyond the 8 Mendeley fruits and add a dedicated mold class if mold detection is required.
3. Collect shelf-life ground truth to replace the rule-based days-left estimator in `backend/app/modules/shelf_life/pipeline.py`.

# FreshLens Produce Freshness Model Card

This model card documents the trained `EfficientNet-B0` ONNX image classifier (`backend/app/ml/models/freshness.onnx`), its strict deduplicated training and evaluation data, baselines, calibration, out-of-scope abstention, and leave-one-produce-out (LOPO) generalization.

## Intended use

The classifier predicts binary visual freshness (`FRESH` vs `SPOILED`) for single-item produce photos across 8 fruit types (`Apple`, `Banana`, `Grape`, `Guava`, `Jujube`, `Orange`, `Pomegranate`, `Strawberry`). The model is trained on 8 fruits on lab photos and does not generalise to unseen fruits or to phone photos.

When `DEMO_MODE=false` and `MODEL_ENABLED=true` and `backend/app/ml/models/freshness.onnx` is present, `backend/app/ml/classifier.py` runs ONNX Runtime inference and returns `methodology: "Image classifier (efficientnet_b0, ONNX), trained on Fresh and Rotten Fruits Dataset"` with softmax confidence and Shannon entropy. If `entropy > 0.5446` (`MODEL_MAX_ENTROPY`), the API returns `classification_label: "Unsure"` and prompts the user to retake the photo in daylight on a plain background. When `DEMO_MODE=true`, `MODEL_ENABLED=false`, or the model file is missing, the API falls back to OpenCV HSV/Laplacian rules (`confidence: null`, `methodology: "Rule-based estimate"`).

## Out-of-scope use

- Food safety decisions: The model is not a food-safety test and must not be used to decide whether food is safe to eat or sell.
- Mold detection: The training dataset has only `Fresh` (`FRESH`) and `Rotten` (`SPOILED`) labels per fruit; `mold_detected` is always `false` from image classification.
- Unseen produce, phone photos, or multi-item scenes: Produce outside the 8 training fruits, real-world kitchen/fridge phone photos, cooked meals, and packaged goods are out of scope. The phone-photo test (`ml/external_test/`) was not done.
- Shelf-life day prediction: Remaining days are estimated from category baselines and storage conditions in `backend/app/modules/shelf_life/pipeline.py`, not by a neural regressor.

## Data

- Dataset name: Fresh and Rotten Fruits Dataset for Machine-Based Evaluation of Fruit Quality (`Original Image.zip` only)
- Authors and year: Nusrat Sultana, Musfika Jahan, and Mohammad Shorif Uddin (2022)
- Repository and DOI: [Mendeley Data `bdd69gyhv8` V1](https://data.mendeley.com/datasets/bdd69gyhv8/1) (`10.17632/bdd69gyhv8.1`)
- Licence: CC BY 4.0 (full attribution in [NOTICE](../NOTICE))
- Total originals: 3,200 images (1,600 `FRESH`, 1,600 `SPOILED`, 0 corrupt skipped) — 400 images per fruit (200 `FRESH`, 200 `SPOILED`) across Apple, Banana, Grape, Guava, Jujube, Orange, Pomegranate, and Strawberry. `Augmented Image.zip` was excluded; all augmentation is applied online during training.
- Strict `0.90` connected-components clustering (`ml/download_data.py --strict-cc-threshold 0.90`): Images were grouped within `(produce_type, label)` using D4-canonical minimum `phash` (Hamming <= 4) and 8x8 D4 orientation-max `MobileNetV3-Small` cosine similarity (>= 0.90), with no cluster-size cap. This produced 83 unique groups (50 multi-item groups, 3,117 redundant images; cluster sizes min=1, median=3, p95=192, max=200) and a grouped stratified split (`seed=42`) of `train` = 3,061 (1,534 `FRESH`, 1,527 `SPOILED`), `val` = 88 (33 `FRESH`, 55 `SPOILED`), `test` = 51 (33 `FRESH`, 18 `SPOILED`).
- Leakage audit (`ml/DATA_AUDIT.md`, `ml/results/leakage_hist.png`, `ml/results/leakage_top12_pairs.png`): On the strict `0.90` split, `test` vs `train` had 0 images `>= 0.95` (0.00%, max=0.9226) and 10/51 images (19.61%) in `[0.90, 0.95)`; `test` vs `val` had 0 images `>= 0.90` (0.00%, max=0.8946).

## Model and training setup

`EfficientNet-B0` (ImageNet-pretrained) was trained on Kaggle GPU (`ml/train.py`, seed `42`) on the strict `0.90` connected-components split with online data augmentation (`RandomResizedCrop(224)`, `RandomHorizontalFlip`, `RandomRotation(15)`, `ColorJitter(0.2, 0.2, 0.2, 0.05)`, `GaussianBlur(3)`), inverse-frequency class weights, label smoothing `0.1`, `AdamW` (`weight_decay=1e-4`), and cosine annealing across Stage 1 (classifier head only, 5 epochs, `lr=1e-3`) and Stage 2 (last 3 feature blocks + classifier, `lr=1e-4`, early stopping patience `4`). Best validation macro-F1 was `0.88421` at epoch `1` (`ml/runs/20261224_041205_efficientnet_b0/metrics.json`; early stopping at epoch `6`, `val_acc=0.84091`, `val_macro_f1=0.83958`).

The best checkpoint was exported (`ml/export_onnx.py`) to self-contained ONNX opset 17 (`backend/app/ml/models/freshness.onnx`, FP32, `15.288 MB`, `parity_max_abs_diff_50_imgs=4.29e-06`). Dynamic INT8 quantization (`4.354 MB`) was rejected because strict test accuracy dropped from `0.94118` (FP32) to `0.64706` (INT8).

## Results

### Strict `0.90` split vs prior complete-linkage split, LOPO, and baselines

| Evaluation | Test n | Accuracy | 95% Wilson CI | Macro F1 | ROC AUC | PR AUC |
| --- | ---: | ---: | --- | ---: | ---: | ---: |
| `efficientnet_b0` strict `0.90` CC (exported) | 51 | 0.94118 | [0.84075, 0.97979] | 0.93475 | 0.97306 | 0.96508 |
| `efficientnet_b0` prior complete-linkage split | 481 | 0.98129 | [0.96483, 0.99013] | 0.98129 | 0.99765 | 0.99815 |
| LOPO `Apple` (`mobilenet_v3_small`) | 58 | 0.87931 | — | 0.87753 | 0.98930 | — |
| LOPO `Banana` (`mobilenet_v3_small`) | 60 | 0.83333 | — | 0.82857 | 0.95667 | — |
| LOPO `Strawberry` (`mobilenet_v3_small`) | 58 | 0.51724 | — | 0.34091 | 0.82143 | — |
| Majority baseline (`FRESH`, strict `0.90` test) | 51 | 0.64706 | [0.50986, 0.76366] | 0.39286 | — | — |
| OpenCV rule-based baseline (strict `0.90` test) | 51 | 0.35294 | [0.23634, 0.49014] | 0.26087 | — | — |

Switching from the leaky complete-linkage split (`472/481 = 0.98129`) to the strict `0.90` connected-components split (`48/51 = 0.94118`) reduced test accuracy by `-4.01` percentage points (`> 1.5` points).

Per-class test performance on the strict `0.90` split (`n=51`, `ml/results/metrics.json`):

| Class | Precision | Recall | F1 | Support |
| --- | ---: | ---: | ---: | ---: |
| `FRESH` | 0.94118 | 0.96970 | 0.95522 | 33 |
| `SPOILED` | 0.94118 | 0.88889 | 0.91429 | 18 |

### Calibration and out-of-scope abstention (`ml/results/ood_eval.json`)

- Expected Calibration Error (10 bins, strict `0.90` test): `ece = 0.2053` (`ml/results/reliability_diagram.png`).
- Out-of-scope test (`ml/ood_test/`, 100 non-produce images: 70 CIFAR-10, 10 blank, 10 noise, 10 solid-colour): `61 / 100 (61.0%)` were falsely accepted at `softmax >= 0.60`.
- Youden-J selected entropy abstention (`entropy <= 0.5446`, `MODEL_MAX_ENTROPY = 0.5446`): reduces OOD false accepts to `19 / 100 (19.0%)` while achieving `val` coverage `0.6143` (`293 / 477`) and accepted `val` accuracy `0.9966` (`youden_j = 0.4243`).

### External phone-photo test

The phone-photo test (`ml/external_test/`) was not done (`ml/results/metrics.json` reports `"status": "skipped"`).

## Failure cases with images

Evaluation artifacts in `ml/results/` document errors, attribution, and duplicate-pair audits:

- Confusion matrix: `ml/results/confusion_matrix.png`
- Reliability diagram: `ml/results/reliability_diagram.png`
- Most confident errors grid: `ml/results/most_confident_errors.png`
- Grad-CAM overlays: `ml/results/gradcam/correct_01.png` through `correct_08.png` and `ml/results/gradcam/wrong_01.png` through `wrong_08.png`
- Strict `0.90` leakage audit plots: `ml/results/leakage_hist.png` and `ml/results/leakage_top12_pairs.png`
- Visual inspection of 40 sampled prior-split pairs (`>= 0.95` similarity): `ml/results/leakage_review/grid_01.png` through `grid_04.png`

## Limitations

1. Prior split leakage: The prior complete-linkage split had `39.71%` (`191/481`) test-vs-train and `13.93%` (`67/481`) test-vs-val similarity `>= 0.95`, and `40 / 40` visually inspected pairs in `ml/results/leakage_review/grid_01..04.png` showed the same physical specimen across splits. Re-splitting with strict `0.90` connected components eliminated `>= 0.95` leakage (`0.00%`) at the cost of a smaller test set (`n=51`, wider 95% Wilson CI `[0.84075, 0.97979]`).
2. Narrow scope: The model is trained on 8 fruits on lab photos and does not generalise to unseen fruits or to phone photos. LOPO accuracy drops to `0.51724` (`0.34091` macro-F1) on held-out `Strawberry`.
3. Phone-photo test not done: `ml/external_test/` has no labeled phone photos yet, so real-world kitchen/fridge accuracy is unmeasured.
4. No mold class: Binary `FRESH`/`SPOILED` labels cannot detect mold.
5. Calibration and abstention trade-off: `ece = 0.2053` on the strict `0.90` split, and `entropy <= 0.5446` still falsely accepts `19 / 100` non-produce images.

## How to reproduce

```bash
# 1. Install ML dependencies
pip install -r ml/requirements.txt

# 2. Download Original Image.zip, run strict 0.90 connected-components split, and audit leakage
python ml/download_data.py --strict-cc-threshold 0.90

# 3. Train EfficientNet-B0 (or run ml/train_kaggle.ipynb on GPU)
python ml/train.py --backbone efficientnet_b0

# 4. Evaluate with 95% Wilson CIs & entropy abstention, and run OOD check
python ml/evaluate.py
python ml/build_ood_test.py

# 5. Export self-contained ONNX (opset 17)
python ml/export_onnx.py
```

## Next steps

1. Collect labeled real-world phone photos in `ml/external_test/fresh/` and `ml/external_test/spoiled/` and run `python ml/evaluate.py`.
2. Expand training data with diverse backgrounds and additional produce types, and add a dedicated mold class if mold detection is required.
3. Collect shelf-life ground truth to replace the rule-based days-left estimator in `backend/app/modules/shelf_life/pipeline.py`.

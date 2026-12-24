# FreshLens Produce Freshness Model Card

This model card documents the trained `EfficientNet-B0` ONNX image classifier (`backend/app/ml/models/freshness.onnx`), its 5-fold GroupKFold out-of-fold (OOF) evaluation across all 3,200 original images, temperature calibration, out-of-scope abstention, and leave-one-produce-out (LOPO) generalization.

## Intended use

The classifier predicts binary visual freshness (`FRESH` vs `SPOILED`) for single-item produce photos across 8 fruit types (`Apple`, `Banana`, `Grape`, `Guava`, `Jujube`, `Orange`, `Pomegranate`, `Strawberry`). The model is trained on 8 fruits on lab photos and does not generalise to unseen fruits or to phone photos.

When `DEMO_MODE=false` and `MODEL_ENABLED=true` and `backend/app/ml/models/freshness.onnx` is present, `backend/app/ml/classifier.py` divides raw ONNX logits by `temperature = 0.90857` before computing softmax confidence and Shannon entropy, and returns `methodology: "Image classifier (efficientnet_b0, ONNX), trained on Fresh and Rotten Fruits Dataset"`. If `entropy > 0.5411` (`MODEL_MAX_ENTROPY`), the API returns `classification_label: "Unsure"` and prompts the user to retake the photo in daylight on a plain background. When `DEMO_MODE=true`, `MODEL_ENABLED=false`, or the model file is missing, the API falls back to OpenCV HSV/Laplacian rules (`confidence: null`, `methodology: "Rule-based estimate"`).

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
- Strict `0.90` connected-components clustering (`ml/download_data.py --strict-cc-threshold 0.90`): Images were grouped within `(produce_type, label)` using D4-canonical minimum `phash` (Hamming <= 4) and 8x8 D4 orientation-max `MobileNetV3-Small` cosine similarity (>= 0.90), with no cluster-size cap. This produced 83 unique groups (50 multi-item groups, 3,117 redundant images; cluster sizes min=1, median=3, p95=192, max=200).
- Leakage audit (`ml/DATA_AUDIT.md`, `ml/results/leakage_hist.png`, `ml/results/leakage_top12_pairs.png`): On the strict `0.90` split (`train=3,061`, `val=88`, `test=51`), `test` vs `train` had 0 images `>= 0.95` (0.00%, max=0.9226) and 10/51 images (19.61%) in `[0.90, 0.95)`; `test` vs `val` had 0 images `>= 0.90` (0.00%, max=0.8946).

## Model and training setup

`EfficientNet-B0` (ImageNet-pretrained) was trained with 5-fold `StratifiedGroupKFold` (`ml/run_groupkfold.py`, `seed=42`) grouped by the 83 strict `0.90` `group_id` clusters across all 3,200 originals. Training used online augmentation (`RandomResizedCrop(224)`, `RandomHorizontalFlip`, `RandomRotation(15)`, `ColorJitter(0.2, 0.2, 0.2, 0.05)`, `GaussianBlur(3)`), inverse-frequency class weights, label smoothing `0.1`, `AdamW` (`weight_decay=1e-4`), and cosine annealing across Stage 1 (5 epochs, `lr=1e-3`) and Stage 2 (up to 15 epochs, `lr=1e-4`, early stopping patience `4`).

The exported model (`backend/app/ml/models/freshness.onnx`, `15.288 MB`, opset 17, `parity_max_abs_diff_50_imgs=4.05e-06`) is `fold_1` (`exported_from = "fold_1"` in `backend/app/ml/models/model_card.json`), NOT retrained on all 3,200 images. Because strict `0.90` connected components formed large 100-200 image clusters, `StratifiedGroupKFold` produced uneven fold sizes (`418`, `20`, `1,016`, `1,514`, and `232`): `fold_1` trained on `3,180` of the `3,200` images and held out `20` images (`16` `FreshPomegranate`, `2` `RottenApple`, `2` `RottenGrape`), so `fold_1`'s 20-image validation split is not evidence of quality and the 5-fold OOF accuracy (`0.7525`) is the headline estimate. The four live smoke-test images verify endpoint wiring only and are not an accuracy measurement.

## Results

### Headline 5-fold GroupKFold OOF (`n=3,200`, `ml/results/oof_metrics.json`) and secondary checks

| Evaluation | n | Accuracy | 95% CI | Macro F1 | ROC AUC |
| --- | ---: | ---: | --- | ---: | ---: |
| `efficientnet_b0` 5-fold GroupKFold OOF (headline) | 3,200 | 0.7525 | [0.64577, 0.85381] | 0.75225 [0.63569, 0.85059] | 0.83912 [0.73283, 0.93181] |
| `efficientnet_b0` strict `0.90` single split (secondary) | 51 | 0.94118 | [0.84075, 0.97979] | 0.93475 | 0.97306 |
| LOPO `Apple` (`mobilenet_v3_small`) | 58 | 0.87931 | — | 0.87753 | 0.98930 |
| LOPO `Banana` (`mobilenet_v3_small`) | 60 | 0.83333 | — | 0.82857 | 0.95667 |
| LOPO `Strawberry` (`mobilenet_v3_small`) | 58 | 0.51724 | — | 0.34091 | 0.82143 |

OOF 95% confidence intervals are 1,000-iteration cluster-bootstrap intervals over `group_id`. The secondary strict-split run (`n=51`, `ml/results/metrics.json`) also recorded `pr_auc = 0.96508`, `ece = 0.2053`, majority baseline `0.64706` (`macro_f1=0.39286`), and OpenCV rule-based baseline `0.35294` (`macro_f1=0.26087`).

Per-fruit 5-fold GroupKFold OOF accuracy (`ml/results/oof_metrics.json`):

| Produce | OOF Count | OOF Accuracy |
| --- | ---: | ---: |
| `Apple` | 400 | 0.8925 |
| `Banana` | 400 | 0.4350 |
| `Grape` | 400 | 0.7425 |
| `Guava` | 400 | 0.8875 |
| `Jujube` | 400 | 0.8250 |
| `Orange` | 400 | 0.8575 |
| `Pomegranate` | 400 | 0.6200 |
| `Strawberry` | 400 | 0.7600 |

### Calibration and uncontaminated OOD abstention (`ml/results/oof_metrics.json`, `ml/results/ood_eval.json`)

- Temperature scaling: `temperature = 0.90857` fitted on the 3,200 OOF logits; `ECE` before temperature scaling was `0.01111` and after temperature scaling was `0.01387`. Temperature scaling did not improve ECE (0.0111 to 0.0139). Applied in `backend/app/ml/classifier.py` before softmax and Shannon entropy.
- Out-of-scope test (`ml/ood_test/`, 100 non-produce images: 70 CIFAR-10, 10 blank, 10 noise, 10 solid-colour): `82 / 100 (82.0%)` were falsely accepted at `softmax >= 0.60`.
- Entropy abstention (`entropy <= 0.5411`, `MODEL_MAX_ENTROPY = 0.5411`): reduces OOD false accepts to `37 / 100 (37.0%, ood_false_accept_rate = 0.3700)` while achieving `oof_coverage = 0.5000` (`1,600 / 3,200`) and `oof_accepted_accuracy = 0.8775` (95% Wilson CI `[0.86052, 0.89267]`).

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

1. Prior split leakage: The earlier complete-linkage split (`2,242 / 477 / 481`, `0.98129` accuracy) had `39.71%` (`191/481`) test-vs-train and `13.93%` (`67/481`) test-vs-val similarity `>= 0.95`, and `40 / 40` visually inspected pairs in `ml/results/leakage_review/grid_01..04.png` showed the same physical specimen across splits. Under 5-fold GroupKFold OOF on the strict `0.90` clusters, overall accuracy is `0.7525` (`[0.64577, 0.85381]`) and `Banana` OOF accuracy is `0.4350`.
2. Narrow scope: The model is trained on 8 fruits on lab photos and does not generalise to unseen fruits or to phone photos. LOPO accuracy drops to `0.51724` (`0.34091` macro-F1) on held-out `Strawberry`.
3. Phone-photo test not done: `ml/external_test/` has no labeled phone photos yet, so real-world kitchen/fridge accuracy is unmeasured.
4. No mold class: Binary `FRESH`/`SPOILED` labels cannot detect mold.
5. Abstention trade-off: `entropy <= 0.5411` covers `50.0%` (`1,600 / 3,200`) of OOF lab images while still falsely accepting `37 / 100` non-produce images.

## How to reproduce

```bash
# 1. Install ML dependencies
pip install -r ml/requirements.txt

# 2. Download Original Image.zip, run strict 0.90 connected-components split, and audit leakage
python ml/download_data.py --strict-cc-threshold 0.90

# 3. Run 5-fold GroupKFold OOF training, temperature scaling, and best-fold ONNX export
python ml/run_groupkfold.py --backbone efficientnet_b0 --n-splits 5

# 4. Run OOD abstention check
python ml/build_ood_test.py
```

## Next steps

1. Collect labeled real-world phone photos in `ml/external_test/fresh/` and `ml/external_test/spoiled/` and run `python ml/evaluate.py`.
2. Collect more independent produce specimens (especially Banana and Pomegranate) with diverse backgrounds.
3. Add a dedicated mold class if mold detection is required, and collect shelf-life ground truth to replace the rule-based days-left estimator in `backend/app/modules/shelf_life/pipeline.py`.

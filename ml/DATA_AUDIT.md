# FreshLens Dataset Audit (Originals-Only)

- **Dataset Name**: Fresh and Rotten Fruits Dataset for Machine-Based Evaluation of Fruit Quality
- **URL**: https://data.mendeley.com/datasets/bdd69gyhv8/1 (DOI: `10.17632/bdd69gyhv8.1`)
- **Archive**: `Original Image.zip` ONLY (unauthenticated Mendeley Data; `Augmented Image.zip` excluded, online augmentation in `ml/train.py`)
- **License**: **CC BY 4.0**
- **Split seed**: `42` (70/15/15 grouped stratified split on originals)

## 1. Class Counts & Imbalance

- **Total valid original images**: 3,200 (corrupt/unreadable skipped: 0)
- **FRESH (0)**: 1,600 (50.00%)
- **SPOILED (1)**: 1,600 (50.00%)
- **Class imbalance ratio**: 1.00:1
- **Mold as a separate class?**: **No** — the dataset contains only `Fresh` (`FRESH`) and `Rotten` (`SPOILED`) folders per fruit. Any moldy produce is grouped under `SPOILED` without a dedicated `MOLD` label.

### Per-Produce Breakdown

| Produce | FRESH | SPOILED | Total |
|---|---:|---:|---:|
| Apple | 200 | 200 | 400 |
| Banana | 200 | 200 | 400 |
| Grape | 200 | 200 | 400 |
| Guava | 200 | 200 | 400 |
| Jujube | 200 | 200 | 400 |
| Orange | 200 | 200 | 400 |
| Pomegranate | 200 | 200 | 400 |
| Strawberry | 200 | 200 | 400 |

## 2. Near-Duplicate Clustering (complete-linkage, D4 canonical `phash` <= 4 or 8x8 D4 MobileNetV3 cosine >= 0.95)

- **Unique duplicate groups**: 1,986
- **Groups with >= 2 near-duplicates**: 753
- **Redundant near-duplicate images**: 1,214
- **Cluster size distribution**: min=1, median=1, p95=3, max=14 (<= 1% cap: 32)
- All near-duplicates within a cluster are assigned to the same split to prevent train/val/test leakage.

## 3. Split Summary (Originals-Only)

| Split | Total | FRESH | SPOILED |
|---|---:|---:|---:|
| train | 2,242 | 1,122 | 1,120 |
| val | 477 | 238 | 239 |
| test | 481 | 240 | 241 |

## 4. Leakage Audit (8x8 D4 Orientation-Max MobileNetV3 Cosine Similarity)

- **Visualizations**: `ml/results/leakage_hist.png` and `ml/results/leakage_top12_pairs.png`

### Test vs Train

- **Max orientation-max cosine similarity**: 0.9948
- **Mean / Median similarity**: 0.9456 / 0.9467
- **Test images >= 0.95**: 191 (39.71%)

| Cosine Similarity Bin | Test Image Count |
|---|---:|
| [0.00, 0.50) | 0 |
| [0.50, 0.60) | 0 |
| [0.60, 0.70) | 0 |
| [0.70, 0.80) | 0 |
| [0.80, 0.85) | 0 |
| [0.85, 0.90) | 17 |
| [0.90, 0.95) | 273 |
| [0.95, 1.00] | 191 |

### Test vs Val

- **Max orientation-max cosine similarity**: 0.9919
- **Mean / Median similarity**: 0.9226 / 0.9281
- **Test images >= 0.95**: 67 (13.93%)

| Cosine Similarity Bin | Test Image Count |
|---|---:|
| [0.00, 0.50) | 0 |
| [0.50, 0.60) | 0 |
| [0.60, 0.70) | 0 |
| [0.70, 0.80) | 2 |
| [0.80, 0.85) | 18 |
| [0.85, 0.90) | 64 |
| [0.90, 0.95) | 330 |
| [0.95, 1.00] | 67 |

## 5. Image Dimensions & Background / Lighting Notes

- **Width (px)**: min=251, median=2492, mean=2290.6, max=4160
- **Height (px)**: min=301, median=2330, mean=2136.0, max=4160
- **Mean luminance (0-255)**: mean=158.3, std=22.5
- **Bright/white-border heuristic** (>60% border pixels >235): 8.8% of images
- **Background & lighting caveats**: The dataset consists of controlled/lab-photographed fruit specimens. Real-world kitchen/fridge photos have cluttered backgrounds, mixed lighting, occlusion, and partial produce views; training applies online `RandomResizedCrop`, `ColorJitter`, `RandomRotation`, and `GaussianBlur`, and `ml/external_test/` is reserved for out-of-distribution real-world checks.

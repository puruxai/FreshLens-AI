# FreshLens Dataset Audit

- **Dataset Name**: Fresh and Rotten Fruits Dataset for Machine-Based Evaluation of Fruit Quality
- **URL**: https://data.mendeley.com/datasets/bdd69gyhv8/1 (DOI: `10.17632/bdd69gyhv8.1`)
- **Archives**: `Original Image.zip` / `Augmented Image.zip` (unauthenticated Mendeley Data)
- **License**: **CC BY 4.0**
- **Split seed**: `42` (augmented-only dataset present in raw_dir; 70/15/15 grouped stratified split)

## 1. Class Counts, Originals vs Augmented & Imbalance

- **Total valid images**: 12,335 (corrupt/unreadable skipped: 0)
- **Original images**: 0 | **Augmented images**: 12,335
- **Excluded augmented copies (from val/test clusters)**: 0
- **FRESH (0)**: 6,194 (50.21%)
- **SPOILED (1)**: 6,141 (49.79%)
- **Class imbalance ratio**: 1.01:1
- **Mold as a separate class?**: **No** — the dataset contains only `Fresh` (`FRESH`) and `Rotten` (`SPOILED`) folders per fruit. Any moldy produce is grouped under `SPOILED` without a dedicated `MOLD` label.
- **Filename relationship**: Files in `Augmented Image/` are sequentially numbered (`FreshOrange (1).jpg`, `FreshOrange (2).jpg`, ...) and do not encode source original IDs in filenames.

### Per-Produce Breakdown

| Produce | FRESH | SPOILED | Total |
|---|---:|---:|---:|
| Apple | 734 | 738 | 1,472 |
| Banana | 740 | 736 | 1,476 |
| Grape | 800 | 746 | 1,546 |
| Guava | 797 | 797 | 1,594 |
| Jujube | 793 | 793 | 1,586 |
| Orange | 796 | 796 | 1,592 |
| Pomegranate | 797 | 798 | 1,595 |
| Strawberry | 737 | 737 | 1,474 |

## 2. Near-Duplicate Clustering (D4 canonical `phash` <= 4 or MobileNetV3 cosine >= 0.95, per `(produce_type, label)`)

- **Unique duplicate groups**: 4,267
- **Groups with >= 2 near-duplicates**: 1,963
- **Redundant near-duplicate images**: 8,068
- **Largest duplicate cluster size**: 539
- All near-duplicates within a cluster are assigned to the same split to prevent train/val/test leakage.

## 3. Split Summary

| Split | Total | FRESH | SPOILED | Originals |
|---|---:|---:|---:|---:|
| train | 9,038 | 4,695 | 4,343 | 0 |
| val | 1,660 | 768 | 892 | 0 |
| test | 1,637 | 731 | 906 | 0 |

## 4. Test-vs-Train Leakage Audit (MobileNetV3-Small 576-d Cosine Similarity)

- **Max nearest-train cosine similarity**: 0.9500
- **Mean / Median nearest-train similarity**: 0.9261 / 0.9299
- **Test images with nearest-train similarity >= 0.95**: 0 (0.00%)
- **Visualizations**: `ml/results/leakage_hist.png` and `ml/results/leakage_top12_pairs.png`

| Cosine Similarity Bin | Test Image Count |
|---|---:|
| [0.00, 0.50) | 0 |
| [0.50, 0.60) | 0 |
| [0.60, 0.70) | 0 |
| [0.70, 0.80) | 1 |
| [0.80, 0.85) | 2 |
| [0.85, 0.90) | 147 |
| [0.90, 0.95) | 1,487 |
| [0.95, 1.00] | 0 |

## 5. Image Dimensions & Background / Lighting Notes

- **Width (px)**: min=1020, median=1020, mean=1020.0, max=1040
- **Height (px)**: min=780, median=1020, mean=1020.0, max=1020
- **Mean luminance (0-255)**: mean=140.9, std=24.2
- **Bright/white-border heuristic** (>60% border pixels >235): 0.0% of images
- **Background & lighting caveats**: The dataset consists of controlled/lab-photographed fruit specimens (plus augmented flips/rotations/brightness variants). Real-world kitchen/fridge photos have cluttered backgrounds, mixed lighting, occlusion, and partial produce views; training uses `RandomResizedCrop`, `ColorJitter`, `RandomRotation`, and `GaussianBlur` to improve robustness, and `ml/external_test/` is reserved for out-of-distribution real-world checks.

"""Evaluate the rule-based photo check against labeled local images.

Reads images from ``eval_images/fresh/`` and ``eval_images/spoiled/`` at the
repository root (or a custom directory via ``--dir``), runs the same
``FoodFreshnessModel.analyze_image`` pipeline used by the upload API, and
prints a confusion matrix, overall accuracy, and per-class recall.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path
from typing import Dict, List, Tuple

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent

if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("SECRET_KEY", "evaluation-only-local-key-not-used-for-auth-123456")
os.environ.setdefault("ENVIRONMENT", "development")
os.environ["DEMO_MODE"] = "true"

IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}


def collect_images(base_dir: Path) -> Tuple[List[Tuple[str, Path]], Dict[str, int]]:
    samples: List[Tuple[str, Path]] = []
    counts = {"fresh": 0, "spoiled": 0}

    for label in ("fresh", "spoiled"):
        folder = base_dir / label
        if not folder.is_dir():
            continue
        for path in sorted(folder.iterdir()):
            if path.is_file() and path.suffix.lower() in IMAGE_EXTENSIONS:
                samples.append((label, path))
                counts[label] += 1

    return samples, counts


def map_prediction_to_binary(result: dict) -> str:
    """Map pipeline output to binary fresh vs spoiled for evaluation."""
    label = str(result.get("classification_label", "")).upper()
    return "fresh" if label == "FRESH" else "spoiled"


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate rule-based photo check.")
    parser.add_argument(
        "--dir",
        type=Path,
        default=REPO_ROOT / "eval_images",
        help="Path to directory containing fresh/ and spoiled/ subfolders.",
    )
    args = parser.parse_args()

    eval_dir: Path = args.dir.resolve()
    if not eval_dir.is_dir():
        print(
            f"Evaluation folder not found: {eval_dir}\n"
            "Create fresh/ and spoiled/ subfolders and add labeled images first."
        )
        return 1

    samples, counts = collect_images(eval_dir)
    if not samples:
        print(
            f"No labeled images found in {eval_dir}/fresh/ or {eval_dir}/spoiled/.\n"
            "Add .jpg, .jpeg, .png, or .webp images to both folders and run again."
        )
        return 1

    from app.modules.image_analysis.cv_pipeline import FoodFreshnessModel

    pipeline = FoodFreshnessModel()

    # Confusion matrix: matrix[actual][predicted]
    matrix = {
        "fresh": {"fresh": 0, "spoiled": 0},
        "spoiled": {"fresh": 0, "spoiled": 0},
    }
    errors = 0

    for actual_label, image_path in samples:
        try:
            result = pipeline.analyze_image(str(image_path))
            predicted_label = map_prediction_to_binary(result)
            matrix[actual_label][predicted_label] += 1
        except Exception as exc:
            errors += 1
            print(f"Skipped {image_path.name}: {exc}", file=sys.stderr)

    evaluated = sum(matrix[a][p] for a in ("fresh", "spoiled") for p in ("fresh", "spoiled"))
    if evaluated == 0:
        print("No images could be evaluated.")
        return 1

    correct = matrix["fresh"]["fresh"] + matrix["spoiled"]["spoiled"]
    accuracy = correct / evaluated

    fresh_total = matrix["fresh"]["fresh"] + matrix["fresh"]["spoiled"]
    spoiled_total = matrix["spoiled"]["fresh"] + matrix["spoiled"]["spoiled"]
    fresh_recall = (matrix["fresh"]["fresh"] / fresh_total) if fresh_total else 0.0
    spoiled_recall = (matrix["spoiled"]["spoiled"] / spoiled_total) if spoiled_total else 0.0

    print(f"Evaluated {evaluated} images (fresh: {counts['fresh']}, spoiled: {counts['spoiled']}, errors: {errors})")
    print("Note: BRUISED/DAMAGED and SPOILED predictions are grouped as 'spoiled'.")
    print()
    print("Confusion matrix (rows = actual, cols = predicted):")
    print(f"               pred_fresh  pred_spoiled")
    print(f"actual_fresh   {matrix['fresh']['fresh']:<10d}  {matrix['fresh']['spoiled']:<12d}")
    print(f"actual_spoiled {matrix['spoiled']['fresh']:<10d}  {matrix['spoiled']['spoiled']:<12d}")
    print()
    print(f"Accuracy:       {accuracy:.4f} ({correct}/{evaluated})")
    print(f"Fresh recall:   {fresh_recall:.4f} ({matrix['fresh']['fresh']}/{fresh_total})")
    print(f"Spoiled recall: {spoiled_recall:.4f} ({matrix['spoiled']['spoiled']}/{spoiled_total})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

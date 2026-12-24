import argparse
import json
import os
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import onnxruntime as ort
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent
OOD_DIR = REPO_ROOT / "ml" / "ood_test"
CIFAR_CACHE_DIR = REPO_ROOT / "ml" / "data" / "cifar10_cache"
VAL_SPLIT_PATH = REPO_ROOT / "ml" / "splits" / "val.txt"
DEFAULT_ONNX_PATH = REPO_ROOT / "backend" / "app" / "ml" / "models" / "freshness.onnx"
DEFAULT_OUTPUT_JSON = REPO_ROOT / "ml" / "results" / "ood_eval.json"

ALLOWED_CIFAR_CLASSES = [
    "airplane",
    "automobile",
    "bird",
    "cat",
    "deer",
    "dog",
    "ship",
    "truck",
]

IMAGENET_MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
IMAGENET_STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)


def preprocess_image_np(image_path: Path, resize_short: int = 256, crop_size: int = 224) -> np.ndarray:
    with Image.open(image_path) as img:
        rgb = img.convert("RGB")
        w, h = rgb.size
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


def build_ood_images(seed: int = 42, force: bool = False) -> List[Tuple[Path, str]]:
    OOD_DIR.mkdir(parents=True, exist_ok=True)
    manifest_path = OOD_DIR / "manifest.json"
    if manifest_path.exists() and not force:
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
        entries = [(REPO_ROOT / item["rel_path"], item["group"]) for item in data]
        if len(entries) == 100 and all(p.exists() for p, _ in entries):
            return entries

    # Clear old generated pngs if rebuilding
    for old_png in OOD_DIR.glob("*.png"):
        old_png.unlink()

    rng = np.random.default_rng(seed)
    entries: List[Tuple[Path, str]] = []

    # 1. 70 CIFAR-10 images from non-produce classes, resized to 224x224
    from torchvision.datasets import CIFAR10

    CIFAR_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    ds = CIFAR10(root=str(CIFAR_CACHE_DIR), train=False, download=True)
    allowed_ids = {ds.class_to_idx[name]: name for name in ALLOWED_CIFAR_CLASSES}
    candidates = [idx for idx, (_, target) in enumerate(ds) if target in allowed_ids]
    chosen = rng.choice(candidates, size=70, replace=False)

    for i, idx in enumerate(chosen):
        img, target = ds[int(idx)]
        cls_name = allowed_ids[target]
        resized = img.resize((224, 224), Image.Resampling.BILINEAR)
        out_path = OOD_DIR / f"cifar_{i:02d}_{cls_name}.png"
        resized.save(out_path)
        entries.append((out_path, f"cifar10:{cls_name}"))

    # 2. 10 blank images (white, black, gray shades)
    blank_shades = [
        (255, 255, 255),
        (0, 0, 0),
        (128, 128, 128),
        (240, 240, 240),
        (210, 210, 210),
        (180, 180, 180),
        (150, 150, 150),
        (100, 100, 100),
        (60, 60, 60),
        (25, 25, 25),
    ]
    for i, rgb in enumerate(blank_shades):
        out_path = OOD_DIR / f"blank_{i:02d}.png"
        Image.new("RGB", (224, 224), rgb).save(out_path)
        entries.append((out_path, "blank"))

    # 3. 10 random Gaussian/uniform noise images
    for i in range(10):
        if i < 5:
            arr = rng.normal(loc=127.5, scale=45.0, size=(224, 224, 3))
            arr = np.clip(arr, 0, 255).astype(np.uint8)
        else:
            arr = rng.integers(0, 256, size=(224, 224, 3), dtype=np.uint8)
        out_path = OOD_DIR / f"noise_{i:02d}.png"
        Image.fromarray(arr, mode="RGB").save(out_path)
        entries.append((out_path, "noise"))

    # 4. 10 solid-colour images (green, brown, red, blue, yellow, etc.)
    solid_colors = [
        ("green", (34, 177, 76)),
        ("dark_green", (18, 110, 42)),
        ("brown", (145, 72, 35)),
        ("dark_brown", (92, 51, 23)),
        ("red", (215, 40, 40)),
        ("blue", (35, 95, 210)),
        ("yellow", (245, 215, 40)),
        ("orange", (235, 130, 25)),
        ("purple", (135, 50, 165)),
        ("teal", (30, 160, 165)),
    ]
    for i, (cname, rgb) in enumerate(solid_colors):
        out_path = OOD_DIR / f"solid_{i:02d}_{cname}.png"
        Image.new("RGB", (224, 224), rgb).save(out_path)
        entries.append((out_path, f"solid:{cname}"))

    manifest_payload = [
        {"rel_path": p.relative_to(REPO_ROOT).as_posix(), "group": grp}
        for p, grp in entries
    ]
    manifest_path.write_text(json.dumps(manifest_payload, indent=2), encoding="utf-8")
    return entries


def run_onnx_scores(
    session: ort.InferenceSession,
    input_name: str,
    image_paths: List[Path],
) -> Dict[str, np.ndarray]:
    logits_list: List[np.ndarray] = []
    for p in image_paths:
        arr = preprocess_image_np(p)
        out = session.run(None, {input_name: arr})[0]
        logits_list.append(np.asarray(out[0], dtype=np.float64))
    logits = np.stack(logits_list, axis=0)  # (N, 2)
    shifted = logits - np.max(logits, axis=1, keepdims=True)
    exps = np.exp(shifted)
    probs = exps / np.sum(exps, axis=1, keepdims=True)
    max_prob = np.max(probs, axis=1)
    pred_idx = np.argmax(probs, axis=1)
    max_logit = np.max(logits, axis=1)
    # Energy score: -T * logsumexp(logits / T), T=1. Lower energy = more in-distribution.
    # Negated energy (-energy = logsumexp(logits)) is higher for in-distribution.
    logsumexp = np.max(logits, axis=1) + np.log(np.sum(np.exp(shifted), axis=1))
    energy = -logsumexp
    # Shannon entropy of softmax probabilities (nats): lower = more confident
    entropy = -np.sum(probs * np.log(np.clip(probs, 1e-12, 1.0)), axis=1)
    return {
        "logits": logits,
        "probs": probs,
        "pred_idx": pred_idx,
        "max_prob": max_prob,
        "max_logit": max_logit,
        "energy": energy,
        "neg_energy": logsumexp,
        "entropy": entropy,
    }


def load_val_split(val_path: Path) -> List[Tuple[Path, int]]:
    samples: List[Tuple[Path, int]] = []
    if not val_path.exists():
        return samples
    for line in val_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        parts = line.split("\t")
        if parts[0] == "rel_path" or parts[1] == "label":
            continue
        rel_or_abs = Path(parts[0])
        img_path = rel_or_abs if rel_or_abs.is_absolute() else (REPO_ROOT / rel_or_abs)
        if not img_path.exists():
            # Fallback if path is relative to ml/data/raw
            alt = REPO_ROOT / "ml" / "data" / "raw" / rel_or_abs
            if alt.exists():
                img_path = alt
        label = int(parts[1])
        if img_path.exists():
            samples.append((img_path, label))
    return samples


def sweep_rules(
    val_scores: Dict[str, np.ndarray],
    val_labels: np.ndarray,
    ood_scores: Dict[str, np.ndarray],
) -> Dict[str, Any]:
    val_correct = val_scores["pred_idx"] == val_labels
    n_val = len(val_labels)
    n_ood = len(ood_scores["max_prob"])

    candidates: List[Dict[str, Any]] = []

    # Rule 1: max_prob >= t
    for t in np.linspace(0.50, 0.99, 50):
        v_acc = val_scores["max_prob"] >= t
        o_acc = ood_scores["max_prob"] >= t
        candidates.append(_summarize_rule("softmax_max_prob", ">=", float(t), v_acc, val_correct, o_acc, n_val, n_ood))

    # Rule 2: max_logit >= t
    lo, hi = float(min(val_scores["max_logit"].min(), ood_scores["max_logit"].min())), float(val_scores["max_logit"].max())
    for t in np.linspace(lo, hi, 80):
        v_acc = val_scores["max_logit"] >= t
        o_acc = ood_scores["max_logit"] >= t
        candidates.append(_summarize_rule("max_logit", ">=", float(t), v_acc, val_correct, o_acc, n_val, n_ood))

    # Rule 3: energy <= t (lower energy = more in-distribution)
    elo, ehi = float(val_scores["energy"].min()), float(max(val_scores["energy"].max(), ood_scores["energy"].max()))
    for t in np.linspace(elo, ehi, 80):
        v_acc = val_scores["energy"] <= t
        o_acc = ood_scores["energy"] <= t
        candidates.append(_summarize_rule("energy", "<=", float(t), v_acc, val_correct, o_acc, n_val, n_ood))

    # Rule 4: entropy <= t (lower entropy = more confident)
    for t in np.linspace(0.01, float(np.log(2.0)), 70):
        v_acc = val_scores["entropy"] <= t
        o_acc = ood_scores["entropy"] <= t
        candidates.append(_summarize_rule("entropy", "<=", float(t), v_acc, val_correct, o_acc, n_val, n_ood))

    # Best rule per metric keeping val_coverage >= 0.90 (and overall best)
    by_metric: Dict[str, Dict[str, Any]] = {}
    for metric_name in ("softmax_max_prob", "max_logit", "energy", "entropy"):
        sub = [c for c in candidates if c["metric"] == metric_name and c["val_coverage"] >= 0.90]
        if not sub:
            sub = [c for c in candidates if c["metric"] == metric_name]
        best = min(sub, key=lambda c: (c["ood_false_accept_rate"], -c["val_coverage"], -c["val_accepted_accuracy"]))
        by_metric[metric_name] = best

    overall_best = min(
        by_metric.values(),
        key=lambda c: (c["ood_false_accept_rate"], -c["val_coverage"], -c["val_accepted_accuracy"]),
    )
    youden_by_metric: Dict[str, Dict[str, Any]] = {}
    for metric_name in ("softmax_max_prob", "max_logit", "energy", "entropy"):
        sub = [c for c in candidates if c["metric"] == metric_name]
        best_j = max(
            sub,
            key=lambda c: (round(c["val_coverage"] - c["ood_false_accept_rate"], 6), c["val_coverage"], c["val_accepted_accuracy"]),
        )
        best_j_copy = dict(best_j)
        best_j_copy["youden_j"] = round(best_j["val_coverage"] - best_j["ood_false_accept_rate"], 4)
        youden_by_metric[metric_name] = best_j_copy

    best_youden_overall = max(
        youden_by_metric.values(),
        key=lambda c: (c["youden_j"], c["val_coverage"], c["val_accepted_accuracy"]),
    )
    return {
        "best_overall": overall_best,
        "best_per_metric_cov_ge_90": by_metric,
        "best_youden_j": best_youden_overall,
        "best_youden_j_per_metric": youden_by_metric,
    }


def _summarize_rule(
    metric: str,
    op: str,
    threshold: float,
    val_accepted: np.ndarray,
    val_correct: np.ndarray,
    ood_accepted: np.ndarray,
    n_val: int,
    n_ood: int,
) -> Dict[str, Any]:
    v_cnt = int(val_accepted.sum())
    v_cov = v_cnt / n_val if n_val else 0.0
    v_acc = float(val_correct[val_accepted].mean()) if v_cnt > 0 else 0.0
    o_cnt = int(ood_accepted.sum())
    o_far = o_cnt / n_ood if n_ood else 0.0
    return {
        "metric": metric,
        "operator": op,
        "threshold": round(threshold, 4),
        "val_accepted_count": v_cnt,
        "val_total": n_val,
        "val_coverage": round(v_cov, 4),
        "val_accepted_accuracy": round(v_acc, 4),
        "ood_false_accepted_count": o_cnt,
        "ood_total": n_ood,
        "ood_false_accept_rate": round(o_far, 4),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Build 100-image OOD test set and evaluate ONNX abstention rules.")
    parser.add_argument("--force-rebuild", action="store_true", help="Rebuild all 100 OOD images.")
    parser.add_argument("--skip-build", action="store_true", help="Load existing OOD images from manifest without rebuilding.")
    parser.add_argument("--onnx-path", type=Path, default=DEFAULT_ONNX_PATH)
    parser.add_argument("--output-json", type=Path, default=DEFAULT_OUTPUT_JSON)
    args = parser.parse_args()

    ood_entries = build_ood_images(seed=42, force=args.force_rebuild and not args.skip_build)
    print(f"Built/loaded {len(ood_entries)} OOD images in {OOD_DIR}")

    session = ort.InferenceSession(str(args.onnx_path), providers=["CPUExecutionProvider"])
    input_name = session.get_inputs()[0].name

    ood_paths = [p for p, _ in ood_entries]
    ood_groups = [g for _, g in ood_entries]
    ood_scores = run_onnx_scores(session, input_name, ood_paths)

    above_60 = ood_scores["max_prob"] >= 0.60
    by_category: Dict[str, Dict[str, int]] = {}
    for grp, acc, pred in zip(ood_groups, above_60, ood_scores["pred_idx"]):
        cat = grp.split(":")[0]
        if cat not in by_category:
            by_category[cat] = {"total": 0, "accepted_ge_060": 0, "fresh_ge_060": 0, "spoiled_ge_060": 0}
        by_category[cat]["total"] += 1
        if acc:
            by_category[cat]["accepted_ge_060"] += 1
            if int(pred) == 0:
                by_category[cat]["fresh_ge_060"] += 1
            else:
                by_category[cat]["spoiled_ge_060"] += 1

    result: Dict[str, Any] = {
        "onnx_model": str(args.onnx_path),
        "ood_total": len(ood_entries),
        "baseline_softmax_060": {
            "threshold": 0.60,
            "ood_accepted_count": int(above_60.sum()),
            "ood_false_accept_rate": round(float(above_60.mean()), 4),
            "by_category": by_category,
        },
        "ood_score_stats": {
            "max_prob": {"min": round(float(ood_scores["max_prob"].min()), 4), "median": round(float(np.median(ood_scores["max_prob"])), 4), "max": round(float(ood_scores["max_prob"].max()), 4)},
            "max_logit": {"min": round(float(ood_scores["max_logit"].min()), 4), "median": round(float(np.median(ood_scores["max_logit"])), 4), "max": round(float(ood_scores["max_logit"].max()), 4)},
            "energy": {"min": round(float(ood_scores["energy"].min()), 4), "median": round(float(np.median(ood_scores["energy"])), 4), "max": round(float(ood_scores["energy"].max()), 4)},
            "entropy": {"min": round(float(ood_scores["entropy"].min()), 4), "median": round(float(np.median(ood_scores["entropy"])), 4), "max": round(float(ood_scores["entropy"].max()), 4)},
        },
    }

    val_samples = load_val_split(VAL_SPLIT_PATH)
    if val_samples:
        val_paths = [p for p, _ in val_samples]
        val_labels = np.array([lbl for _, lbl in val_samples], dtype=np.int64)
        val_scores = run_onnx_scores(session, input_name, val_paths)
        result["val_total"] = len(val_samples)
        result["val_score_stats"] = {
            "max_prob": {"min": round(float(val_scores["max_prob"].min()), 4), "median": round(float(np.median(val_scores["max_prob"])), 4), "max": round(float(val_scores["max_prob"].max()), 4)},
            "max_logit": {"min": round(float(val_scores["max_logit"].min()), 4), "median": round(float(np.median(val_scores["max_logit"])), 4), "max": round(float(val_scores["max_logit"].max()), 4)},
            "energy": {"min": round(float(val_scores["energy"].min()), 4), "median": round(float(np.median(val_scores["energy"])), 4), "max": round(float(val_scores["energy"].max()), 4)},
            "entropy": {"min": round(float(val_scores["entropy"].min()), 4), "median": round(float(np.median(val_scores["entropy"])), 4), "max": round(float(val_scores["entropy"].max()), 4)},
        }
        result["abstention_sweep"] = sweep_rules(val_scores, val_labels, ood_scores)
    else:
        result["val_total"] = 0
        result["note"] = "val.txt images not on disk yet; run again after audit-fixer populates ml/splits/val.txt and ml/data/raw/."

    args.output_json.parent.mkdir(parents=True, exist_ok=True)
    args.output_json.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()

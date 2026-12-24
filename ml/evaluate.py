"""Evaluate trained FreshLens model on test split, baselines, Grad-CAM, and optional external_test."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from PIL import Image
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    confusion_matrix,
    precision_recall_fscore_support,
    roc_auc_score,
)
from torch.utils.data import DataLoader
from tqdm import tqdm

from common import (
    CLASS_NAMES,
    IMAGE_EXTENSIONS,
    IMAGENET_MEAN,
    IMAGENET_STD,
    REPO_ROOT,
    SplitImageDataset,
    build_model,
    find_best_checkpoint,
    get_transforms,
    load_config,
    read_split_file,
    resolve_repo_path,
    validate_splits,
)


def load_checkpoint_model(ckpt_path: Path, device: torch.device) -> Tuple[nn.Module, Dict[str, Any]]:
    """Load model weights and metadata from a best.pt checkpoint."""
    ckpt = torch.load(ckpt_path, map_location=device, weights_only=False)
    backbone = ckpt["backbone"]
    input_size = int(ckpt.get("input_size", 224))
    model = build_model(backbone=backbone, num_classes=2, pretrained=False)
    model.load_state_dict(ckpt["model_state_dict"])
    model.to(device)
    model.eval()
    return model, {"backbone": backbone, "input_size": input_size, "ckpt": ckpt}


@torch.no_grad()
def predict_dataset(
    model: nn.Module,
    samples: List[Dict[str, Any]],
    input_size: int,
    device: torch.device,
    batch_size: int = 32,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Run inference and return (y_true, y_pred, probs) arrays."""
    _, eval_tf = get_transforms(input_size)
    ds = SplitImageDataset(samples, transform=eval_tf)
    loader = DataLoader(ds, batch_size=batch_size, shuffle=False, num_workers=0)

    all_probs: List[np.ndarray] = []
    all_labels: List[int] = []
    for images, labels, _, _ in tqdm(loader, desc="Evaluating", leave=False):
        images = images.to(device)
        logits = model(images)
        probs = torch.softmax(logits, dim=1).cpu().numpy()
        all_probs.append(probs)
        all_labels.extend(labels.tolist())

    probs_arr = np.concatenate(all_probs, axis=0)
    y_true = np.array(all_labels, dtype=np.int64)
    y_pred = np.argmax(probs_arr, axis=1)
    return y_true, y_pred, probs_arr


def compute_ece(y_true: np.ndarray, probs: np.ndarray, n_bins: int = 10) -> Tuple[float, List[Dict[str, float]]]:
    """Compute Expected Calibration Error (ECE) and per-bin stats."""
    confidences = np.max(probs, axis=1)
    predictions = np.argmax(probs, axis=1)
    accuracies = (predictions == y_true).astype(np.float64)

    bin_edges = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    bins_info: List[Dict[str, float]] = []
    n = len(y_true)

    for i in range(n_bins):
        low, high = bin_edges[i], bin_edges[i + 1]
        if i == n_bins - 1:
            mask = (confidences >= low) & (confidences <= high)
        else:
            mask = (confidences >= low) & (confidences < high)

        count = int(mask.sum())
        if count > 0:
            avg_conf = float(confidences[mask].mean())
            avg_acc = float(accuracies[mask].mean())
            ece += (count / n) * abs(avg_acc - avg_conf)
        else:
            avg_conf = float((low + high) / 2.0)
            avg_acc = 0.0

        bins_info.append({
            "bin_low": round(float(low), 2),
            "bin_high": round(float(high), 2),
            "count": count,
            "avg_confidence": round(avg_conf, 4),
            "avg_accuracy": round(avg_acc, 4),
        })

    return float(ece), bins_info


def wilson_ci(correct: int, total: int, z: float = 1.959963984540054) -> Tuple[float, float]:
    """Compute exact 95% Wilson score confidence interval for a binomial proportion."""
    if total <= 0:
        return (0.0, 0.0)
    p = correct / total
    denom = 1.0 + (z * z) / total
    center = (p + (z * z) / (2.0 * total)) / denom
    half = (z * np.sqrt((p * (1.0 - p) + (z * z) / (4.0 * total)) / total)) / denom
    return (round(float(max(0.0, center - half)), 5), round(float(min(1.0, center + half)), 5))


def compute_classification_metrics(
    y_true: np.ndarray, y_pred: np.ndarray, probs: Optional[np.ndarray] = None
) -> Dict[str, Any]:
    """Compute accuracy (with 95% Wilson CI), macro/per-class P/R/F1, and optional ROC/PR AUC & ECE."""
    acc = float(accuracy_score(y_true, y_pred))
    correct_cnt = int(np.sum(y_true == y_pred))
    ci_lo, ci_hi = wilson_ci(correct_cnt, int(len(y_true)))
    macro_p, macro_r, macro_f1, _ = precision_recall_fscore_support(
        y_true, y_pred, average="macro", zero_division=0
    )
    per_p, per_r, per_f1, per_sup = precision_recall_fscore_support(
        y_true, y_pred, labels=[0, 1], average=None, zero_division=0
    )

    metrics: Dict[str, Any] = {
        "count": int(len(y_true)),
        "correct": correct_cnt,
        "accuracy": round(acc, 5),
        "accuracy_ci_95": [ci_lo, ci_hi],
        "macro_precision": round(float(macro_p), 5),
        "macro_recall": round(float(macro_r), 5),
        "macro_f1": round(float(macro_f1), 5),
        "per_class": {
            CLASS_NAMES[i]: {
                "precision": round(float(per_p[i]), 5),
                "recall": round(float(per_r[i]), 5),
                "f1": round(float(per_f1[i]), 5),
                "support": int(per_sup[i]),
            }
            for i in range(2)
        },
    }

    if probs is not None and len(np.unique(y_true)) == 2:
        spoiled_probs = probs[:, 1]
        metrics["roc_auc"] = round(float(roc_auc_score(y_true, spoiled_probs)), 5)
        metrics["pr_auc"] = round(float(average_precision_score(y_true, spoiled_probs)), 5)
        ece, bins_info = compute_ece(y_true, probs, n_bins=10)
        metrics["ece"] = round(ece, 5)
        metrics["calibration_bins"] = bins_info

    return metrics


def evaluate_entropy_abstention(
    y_true: np.ndarray, probs: np.ndarray, max_entropy: float = 0.4258
) -> Dict[str, Any]:
    """Evaluate coverage, accepted accuracy, and 95% Wilson CI under Shannon entropy abstention."""
    clipped = np.clip(probs, 1e-12, 1.0)
    entropies = -np.sum(clipped * np.log(clipped), axis=1)
    preds = np.argmax(probs, axis=1)
    mask = entropies <= max_entropy
    accepted_count = int(mask.sum())
    coverage = float(np.mean(mask)) if len(y_true) > 0 else 0.0
    if accepted_count == 0:
        return {
            "max_entropy": max_entropy,
            "coverage": 0.0,
            "accepted_count": 0,
            "accepted_accuracy": None,
            "accepted_accuracy_ci_95": [0.0, 0.0],
        }
    correct_acc = int(np.sum(preds[mask] == y_true[mask]))
    accepted_acc = float(correct_acc / accepted_count)
    ci_lo, ci_hi = wilson_ci(correct_acc, accepted_count)
    return {
        "max_entropy": max_entropy,
        "coverage": round(coverage, 5),
        "accepted_count": accepted_count,
        "accepted_accuracy": round(accepted_acc, 5),
        "accepted_accuracy_ci_95": [ci_lo, ci_hi],
    }


def save_confusion_matrix(y_true: np.ndarray, y_pred: np.ndarray, out_path: Path) -> None:
    """Save confusion matrix heatmap PNG."""
    cm = confusion_matrix(y_true, y_pred, labels=[0, 1])
    fig, ax = plt.subplots(figsize=(5.5, 4.8))
    im = ax.imshow(cm, interpolation="nearest", cmap=plt.cm.Blues)
    fig.colorbar(im, ax=ax)
    ax.set(
        xticks=[0, 1],
        yticks=[0, 1],
        xticklabels=CLASS_NAMES,
        yticklabels=CLASS_NAMES,
        ylabel="True Label",
        xlabel="Predicted Label",
        title="Test Confusion Matrix",
    )
    thresh = cm.max() / 2.0 if cm.max() > 0 else 0.5
    for i in range(2):
        for j in range(2):
            ax.text(
                j, i, f"{cm[i, j]:,}",
                ha="center", va="center",
                color="white" if cm[i, j] > thresh else "black",
                fontsize=12, fontweight="bold",
            )
    plt.tight_layout()
    plt.savefig(out_path, dpi=150)
    plt.close(fig)


def save_reliability_diagram(bins_info: List[Dict[str, float]], ece: float, out_path: Path) -> None:
    """Save reliability diagram PNG."""
    centers = [(b["bin_low"] + b["bin_high"]) / 2.0 for b in bins_info]
    accs = [b["avg_accuracy"] for b in bins_info]
    widths = [b["bin_high"] - b["bin_low"] for b in bins_info]

    fig, ax = plt.subplots(figsize=(5.5, 5.0))
    ax.bar(centers, accs, width=widths, alpha=0.7, edgecolor="black", label="Observed Accuracy")
    ax.plot([0, 1], [0, 1], "r--", label="Perfect Calibration")
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.set_xlabel("Confidence")
    ax.set_ylabel("Accuracy")
    ax.set_title(f"Reliability Diagram (ECE = {ece:.4f})")
    ax.legend(loc="upper left")
    ax.grid(alpha=0.3)
    plt.tight_layout()
    plt.savefig(out_path, dpi=150)
    plt.close(fig)


def save_most_confident_errors(
    samples: List[Dict[str, Any]],
    y_true: np.ndarray,
    y_pred: np.ndarray,
    probs: np.ndarray,
    out_path: Path,
    top_k: int = 20,
) -> List[int]:
    """Save grid PNG of up to top_k most confident wrong predictions and return their indices."""
    wrong_indices = np.where(y_true != y_pred)[0]
    if len(wrong_indices) == 0:
        fig, ax = plt.subplots(figsize=(6, 2))
        ax.text(0.5, 0.5, "No misclassified test samples!", ha="center", va="center")
        ax.axis("off")
        plt.savefig(out_path, dpi=150)
        plt.close(fig)
        return []

    confidences = np.max(probs, axis=1)
    sorted_wrong = wrong_indices[np.argsort(-confidences[wrong_indices])][:top_k]

    cols = 5
    rows = int(np.ceil(len(sorted_wrong) / cols))
    fig, axes = plt.subplots(rows, cols, figsize=(cols * 3.0, rows * 3.2))
    axes_flat = np.array(axes).reshape(-1)

    for ax in axes_flat:
        ax.axis("off")

    for ax, idx in zip(axes_flat, sorted_wrong):
        sample = samples[int(idx)]
        with Image.open(sample["abs_path"]) as img:
            ax.imshow(img.convert("RGB").resize((224, 224)))
        t_lbl = CLASS_NAMES[int(y_true[idx])]
        p_lbl = CLASS_NAMES[int(y_pred[idx])]
        conf = float(confidences[idx])
        ax.set_title(f"T:{t_lbl} P:{p_lbl}\nconf={conf:.3f} ({sample['produce_type']})", fontsize=8)

    plt.suptitle(f"Top {len(sorted_wrong)} Most Confident Errors", fontsize=12)
    plt.tight_layout()
    plt.savefig(out_path, dpi=150)
    plt.close(fig)
    return sorted_wrong.tolist()


def generate_gradcam_gallery(
    model: nn.Module,
    samples: List[Dict[str, Any]],
    y_true: np.ndarray,
    y_pred: np.ndarray,
    probs: np.ndarray,
    input_size: int,
    device: torch.device,
    out_dir: Path,
    n_correct: int = 8,
    n_wrong: int = 8,
) -> None:
    """Generate Grad-CAM overlays using pure PyTorch hooks on model.features[-1]."""
    out_dir.mkdir(parents=True, exist_ok=True)
    if not hasattr(model, "features"):
        return

    for p in model.parameters():
        p.requires_grad = True

    target_layer = model.features[-1]
    activations: List[torch.Tensor] = []
    gradients: List[torch.Tensor] = []

    def fwd_hook(_module: nn.Module, _inp: Any, out: torch.Tensor) -> None:
        activations.clear()
        activations.append(out.detach())

    def bwd_hook(_module: nn.Module, _grad_in: Any, grad_out: Tuple[torch.Tensor, ...]) -> None:
        gradients.clear()
        gradients.append(grad_out[0].detach())

    h_fwd = target_layer.register_forward_hook(fwd_hook)
    h_bwd = target_layer.register_full_backward_hook(bwd_hook)

    _, eval_tf = get_transforms(input_size)
    confidences = np.max(probs, axis=1)

    correct_idx = np.where(y_true == y_pred)[0]
    correct_idx = correct_idx[np.argsort(-confidences[correct_idx])][:n_correct]
    wrong_idx = np.where(y_true != y_pred)[0]
    wrong_idx = wrong_idx[np.argsort(-confidences[wrong_idx])][:n_wrong]

    groups = [("correct", correct_idx), ("wrong", wrong_idx)]
    try:
        for prefix, indices in groups:
            for rank, idx in enumerate(indices, start=1):
                sample = samples[int(idx)]
                with Image.open(sample["abs_path"]) as img:
                    rgb = img.convert("RGB")
                tensor = eval_tf(rgb).unsqueeze(0).to(device)

                model.zero_grad()
                logits = model(tensor)
                pred_cls = int(y_pred[idx])
                score = logits[0, pred_cls]
                score.backward()

                act = activations[0]
                grad = gradients[0]
                weights = grad.mean(dim=(2, 3), keepdim=True)
                cam = torch.relu((weights * act).sum(dim=1, keepdim=True))
                cam = F.interpolate(cam, size=(input_size, input_size), mode="bilinear", align_corners=False)
                cam_np = cam.squeeze().cpu().numpy()
                cam_np = (cam_np - cam_np.min()) / (cam_np.max() - cam_np.min() + 1e-8)

                # Unnormalize tensor back to [0, 1] RGB for aligned overlay
                mean = np.array(IMAGENET_MEAN).reshape(3, 1, 1)
                std = np.array(IMAGENET_STD).reshape(3, 1, 1)
                img_np = tensor.squeeze(0).cpu().numpy() * std + mean
                img_np = np.clip(img_np.transpose(1, 2, 0), 0.0, 1.0)

                fig, axes = plt.subplots(1, 2, figsize=(6.5, 3.2))
                axes[0].imshow(img_np)
                axes[0].set_title(f"Input ({sample['produce_type']})", fontsize=9)
                axes[0].axis("off")

                axes[1].imshow(img_np)
                axes[1].imshow(cam_np, cmap="jet", alpha=0.45)
                axes[1].set_title(
                    f"Grad-CAM | T:{CLASS_NAMES[int(y_true[idx])]} P:{CLASS_NAMES[pred_cls]} ({confidences[idx]:.2f})",
                    fontsize=9,
                )
                axes[1].axis("off")

                plt.tight_layout()
                plt.savefig(out_dir / f"{prefix}_{rank:02d}.png", dpi=140)
                plt.close(fig)
    finally:
        h_fwd.remove()
        h_bwd.remove()


def evaluate_opencv_baseline(samples: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Replicate the exact HSV/Laplacian rule-based logic from
    backend/app/modules/image_analysis/cv_pipeline.py on test.txt.
    Maps SPOILED and BRUISED/DAMAGED -> 1 (SPOILED), FRESH -> 0 (FRESH).
    """
    import cv2

    y_true: List[int] = []
    y_pred: List[int] = []
    raw_labels: Dict[str, int] = {"FRESH": 0, "BRUISED/DAMAGED": 0, "SPOILED": 0}

    for sample in tqdm(samples, desc="OpenCV rule-based baseline", leave=False):
        browning_idx = 0.0
        roughness_idx = 0.0
        img = cv2.imread(sample["abs_path"])
        if img is not None:
            hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
            lower_brown = np.array([10, 40, 40])
            upper_brown = np.array([25, 255, 230])
            brown_mask = cv2.inRange(hsv, lower_brown, upper_brown)
            brown_pixels = np.sum(brown_mask > 0)

            lower_green = np.array([35, 40, 40])
            upper_green = np.array([85, 255, 255])
            green_mask = cv2.inRange(hsv, lower_green, upper_green)
            green_pixels = np.sum(green_mask > 0)

            total_color_pixels = brown_pixels + green_pixels + 1
            browning_idx = float(brown_pixels / total_color_pixels)

            gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
            laplacian = cv2.Laplacian(gray, cv2.CV_64F)
            variance = float(np.var(laplacian))
            roughness_idx = float(min(max(1.0 - (variance / 1500.0), 0.0), 1.0))

        if browning_idx > 0.60:
            raw_cls = "SPOILED"
            pred = 1
        elif roughness_idx > 0.50:
            raw_cls = "BRUISED/DAMAGED"
            pred = 1
        else:
            raw_cls = "FRESH"
            pred = 0

        raw_labels[raw_cls] += 1
        y_true.append(sample["label"])
        y_pred.append(pred)

    metrics = compute_classification_metrics(np.array(y_true), np.array(y_pred))
    metrics["raw_rule_predictions"] = raw_labels
    return metrics


def load_external_test(ext_dir: Path) -> List[Dict[str, Any]]:
    """Load external_test/{fresh,spoiled} images if present."""
    samples: List[Dict[str, Any]] = []
    for folder_name, label in [("fresh", 0), ("spoiled", 1)]:
        sub = ext_dir / folder_name
        if not sub.exists():
            continue
        for fpath in sorted(sub.rglob("*")):
            if fpath.is_file() and fpath.suffix.lower() in IMAGE_EXTENSIONS:
                samples.append({
                    "rel_path": fpath.as_posix(),
                    "abs_path": str(fpath),
                    "label": label,
                    "produce_type": "external",
                    "group_id": "external",
                })
    return samples


def main() -> None:
    parser = argparse.ArgumentParser(description="Evaluate FreshLens model on test split and baselines.")
    parser.add_argument("--config", type=Path, default=REPO_ROOT / "ml" / "config.yaml")
    parser.add_argument("--checkpoint", type=Path, default=None, help="Path to best.pt (auto-discovers if omitted).")
    parser.add_argument("--lopo-fruit", type=str, default=None, help="Leave-One-Produce-Out: select threshold on non-fruit val, test ONLY on this fruit.")
    args = parser.parse_args()

    cfg = load_config(args.config)
    runs_dir = resolve_repo_path(cfg["paths"]["runs_dir"])
    results_dir = resolve_repo_path(cfg["paths"]["results_dir"])
    splits_dir = resolve_repo_path(cfg["data"]["splits_dir"])
    validate_splits(splits_dir)
    ext_dir = resolve_repo_path(cfg["data"]["external_test_dir"])
    results_dir.mkdir(parents=True, exist_ok=True)

    ckpt_path = args.checkpoint if args.checkpoint else find_best_checkpoint(runs_dir, lopo_fruit=args.lopo_fruit)
    if not ckpt_path.is_absolute():
        ckpt_path = REPO_ROOT / ckpt_path

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model, meta = load_checkpoint_model(ckpt_path, device)
    input_size = meta["input_size"]

    val_samples = read_split_file(splits_dir / "val.txt")
    test_samples = read_split_file(splits_dir / "test.txt")

    if args.lopo_fruit:
        target_fruit = args.lopo_fruit.strip().lower()
        fruit_slug = target_fruit.replace(" ", "_")
        val_samples = [s for s in val_samples if s["produce_type"].strip().lower() != target_fruit]
        test_samples = [s for s in test_samples if s["produce_type"].strip().lower() == target_fruit]
        if not val_samples or not test_samples:
            raise ValueError(f"LOPO filtering for '{args.lopo_fruit}' produced empty val or test split.")
        out_results_dir = results_dir / f"lopo_{fruit_slug}"
        out_results_dir.mkdir(parents=True, exist_ok=True)
        metrics_out_path = results_dir / f"lopo_{fruit_slug}_metrics.json"
        print(f"LOPO evaluation (held-out={args.lopo_fruit}): val={len(val_samples)}, test={len(test_samples)}")
    else:
        out_results_dir = results_dir
        metrics_out_path = results_dir / "metrics.json"

    val_true, _, val_probs = predict_dataset(model, val_samples, input_size, device)
    max_entropy = 0.4258
    ood_eval_path = results_dir / "ood_eval.json"
    if ood_eval_path.exists():
        try:
            ood_data = json.loads(ood_eval_path.read_text(encoding="utf-8"))
            if "best_rule" in ood_data and ood_data["best_rule"].get("metric") == "entropy":
                max_entropy = float(ood_data["best_rule"]["threshold"])
        except Exception:
            pass

    test_true, test_pred, test_probs = predict_dataset(model, test_samples, input_size, device)
    model_metrics = compute_classification_metrics(test_true, test_pred, test_probs)
    model_metrics["entropy_abstention_val"] = evaluate_entropy_abstention(val_true, val_probs, max_entropy=max_entropy)
    model_metrics["entropy_abstention_test"] = evaluate_entropy_abstention(test_true, test_probs, max_entropy=max_entropy)

    save_confusion_matrix(test_true, test_pred, out_results_dir / "confusion_matrix.png")
    save_reliability_diagram(
        model_metrics["calibration_bins"],
        model_metrics["ece"],
        out_results_dir / "reliability_diagram.png",
    )
    save_most_confident_errors(
        test_samples, test_true, test_pred, test_probs, out_results_dir / "most_confident_errors.png", top_k=20
    )
    generate_gradcam_gallery(
        model, test_samples, test_true, test_pred, test_probs,
        input_size, device, out_results_dir / "gradcam", n_correct=8, n_wrong=8
    )

    # Baseline 1: Majority class (from train.txt if available, else test.txt)
    train_split_path = splits_dir / "train.txt"
    if train_split_path.exists():
        train_labels = [s["label"] for s in read_split_file(train_split_path)]
        majority_cls = 0 if train_labels.count(0) >= train_labels.count(1) else 1
    else:
        majority_cls = 0 if int((test_true == 0).sum()) >= int((test_true == 1).sum()) else 1
    maj_preds = np.full_like(test_true, majority_cls)
    majority_metrics = compute_classification_metrics(test_true, maj_preds)
    majority_metrics["majority_class"] = CLASS_NAMES[majority_cls]

    # Baseline 2: OpenCV rule-based check
    opencv_metrics = evaluate_opencv_baseline(test_samples)

    # Optional external_test/{fresh,spoiled}
    ext_samples = load_external_test(ext_dir)
    if ext_samples:
        ext_true, ext_pred, ext_probs = predict_dataset(model, ext_samples, input_size, device)
        external_metrics: Any = compute_classification_metrics(ext_true, ext_pred, ext_probs)
    else:
        external_metrics = {"status": "skipped", "reason": f"No images found under {ext_dir}/{{fresh,spoiled}}"}

    output = {
        "checkpoint": str(ckpt_path),
        "backbone": meta["backbone"],
        "lopo_fruit": args.lopo_fruit,
        "model_test": model_metrics,
        "baseline_majority": majority_metrics,
        "baseline_opencv_rules": opencv_metrics,
        "external_test": external_metrics,
    }
    with open(metrics_out_path, "w", encoding="utf-8") as f:
        json.dump(output, f, indent=2)

    print(f"Evaluation complete. Results written to {metrics_out_path}")
    print(
        f"Model ({meta['backbone']}): acc={model_metrics['accuracy']:.4f}, "
        f"macro_f1={model_metrics['macro_f1']:.4f}, roc_auc={model_metrics.get('roc_auc')}"
    )
    print(f"Majority baseline: acc={majority_metrics['accuracy']:.4f}, macro_f1={majority_metrics['macro_f1']:.4f}")
    print(f"OpenCV baseline:   acc={opencv_metrics['accuracy']:.4f}, macro_f1={opencv_metrics['macro_f1']:.4f}")


if __name__ == "__main__":
    main()

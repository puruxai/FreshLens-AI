"""5-fold GroupKFold out-of-fold (OOF) training, cluster-bootstrap CIs, temperature scaling, and best-fold ONNX export."""

from __future__ import annotations

import argparse
import json
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Tuple

import numpy as np
import onnx
import onnxruntime as ort
import torch
import torch.nn as nn
from PIL import Image
from sklearn.metrics import accuracy_score, f1_score, roc_auc_score
from sklearn.model_selection import GroupKFold, StratifiedGroupKFold
from torch.utils.data import DataLoader
from tqdm import tqdm

from common import (
    CLASS_NAMES,
    IMAGENET_MEAN,
    IMAGENET_STD,
    REPO_ROOT,
    SplitImageDataset,
    build_model,
    get_transforms,
    load_config,
    resolve_repo_path,
    set_seed,
    validate_splits,
)
from evaluate import compute_ece
from train import compute_class_weights, configure_trainable_layers, run_epoch


def load_metadata_samples(splits_dir: Path) -> List[Dict[str, Any]]:
    """Load all 3,200 original samples from ml/splits/metadata.json."""
    validate_splits(splits_dir)
    with open(splits_dir / "metadata.json", "r", encoding="utf-8") as f:
        meta = json.load(f)

    samples: List[Dict[str, Any]] = []
    for rel_path in sorted(meta.keys()):
        entry = meta[rel_path]
        samples.append({
            "rel_path": rel_path,
            "abs_path": str(resolve_repo_path(rel_path)),
            "label": int(entry["label"]),
            "produce_type": str(entry["produce_type"]),
            "group_id": str(entry["group_id"]),
        })
    return samples


def build_group_folds(
    samples: List[Dict[str, Any]], n_splits: int = 5, seed: int = 42
) -> List[Tuple[np.ndarray, np.ndarray]]:
    """Build 5-fold StratifiedGroupKFold splits, falling back to GroupKFold if any fold lacks a class."""
    y = np.array([s["label"] for s in samples], dtype=np.int64)
    groups = np.array([s["group_id"] for s in samples])

    sgkf = StratifiedGroupKFold(n_splits=n_splits, shuffle=True, random_state=seed)
    folds = list(sgkf.split(np.zeros(len(samples)), y, groups))
    for tr_idx, va_idx in folds:
        if len(np.unique(y[tr_idx])) < 2 or len(np.unique(y[va_idx])) < 2:
            gkf = GroupKFold(n_splits=n_splits)
            return list(gkf.split(np.zeros(len(samples)), y, groups))
    return folds


@torch.no_grad()
def predict_logits(
    model: nn.Module,
    samples: List[Dict[str, Any]],
    input_size: int,
    device: torch.device,
    batch_size: int = 32,
    num_workers: int = 0,
) -> np.ndarray:
    """Return raw logits (N, 2) for samples."""
    _, eval_tf = get_transforms(input_size)
    ds = SplitImageDataset(samples, transform=eval_tf)
    loader = DataLoader(ds, batch_size=batch_size, shuffle=False, num_workers=num_workers)
    model.eval()
    all_logits: List[np.ndarray] = []
    for images, _, _, _ in loader:
        logits = model(images.to(device))
        all_logits.append(logits.cpu().numpy())
    return np.concatenate(all_logits, axis=0)


def fit_temperature(oof_logits: np.ndarray, oof_labels: np.ndarray) -> float:
    """Fit scalar temperature T > 0 minimizing NLL on OOF logits via LBFGS."""
    logits_t = torch.tensor(oof_logits, dtype=torch.float32)
    labels_t = torch.tensor(oof_labels, dtype=torch.long)
    log_temp = nn.Parameter(torch.zeros(1, dtype=torch.float32))
    criterion = nn.CrossEntropyLoss()
    optimizer = torch.optim.LBFGS([log_temp], lr=0.1, max_iter=100)

    def closure() -> torch.Tensor:
        optimizer.zero_grad()
        temp = torch.exp(log_temp).clamp(min=0.05, max=20.0)
        loss = criterion(logits_t / temp, labels_t)
        loss.backward()
        return loss

    optimizer.step(closure)
    temp_val = float(torch.exp(log_temp).clamp(min=0.05, max=20.0).item())
    return round(temp_val, 5)


def softmax_np(logits: np.ndarray) -> np.ndarray:
    shifted = logits - np.max(logits, axis=1, keepdims=True)
    exp_v = np.exp(shifted)
    return exp_v / np.sum(exp_v, axis=1, keepdims=True)


def bootstrap_cluster_cis(
    y_true: np.ndarray,
    probs: np.ndarray,
    group_ids: List[str],
    n_boot: int = 1000,
    seed: int = 42,
) -> Dict[str, List[float]]:
    """Compute 95% CIs for accuracy, macro-F1, and ROC AUC via 1,000-iteration cluster bootstrap over group_id."""
    cluster_to_indices: Dict[str, List[int]] = defaultdict(list)
    for idx, gid in enumerate(group_ids):
        cluster_to_indices[gid].append(idx)
    cluster_keys = sorted(cluster_to_indices.keys())
    cluster_arrays = [np.array(cluster_to_indices[k], dtype=np.int64) for k in cluster_keys]
    n_clusters = len(cluster_arrays)

    rng = np.random.default_rng(seed)
    accs: List[float] = []
    f1s: List[float] = []
    aucs: List[float] = []

    for _ in range(n_boot):
        chosen = rng.integers(0, n_clusters, size=n_clusters)
        idx = np.concatenate([cluster_arrays[c] for c in chosen])
        yb = y_true[idx]
        pb = probs[idx]
        pred_b = np.argmax(pb, axis=1)
        accs.append(float(accuracy_score(yb, pred_b)))
        f1s.append(float(f1_score(yb, pred_b, average="macro", zero_division=0)))
        if len(np.unique(yb)) == 2:
            aucs.append(float(roc_auc_score(yb, pb[:, 1])))

    def ci95(vals: List[float]) -> List[float]:
        return [round(float(np.percentile(vals, 2.5)), 5), round(float(np.percentile(vals, 97.5)), 5)]

    return {
        "accuracy_ci_95": ci95(accs),
        "macro_f1_ci_95": ci95(f1s),
        "roc_auc_ci_95": ci95(aucs) if aucs else [0.0, 0.0],
    }


def export_best_fold_onnx(
    best_ckpt_path: Path,
    best_fold: int,
    temperature: float,
    oof_summary: Dict[str, Any],
    export_dir: Path,
    val_samples: List[Dict[str, Any]],
) -> None:
    """Export best fold checkpoint to self-contained ONNX opset 17 + labels.json + model_card.json."""
    export_dir.mkdir(parents=True, exist_ok=True)
    ckpt = torch.load(best_ckpt_path, map_location="cpu", weights_only=False)
    backbone = str(ckpt["backbone"])
    input_size = int(ckpt.get("input_size", 224))

    model = build_model(backbone=backbone, num_classes=2, pretrained=False)
    model.load_state_dict(ckpt["model_state_dict"])
    model.eval()

    onnx_path = export_dir / "freshness.onnx"
    dummy = torch.randn(1, 3, input_size, input_size)
    torch.onnx.export(
        model,
        dummy,
        str(onnx_path),
        opset_version=17,
        input_names=["input"],
        output_names=["logits"],
        dynamic_axes={"input": {0: "batch_size"}, "logits": {0: "batch_size"}},
        dynamo=False,
    )
    m = onnx.load(str(onnx_path))
    onnx.save_model(m, str(onnx_path), save_as_external_data=False)
    size_mb = round(onnx_path.stat().st_size / (1024 * 1024), 3)

    # Parity check on up to 50 held-out samples
    sess = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    inp_name = sess.get_inputs()[0].name
    _, eval_tf = get_transforms(input_size)
    max_diff = 0.0
    for s in val_samples[:50]:
        with Image.open(s["abs_path"]) as img:
            x = eval_tf(img.convert("RGB")).unsqueeze(0)
        with torch.no_grad():
            pt_out = model(x).numpy()
        ort_out = sess.run(None, {inp_name: x.numpy()})[0]
        max_diff = max(max_diff, float(np.max(np.abs(pt_out - ort_out))))

    labels_payload = {
        "classes": CLASS_NAMES,
        "id_to_label": {"0": "FRESH", "1": "SPOILED"},
        "label_to_id": {"FRESH": 0, "SPOILED": 1},
    }
    (export_dir / "labels.json").write_text(json.dumps(labels_payload, indent=2), encoding="utf-8")

    card = {
        "model_name": "freshness",
        "backbone": backbone,
        "exported_from": f"fold_{best_fold}",
        "source_checkpoint": str(best_ckpt_path),
        "exported_at_utc": datetime.now(timezone.utc).isoformat(),
        "opset_version": 17,
        "input_shape": ["batch_size", 3, input_size, input_size],
        "normalization": {"mean": IMAGENET_MEAN, "std": IMAGENET_STD},
        "classes": CLASS_NAMES,
        "temperature": temperature,
        "parity_max_abs_diff_50_imgs": float(f"{max_diff:.2e}"),
        "fp32_size_mb": size_mb,
        "oof_accuracy": oof_summary["oof_accuracy"],
        "oof_macro_f1": oof_summary["oof_macro_f1"],
        "oof_roc_auc": oof_summary["oof_roc_auc"],
        "ece_before_temperature": oof_summary["ece_before_temperature"],
        "ece_after_temperature": oof_summary["ece_after_temperature"],
        "selected_variant": "fp32",
        "limitations": [
            "Trained on 8 fruits on lab photos and does not generalise to unseen fruits or to phone photos.",
            "Trained on binary FRESH vs SPOILED labels; mold is not a separate class.",
        ],
    }
    (export_dir / "model_card.json").write_text(json.dumps(card, indent=2), encoding="utf-8")
    print(f"Exported best fold ({best_fold}) self-contained ONNX to {onnx_path} ({size_mb} MB, T={temperature})")


def main() -> None:
    parser = argparse.ArgumentParser(description="5-fold GroupKFold OOF training & temperature-scaled ONNX export.")
    parser.add_argument("--config", type=Path, default=REPO_ROOT / "ml" / "config.yaml")
    parser.add_argument("--backbone", type=str, default="efficientnet_b0")
    parser.add_argument("--n-splits", type=int, default=5)
    args = parser.parse_args()

    cfg = load_config(args.config)
    seed = int(cfg["seed"])
    set_seed(seed)

    splits_dir = resolve_repo_path(cfg["data"]["splits_dir"])
    runs_dir = resolve_repo_path(cfg["paths"]["runs_dir"])
    results_dir = resolve_repo_path(cfg["paths"]["results_dir"])
    export_dir = resolve_repo_path(cfg["paths"]["export_dir"])
    results_dir.mkdir(parents=True, exist_ok=True)

    samples = load_metadata_samples(splits_dir)
    folds = build_group_folds(samples, n_splits=args.n_splits, seed=seed)

    input_size = int(cfg["model"]["input_size"])
    pretrained = bool(cfg["model"].get("pretrained", True))
    dropout = float(cfg["model"].get("dropout", 0.2))
    train_cfg = cfg["training"]
    batch_size = int(train_cfg["batch_size"])
    num_workers = int(train_cfg["num_workers"])
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    pin_memory = device.type == "cuda"
    train_tf, eval_tf = get_transforms(input_size)

    timestamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    gkf_run_dir = runs_dir / f"{timestamp}_{args.backbone}_groupkfold"
    gkf_run_dir.mkdir(parents=True, exist_ok=True)

    oof_logits = np.zeros((len(samples), 2), dtype=np.float32)
    oof_labels = np.array([s["label"] for s in samples], dtype=np.int64)
    fold_summaries: List[Dict[str, Any]] = []
    best_fold = 0
    best_fold_f1 = -1.0
    best_fold_ckpt = gkf_run_dir / "fold_0" / "best.pt"

    for fold_idx, (tr_idx, va_idx) in enumerate(folds):
        fold_dir = gkf_run_dir / f"fold_{fold_idx}"
        fold_dir.mkdir(parents=True, exist_ok=True)
        tr_samples = [samples[i] for i in tr_idx]
        va_samples = [samples[i] for i in va_idx]

        print(f"\n=== Fold {fold_idx}/{args.n_splits - 1} (train={len(tr_samples)}, val={len(va_samples)}) ===")
        set_seed(seed + fold_idx)
        train_loader = DataLoader(
            SplitImageDataset(tr_samples, transform=train_tf),
            batch_size=batch_size,
            shuffle=True,
            num_workers=num_workers,
            pin_memory=pin_memory,
        )
        val_loader = DataLoader(
            SplitImageDataset(va_samples, transform=eval_tf),
            batch_size=batch_size,
            shuffle=False,
            num_workers=num_workers,
            pin_memory=pin_memory,
        )

        model = build_model(backbone=args.backbone, num_classes=2, pretrained=pretrained, dropout=dropout).to(device)
        class_weights = compute_class_weights(tr_samples, num_classes=2).to(device)
        criterion = nn.CrossEntropyLoss(weight=class_weights, label_smoothing=float(train_cfg["label_smoothing"]))

        fold_best_f1 = -1.0
        fold_best_epoch = 0
        no_improve = 0
        global_epoch = 0
        patience = int(train_cfg["early_stopping_patience"])

        for stage_num, n_epochs, lr in [
            (1, int(train_cfg["stage1_epochs"]), float(train_cfg["stage1_lr"])),
            (2, int(train_cfg["stage2_epochs"]), float(train_cfg["stage2_lr"])),
        ]:
            configure_trainable_layers(model, stage=stage_num, unfreeze_blocks=int(train_cfg["unfreeze_blocks"]))
            trainable = [p for p in model.parameters() if p.requires_grad]
            optimizer = torch.optim.AdamW(trainable, lr=lr, weight_decay=float(train_cfg["weight_decay"]))
            scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(1, n_epochs))

            for _ in range(n_epochs):
                global_epoch += 1
                tr_loss, tr_acc, tr_f1 = run_epoch(model, train_loader, criterion, device, optimizer=optimizer)
                va_loss, va_acc, va_f1 = run_epoch(model, val_loader, criterion, device, optimizer=None)
                scheduler.step()
                print(
                    f"[F{fold_idx} E{global_epoch:02d} S{stage_num}] "
                    f"tr_loss={tr_loss:.4f} tr_f1={tr_f1:.4f} | va_loss={va_loss:.4f} va_f1={va_f1:.4f}"
                )
                if va_f1 > fold_best_f1:
                    fold_best_f1 = va_f1
                    fold_best_epoch = global_epoch
                    no_improve = 0
                    torch.save(
                        {
                            "model_state_dict": model.state_dict(),
                            "backbone": args.backbone,
                            "input_size": input_size,
                            "class_names": CLASS_NAMES,
                            "val_macro_f1": fold_best_f1,
                            "epoch": global_epoch,
                            "fold": fold_idx,
                            "seed": seed,
                        },
                        fold_dir / "best.pt",
                    )
                else:
                    no_improve += 1
                    if stage_num == 2 and no_improve >= patience:
                        break

        ckpt = torch.load(fold_dir / "best.pt", map_location=device, weights_only=False)
        model.load_state_dict(ckpt["model_state_dict"])
        fold_logits = predict_logits(model, va_samples, input_size, device, batch_size=batch_size, num_workers=num_workers)
        oof_logits[va_idx] = fold_logits

        fold_summaries.append({
            "fold": fold_idx,
            "train_count": len(tr_samples),
            "val_count": len(va_samples),
            "best_epoch": fold_best_epoch,
            "best_val_macro_f1": round(fold_best_f1, 5),
        })
        if fold_best_f1 > best_fold_f1:
            best_fold_f1 = fold_best_f1
            best_fold = fold_idx
            best_fold_ckpt = fold_dir / "best.pt"

    probs_before = softmax_np(oof_logits)
    temperature = fit_temperature(oof_logits, oof_labels)
    probs_after = softmax_np(oof_logits / temperature)

    preds = np.argmax(probs_after, axis=1)
    oof_acc = round(float(accuracy_score(oof_labels, preds)), 5)
    oof_f1 = round(float(f1_score(oof_labels, preds, average="macro", zero_division=0)), 5)
    oof_auc = round(float(roc_auc_score(oof_labels, probs_after[:, 1])), 5)
    ece_before, _ = compute_ece(oof_labels, probs_before, n_bins=10)
    ece_after, _ = compute_ece(oof_labels, probs_after, n_bins=10)

    cis = bootstrap_cluster_cis(oof_labels, probs_after, [s["group_id"] for s in samples], n_boot=1000, seed=seed)

    per_fruit: Dict[str, Dict[str, Any]] = {}
    for fruit in sorted({s["produce_type"] for s in samples}):
        f_idx = np.array([i for i, s in enumerate(samples) if s["produce_type"] == fruit], dtype=np.int64)
        per_fruit[fruit] = {
            "count": int(len(f_idx)),
            "accuracy": round(float(accuracy_score(oof_labels[f_idx], preds[f_idx])), 5),
        }

    best_fold_heldout_paths = [samples[i]["rel_path"] for i in folds[best_fold][1]]
    oof_payload = {
        "backbone": args.backbone,
        "n_splits": args.n_splits,
        "total_images": len(samples),
        "oof_accuracy": oof_acc,
        "oof_macro_f1": oof_f1,
        "oof_roc_auc": oof_auc,
        "cluster_bootstrap_95_ci": cis,
        "per_fruit_oof_accuracy": per_fruit,
        "temperature": temperature,
        "ece_before_temperature": round(ece_before, 5),
        "ece_after_temperature": round(ece_after, 5),
        "best_fold": best_fold,
        "best_fold_val_macro_f1": round(best_fold_f1, 5),
        "best_fold_heldout_paths": best_fold_heldout_paths,
        "folds": fold_summaries,
    }
    oof_out_path = results_dir / "oof_metrics.json"
    oof_out_path.write_text(json.dumps(oof_payload, indent=2), encoding="utf-8")
    np.savez(results_dir / "oof_predictions.npz", oof_logits=oof_logits, oof_labels=oof_labels)
    print(f"\nSaved OOF metrics to {oof_out_path}")
    print(
        f"OOF acc={oof_acc} {cis['accuracy_ci_95']}, macro_f1={oof_f1} {cis['macro_f1_ci_95']}, "
        f"roc_auc={oof_auc} {cis['roc_auc_ci_95']}, T={temperature}, ECE {ece_before:.5f} -> {ece_after:.5f}"
    )

    best_fold_val_samples = [samples[i] for i in folds[best_fold][1]]
    export_best_fold_onnx(best_fold_ckpt, best_fold, temperature, oof_payload, export_dir, best_fold_val_samples)


if __name__ == "__main__":
    main()

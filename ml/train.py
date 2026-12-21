"""Two-stage transfer learning script for FreshLens binary freshness classification."""

from __future__ import annotations

import argparse
import copy
import json
import random
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Tuple

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import torch
import torch.nn as nn
import yaml
from sklearn.metrics import f1_score
from torch.utils.data import DataLoader
from tqdm import tqdm

from common import (
    CLASS_NAMES,
    REPO_ROOT,
    SplitImageDataset,
    build_model,
    get_transforms,
    load_config,
    read_split_file,
    resolve_repo_path,
    set_seed,
    validate_splits,
)


def stratified_subset(samples: List[Dict[str, Any]], max_n: int, seed: int) -> List[Dict[str, Any]]:
    """Take a stratified subset up to max_n samples."""
    if len(samples) <= max_n:
        return samples
    rng = random.Random(seed)
    by_label = {0: [s for s in samples if s["label"] == 0], 1: [s for s in samples if s["label"] == 1]}
    for lst in by_label.values():
        rng.shuffle(lst)
    half = max_n // 2
    sub = by_label[0][:half] + by_label[1][: max_n - min(half, len(by_label[0]))]
    if len(sub) < max_n:
        remaining = by_label[0][half:] + by_label[1][max_n - half :]
        sub.extend(remaining[: max_n - len(sub)])
    rng.shuffle(sub)
    return sub


def compute_class_weights(samples: List[Dict[str, Any]], num_classes: int = 2) -> torch.Tensor:
    """Compute inverse-frequency class weights."""
    counts = [sum(1 for s in samples if s["label"] == c) for c in range(num_classes)]
    total = sum(counts)
    weights = [total / (num_classes * max(1, c)) for c in counts]
    return torch.tensor(weights, dtype=torch.float32)


def configure_trainable_layers(model: nn.Module, stage: int, unfreeze_blocks: int) -> None:
    """Stage 1: classifier only. Stage 2: classifier + last N feature blocks."""
    for p in model.parameters():
        p.requires_grad = False
    for p in model.classifier.parameters():
        p.requires_grad = True

    if stage == 2 and hasattr(model, "features"):
        blocks = list(model.features.children())
        for block in blocks[-unfreeze_blocks:]:
            for p in block.parameters():
                p.requires_grad = True


def run_epoch(
    model: nn.Module,
    loader: DataLoader,
    criterion: nn.Module,
    device: torch.device,
    optimizer: torch.optim.Optimizer | None = None,
) -> Tuple[float, float, float]:
    """Run one training or validation epoch, returning (loss, accuracy, macro_f1)."""
    is_train = optimizer is not None
    model.train() if is_train else model.eval()

    total_loss = 0.0
    all_preds: List[int] = []
    all_labels: List[int] = []

    ctx = torch.enable_grad() if is_train else torch.no_grad()
    with ctx:
        for images, labels, _, _ in tqdm(loader, leave=False, desc="train" if is_train else "val"):
            images = images.to(device, non_blocking=True)
            labels = labels.to(device, non_blocking=True)

            if is_train:
                optimizer.zero_grad()

            logits = model(images)
            loss = criterion(logits, labels)

            if is_train:
                loss.backward()
                optimizer.step()

            total_loss += loss.item() * images.size(0)
            preds = torch.argmax(logits, dim=1)
            all_preds.extend(preds.cpu().tolist())
            all_labels.extend(labels.cpu().tolist())

    n = max(1, len(all_labels))
    avg_loss = total_loss / n
    acc = sum(int(p == y) for p, y in zip(all_preds, all_labels)) / n
    macro_f1 = float(f1_score(all_labels, all_preds, average="macro", zero_division=0))
    return avg_loss, acc, macro_f1


def save_training_curves(history: List[Dict[str, Any]], out_path: Path) -> None:
    """Plot train/val loss and macro-F1 curves."""
    epochs = [h["epoch"] for h in history]
    train_loss = [h["train_loss"] for h in history]
    val_loss = [h["val_loss"] for h in history]
    train_f1 = [h["train_macro_f1"] for h in history]
    val_f1 = [h["val_macro_f1"] for h in history]

    fig, axes = plt.subplots(1, 2, figsize=(11, 4.2))
    axes[0].plot(epochs, train_loss, label="Train Loss", marker="o")
    axes[0].plot(epochs, val_loss, label="Val Loss", marker="s")
    axes[0].set_title("Loss Curve")
    axes[0].set_xlabel("Epoch")
    axes[0].set_ylabel("Cross-Entropy Loss")
    axes[0].legend()
    axes[0].grid(alpha=0.3)

    axes[1].plot(epochs, train_f1, label="Train Macro-F1", marker="o")
    axes[1].plot(epochs, val_f1, label="Val Macro-F1", marker="s")
    axes[1].set_title("Macro-F1 Curve")
    axes[1].set_xlabel("Epoch")
    axes[1].set_ylabel("Macro-F1")
    axes[1].set_ylim(0.0, 1.05)
    axes[1].legend()
    axes[1].grid(alpha=0.3)

    plt.tight_layout()
    plt.savefig(out_path, dpi=150)
    plt.close(fig)


def main() -> None:
    parser = argparse.ArgumentParser(description="Train FreshLens freshness classifier.")
    parser.add_argument("--config", type=Path, default=REPO_ROOT / "ml" / "config.yaml")
    parser.add_argument("--backbone", type=str, choices=["mobilenet_v3_small", "efficientnet_b0"], default=None)
    parser.add_argument("--smoke", action="store_true", help="Fast 2-epoch CPU smoke test on 200-image subset.")
    parser.add_argument("--lopo-fruit", type=str, default=None, help="Leave-One-Produce-Out: exclude this produce_type from train/val.")
    parser.add_argument("--resume", type=Path, default=None, help="Path to run directory or last.pt to resume training.")
    args = parser.parse_args()

    cfg = copy.deepcopy(load_config(args.config))
    if args.backbone:
        cfg["model"]["backbone"] = args.backbone

    seed = int(cfg["seed"])
    set_seed(seed)

    backbone = cfg["model"]["backbone"]
    input_size = int(cfg["model"]["input_size"])
    pretrained = bool(cfg["model"].get("pretrained", True))
    dropout = float(cfg["model"].get("dropout", 0.2))

    train_cfg = cfg["training"]
    if args.smoke:
        smoke_cfg = cfg["smoke"]
        stage1_epochs = int(smoke_cfg["stage1_epochs"])
        stage2_epochs = int(smoke_cfg["stage2_epochs"])
        batch_size = int(smoke_cfg["batch_size"])
        num_workers = int(smoke_cfg["num_workers"])
        subset_size = int(smoke_cfg["subset_size"])
        device = torch.device("cpu")
    else:
        stage1_epochs = int(train_cfg["stage1_epochs"])
        stage2_epochs = int(train_cfg["stage2_epochs"])
        batch_size = int(train_cfg["batch_size"])
        num_workers = int(train_cfg["num_workers"])
        subset_size = None
        device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    splits_dir = resolve_repo_path(cfg["data"]["splits_dir"])
    validate_splits(splits_dir)
    train_samples = read_split_file(splits_dir / "train.txt")
    val_samples = read_split_file(splits_dir / "val.txt")

    if args.lopo_fruit:
        target_fruit = args.lopo_fruit.strip().lower()
        train_samples = [s for s in train_samples if s["produce_type"].strip().lower() != target_fruit]
        val_samples = [s for s in val_samples if s["produce_type"].strip().lower() != target_fruit]
        if not train_samples or not val_samples:
            raise ValueError(f"LOPO filtering for '{args.lopo_fruit}' produced empty train or val split.")
        print(f"LOPO mode (held-out={args.lopo_fruit}): train={len(train_samples)}, val={len(val_samples)}")

    if subset_size is not None:
        train_samples = stratified_subset(train_samples, subset_size, seed)
        val_samples = stratified_subset(val_samples, max(50, subset_size // 2), seed)

    train_tf, eval_tf = get_transforms(input_size)
    train_ds = SplitImageDataset(train_samples, transform=train_tf)
    val_ds = SplitImageDataset(val_samples, transform=eval_tf)

    pin_memory = device.type == "cuda"
    train_loader = DataLoader(
        train_ds, batch_size=batch_size, shuffle=True, num_workers=num_workers, pin_memory=pin_memory
    )
    val_loader = DataLoader(
        val_ds, batch_size=batch_size, shuffle=False, num_workers=num_workers, pin_memory=pin_memory
    )

    model = build_model(backbone=backbone, num_classes=2, pretrained=pretrained, dropout=dropout).to(device)
    class_weights = compute_class_weights(train_samples, num_classes=2).to(device)
    criterion = nn.CrossEntropyLoss(
        weight=class_weights,
        label_smoothing=float(train_cfg["label_smoothing"]),
    )

    history: List[Dict[str, Any]] = []
    best_val_f1 = -1.0
    best_epoch = 0
    patience = int(train_cfg["early_stopping_patience"])
    no_improve = 0
    global_epoch = 0
    resume_stage = 1
    resume_epoch_in_stage = 0
    resume_opt_state = None
    resume_sched_state = None

    if args.resume is not None:
        res_path = args.resume if args.resume.is_absolute() else (REPO_ROOT / args.resume)
        last_pt = res_path / "last.pt" if res_path.is_dir() else res_path
        if not last_pt.exists():
            raise FileNotFoundError(f"Resume checkpoint not found: {last_pt}")
        run_dir = last_pt.parent
        ckpt = torch.load(last_pt, map_location=device, weights_only=False)
        model.load_state_dict(ckpt["model_state_dict"])
        history = list(ckpt.get("history", []))
        best_val_f1 = float(ckpt.get("best_val_f1", -1.0))
        best_epoch = int(ckpt.get("best_epoch", 0))
        no_improve = int(ckpt.get("no_improve", 0))
        global_epoch = int(ckpt.get("global_epoch", len(history)))
        resume_stage = int(ckpt.get("stage", 1))
        resume_epoch_in_stage = int(ckpt.get("epoch_in_stage", 0))
        resume_opt_state = ckpt.get("optimizer_state_dict")
        resume_sched_state = ckpt.get("scheduler_state_dict")
        print(
            f"Resuming from {last_pt} (stage={resume_stage}, epoch_in_stage={resume_epoch_in_stage}, "
            f"global_epoch={global_epoch}, best_val_f1={best_val_f1:.4f})"
        )
    else:
        timestamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        lopo_suffix = f"_lopo_{args.lopo_fruit.strip().lower().replace(' ', '_')}" if args.lopo_fruit else ""
        run_dir = resolve_repo_path(cfg["paths"]["runs_dir"]) / f"{timestamp}_{backbone}{lopo_suffix}"
        run_dir.mkdir(parents=True, exist_ok=True)

        cfg["run"] = {
            "timestamp": timestamp,
            "smoke": args.smoke,
            "lopo_fruit": args.lopo_fruit,
            "device": str(device),
        }
        with open(run_dir / "config.yaml", "w", encoding="utf-8") as f:
            yaml.safe_dump(cfg, f, sort_keys=False)
        with open(run_dir / "seed.txt", "w", encoding="utf-8") as f:
            f.write(f"{seed}\n")

    stages = [
        (1, stage1_epochs, float(train_cfg["stage1_lr"])),
        (2, stage2_epochs, float(train_cfg["stage2_lr"])),
    ]

    total_start = time.perf_counter()
    for stage_num, n_epochs, lr in stages:
        if n_epochs <= 0 or stage_num < resume_stage:
            continue
        start_ep = resume_epoch_in_stage if stage_num == resume_stage else 0
        if start_ep >= n_epochs:
            continue

        configure_trainable_layers(model, stage=stage_num, unfreeze_blocks=int(train_cfg["unfreeze_blocks"]))
        trainable_params = [p for p in model.parameters() if p.requires_grad]
        optimizer = torch.optim.AdamW(
            trainable_params, lr=lr, weight_decay=float(train_cfg["weight_decay"])
        )
        scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(1, n_epochs))

        if stage_num == resume_stage and start_ep > 0 and resume_opt_state is not None:
            optimizer.load_state_dict(resume_opt_state)
            if resume_sched_state is not None:
                scheduler.load_state_dict(resume_sched_state)

        stage_start = time.perf_counter()
        print(f"\n--- Stage {stage_num} ({backbone}, lr={lr}, epochs={start_ep + 1}..{n_epochs}, device={device}) ---")
        for ep_idx in range(start_ep, n_epochs):
            global_epoch += 1
            tr_loss, tr_acc, tr_f1 = run_epoch(model, train_loader, criterion, device, optimizer=optimizer)
            va_loss, va_acc, va_f1 = run_epoch(model, val_loader, criterion, device, optimizer=None)
            scheduler.step()

            record = {
                "epoch": global_epoch,
                "stage": stage_num,
                "lr": float(optimizer.param_groups[0]["lr"]),
                "train_loss": round(tr_loss, 5),
                "train_acc": round(tr_acc, 5),
                "train_macro_f1": round(tr_f1, 5),
                "val_loss": round(va_loss, 5),
                "val_acc": round(va_acc, 5),
                "val_macro_f1": round(va_f1, 5),
            }
            history.append(record)
            print(
                f"Epoch {global_epoch:02d} [S{stage_num}] | "
                f"train_loss={tr_loss:.4f} train_f1={tr_f1:.4f} | "
                f"val_loss={va_loss:.4f} val_acc={va_acc:.4f} val_f1={va_f1:.4f}"
            )

            if va_f1 > best_val_f1:
                best_val_f1 = va_f1
                best_epoch = global_epoch
                no_improve = 0
                torch.save(
                    {
                        "model_state_dict": model.state_dict(),
                        "backbone": backbone,
                        "input_size": input_size,
                        "class_names": CLASS_NAMES,
                        "val_macro_f1": best_val_f1,
                        "epoch": global_epoch,
                        "seed": seed,
                        "config": cfg,
                    },
                    run_dir / "best.pt",
                )
            else:
                no_improve += 1

            torch.save(
                {
                    "model_state_dict": model.state_dict(),
                    "optimizer_state_dict": optimizer.state_dict(),
                    "scheduler_state_dict": scheduler.state_dict(),
                    "stage": stage_num,
                    "epoch_in_stage": ep_idx + 1,
                    "global_epoch": global_epoch,
                    "best_val_f1": best_val_f1,
                    "best_epoch": best_epoch,
                    "no_improve": no_improve,
                    "history": history,
                    "backbone": backbone,
                    "input_size": input_size,
                    "seed": seed,
                    "lopo_fruit": args.lopo_fruit,
                },
                run_dir / "last.pt",
            )

            if va_f1 < best_val_f1 and stage_num == 2 and no_improve >= patience:
                print(f"Early stopping triggered at epoch {global_epoch} (patience={patience}).")
                break

        stage_elapsed = time.perf_counter() - stage_start
        print(f"Stage {stage_num} elapsed: {stage_elapsed:.1f}s")

    total_elapsed = time.perf_counter() - total_start
    print(f"Total training elapsed: {total_elapsed:.1f}s")

    metrics_payload = {
        "backbone": backbone,
        "seed": seed,
        "smoke": args.smoke,
        "lopo_fruit": args.lopo_fruit,
        "best_epoch": best_epoch,
        "best_val_macro_f1": round(best_val_f1, 5),
        "class_weights": [round(float(w), 5) for w in class_weights.cpu().tolist()],
        "history": history,
    }
    with open(run_dir / "metrics.json", "w", encoding="utf-8") as f:
        json.dump(metrics_payload, f, indent=2)

    save_training_curves(history, run_dir / "training_curves.png")
    print(f"\nRun complete. Best val macro-F1={best_val_f1:.4f} at epoch {best_epoch}. Saved to {run_dir}")


if __name__ == "__main__":
    main()

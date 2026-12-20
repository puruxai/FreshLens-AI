"""Shared utilities for FreshLens ML training, evaluation, and ONNX export."""

from __future__ import annotations

import json
import random
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import yaml
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parent.parent
CLASS_NAMES = ["FRESH", "SPOILED"]
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
IMAGENET_MEAN = [0.485, 0.456, 0.406]
IMAGENET_STD = [0.229, 0.224, 0.225]


def set_seed(seed: int) -> None:
    """Set random seeds for reproducibility across Python, NumPy, and PyTorch."""
    import torch

    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def load_config(config_path: Path) -> Dict[str, Any]:
    """Load YAML configuration file."""
    with open(config_path, "r", encoding="utf-8") as f:
        return yaml.safe_load(f)


def resolve_repo_path(path_str: str | Path) -> Path:
    """Resolve a path relative to the repository root if not already absolute."""
    p = Path(path_str)
    return p if p.is_absolute() else REPO_ROOT / p


def build_model(
    backbone: str,
    num_classes: int = 2,
    pretrained: bool = True,
    dropout: float = 0.2,
) -> "nn.Module":
    """Build a torchvision classification model with a binary freshness head."""
    import torch.nn as nn
    from torchvision import models

    if backbone == "mobilenet_v3_small":
        weights = models.MobileNet_V3_Small_Weights.DEFAULT if pretrained else None
        model = models.mobilenet_v3_small(weights=weights)
        in_features = model.classifier[-1].in_features
        model.classifier[2] = nn.Dropout(p=dropout, inplace=True)
        model.classifier[-1] = nn.Linear(in_features, num_classes)
        return model

    if backbone == "efficientnet_b0":
        weights = models.EfficientNet_B0_Weights.DEFAULT if pretrained else None
        model = models.efficientnet_b0(weights=weights)
        in_features = model.classifier[1].in_features
        model.classifier = nn.Sequential(
            nn.Dropout(p=dropout, inplace=True),
            nn.Linear(in_features, num_classes),
        )
        return model

    raise ValueError(
        f"Unsupported backbone '{backbone}'. Choose 'mobilenet_v3_small' or 'efficientnet_b0'."
    )


def get_transforms(input_size: int = 224) -> Tuple[Any, Any]:
    """Return (train_transform, eval_transform) with ImageNet normalization."""
    from torchvision import transforms

    train_transform = transforms.Compose([
        transforms.RandomResizedCrop(input_size),
        transforms.RandomHorizontalFlip(),
        transforms.RandomRotation(15),
        transforms.ColorJitter(brightness=0.2, contrast=0.2, saturation=0.2, hue=0.05),
        transforms.GaussianBlur(kernel_size=3, sigma=(0.1, 2.0)),
        transforms.ToTensor(),
        transforms.Normalize(mean=IMAGENET_MEAN, std=IMAGENET_STD),
    ])
    eval_transform = transforms.Compose([
        transforms.Resize(256),
        transforms.CenterCrop(input_size),
        transforms.ToTensor(),
        transforms.Normalize(mean=IMAGENET_MEAN, std=IMAGENET_STD),
    ])
    return train_transform, eval_transform


def read_split_file(split_path: Path) -> List[Dict[str, Any]]:
    """Read a TSV split file into a list of sample dictionaries."""
    if not split_path.exists():
        raise FileNotFoundError(f"Split file not found: {split_path}")

    samples: List[Dict[str, Any]] = []
    with open(split_path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or line.startswith("rel_path\t"):
                continue
            parts = line.split("\t")
            rel_path = parts[0]
            label = int(parts[1])
            produce_type = parts[2] if len(parts) > 2 else "unknown"
            group_id = parts[3] if len(parts) > 3 else rel_path
            samples.append({
                "rel_path": rel_path,
                "abs_path": str(resolve_repo_path(rel_path)),
                "label": label,
                "produce_type": produce_type,
                "group_id": group_id,
            })
    return samples


SPLIT_VALIDATION_ERROR = "Splits do not match the data on disk. Run ml/download_data.py first."


def validate_splits(splits_dir: Path, repo_root: Optional[Path] = None) -> None:
    """Verify split TSVs and metadata.json exist, all referenced images exist on disk, none are Augmented, and all have is_original=True."""
    base_root = repo_root if repo_root is not None else REPO_ROOT
    required_files = [
        splits_dir / "train.txt",
        splits_dir / "val.txt",
        splits_dir / "test.txt",
        splits_dir / "metadata.json",
    ]
    if any(not p.exists() for p in required_files):
        raise RuntimeError(SPLIT_VALIDATION_ERROR)

    try:
        with open(splits_dir / "metadata.json", "r", encoding="utf-8") as f:
            metadata = json.load(f)
    except Exception as exc:
        raise RuntimeError(SPLIT_VALIDATION_ERROR) from exc

    if not isinstance(metadata, dict) or not metadata:
        raise RuntimeError(SPLIT_VALIDATION_ERROR)

    for entry in metadata.values():
        if not isinstance(entry, dict) or entry.get("is_original") is not True:
            raise RuntimeError(SPLIT_VALIDATION_ERROR)

    for split_name in ("train.txt", "val.txt", "test.txt"):
        samples = read_split_file(splits_dir / split_name)
        if not samples:
            raise RuntimeError(SPLIT_VALIDATION_ERROR)
        for sample in samples:
            rel_path = sample["rel_path"]
            if "augmented" in rel_path.lower():
                raise RuntimeError(SPLIT_VALIDATION_ERROR)
            if rel_path not in metadata or metadata[rel_path].get("is_original") is not True:
                raise RuntimeError(SPLIT_VALIDATION_ERROR)
            if not (base_root / rel_path).is_file():
                raise RuntimeError(SPLIT_VALIDATION_ERROR)


class SplitImageDataset:
    """PyTorch-compatible Dataset backed by a split sample list."""

    def __init__(self, samples: List[Dict[str, Any]], transform: Optional[Any] = None):
        self.samples = samples
        self.transform = transform

    def __len__(self) -> int:
        return len(self.samples)

    def __getitem__(self, idx: int) -> Tuple[Any, int, str, str]:
        from torchvision import transforms

        sample = self.samples[idx]
        with Image.open(sample["abs_path"]) as img:
            rgb = img.convert("RGB")
        tensor = self.transform(rgb) if self.transform else transforms.ToTensor()(rgb)
        return tensor, sample["label"], sample["rel_path"], sample["produce_type"]


def find_best_checkpoint(runs_dir: Path, lopo_fruit: Optional[str] = None) -> Path:
    """Find the best.pt checkpoint across ml/runs/* by val_macro_f1 (or most recent)."""
    candidates = sorted(runs_dir.glob("*/best.pt"))
    if lopo_fruit:
        slug = f"_lopo_{lopo_fruit.strip().lower().replace(' ', '_')}"
        filtered = [c for c in candidates if slug in c.parent.name.lower()]
    else:
        filtered = [c for c in candidates if "_lopo_" not in c.parent.name.lower()]
    if filtered:
        candidates = filtered
    if not candidates:
        raise FileNotFoundError(f"No best.pt checkpoints found under {runs_dir}")

    best_path = candidates[-1]
    best_f1 = -1.0
    for ckpt_path in candidates:
        metrics_path = ckpt_path.parent / "metrics.json"
        if metrics_path.exists():
            try:
                with open(metrics_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                f1 = float(data.get("best_val_macro_f1", -1.0))
                if f1 > best_f1:
                    best_f1 = f1
                    best_path = ckpt_path
            except Exception:
                continue
    return best_path

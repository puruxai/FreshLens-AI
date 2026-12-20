"""Export best FreshLens checkpoint to ONNX (opset 17), verify parity, try int8 quantization, and save model artifacts."""

from __future__ import annotations

import argparse
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Tuple

import numpy as np
import onnx
import onnxruntime as ort
import torch
from PIL import Image
from sklearn.metrics import accuracy_score
from torch.utils.data import DataLoader
from tqdm import tqdm

from common import (
    CLASS_NAMES,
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
)


def evaluate_onnx_accuracy(
    onnx_path: Path, samples: List[Dict[str, Any]], input_size: int, batch_size: int = 32
) -> float:
    """Evaluate an ONNX model's accuracy on a list of split samples."""
    _, eval_tf = get_transforms(input_size)
    ds = SplitImageDataset(samples, transform=eval_tf)
    loader = DataLoader(ds, batch_size=batch_size, shuffle=False, num_workers=0)

    session = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    input_name = session.get_inputs()[0].name

    y_true: List[int] = []
    y_pred: List[int] = []
    for images, labels, _, _ in tqdm(loader, desc=f"ORT eval ({onnx_path.name})", leave=False):
        logits = session.run(None, {input_name: images.numpy()})[0]
        preds = np.argmax(logits, axis=1)
        y_pred.extend(preds.tolist())
        y_true.extend(labels.tolist())

    return float(accuracy_score(y_true, y_pred))


def verify_onnx_parity(
    torch_model: torch.nn.Module,
    onnx_path: Path,
    samples: List[Dict[str, Any]],
    input_size: int,
    n_images: int = 50,
    tol: float = 1e-4,
) -> float:
    """Verify max absolute difference < tol between PyTorch and ONNX Runtime on n_images."""
    _, eval_tf = get_transforms(input_size)
    subset = samples[:n_images]
    tensors = []
    for s in subset:
        with Image.open(s["abs_path"]) as img:
            tensors.append(eval_tf(img.convert("RGB")))
    batch = torch.stack(tensors, dim=0)

    with torch.no_grad():
        pt_out = torch_model(batch).cpu().numpy()

    session = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    input_name = session.get_inputs()[0].name
    ort_out = session.run(None, {input_name: batch.numpy()})[0]

    max_abs_diff = float(np.max(np.abs(pt_out - ort_out)))
    if max_abs_diff >= tol:
        raise RuntimeError(
            f"ONNX parity check failed: max_abs_diff={max_abs_diff:.6e} >= {tol:.1e}"
        )
    return max_abs_diff


def main() -> None:
    parser = argparse.ArgumentParser(description="Export FreshLens checkpoint to ONNX.")
    parser.add_argument("--config", type=Path, default=REPO_ROOT / "ml" / "config.yaml")
    parser.add_argument("--checkpoint", type=Path, default=None, help="Path to best.pt (auto-discovers if omitted).")
    args = parser.parse_args()

    cfg = load_config(args.config)
    runs_dir = resolve_repo_path(cfg["paths"]["runs_dir"])
    splits_dir = resolve_repo_path(cfg["data"]["splits_dir"])
    export_dir = resolve_repo_path(cfg["paths"]["export_dir"])
    export_dir.mkdir(parents=True, exist_ok=True)

    ckpt_path = args.checkpoint if args.checkpoint else find_best_checkpoint(runs_dir)
    if not ckpt_path.is_absolute():
        ckpt_path = REPO_ROOT / ckpt_path

    ckpt = torch.load(ckpt_path, map_location="cpu", weights_only=False)
    backbone = ckpt["backbone"]
    input_size = int(ckpt.get("input_size", 224))

    model = build_model(backbone=backbone, num_classes=2, pretrained=False)
    model.load_state_dict(ckpt["model_state_dict"])
    model.eval()

    fp32_path = export_dir / "freshness.fp32.onnx"
    int8_path = export_dir / "freshness.int8.onnx"
    final_onnx_path = export_dir / "freshness.onnx"

    dummy_input = torch.randn(1, 3, input_size, input_size, dtype=torch.float32)
    torch.onnx.export(
        model,
        dummy_input,
        str(fp32_path),
        export_params=True,
        opset_version=17,
        do_constant_folding=True,
        input_names=["input"],
        output_names=["output"],
        dynamic_axes={"input": {0: "batch_size"}, "output": {0: "batch_size"}},
    )
    onnx.checker.check_model(onnx.load(str(fp32_path)))

    test_samples = read_split_file(splits_dir / "test.txt")
    max_abs_diff = verify_onnx_parity(model, fp32_path, test_samples, input_size, n_images=50, tol=1e-4)
    fp32_acc = evaluate_onnx_accuracy(fp32_path, test_samples, input_size)
    fp32_size_mb = fp32_path.stat().st_size / (1024 * 1024)

    int8_acc = None
    int8_size_mb = None
    selected_quantized = False

    try:
        from onnxruntime.quantization import QuantType, quantize_dynamic

        quantize_dynamic(
            model_input=str(fp32_path),
            model_output=str(int8_path),
            weight_type=QuantType.QInt8,
        )
        int8_acc = evaluate_onnx_accuracy(int8_path, test_samples, input_size)
        int8_size_mb = int8_path.stat().st_size / (1024 * 1024)
        acc_drop = fp32_acc - int8_acc
        if acc_drop < 0.01:
            selected_quantized = True
            shutil.move(str(int8_path), str(final_onnx_path))
            fp32_path.unlink(missing_ok=True)
        else:
            shutil.move(str(fp32_path), str(final_onnx_path))
            int8_path.unlink(missing_ok=True)
    except Exception as exc:
        print(f"Dynamic int8 quantization skipped/failed ({exc}); keeping FP32 ONNX.")
        shutil.move(str(fp32_path), str(final_onnx_path))
        int8_path.unlink(missing_ok=True)

    labels_payload = {
        "classes": CLASS_NAMES,
        "id_to_label": {"0": CLASS_NAMES[0], "1": CLASS_NAMES[1]},
        "label_to_id": {CLASS_NAMES[0]: 0, CLASS_NAMES[1]: 1},
    }
    with open(export_dir / "labels.json", "w", encoding="utf-8") as f:
        json.dump(labels_payload, f, indent=2)

    model_card = {
        "model_name": "freshness",
        "backbone": backbone,
        "source_checkpoint": str(ckpt_path),
        "exported_at_utc": datetime.now(timezone.utc).isoformat(),
        "opset_version": 17,
        "input_shape": ["batch_size", 3, input_size, input_size],
        "normalization": {"mean": IMAGENET_MEAN, "std": IMAGENET_STD},
        "classes": CLASS_NAMES,
        "parity_max_abs_diff_50_imgs": round(max_abs_diff, 8),
        "fp32_size_mb": round(fp32_size_mb, 3),
        "fp32_test_accuracy": round(fp32_acc, 5),
        "int8_size_mb": round(int8_size_mb, 3) if int8_size_mb is not None else None,
        "int8_test_accuracy": round(int8_acc, 5) if int8_acc is not None else None,
        "selected_variant": "int8" if selected_quantized else "fp32",
        "limitations": [
            "Trained on binary FRESH vs SPOILED labels; mold is not a separate class.",
            "Trained on Kaggle produce dataset; real-world kitchen lighting and clutter may reduce accuracy.",
        ],
    }
    with open(export_dir / "model_card.json", "w", encoding="utf-8") as f:
        json.dump(model_card, f, indent=2)

    print(f"Exported ONNX to {final_onnx_path} (variant={model_card['selected_variant']})")
    print(f"Parity max_abs_diff (50 test imgs): {max_abs_diff:.6e}")
    print(f"FP32: size={fp32_size_mb:.2f} MB, test_acc={fp32_acc:.4f}")
    if int8_acc is not None and int8_size_mb is not None:
        print(f"INT8: size={int8_size_mb:.2f} MB, test_acc={int8_acc:.4f}")


if __name__ == "__main__":
    main()

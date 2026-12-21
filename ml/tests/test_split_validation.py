"""Unit tests for ml/common.py validate_splits."""

from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

ML_DIR = Path(__file__).resolve().parent.parent
if str(ML_DIR) not in sys.path:
    sys.path.insert(0, str(ML_DIR))

from common import SPLIT_VALIDATION_ERROR, validate_splits


class TestSplitValidation(unittest.TestCase):
    def _create_valid_fixture(self, root: Path, rel_path: str = "ml/data/raw/Original Image/FreshApple/apple1.jpg", is_original: bool = True) -> Path:
        img_path = root / rel_path
        img_path.parent.mkdir(parents=True, exist_ok=True)
        img_path.write_bytes(b"fake-jpg")

        splits_dir = root / "ml" / "splits"
        splits_dir.mkdir(parents=True, exist_ok=True)
        for name in ("train.txt", "val.txt", "test.txt"):
            (splits_dir / name).write_text(
                f"rel_path\tlabel\tproduce_type\tgroup_id\n{rel_path}\t0\tApple\tgrp_000000\n",
                encoding="utf-8",
            )
        meta = {
            rel_path: {
                "split": "train",
                "label": 0,
                "produce_type": "Apple",
                "group_id": "grp_000000",
                "is_original": is_original,
            }
        }
        (splits_dir / "metadata.json").write_text(json.dumps(meta), encoding="utf-8")
        return splits_dir

    def test_valid_originals_only_passes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            splits_dir = self._create_valid_fixture(root)
            validate_splits(splits_dir, repo_root=root)

    def test_missing_image_on_disk_raises(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            rel_path = "ml/data/raw/Original Image/FreshApple/missing.jpg"
            splits_dir = self._create_valid_fixture(root, rel_path=rel_path)
            (root / rel_path).unlink()
            with self.assertRaises(RuntimeError) as ctx:
                validate_splits(splits_dir, repo_root=root)
            self.assertEqual(str(ctx.exception), SPLIT_VALIDATION_ERROR)

    def test_missing_split_file_raises(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            splits_dir = self._create_valid_fixture(root)
            (splits_dir / "val.txt").unlink()
            with self.assertRaises(RuntimeError) as ctx:
                validate_splits(splits_dir, repo_root=root)
            self.assertEqual(str(ctx.exception), SPLIT_VALIDATION_ERROR)

    def test_augmented_path_raises(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            rel_path = "ml/data/raw/Augmented Image/FreshApple/aug1.jpg"
            splits_dir = self._create_valid_fixture(root, rel_path=rel_path)
            with self.assertRaises(RuntimeError) as ctx:
                validate_splits(splits_dir, repo_root=root)
            self.assertEqual(str(ctx.exception), SPLIT_VALIDATION_ERROR)

    def test_is_original_false_in_metadata_raises(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            splits_dir = self._create_valid_fixture(root, is_original=False)
            with self.assertRaises(RuntimeError) as ctx:
                validate_splits(splits_dir, repo_root=root)
            self.assertEqual(str(ctx.exception), SPLIT_VALIDATION_ERROR)


if __name__ == "__main__":
    unittest.main()

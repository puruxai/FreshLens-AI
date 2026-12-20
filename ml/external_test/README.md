# External Test Set

Place out-of-distribution / real-world test images here to evaluate generalization separately from the Kaggle test split:

- `ml/external_test/fresh/` — fresh produce images
- `ml/external_test/spoiled/` — spoiled / rotten produce images

Supported extensions: `.jpg`, `.jpeg`, `.png`, `.bmp`, `.webp`.

Both folders are gitignored. If both folders are empty or missing, `ml/evaluate.py` will skip external evaluation cleanly.

# Evaluation images

Place labeled food photos in the two subfolders below to measure the rule-based photo check locally:

- `eval_images/fresh/` for fresh produce or food items
- `eval_images/spoiled/` for spoiled, bruised, or visibly degraded items

Supported formats: `.jpg`, `.jpeg`, `.png`, `.webp`.

Run the evaluation from the `backend/` directory:

```bash
python scripts/evaluate_photo_check.py
```

Image files inside `fresh/` and `spoiled/` are gitignored so personal photos are never committed.

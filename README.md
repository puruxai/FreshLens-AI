# FreshLens

Food freshness tracker with role-based dashboards, storage logging, and a rule-based photo check.

[![FreshLens CI](https://github.com/puruxai/FreshLens-AI/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/puruxai/FreshLens-AI/actions/workflows/ci.yml)

Live app: [fresh-lens-web.vercel.app](https://fresh-lens-web.vercel.app)
Photo check details: [docs/MODEL.md](docs/MODEL.md)

## Screenshots

![FreshLens home page showing the shelf-life example list](docs/screenshots/home-desktop.png)
Home page with the segmented shelf-life bar and example items sorted by days left.

![Consumer dashboard showing a rule-based photo check result](docs/screenshots/consumer-with-scan-desktop.png)
Consumer dashboard with kitchen inventory and a rule-based photo check result.

![Mobile consumer dashboard showing items and photo check](docs/screenshots/consumer-with-scan-mobile.png)
Mobile view of the consumer dashboard at 390 px wide.

![Retail manager dashboard showing store inventory and batches](docs/screenshots/retail-desktop.png)
Retail manager dashboard highlighting items that need attention today.

![Warehouse operator dashboard showing temperature and humidity chart](docs/screenshots/warehouse-desktop.png)
Warehouse operator dashboard with cold-room temperature and humidity readings.

![Admin dashboard showing user role management](docs/screenshots/admin-desktop.png)
Admin dashboard for assigning user roles and reviewing database counts.

## What it does

- Tracks food items and supply batches with days-left sorting and status badges (`Fresh`, `Use soon`, `Past date`).
- Runs a rule-based photo check on uploaded JPEG or PNG images up to 4 MB and stores photos in a private Supabase bucket.
- Logs cold-room temperature, humidity, airflow, and light exposure with safe-range charts.
- Supports quality inspections that record pass, warning, quarantine, or reject decisions, and flags failed image checks for manual review.
- Exports staff reports in PDF and Excel formats and enforces PostgreSQL-backed rate limits on login and upload routes.

## How the photo check works and its limits

The model is trained on 8 fruits on lab photos and does not generalise to unseen fruits or to phone photos.

When `DEMO_MODE=false`, `MODEL_ENABLED=true`, and `backend/app/ml/models/freshness.onnx` is present, the photo check runs an `EfficientNet-B0` ONNX classifier (`backend/app/ml/classifier.py`) trained on 3,200 original images across 8 fruits (`Apple`, `Banana`, `Grape`, `Guava`, `Jujube`, `Orange`, `Pomegranate`, `Strawberry`) from the Mendeley Fresh and Rotten Fruits Dataset (CC BY 4.0, attribution in [NOTICE](NOTICE)).

- Strict `0.90` connected-components test split (`train=3,061`, `val=88`, `test=51`, `0` leakage `>= 0.95`, `ml/results/metrics.json`): `accuracy = 0.94118` (`48/51`, 95% Wilson CI `[0.84075, 0.97979]`), `macro_f1 = 0.93475`, `roc_auc = 0.97306`, `pr_auc = 0.96508`, `ece = 0.2053`, compared with `0.64706` majority-class accuracy and `0.35294` OpenCV rule-based accuracy on the same 51 test images. (On the prior complete-linkage split with `n=481`, test accuracy was `0.98129`, 95% Wilson CI `[0.96483, 0.99013]`, a `-4.01` percentage point difference.)
- Leave-One-Produce-Out (LOPO, `ml/results/lopo_*_metrics.json`): held-out accuracy is `0.87931` on `Apple`, `0.83333` on `Banana`, and `0.51724` on `Strawberry`.
- Out-of-scope abstention (`ml/results/ood_eval.json`): on `ml/ood_test/` (100 non-produce images: 70 CIFAR-10, 10 blank, 10 noise, 10 solid-colour), false accepts drop from `61 / 100 (61.0%)` at `softmax >= 0.60` to `19 / 100 (19.0%)` with the Youden-J selected `entropy <= 0.5446` rule (`val` coverage `0.6143`, accepted `val` accuracy `0.9966`). Photos with `entropy > 0.5446` return `classification_label: "Unsure"`.
- Phone-photo test: the phone-photo test (`ml/external_test/`) was not done.

When `DEMO_MODE=true`, `MODEL_ENABLED=false`, or the ONNX model is missing, the API falls back to OpenCV color and texture rules (`backend/app/modules/image_analysis/cv_pipeline.py`), returning `methodology: "Rule-based estimate"` and `confidence: null`. Neither path can detect mold (`mold_detected` is always `false`) or judge food safety. Read [docs/MODEL.md](docs/MODEL.md) for the full model card.

## Roles and access

| Role | Access |
| --- | --- |
| `CONSUMER` | Manage own kitchen items, run photo checks, view own notifications |
| `RETAIL_MANAGER` | Manage store batches and items, log readings, preview and export reports |
| `WAREHOUSE_OPERATOR` | Manage warehouse stock, log storage readings, preview and export reports |
| `QUALITY_INSPECTOR` | Review items, submit inspection decisions, preview and export reports |
| `ADMIN` | All staff actions plus user role assignment and audit logs |

Public registration (`POST /api/v1/auth/register`) always creates a `CONSUMER` account. An administrator assigns elevated roles through `PATCH /api/v1/admin/users/{user_id}/role` or `backend/scripts/create_admin.py`.

## Tech stack and architecture

```text
Browser (Next.js 16 + TypeScript on Vercel: fresh-lens-web)
   |  same-origin /api/v1/* and /health rewrites
   v
API (FastAPI + Python 3.13 on Vercel: fresh-lens)
   |--- PostgreSQL (Supabase Session pooler + Alembic + SQLAlchemy)
   |--- Private Storage (Supabase bucket: food-images)
   |--- OpenCV headless + NumPy (rule-based photo check in /tmp)
```

More detail is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/API.md](docs/API.md).

## Run it locally

```bash
cp .env.example backend/.env
cd backend
python -m venv .venv
pip install -r requirements.txt -r requirements-dev.txt
alembic upgrade head
ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD=changeme123 python scripts/create_admin.py
python -m uvicorn app.main:app --reload
```

In a second terminal, start the frontend:

```bash
cd frontend
npm install
npm run dev
```

You can also validate and run the container setup with `docker compose config` and `docker compose up --build`.

## Deploy

The frontend and backend deploy as two separate Vercel projects backed by Supabase PostgreSQL and private Supabase Storage. Follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the exact steps and required environment variables.

## Tests and CI

GitHub Actions (`.github/workflows/ci.yml`) runs two jobs on `main`:

- `backend-test` installs Python 3.13 dependencies, runs `pip-audit -r backend/requirements.txt`, runs all 57 pytest tests against SQLite (with 1 PostgreSQL-only test skipped), runs `alembic upgrade head` and `scripts/create_admin.py` against PostgreSQL 16, and re-runs all 57 pytest tests against PostgreSQL 16.
- `frontend-build` runs `npm ci`, `npm run lint`, `npm audit --audit-level=moderate`, and `npm run build` in `frontend/`.

Run them locally:

```bash
cd backend && python -m pytest app/tests/ -v
cd frontend && npm run lint && npm audit && npm run build
```

## Reproduce ML training and export

Use [ml/train_kaggle.ipynb](ml/train_kaggle.ipynb) or [ml/train_colab.ipynb](ml/train_colab.ipynb) for GPU training, or run the local pipeline:

```bash
python ml/download_data.py --strict-cc-threshold 0.90
python ml/train.py --backbone efficientnet_b0
python ml/evaluate.py
python ml/build_ood_test.py
python ml/export_onnx.py
```

## Limitations and next steps

1. Narrow scope: The model is trained on 8 fruits on lab photos and does not generalise to unseen fruits or to phone photos; the phone-photo test (`ml/external_test/`) was not done.
2. Storage readings are entered manually in the UI or API rather than streamed from physical sensors.
3. No mold class: Binary `FRESH`/`SPOILED` labels cannot detect mold.
4. Shelf-life days-left estimation in `backend/app/modules/shelf_life/pipeline.py` remains rule-based until a labeled shelf-life dataset is available.

## License

Released under the [MIT License](LICENSE).

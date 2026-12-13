# FreshLens Deployment Guide (Vercel + Supabase)

This repository deploys both the Next.js frontend and the FastAPI backend on Vercel using root `vercel.json`, root `api/index.py`, and root `requirements.txt`, backed by Supabase PostgreSQL and private Supabase Storage (`food-images`).

## 1. Supabase setup

1. Create a Supabase project.
2. Create a **private** Storage bucket named `food-images` (leave public access disabled).
3. Copy the **Transaction Pooler** connection string (`port 6543` or direct session pooler) as `DATABASE_URL` using `postgresql+asyncpg://...`.
4. Copy your project URL (`SUPABASE_URL`) and server-side secret key (`SUPABASE_SECRET_KEY`).

## 2. Database migrations and first admin user

The API does not run `create_all` on startup. Apply Alembic migrations before serving traffic, and create the first `ADMIN` user via CLI:

```bash
cd backend
export DATABASE_URL="postgresql+asyncpg://..."
export SECRET_KEY="<your-32+-char-random-secret>"
alembic upgrade head

export ADMIN_EMAIL="admin@yourdomain.com"
export ADMIN_PASSWORD="<strong-password-min-8-chars>"
export ADMIN_FULL_NAME="System Administrator"
python scripts/create_admin.py
```

## 3. Environment variables

Configure these in **Vercel Project Settings -> Environment Variables**:

| Variable | Required | Secret | Scope | Notes |
| --- | --- | --- | --- | --- |
| `ENVIRONMENT` | Yes | No | Server | Set to `production`. Enables strict `SECRET_KEY` and `CORS_ORIGINS` startup validation. |
| `SECRET_KEY` | Yes | Yes | Server | Random string, at least 32 characters (no placeholders). |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | No | No | Server | Default `60`. |
| `CORS_ORIGINS` | Yes | No | Server | JSON array of allowed origins, e.g. `["https://your-app.vercel.app"]`. Never `*` in production. |
| `DATABASE_URL` | Yes | Yes | Server | Supabase PostgreSQL Transaction Pooler URI (`postgresql+asyncpg://...`). |
| `SUPABASE_URL` | Yes | No | Server | `https://<project-ref>.supabase.co` |
| `SUPABASE_SECRET_KEY` | Yes | Yes | Server | Supabase server-side secret key (`sb_secret_...` / service role). Never expose via `NEXT_PUBLIC_*`. |
| `DEMO_MODE` | Yes | No | Server | Set `true` unless trained weights exist at `MODEL_PATH`. Uses color/texture rules only; cannot detect mold. |
| `MAX_IMAGE_SIZE_BYTES` | No | No | Server | Default `4194304` (4 MB) to fit Vercel's 4.5 MB request body limit. |
| `PROJECT_NAME` | No | No | Server | Default `FreshLens`. |
| `API_V1_STR` | No | No | Server | Default `/api/v1`. |
| `MODEL_PATH` | No | No | Server | Default `ml/models/freshness_model.pt`. |
| `MODEL_CONFIDENCE_THRESHOLD` | No | No | Server | Default `0.60`. |
| `MODEL_DEVICE` | No | No | Server | Default `auto`. |
| `MODEL_VERSION` | No | No | Server | Default `1.0.0`. |
| `MODEL_NAME` | No | No | Server | Default `FoodFreshnessCNN`. |
| `FRESHNESS_VISUAL_WEIGHT` | No | No | Server | Default `0.40` (weights must sum to `1.0`). |
| `FRESHNESS_STORAGE_WEIGHT` | No | No | Server | Default `0.25`. |
| `FRESHNESS_SHELF_WEIGHT` | No | No | Server | Default `0.20`. |
| `FRESHNESS_AGE_WEIGHT` | No | No | Server | Default `0.15`. |
| `VERCEL_SUPPORT_LARGE_FUNCTIONS` | Optional | No | Build/Server | Set `1` if Vercel reports function size limits near 250–500 MB. |
| `NEXT_PUBLIC_API_URL` | No | No | Client | Leave unset for same-origin Vercel deployment (`frontend/next.config.ts` routes `/api/v1/*` to `/api/index`). |

CLI-only variables (do not set in Vercel runtime): `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_FULL_NAME`.

## 4. Vercel project settings and deploy

1. Set **Root Directory** to `.` (repository root). Leave Framework Preset as **Next.js** (build/install/output settings are defined in root `vercel.json`).
2. Deploy a preview or production build via `npx vercel` or Git push to the connected branch.
3. Verify `GET /health` returns HTTP `200` (`{"status": "healthy", "services": {"postgres": "up"}}`), `GET /api/v1/openapi.json` returns the OpenAPI spec, and `/docs` loads Swagger UI.

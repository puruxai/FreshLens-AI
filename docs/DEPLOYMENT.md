# Deployment guide

This project deploys the Next.js frontend and the FastAPI backend together on Vercel using root `vercel.json`, `api/index.py`, and `requirements.txt`, backed by Supabase PostgreSQL and private Supabase Storage.

## Supabase setup

1. Create a Supabase project.
2. Create a private Storage bucket named `food-images` with public access disabled.
3. Copy the Transaction Pooler URI as `DATABASE_URL` with the `postgresql+asyncpg://` driver prefix.
4. Copy `SUPABASE_URL` and the server-side `SUPABASE_SECRET_KEY`.

## Database migrations and initial admin

The FastAPI app does not run `create_all` at startup. Run Alembic migrations and bootstrap the first `ADMIN` user from the command line:

```bash
cd backend
export DATABASE_URL="postgresql+asyncpg://..."
export SECRET_KEY="<random-string-at-least-32-chars>"
alembic upgrade head

export ADMIN_EMAIL="admin@yourdomain.com"
export ADMIN_PASSWORD="<password-at-least-8-chars>"
export ADMIN_FULL_NAME="System Administrator"
python scripts/create_admin.py
```

## Environment variables

Set these in Vercel project settings before deploying:

| Variable | Required | Secret | Scope | Notes |
| --- | --- | --- | --- | --- |
| `ENVIRONMENT` | Yes | No | Server | Set to `production`. Enables strict startup checks for `SECRET_KEY` and `CORS_ORIGINS`. |
| `SECRET_KEY` | Yes | Yes | Server | Random string of at least 32 characters with no placeholder text. |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | No | No | Server | Defaults to `60`. |
| `CORS_ORIGINS` | Yes | No | Server | JSON array of allowed origins, such as `["https://your-app.vercel.app"]`. Never `*` in production. |
| `DATABASE_URL` | Yes | Yes | Server | Supabase PostgreSQL Transaction Pooler URI (`postgresql+asyncpg://...`). |
| `SUPABASE_URL` | Yes | No | Server | `https://<project-ref>.supabase.co` |
| `SUPABASE_SECRET_KEY` | Yes | Yes | Server | Server-side secret key. Never expose via `NEXT_PUBLIC_*`. |
| `DEMO_MODE` | Yes | No | Server | Keep `true` unless `freshness_model.pt` is present at `MODEL_PATH`. |
| `MAX_IMAGE_SIZE_BYTES` | No | No | Server | Defaults to `4194304` (4 MB) to fit Vercel's 4.5 MB request body cap. |
| `PROJECT_NAME` | No | No | Server | Defaults to `FreshLens`. |
| `API_V1_STR` | No | No | Server | Defaults to `/api/v1`. |
| `MODEL_PATH` | No | No | Server | Defaults to `ml/models/freshness_model.pt`. |
| `MODEL_CONFIDENCE_THRESHOLD` | No | No | Server | Defaults to `0.60`. |
| `MODEL_DEVICE` | No | No | Server | Defaults to `auto`. |
| `MODEL_VERSION` | No | No | Server | Defaults to `1.0.0`. |
| `MODEL_NAME` | No | No | Server | Defaults to `FoodFreshnessCNN`. |
| `FRESHNESS_VISUAL_WEIGHT` | No | No | Server | Defaults to `0.40` (scoring weights must sum to `1.0`). |
| `FRESHNESS_STORAGE_WEIGHT` | No | No | Server | Defaults to `0.25`. |
| `FRESHNESS_SHELF_WEIGHT` | No | No | Server | Defaults to `0.20`. |
| `FRESHNESS_AGE_WEIGHT` | No | No | Server | Defaults to `0.15`. |
| `VERCEL_SUPPORT_LARGE_FUNCTIONS` | Optional | No | Build/Server | Set to `1` if the Python function exceeds standard bundle thresholds. |
| `NEXT_PUBLIC_API_URL` | No | No | Client | Leave unset for same-origin Vercel deployment (`frontend/next.config.ts` routes `/api/v1/*` to `/api/index`). |

`ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ADMIN_FULL_NAME` are CLI-only variables for `backend/scripts/create_admin.py` and do not need to be added to Vercel.

## Vercel setup

1. Set the Vercel project root directory to `.` (the repository root).
2. Leave the framework preset as Next.js; `vercel.json` defines the frontend install/build commands, output directory (`frontend/.next`), and API rewrites.
3. Deploy from `deploy-ready` or `npx vercel` and verify `GET /health` returns HTTP 200 and `GET /api/v1/openapi.json` returns the schema.

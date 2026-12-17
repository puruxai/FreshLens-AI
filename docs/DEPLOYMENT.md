# Deployment guide

FreshLens deploys as two Vercel projects from the same repository:
- Backend project (`Root Directory: backend`, FastAPI `app/main.py`, `backend/requirements.txt`, `backend/vercel.json`), backed by Supabase PostgreSQL and private Supabase Storage.
- Frontend project (`Root Directory: frontend`, Next.js), proxying `/api/v1/*`, `/docs`, and `/health` to the backend via `BACKEND_URL` in `frontend/next.config.ts`.

## Supabase setup

1. Create a Supabase project.
2. Create a private Storage bucket named `food-images` with public access disabled.
3. Copy the Session Pooler URI (port `5432`, for migrations and admin CLI) and Transaction Pooler URI (port `6543`, for serverless runtime) as `DATABASE_URL` with the `postgresql+asyncpg://` driver prefix. Percent-encode any special characters (such as `@` as `%40`) in the password.
4. Copy `SUPABASE_URL` and the server-side `SUPABASE_SECRET_KEY`.

## Database migrations and initial admin

The FastAPI app does not run `create_all` at startup. Run Alembic migrations (using the Session Pooler URI) and bootstrap the first `ADMIN` user from `backend/`:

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

### Backend Vercel project (`Root Directory: backend`)

| Variable | Required | Secret | Scope | Notes |
| --- | --- | --- | --- | --- |
| `ENVIRONMENT` | Yes | No | Server | Set to `production`. Enables strict startup checks for `SECRET_KEY` and `CORS_ORIGINS`. |
| `SECRET_KEY` | Yes | Yes | Server | Random string of at least 32 characters with no placeholder text. |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | No | No | Server | Defaults to `60`. |
| `CORS_ORIGINS` | Yes | No | Server | JSON array of allowed frontend origins, such as `["https://fresh-lens-web.vercel.app"]`. Never `*` in production. |
| `DATABASE_URL` | Yes | Yes | Server | Supabase PostgreSQL Pooler URI (`postgresql+asyncpg://...`). |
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

`ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `ADMIN_FULL_NAME` are CLI-only variables for `backend/scripts/create_admin.py` and do not need to be added to Vercel.

For local non-production demo seeding, set `DEMO_SEED_PASSWORD` (at least 12 characters) and run `python scripts/seed_demo_data.py` from `backend/`.

### Frontend Vercel project (`Root Directory: frontend`)

| Variable | Required | Secret | Scope | Notes |
| --- | --- | --- | --- | --- |
| `BACKEND_URL` | Yes | No | Server (Next.js rewrites) | Production URL of the backend Vercel project (for example, `https://fresh-lens-sigma.vercel.app`). Never prefix with `NEXT_PUBLIC_` if you want rewrites kept server-side. |

## Vercel setup

1. **Backend project (`purusottam/fresh-lens`)**: Set Root Directory to `backend`, Framework Preset to `FastAPI`, add the backend environment variables, and deploy from repo root (`d:\FreshLens`):
   ```powershell
   npx.cmd vercel deploy --prod --yes -A backend/vercel.json
   ```
   Verify `GET /health` returns HTTP 200 and `GET /api/v1/openapi.json` returns the schema.
2. **Frontend project (`purusottam/fresh-lens-web`)**: Create a project with Root Directory set to `frontend`, Framework Preset `Next.js`, add `BACKEND_URL` pointing to the backend production URL, and deploy without altering the repository root's `.vercel` link to `fresh-lens` by staging `frontend/` (excluding `node_modules`, `.next`, `.git`, `.env*`) and passing `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID`:
   ```powershell
   $stage = "$env:TEMP\fresh-lens-web-stage"
   Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $stage
   robocopy "d:\FreshLens\frontend" "$stage\frontend" /E /XD node_modules .next .git /XF .env .env.local | Out-Null
   $env:VERCEL_ORG_ID = "<vercel-org-id>"
   $env:VERCEL_PROJECT_ID = "<fresh-lens-web-project-id>"
   npx.cmd vercel deploy --prod --yes --cwd $stage
   Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $stage
   ```
3. Update `CORS_ORIGINS` on the backend project to include the frontend production/preview origin(s).

# Project status

This summary reflects the current behavior verified in the repository on branch `deploy-ready`.

## Implemented features

- Authentication and role-based access control across `CONSUMER`, `RETAIL_MANAGER`, `WAREHOUSE_OPERATOR`, `QUALITY_INSPECTOR`, and `ADMIN`, including an admin role-management endpoint and CLI admin bootstrap script (`backend/scripts/create_admin.py`).
- Consumer ownership enforcement across items, image analyses, storage telemetry, scoring, recommendations, notifications, and private image downloads (`/api/v1/storage/image/uploads/<uuid>.<ext>`).
- Inventory, supply batches, manual storage readings, shelf-life estimation, weighted freshness scoring, recommendations, and staff-only PDF/Excel report exports in `backend/app/modules`.
- Image upload validation (real image decoding, 4 MB limit, temporary processing in `/tmp`, private Supabase Storage `food-images`), fail-closed upload handling, and manual-review fallback if inspection analysis fails.
- PostgreSQL-backed rate limiter (`rate_limits` table) reading proxy IP headers (`x-vercel-forwarded-for`, `x-forwarded-for`, `x-real-ip`) and Alembic migrations covering all 10 ORM models.

## Limitations and unverified items

- Trained CNN weights (`freshness_model.pt`) are not included, so image analysis in `DEMO_MODE=true` is a color and texture estimate that cannot detect mold and is not a food safety check.
- Storage readings come from dashboard forms and API calls rather than live IoT sensor streams.
- Live Vercel preview deployment and remote bundle-size verification could not run from the CLI while the Vercel CLI session is logged out.

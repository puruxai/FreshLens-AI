# System architecture

FreshLens runs a Next.js 16 frontend and a FastAPI backend connected to PostgreSQL and private object storage in Supabase.

## Request flow

```text
Next.js client (frontend/src)
        |
        | HTTP / JSON / multipart uploads (max 4 MB)
        v
FastAPI app (backend/app/main.py)
  - JWT authentication and role checks
  - PostgreSQL rate limiter
  - Temporary /tmp image handling and Supabase Storage client
  - Scoring, shelf-life estimation, and PDF/Excel report exports
        |
        +--> Supabase PostgreSQL (application data, audit logs, rate limits)
        +--> Supabase Storage private bucket ("food-images")
```

## Weighted freshness score

The scoring module combines four components:

$$\text{Freshness Score} = (0.40 \times \text{Visual Score}) + (0.25 \times \text{Storage Score}) + (0.20 \times \text{Shelf-Life Score}) + (0.15 \times \text{Age Score})$$

- Visual score (40%) reflects image-analysis degradation, bruising, damage, and mold metrics.
- Storage score (25%) measures temperature and humidity deviation from category targets, plus penalties for low airflow or strong light.
- Shelf-life score (20%) compares estimated remaining days against the category baseline.
- Age score (15%) tracks remaining days until the recorded expiry date.

Scores map to five labels: `Fresh` (85 to 100), `Good` (70 to 84.9), `Acceptable` (50 to 69.9), `Near Spoilage` (30 to 49.9), and `Spoiled` (under 30). Confirmed mold from trained CNN weights sets the combined freshness score to `0.0` and predicted remaining days to `0.0`.

## Database schema

Schema changes are managed by Alembic migrations in `backend/alembic/versions`:

- `users` stores email, password hash, full name, role, and active flag.
- `batches` stores supply lot numbers, supplier names, and received dates.
- `inventory_items` stores tracked food items, quantities, packaging, expiry dates, and creator IDs.
- `quality_inspections` stores formal inspection records, storage conditions, and review status.
- `storage_readings` stores temperature, humidity, air-circulation, and light-exposure logs.
- `image_analyses` stores image analysis outputs and private storage URLs.
- `notifications` and `notification_preferences` store user and role alerts and settings.
- `system_logs` stores admin role-change audit entries.
- `rate_limits` stores shared per-IP request counters and window expiration timestamps.

Row-level security on PostgreSQL blocks unauthenticated PostgREST access while allowing the backend connection and `service_role` access.

# API reference

All application endpoints sit under `/api/v1` except `GET /health`. All `/api/v1` endpoints except registration and login require a bearer JWT.

## Health

- `GET /health` checks PostgreSQL connectivity and returns HTTP 503 if the query fails.

## Authentication

- `POST /api/v1/auth/register` creates a `CONSUMER` account (`email`, `password`, optional `full_name`).
- `POST /api/v1/auth/token` authenticates with OAuth2 form fields (`username`, `password`) and returns a bearer token.
- `GET /api/v1/auth/me` returns the signed-in user profile.

## Inventory and batches

- `GET /api/v1/inventory/batches` lists supply batches.
- `POST /api/v1/inventory/batches` creates a batch (`RETAIL_MANAGER`, `WAREHOUSE_OPERATOR`, `ADMIN`).
- `GET /api/v1/inventory/items` lists items (consumers only see items they created).
- `POST /api/v1/inventory/items` creates an item (`RETAIL_MANAGER`, `WAREHOUSE_OPERATOR`, `ADMIN`).
- `GET /api/v1/inventory/items/{item_id}` fetches one item after ownership checks.
- `PUT /api/v1/inventory/items/{item_id}` updates an item (`RETAIL_MANAGER`, `WAREHOUSE_OPERATOR`, `ADMIN`).
- `DELETE /api/v1/inventory/items/{item_id}` deletes an item (`RETAIL_MANAGER`, `ADMIN`).

## Image analysis

- `POST /api/v1/image-analysis/upload` uploads an image up to 4 MB for an owned or staff-accessible item, runs analysis, and stores the file in Supabase Storage.
- `POST /api/v1/image-analysis/scan` scans an image in `/tmp` without saving an item record and removes the temporary file afterward.
- `GET /api/v1/image-analysis/item/{item_id}` returns prior analysis records for an item.
- `GET /api/v1/image-analysis/model-status` reports whether `DEMO_MODE` or model weights are active.

## Storage telemetry and images

- `POST /api/v1/storage/reading` saves a temperature, humidity, air-circulation, and light-exposure reading (`RETAIL_MANAGER`, `WAREHOUSE_OPERATOR`, `ADMIN`, or item owner).
- `GET /api/v1/storage/readings` lists recent readings (`ADMIN`, `RETAIL_MANAGER`, `WAREHOUSE_OPERATOR`, `QUALITY_INSPECTOR`).
- `GET /api/v1/storage/item/{item_id}` returns the latest storage compliance summary.
- `GET /api/v1/storage/item/{item_id}/history` returns prior storage readings for an item.
- `GET /api/v1/storage/image/{storage_path}` downloads an authorized `uploads/<uuid>.<ext>` object from the private Supabase bucket.

## Scoring, shelf life, and recommendations

- `GET /api/v1/freshness/item/{item_id}` returns blended freshness metrics and trend points.
- `GET /api/v1/scoring/item/{item_id}` returns the four-part weighted score breakdown.
- `POST /api/v1/shelf-life/predict` estimates remaining shelf-life days from product and storage parameters.
- `GET /api/v1/shelf-life/item/{item_id}` predicts remaining shelf life for a stored item.
- `GET /api/v1/recommendation/item/{item_id}` returns storage, consumption, rotation, waste, and quality advisories.
- `GET /api/v1/recommendation/batch/{batch_id}` aggregates recommendations across items in a batch.

## Quality inspections

- `POST /api/v1/inspection/` records an audit (`QUALITY_INSPECTOR`, `ADMIN`) with an optional image up to 4 MB; failed image analysis saves the record as needing manual review.
- `GET /api/v1/inspection/dashboard` returns inspection summary counts (`QUALITY_INSPECTOR`, `ADMIN`).
- `GET /api/v1/inspection/list` lists inspections (`QUALITY_INSPECTOR`, `ADMIN`).
- `GET /api/v1/inspection/{inspection_id}` returns one inspection (`QUALITY_INSPECTOR`, `ADMIN`).

## Reports and notifications

- `GET /api/v1/report/preview` returns report JSON (`RETAIL_MANAGER`, `WAREHOUSE_OPERATOR`, `QUALITY_INSPECTOR`, `ADMIN`).
- `GET /api/v1/report/export` exports a PDF or Excel file for the selected report type (`RETAIL_MANAGER`, `WAREHOUSE_OPERATOR`, `QUALITY_INSPECTOR`, `ADMIN`).
- `GET /api/v1/notification/` lists notifications for the signed-in user or their role.
- `PATCH /api/v1/notification/{notification_id}/read` and `POST /api/v1/notification/read-all` mark the caller's notifications read.
- `GET /api/v1/notification/preference` and `PUT /api/v1/notification/preference` manage the caller's notification settings.
- `POST /api/v1/notification/trigger` creates a system notification (`ADMIN` only).

## Admin

- `GET /api/v1/admin/overview` returns database row counts and recent audit logs (`ADMIN`).
- `GET /api/v1/admin/users` lists user accounts (`ADMIN`).
- `PATCH /api/v1/admin/users/{user_id}/role` changes a user's role and writes an audit log entry (`ADMIN`).

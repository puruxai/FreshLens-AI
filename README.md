# FreshLens

FreshLens tracks perishable food inventory, storage temperature and humidity logs, quality inspections, and image-based freshness checks in one web application. It combines a Next.js frontend with a FastAPI backend backed by Supabase PostgreSQL and private object storage.

## What works

- User registration, login, and JWT authentication, where public registration creates `CONSUMER` accounts and administrators can update roles.
- Role-protected dashboards for consumers, retail managers, warehouse operators, quality inspectors, and administrators.
- Supply batch and inventory tracking, manual storage temperature/humidity logging, weighted freshness scoring, shelf-life estimation, and rule-based handling recommendations.
- Authenticated photo upload and scanning with a 4 MB limit, temporary processing in `/tmp`, and private storage in Supabase's `food-images` bucket.
- Staff-only report previews and PDF or Excel exports for inventory freshness, shelf life, quality, waste risk, and storage compliance.
- PostgreSQL-backed rate limiting on authentication and upload endpoints.

## Limitations

- No trained PyTorch weights file (`freshness_model.pt`) ships with this repository. With `DEMO_MODE=true`, image analysis falls back to color and surface-variance rules, does not detect mold, omits confidence percentages, and is not a food safety check.
- Failed image analysis during a quality inspection marks the record as needing manual review instead of assigning a passing score.
- Storage sensor readings are entered manually through the dashboard or API rather than streamed from physical hardware sensors.
- A live Vercel preview deployment has not been verified from the CLI yet because the saved Vercel login expired; deployment behavior is verified locally through tests, ESLint, `npm audit`, Alembic checks, and `next build`.

## Local setup

Install backend dependencies in Python 3.13, run Alembic migrations, and create the first admin account from environment variables:

```bash
cp .env.example backend/.env
cd backend
python -m venv .venv
pip install -r requirements.txt -r requirements-dev.txt
alembic upgrade head
ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD=changeme123 python scripts/create_admin.py
python -m uvicorn app.main:app --reload
```

Start the Next.js frontend in another terminal:

```bash
cd frontend
npm install
npm run dev
```

Run checks:

```bash
cd backend && python -m pytest -v
cd frontend && npm run lint && npm audit && npm run build
```

You can also start PostgreSQL, the backend, and the frontend together with `docker compose up --build`.

## Documentation

- [Architecture](docs/ARCHITECTURE.md) explains the system layout, scoring weights, and database tables.
- [API reference](docs/API.md) lists the REST endpoints under `/api/v1`.
- [Role permissions](docs/ROLE_PERMISSIONS.md) documents access rules for all five roles.
- [Prediction pipeline](docs/PREDICTION_PIPELINE.md) explains the seven-input shelf-life calculation.
- [Vision model](docs/MODEL.md) describes `FoodFreshnessCNN` and `DEMO_MODE` behavior.
- [Deployment](docs/DEPLOYMENT.md) lists Vercel and Supabase setup steps and environment variables.
- [Project status](docs/PROJECT_STATUS.md) summarizes verified checks and open items.

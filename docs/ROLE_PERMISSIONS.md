# Role permissions

Access control is enforced in FastAPI dependencies (`backend/app/core/dependencies.py` and per-router role checks) and on client dashboard routes (`frontend/src/components/AuthGuard.tsx`). Public registration always creates `CONSUMER`; elevated roles must be assigned by an `ADMIN` via `PATCH /api/v1/admin/users/{user_id}/role` or `backend/scripts/create_admin.py`.

| Capability | `CONSUMER` | `RETAIL_MANAGER` | `WAREHOUSE_OPERATOR` | `QUALITY_INSPECTOR` | `ADMIN` |
| --- | --- | --- | --- | --- | --- |
| View inventory items | Own items | All items | All items | All items | All items |
| Create or edit items and batches | No | Yes | Yes | No | Yes |
| Delete items | No | Yes | No | No | Yes |
| Submit storage readings | Own items | Yes | Yes | No | Yes |
| List all storage readings | No | Yes | Yes | Yes | Yes |
| Scan or upload images | Own items / scan | Yes | Yes | Yes | Yes |
| Quality inspection workflow | No | No | No | Yes | Yes |
| Report preview and PDF/Excel export | No | Yes | Yes | Yes | Yes |
| Admin overview and role updates | No | No | No | No | Yes |

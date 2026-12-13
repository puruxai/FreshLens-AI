import re
from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import get_password_hash
from app.modules.user.models import User, UserRole

REPO_ROOT = Path(__file__).resolve().parents[3]


@pytest.mark.asyncio
async def test_analytics_and_admin_root_stubs_removed(
    client: AsyncClient, db_session: AsyncSession
):
    """Phase 4: analytics and admin root stub endpoints are removed while real admin endpoints remain."""
    assert not (REPO_ROOT / "backend" / "app" / "modules" / "analytics").exists()

    admin = User(
        email="p4_admin@example.com",
        full_name="Admin User",
        hashed_password=get_password_hash("TestPass123!"),
        role=UserRole.ADMIN,
        is_active=True,
    )
    db_session.add(admin)
    await db_session.commit()

    res_tok = await client.post(
        "/api/v1/auth/token",
        data={"username": "p4_admin@example.com", "password": "TestPass123!"},
    )
    headers = {"Authorization": f"Bearer {res_tok.json()['access_token']}"}

    assert (await client.get("/api/v1/analytics/", headers=headers)).status_code == 404
    assert (await client.get("/api/v1/admin/", headers=headers)).status_code == 404
    assert (await client.get("/api/v1/admin/overview", headers=headers)).status_code == 200
    assert (await client.get("/api/v1/admin/users", headers=headers)).status_code == 200


def test_docs_follow_plain_style_and_no_stale_docs():
    """Phase 4: README and docs avoid emojis, buzzwords, file:/// links, bold-label bullets, and duplicate docs."""
    for deleted_doc in ["ROADMAP.md", "VIVA.md", "DEMO_SCRIPT.md", "MODEL_EVALUATION.md"]:
        assert not (REPO_ROOT / "docs" / deleted_doc).exists()

    doc_files = [REPO_ROOT / "README.md", *sorted((REPO_ROOT / "docs").glob("*.md"))]
    emoji_re = re.compile(r"[\U0001F300-\U0001FAFF\u2600-\u27BF]")
    banned_words = re.compile(
        r"\b(seamless|robust|comprehensive|leverage|cutting-edge|genuine)\b",
        re.IGNORECASE,
    )
    bold_colon_bullet = re.compile(r"^\s*[-*]\s+\*\*[^*]+\*\*:", re.MULTILINE)

    for doc in doc_files:
        text = doc.read_text(encoding="utf-8")
        assert "file:///" not in text, f"file:/// link found in {doc.name}"
        assert not emoji_re.search(text), f"Emoji found in {doc.name}"
        assert not banned_words.search(text), f"Banned buzzword found in {doc.name}"
        assert not bold_colon_bullet.search(text), f"Bold-label bullet found in {doc.name}"


def test_retail_split_and_ui_copy_cleaned():
    """Phase 4: retail dashboard split into components and jargon labels replaced."""
    retail_page = REPO_ROOT / "frontend" / "src" / "app" / "dashboard" / "retail" / "page.tsx"
    assert len(retail_page.read_text(encoding="utf-8").splitlines()) <= 1050

    retail_comp_dir = REPO_ROOT / "frontend" / "src" / "components" / "retail"
    for name in [
        "types.ts",
        "RetailItemModals.tsx",
        "RetailNotificationsDrawer.tsx",
        "RetailItemDetailsModal.tsx",
    ]:
        assert (retail_comp_dir / name).exists()

    for tsx in (REPO_ROOT / "frontend" / "src").rglob("*.tsx"):
        text = tsx.read_text(encoding="utf-8")
        for phrase in [
            "Root System",
            "Specimen Diagnostics",
            "Specimens History",
            "Consumer Freshness Scan Simulator",
            "Telemetry Logger Ingestion",
            "Alert Dispatch Center",
        ]:
            assert phrase not in text, f"Stale UI phrase {phrase!r} found in {tsx}"

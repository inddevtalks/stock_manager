from contextlib import asynccontextmanager
import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text, inspect

from .db import Base, engine
from .routers import (
    auth,
    dashboard,
    issues,
    items,
    members,
    settings,
    stationery,
    suggestions,
)
from .activity import router as activity_router
from .seed import seed


def _migrate_schema():
    """One-time migration: drop obsolete/wrong-schema tables so create_all recreates them."""
    try:
        _insp = inspect(engine)
        _tables = _insp.get_table_names()
        # Drop stationery_out if it lacks the approval columns.
        if "stationery_out" in _tables:
            try:
                _cols = {c["name"] for c in _insp.get_columns("stationery_out")}
                if "status" not in _cols or "approved_at" not in _cols:
                    with engine.connect() as _conn:
                        _conn.execute(text("DROP TABLE IF EXISTS stationery_out"))
                        _conn.commit()
            except Exception:
                pass
        # Drop obsolete members table (members are now users).
        # IMPORTANT: never touch stationery_out here — it holds real stock-out
        # history and dropping it destroys records without restoring stock.
        if "members" in _tables:
            try:
                with engine.connect() as _conn:
                    _conn.execute(text("DROP TABLE IF EXISTS members"))
                    _conn.commit()
            except Exception:
                pass
    except Exception:
        pass


def _init_db():
    """Run schema migration + table creation exactly once."""
    _migrate_schema()
    try:
        Base.metadata.create_all(bind=engine, checkfirst=True)
    except Exception:
        # Table may already exist (MySQL has_table quirk) -- safe to ignore.
        pass


def _should_bootstrap() -> bool:
    """Return True when this process should initialise schema + seed.

    On Vercel the database is already provisioned. Running schema inspection
    and seeding on every cold start opens several round-trips to the remote
    database, which makes parallel API calls extremely slow. Set
    RUN_DB_INIT=1 to force bootstrap (e.g. pointing at a brand-new database).
    """
    if os.getenv("SKIP_DB_INIT"):
        return False
    if os.getenv("VERCEL") and not os.getenv("RUN_DB_INIT"):
        return False
    return True


# Serverless-safe: run at module-import time so Vercel functions are ready
# immediately after the module loads.
if _should_bootstrap():
    _init_db()
    if not os.getenv("SKIP_SEED"):
        seed()


@asynccontextmanager
async def lifespan(app: FastAPI):
    # DB already initialised above; nothing extra needed at lifespan start.
    yield


app = FastAPI(
    title="Stock Manager API",
    description="Stock and inventory management backend for the Stock Manager SaaS app.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(items.router)
app.include_router(issues.router)
app.include_router(dashboard.router)
app.include_router(settings.router)
app.include_router(members.router)
app.include_router(stationery.router)
app.include_router(activity_router)
app.include_router(suggestions.router)


@app.get("/api/health", tags=["system"])
def health():
    return {"status": "ok", "service": "stock-manager"}


# Serve the built React app (production) if it exists.
DIST_DIR = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"

if DIST_DIR.exists() and not os.getenv("VERCEL"):
    assets_dir = DIST_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        candidate = (DIST_DIR / full_path).resolve()
        if full_path and candidate.is_file() and str(candidate).startswith(str(DIST_DIR.resolve())):
            return FileResponse(candidate)
        return FileResponse(DIST_DIR / "index.html")

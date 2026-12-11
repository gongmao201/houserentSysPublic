from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.db import init_db, seed_demo, utc_iso
from app.routers import chat, decisions, gameplay, lab, layouts, listings, operations, tours
from app.schemas import HealthResponse

BACKEND_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = BACKEND_DIR / "data" / "landlord.db"


def create_app(db_path: Path | None = None, *, seed: bool = True) -> FastAPI:
    resolved_db = db_path or DEFAULT_DB_PATH

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        init_db(resolved_db)
        if seed:
            seed_demo(resolved_db)
        yield

    app = FastAPI(
        title="Landlord Sandbox API",
        version="1.0.0",
        description="房东模拟器：户型持久化、租客对话、收租与报修工单 API",
        lifespan=lifespan,
    )
    app.state.db_path = resolved_db
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://127.0.0.1:5173",
            "http://localhost:5173",
            "http://127.0.0.1:4173",
            "http://localhost:4173",
        ],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=[
            "Content-Disposition",
            "X-Content-SHA256",
            "X-Canonical-SHA256",
            "X-Integrity-Digest",
        ],
    )

    app.include_router(layouts.router)
    app.include_router(listings.router)
    app.include_router(gameplay.router)
    app.include_router(operations.router)
    app.include_router(decisions.router)
    app.include_router(chat.router)
    app.include_router(tours.router)
    app.include_router(lab.router)

    @app.get("/api/v1/health", response_model=HealthResponse, tags=["system"])
    def health() -> HealthResponse:
        return HealthResponse(status="ok", service="landlord-sandbox", timestamp=utc_iso())

    @app.get("/", include_in_schema=False)
    def root() -> dict[str, str]:
        return {
            "service": "Landlord Sandbox API",
            "docs": "/docs",
            "health": "/api/v1/health",
        }

    return app


app = create_app()

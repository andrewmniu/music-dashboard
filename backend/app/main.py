from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .public import PublicLimits
from .db import pool
from .routers import album, artist, artwork, favorites, history, track, trends


@asynccontextmanager
async def lifespan(app: FastAPI):
    pool.open()
    pool.wait()
    yield
    pool.close()


app = FastAPI(title="music-dashboard API", lifespan=lifespan,
              openapi_url=None if settings.public_dashboard else "/openapi.json")
if settings.public_dashboard:
    app.add_middleware(PublicLimits)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_origin],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(history.router, prefix="/api")
app.include_router(artwork.router, prefix="/api")
app.include_router(trends.router, prefix="/api")
app.include_router(artist.router, prefix="/api")
app.include_router(track.router, prefix="/api")
app.include_router(album.router, prefix="/api")
app.include_router(favorites.router, prefix="/api")


@app.get("/api/health")
def health():
    return {"status": "ok"}


def serve_dashboard(application: FastAPI, directory: Path):
    """Serve the built UI on the same loopback port, never a fallback for /api."""
    from fastapi.responses import FileResponse
    from fastapi.staticfiles import StaticFiles

    def index():
        return FileResponse(directory / "index.html", headers={"Cache-Control": "no-cache"})

    for route in ("/", "/artists", "/albums", "/history", "/favorites", "/favorites/{category}",
                  "/artist/{name}", "/album/{id}", "/track/{id}"):
        application.add_api_route(route, index, methods=["GET"], include_in_schema=False)
    application.mount("/", StaticFiles(directory=directory), name="dashboard")


dist = Path(__file__).resolve().parent.parent / "dist"
if (dist / "index.html").is_file():
    serve_dashboard(app, dist)

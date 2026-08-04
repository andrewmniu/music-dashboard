from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .db import pool
from .routers import album, artist, artwork, favorites, history, track, trends


@asynccontextmanager
async def lifespan(app: FastAPI):
    pool.open()
    pool.wait()
    yield
    pool.close()


app = FastAPI(title="music-dashboard API", lifespan=lifespan)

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

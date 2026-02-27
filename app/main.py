import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.routers import voices, stories, batch, ws

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    from app.model import load_model

    load_model()
    logger.info("TTS model ready.")
    yield
    logger.info("Shutting down.")


app = FastAPI(title="동화 읽어주기 Voice Cloning", lifespan=lifespan)

# Routers
app.include_router(voices.router)
app.include_router(stories.router)
app.include_router(batch.router)
app.include_router(ws.router)

# Serve index.html at root (before static mount so it doesn't swallow WebSocket)
@app.get("/")
async def index():
    return FileResponse(str(settings.static_dir / "index.html"))

# Static files at /static/ — does NOT interfere with /ws/ routes
app.mount("/static", StaticFiles(directory=str(settings.static_dir)), name="static")

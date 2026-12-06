"""iCare API.

Run from the api/ folder:
    uvicorn server:app --host 0.0.0.0 --port 8000 --reload
"""

import logging
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from routers.chatbot_routes import router as chatbot_router
from routers.ocr_routes import router as ocr_router
from routers.pharmacy_routes import router as pharmacy_router
from routers.rag_routes import get_retriever
from routers.rag_routes import router as rag_router
from settings import settings

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
log = logging.getLogger("icare")


def _warm_up_assistant() -> None:
    try:
        get_retriever()
        log.info("medication assistant ready")
    except Exception as e:  # the server must still start; /chat reports the problem
        log.warning("medication assistant not ready: %s", e)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Load the embedding model in the background so the server starts at once
    # and the first /chat question doesn't wait ~10 s for it.
    threading.Thread(target=_warm_up_assistant, daemon=True).start()
    yield


def create_app() -> FastAPI:
    app = FastAPI(title="iCare API", version="1.2.0", lifespan=lifespan)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["*"],
    )

    @app.get("/health", tags=["meta"])
    def health():
        return {"status": "ok"}

    app.include_router(chatbot_router, tags=["chatbot"])
    app.include_router(rag_router, tags=["assistant"])
    app.include_router(ocr_router, prefix="/ocr", tags=["ocr"])
    app.include_router(pharmacy_router)
    return app


app = create_app()

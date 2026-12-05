"""iCare API.

Run from the api/ folder:
    uvicorn server:app --host 0.0.0.0 --port 8000 --reload
"""

import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from routers.chatbot_routes import router as chatbot_router
from routers.ocr_routes import router as ocr_router
from routers.pharmacy_routes import router as pharmacy_router
from settings import settings

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")


def create_app() -> FastAPI:
    app = FastAPI(title="iCare API", version="1.1.0")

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
    app.include_router(ocr_router, prefix="/ocr", tags=["ocr"])
    app.include_router(pharmacy_router)
    return app


app = create_app()

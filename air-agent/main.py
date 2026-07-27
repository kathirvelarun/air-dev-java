from fastapi import FastAPI

from config import settings  # noqa: F401 — imported to validate env on startup

app = FastAPI(title="AIR Agent Service", version="0.1.0")


@app.get("/health")
def health():
    return {"status": "ok"}
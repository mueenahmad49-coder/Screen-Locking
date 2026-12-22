"""Optional, private-token CPU YOLO detector. No storage of frames or identities."""
import hmac
import io
import os
import threading
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Request
from starlette.concurrency import run_in_threadpool
from PIL import Image, UnidentifiedImageError
import torch
from ultralytics import YOLO

TOKEN = os.getenv("AI_CLOUD_TOKEN", "")
LIMIT = 300_000
LOCK = threading.Lock()
MODEL = None

@asynccontextmanager
async def lifespan(app):
    global MODEL
    if len(TOKEN) < 32:
        raise RuntimeError("Set AI_CLOUD_TOKEN to a randomly generated secret of at least 32 characters.")
    torch.set_num_threads(max(1, int(os.getenv("AI_CPU_THREADS", "2"))))
    MODEL = YOLO(os.getenv("AI_MODEL", "yolov8n.pt"))
    yield

app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

@app.get("/health")
def health():
    return {"ready": MODEL is not None}

def infer(raw):
    if not LOCK.acquire(blocking=False):
        raise HTTPException(429, "Detector busy")
    try:
        try:
            with Image.open(io.BytesIO(raw)) as image:
                if image.format != "JPEG" or image.width*image.height > 1_500_000:
                    raise ValueError("Invalid camera frame")
                rgb = image.convert("RGB")
        except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
            raise HTTPException(400, "Invalid camera JPEG")
        prediction = MODEL.predict(rgb, imgsz=640, device="cpu", conf=0.40, verbose=False, max_det=100)[0]
        counts = {"person_count":0, "phone_count":0, "book_count":0}
        mapping = {"person":("person_count",0.45), "cell phone":("phone_count",0.65), "book":("book_count",0.65)}
        for box in prediction.boxes:
            name = prediction.names[int(box.cls.item())]
            if name in mapping:
                key, threshold = mapping[name]
                if float(box.conf.item()) >= threshold:
                    counts[key] += 1
        return counts
    finally:
        LOCK.release()

@app.post("/detect")
async def detect(request: Request):
    if not TOKEN or not hmac.compare_digest(request.headers.get("authorization","").encode(),("Bearer "+TOKEN).encode()):
        raise HTTPException(401, "Unauthorized")
    if request.headers.get("content-type","").split(";")[0] != "image/jpeg":
        raise HTTPException(415, "JPEG required")
    raw = bytearray()
    async for chunk in request.stream():
        raw.extend(chunk)
        if len(raw) > LIMIT:
            raise HTTPException(413, "Frame too large")
    return await run_in_threadpool(infer, bytes(raw))

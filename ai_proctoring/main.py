
from pathlib import Path
from threading import Lock
import time

import cv2
import numpy as np
import torch

from fastapi import FastAPI, File, UploadFile, HTTPException
from ultralytics import YOLO
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="AI Proctoring Service")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000"
    ],
    allow_credentials=False,
    allow_methods=["POST", "GET"],
    allow_headers=["*"],
)



torch.set_num_threads(2)

MODEL_PATH = Path(__file__).parent / "yolov8n.pt"
model = YOLO(str(MODEL_PATH))

model_lock = Lock()


@app.get("/")
def home():
    return {
        "message": "AI Proctoring Server Running",
        "model": "YOLOv8n",
        "device": "CPU"
    }


@app.get("/health")
def health():
    return {
        "status": "healthy",
        "model_loaded": True
    }


@app.post("/detect")
def detect(file: UploadFile = File(...)):

    start = time.perf_counter()

    contents = file.file.read(2 * 1024 * 1024 + 1)

    if len(contents) > 2 * 1024 * 1024:
        raise HTTPException(413, "Image too large")

    image_array = np.frombuffer(contents, np.uint8)

    frame = cv2.imdecode(
        image_array,
        cv2.IMREAD_COLOR
    )

    if frame is None:
        raise HTTPException(400, "Invalid image")

    with model_lock:
        results = model.predict(
          source=frame,
            imgsz=640,
              conf=0.15,
              device="cpu",
              classes=[0, 67, 73],
              verbose=False
              )

    detections = []
    person_count = 0
    phone_count = 0
    book_count = 0

    for result in results:
        for box in result.boxes:

            class_id = int(box.cls.item())
            confidence = float(box.conf.item())
            label = model.names[class_id]

            coordinates = box.xyxy[0].tolist()

            detections.append({
                "object": label,
                "confidence": round(confidence, 3),
                "bbox": [
                    round(x, 2) for x in coordinates
                ]
            })

            if label == "person":
                person_count += 1

            elif label == "cell phone":
                phone_count += 1

            elif label == "book":
                book_count += 1

    alerts = []

    if person_count == 0:
        alerts.append("NO_PERSON")

    if person_count > 1:
        alerts.append("MULTIPLE_PERSONS")

    if phone_count > 0:
        alerts.append("MOBILE_PHONE")

    if book_count > 0:
        alerts.append("BOOK_DETECTED")

    return {
        "person_count": person_count,
        "phone_count": phone_count,
        "book_count": book_count,
        "detections": detections,
        "alerts": alerts,
        "processing_ms": round(
            (time.perf_counter() - start) * 1000, 2
        )
    }

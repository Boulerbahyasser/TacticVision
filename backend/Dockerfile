# TactiVision AI — backend (FastAPI + computer-vision pipeline)
#
# CPU build by default. For an NVIDIA GPU build:
#   docker compose build --build-arg TORCH_INDEX_URL=https://download.pytorch.org/whl/cu124 backend
# (and give the container the GPU, see docker-compose.gpu.yml)

FROM python:3.12-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    YOLO_CONFIG_DIR=/tmp/ultralytics \
    TACTIVISION_DATA_DIR=/data

# ffmpeg: transcoding to browser-safe H.264; libgl/glib: required by OpenCV
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg libgl1 libglib2.0-0 \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# PyTorch first (largest layer, changes least often)
ARG TORCH_INDEX_URL=https://download.pytorch.org/whl/cpu
RUN pip install torch torchvision --index-url ${TORCH_INDEX_URL}

COPY requirements.txt .
RUN pip install -r requirements.txt

# bake the default detector weights into the image (no download on first analysis)
ARG DETECTOR_MODEL=yolo11s.pt
ARG BALL_MODEL=yolo11m.pt
RUN python -c "from ultralytics import YOLO; YOLO('${DETECTOR_MODEL}'); YOLO('${BALL_MODEL}')"

COPY app ./app
COPY scripts ./scripts

RUN useradd --create-home --uid 1000 app \
 && mkdir -p /data /tmp/ultralytics \
 && chown -R app:app /app /data /tmp/ultralytics
USER app

VOLUME ["/data"]
EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=4)"

# One process only: analysis jobs run on an in-process worker thread (see app/services/jobs.py).
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]

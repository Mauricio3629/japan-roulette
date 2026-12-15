# syntax=docker/dockerfile:1
# Build from the repo root:  docker build -f backend/Dockerfile -t japan-roulette-api .
FROM python:3.13-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    JAPAN_DATA_PATH=/srv/shared/japan-data.json PORT=8080
WORKDIR /srv/backend

COPY backend/requirements.txt .
RUN pip install -r requirements.txt

COPY shared/japan-data.json /srv/shared/japan-data.json
COPY backend/app ./app

RUN useradd --create-home --uid 10001 api
USER api

EXPOSE 8080
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --proxy-headers --no-server-header"]

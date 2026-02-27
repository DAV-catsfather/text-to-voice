FROM nvidia/cuda:12.4.1-runtime-ubuntu22.04

ENV PYTHONUNBUFFERED=1 DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-pip libsndfile1 sox libsox-fmt-all && \
    rm -rf /var/lib/apt/lists/* && \
    ln -sf python3 /usr/bin/python

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir numpy torch && \
    pip install --no-cache-dir -r requirements.txt

COPY app/ app/
COPY static/ static/
COPY story/ story/

RUN mkdir -p voices output

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 DB_PATH=/data/thermoguard.db PORT=8000
WORKDIR /srv

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY config.yaml ./config.yaml
COPY ecodc_sample_server_data.csv ./ecodc_sample_server_data.csv
# Optional topology: mount ./config to /srv/config to provide config/topology.json.
RUN mkdir -p /data /srv/config

EXPOSE 8000
# Render (and most PaaS) inject $PORT.
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]

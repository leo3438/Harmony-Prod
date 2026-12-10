FROM python:3.11-slim

LABEL org.opencontainers.image.title="Harmony"
LABEL org.opencontainers.image.description="Gestionnaire multi-cluster Proxmox VE"
LABEL org.opencontainers.image.licenses="MIT"

RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# Sans droits root : seul le dossier de données est modifiable
RUN useradd --uid 10001 --create-home harmony \
    && install -d -o harmony -g harmony -m 700 /app/data
USER harmony

EXPOSE 5000

CMD ["gunicorn", "run:app"]

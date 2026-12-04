FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ENV=production

WORKDIR /app

COPY requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir --upgrade pip && \
    grep -v "emergentagent.com" requirements.txt | grep -v "^emergentintegrations" > /tmp/req-clean.txt && \
    pip install --no-cache-dir -r /tmp/req-clean.txt && \
    pip install --no-cache-dir psutil

COPY . /app

RUN useradd -m travoo && chown -R travoo:travoo /app
USER travoo

EXPOSE 8001

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8001/health', timeout=3)" || exit 1

CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8001", "--workers", "2"]

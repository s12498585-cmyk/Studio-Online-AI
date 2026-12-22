FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 HF_HOME=/models STUDIO_BIND=0.0.0.0 PORT=7860 HF_HUB_DISABLE_TELEMETRY=1
WORKDIR /app
COPY requirements.txt .
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/* && pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu "torch>=2.8,<3" && pip install --no-cache-dir -r requirements.txt && useradd -m -u 1000 studio && mkdir -p /models && chown studio:studio /models
RUN pip install --no-cache-dir --only-binary=:all: --extra-index-url https://abetlen.github.io/llama-cpp-python/whl/cpu llama-cpp-python==0.3.38
COPY server.py inference.py ./
COPY public/ public/
COPY training/ training/
USER studio
EXPOSE 7860
CMD ["python","server.py"]

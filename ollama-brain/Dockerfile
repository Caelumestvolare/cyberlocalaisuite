FROM ollama/ollama:latest

ENV OLLAMA_HOST=0.0.0.0:11434 \
    OLLAMA_MODELS=/models \
    OLLAMA_KEEP_ALIVE=-1 \
    OLLAMA_NUM_PARALLEL=1

ARG OLLAMA_MODEL=huihui_ai/qwen3.5-abliterated:4b
RUN set -eu; \
    ollama serve >/tmp/ollama-build.log 2>&1 & \
    server_pid=$!; \
    ready=0; \
    attempt=0; \
    while [ "$attempt" -lt 60 ]; do \
      if ollama list >/dev/null 2>&1; then ready=1; break; fi; \
      attempt=$((attempt + 1)); \
      sleep 2; \
    done; \
    if [ "$ready" -ne 1 ]; then cat /tmp/ollama-build.log; kill "$server_pid" || true; exit 1; fi; \
    ollama pull "$OLLAMA_MODEL"; \
    kill "$server_pid"; \
    wait "$server_pid" || true

EXPOSE 11434
ENTRYPOINT ["ollama", "serve"]

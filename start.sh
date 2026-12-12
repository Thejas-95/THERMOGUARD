#!/usr/bin/env bash
set -euo pipefail

# Locate uvicorn / python across Render's Python runtime paths
for candidate in \
  "/opt/render/project/src/.venv/bin/uvicorn" \
  ".venv/bin/uvicorn" \
  "/opt/render/project/python"/Python-*/bin/uvicorn \
  "$HOME/.local/bin/uvicorn" \
  "$(command -v uvicorn 2>/dev/null || true)"; do
  if [ -n "$candidate" ] && [ -x "$candidate" ]; then
    exec "$candidate" app.main:app --host 0.0.0.0 --port "${PORT:-8000}"
  fi
done

for py in \
  "/opt/render/project/src/.venv/bin/python" \
  ".venv/bin/python" \
  "/opt/render/project/python"/Python-*/bin/python3 \
  "/opt/render/project/python"/Python-*/bin/python \
  "$(command -v python3 2>/dev/null || true)" \
  "$(command -v python 2>/dev/null || true)"; do
  if [ -n "$py" ] && [ -x "$py" ]; then
    exec "$py" -m uvicorn app.main:app --host 0.0.0.0 --port "${PORT:-8000}"
  fi
done

echo "ERROR: Could not find uvicorn or python. PATH=$PATH" >&2
ls -la /opt/render/project /opt/render/project/src 2>&1 || true
exit 127


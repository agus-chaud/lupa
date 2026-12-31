#!/bin/sh
ROOT=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)

if ! command -v node >/dev/null 2>&1; then
  echo "Lupa necesita Node 20 o superior. No encontré el comando node en el PATH." >&2
  exit 1
fi

NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]" 2>/dev/null || echo 0)
if [ "$NODE_MAJOR" -lt 20 ] 2>/dev/null; then
  echo "Lupa necesita Node 20 o superior. Esta instalación es Node $(node -v 2>/dev/null || echo desconocida)." >&2
  exit 1
fi

if [ ! -f "$ROOT/dist/lupa.mjs" ]; then
  echo "Lupa no encontró $ROOT/dist/lupa.mjs. Desde la raíz del repo, corré npm run bundle." >&2
  exit 1
fi

exec node "$ROOT/dist/lupa.mjs" "$@"

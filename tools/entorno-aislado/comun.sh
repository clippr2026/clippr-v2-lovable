#!/bin/bash
# Valores compartidos por los scripts del entorno aislado. No contiene credenciales.
export PGBIN="${PGBIN:-/Applications/Postgres.app/Contents/Versions/17/bin}"
export AGE="${AGE:-$HOME/.local/bin/age}"
export CLIPPR_AISLADO_DIR="${CLIPPR_AISLADO_DIR:-/private/tmp/clippr-aislado}"
export CLIPPR_AISLADO_PG_PORT="${CLIPPR_AISLADO_PG_PORT:-55470}"
export CLIPPR_AISLADO_API_PORT="${CLIPPR_AISLADO_API_PORT:-54399}"
export RESPALDOS="${RESPALDOS:-$HOME/Clippr-Backups}"
# Clave PÚBLICA de cifrado de respaldos (no es secreta). La privada vive solo en ~/.clippr-backup-keys.
export AGE_PUB="age1le8uypyusnf9fr2vy560uyhh5dkrmur69d9ussp99vmdqd2ems0scdssll"
export AGE_KEY="${AGE_KEY:-$HOME/.clippr-backup-keys/clippr-backup-key.txt}"
HERR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; export HERR
psql_copia() { "$PGBIN/psql" -h "$CLIPPR_AISLADO_DIR/socket" -p "$CLIPPR_AISLADO_PG_PORT" -U postgres -X -At -d t "$@"; }

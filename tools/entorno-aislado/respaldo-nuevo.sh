#!/bin/bash
# Crea un respaldo NUEVO de producción, cifrado, en ~/Clippr-Backups (solo lectura sobre producción).
# La conexión se toma del Llavero de macOS (clippr-prod-db-url); nunca se imprime ni se guarda.
# Uso: respaldo-nuevo.sh [etiqueta]
set -euo pipefail
source "$(dirname "$0")/comun.sh"
ETQ="${1:-pruebas-aisladas}"
U="$(security find-generic-password -s clippr-prod-db-url -w)"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
"$PGBIN/pg_dump" "$U" -Fc --no-owner -f "$TMP/v.dump"
[ -s "$TMP/v.dump" ] || { echo "FALLA: respaldo vacío"; exit 1; }
F="$RESPALDOS/$ETQ-$(date +%Y%m%d-%H%M).dump.age"
"$AGE" -r "$AGE_PUB" < "$TMP/v.dump" > "$F"
"$AGE" -d -i "$AGE_KEY" "$F" | cmp - "$TMP/v.dump" && echo "Respaldo cifrado y verificado: $F"
unset U

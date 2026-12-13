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
unset U
"$AGE" -d -i "$AGE_KEY" "$F" | cmp - "$TMP/v.dump" || { echo "FALLA: la copia cifrada no coincide"; exit 1; }
"$PGBIN/pg_restore" --list "$TMP/v.dump" > /dev/null || { echo "FALLA: pg_restore no lee el respaldo"; exit 1; }
chmod 600 "$F"
echo "Respaldo cifrado y verificado: $F"
# Regla: todo respaldo queda cifrado en la Mac y en Google Drive. Se sube y se espera la confirmación de la nube.
"$(dirname "$0")/../respaldos/subir-a-drive.sh" --esperar 15 || echo "AVISO: Google Drive todavía no confirmó la subida; volvé a correr tools/respaldos/subir-a-drive.sh"

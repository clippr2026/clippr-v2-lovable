#!/bin/bash
# Apaga la copia y BORRA todos sus datos (copia descifrada, registros de escrituras y sesiones locales).
source "$(dirname "$0")/comun.sh"
D="$CLIPPR_AISLADO_DIR"
[ -f "$D/data/postmaster.pid" ] && "$PGBIN/pg_ctl" -D "$D/data" stop -m fast -s >/dev/null 2>&1
[ -n "$D" ] && [ "$D" != "/" ] && rm -rf "${D:?}"
"$HERR/app-qrcode.sh" quitar >/dev/null 2>&1 || true
echo "Entorno aislado apagado y borrado ($D)."

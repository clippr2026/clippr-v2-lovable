#!/bin/bash
# Levanta la COPIA AISLADA a partir de un respaldo cifrado (por defecto el más reciente de ~/Clippr-Backups).
# La copia corre solo por socket local (sin puerto de red) y se le quitan las direcciones de almacenamiento de producción.
# Uso: levantar.sh [archivo.dump.age]
set -euo pipefail
source "$(dirname "$0")/comun.sh"
# «|| true»: con muchos respaldos, ls se corta al cerrar head y, con pipefail, el script terminaba sin aviso.
F="${1:-$(ls -t "$RESPALDOS"/*.dump.age | head -1 || true)}"
D="$CLIPPR_AISLADO_DIR"
"$HERR/detener.sh" >/dev/null 2>&1 || true
mkdir -p "$D/socket" "$D/registros"; chmod 700 "$D"
echo "Respaldo: $F"
"$PGBIN/initdb" -D "$D/data" -U postgres -A trust >/dev/null
# listen_addresses vacío = sin TCP: solo se puede entrar por el socket de esta carpeta.
"$PGBIN/pg_ctl" -D "$D/data" -o "-p $CLIPPR_AISLADO_PG_PORT -c listen_addresses= -k $D/socket" -l "$D/registros/postgres.log" -w start >/dev/null
P() { "$PGBIN/psql" -h "$D/socket" -p "$CLIPPR_AISLADO_PG_PORT" -U postgres -X -At "$@"; }
P -d postgres -q -c "create database t"
for r in anon authenticated service_role authenticator supabase_admin supabase_auth_admin pgbouncer supabase_storage_admin supabase_realtime_admin dashboard_user supabase_replication_admin supabase_read_only_user; do P -d postgres -q -c "create role $r" 2>/dev/null || true; done
P -d postgres -q -c "alter role authenticator login noinherit; grant anon, authenticated, service_role to authenticator" 2>/dev/null || true
# Se restaura con permisos (grants) para que la copia tenga los mismos que producción.
"$AGE" -d -i "$AGE_KEY" "$F" | "$PGBIN/pg_restore" -h "$D/socket" -p "$CLIPPR_AISLADO_PG_PORT" -U postgres -d t --no-owner > "$D/registros/restore.log" 2>&1 || true
echo "Avisos de restauración (roles/extensiones de Supabase, esperables): $(grep -c ERROR "$D/registros/restore.log" || true)"
"$HERR/desconectar.sh"
"$HERR/verificar-aislamiento.sh"
echo "Pagos: $(P -d t -c 'select count(*) from payments') · Comisiones: $(P -d t -c 'select count(*) from commission_records')"
echo "Listo. Siguiente: arrancar 'aislado-api' y 'aislado-app' (ver README.md)."

#!/bin/bash
# Prueba de recuperación COMPLETA, en una base temporal de la Mac (sin red, se borra al terminar; nunca toca
# producción). Comprueba que un respaldo cifrado de la base y los archivos de Storage cifrados se recuperan juntos:
#   1. Base: restaura el volcado y controla datos del negocio, cuentas de acceso (auth.users / auth.identities con
#      contraseña cifrada), permisos (reglas RLS, permisos por tabla, roles del equipo) y metadatos de Storage.
#   2. Archivos: descifra la última versión de cada archivo de Storage respaldado y controla su huella (MD5/eTag).
#   3. Cruce: cada archivo público que la base restaurada dice tener está entre los archivos recuperados.
# No imprime datos personales: solo conteos.
# Uso: probar-restauracion.sh [respaldo.dump.age]   (por defecto el diario más reciente)
set -uo pipefail
source "$(dirname "$0")/../entorno-aislado/comun.sh"
F="${1:-$(ls -t "$RESPALDOS"/diarios/clippr_prod_*.dump.age 2>/dev/null | head -1)}"
[ -f "$F" ] || { echo "FALLA: no hay respaldo para probar"; exit 1; }
D="$(mktemp -d /private/tmp/crp.XXXX)"; mkdir -p "$D/s"
PUERTO=55490
limpiar() { "$PGBIN/pg_ctl" -D "$D/data" -m fast stop >/dev/null 2>&1; rm -rf "$D"; }
trap limpiar EXIT
P() { "$PGBIN/psql" -h "$D/s" -p $PUERTO -U postgres -X -At -d r "$@"; }
"$PGBIN/initdb" -D "$D/data" -U postgres -A trust >/dev/null || { echo "FALLA: initdb"; exit 1; }
"$PGBIN/pg_ctl" -D "$D/data" -o "-p $PUERTO -c listen_addresses= -k $D/s" -l "$D/pg.log" -w start >/dev/null || { echo "FALLA: no arranca la base temporal"; exit 1; }
"$PGBIN/psql" -h "$D/s" -p $PUERTO -U postgres -X -q -d postgres -c "create database r" >/dev/null
for r in anon authenticated service_role authenticator supabase_admin supabase_auth_admin supabase_storage_admin dashboard_user pgbouncer supabase_realtime_admin supabase_replication_admin supabase_read_only_user; do
  "$PGBIN/psql" -h "$D/s" -p $PUERTO -U postgres -X -q -d postgres -c "create role $r" >/dev/null 2>&1 || true
done
"$AGE" -d -i "$AGE_KEY" "$F" | "$PGBIN/pg_restore" -h "$D/s" -p $PUERTO -U postgres -d r --no-owner > "$D/r.log" 2>&1 || true

mal=0
chk() { # nombre consulta minimo
  local v; v="$(P -c "$2" 2>/dev/null)"; v="${v:-0}"
  if [ "$v" -ge "$3" ] 2>/dev/null; then echo "  ok  $1: $v"; else echo "  MAL $1: $v (mínimo $3)"; mal=$((mal+1)); fi
}
echo "Respaldo: $(basename "$F")"
echo "Base de datos:"
chk "tablas de la app" "select count(*) from pg_tables where schemaname='public'" 100
chk "turnos" "select count(*) from public.appointments" 1
chk "cobros" "select count(*) from public.payments" 1
chk "comisiones" "select count(*) from public.commission_records" 1
chk "clientes" "select count(*) from public.clients" 1
chk "cierres de caja" "select count(*) from public.caja_cierres" 1
chk "negocios" "select count(*) from public.businesses" 1
chk "sucursales" "select count(*) from public.branches" 1
echo "Cuentas y permisos:"
chk "cuentas de acceso (auth.users)" "select count(*) from auth.users" 1
chk "cuentas con contraseña cifrada" "select count(*) from auth.users where encrypted_password is not null and encrypted_password <> ''" 1
chk "identidades de acceso" "select count(*) from auth.identities" 1
chk "integrantes del equipo" "select count(*) from public.team_members" 1
chk "integrantes con cuenta existente" "select count(*) from public.team_members t join auth.users u on u.id=t.auth_user_id" 1
chk "reglas de acceso por fila (RLS)" "select count(*) from pg_policies where schemaname='public'" 50
chk "permisos por tabla para la app" "select count(*) from information_schema.role_table_grants where table_schema='public' and grantee='authenticated'" 50
chk "funciones del servidor" "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'" 50
echo "Storage (metadatos en la base):"
chk "archivos registrados" "select count(*) from storage.objects" 1
chk "buckets" "select count(*) from storage.buckets" 1

echo "Storage (archivos cifrados):"
MANIF="$RESPALDOS/storage/manifiesto.tsv"
if [ -s "$MANIF" ]; then
  # Última versión respaldada de cada archivo.
  awk -F'\t' '{u[$1]=$0} END {for (k in u) print u[k]}' "$MANIF" > "$D/ultimos.tsv"
  tot=0; okf=0
  while IFS=$'\t' read -r clave etag tam archivo fecha; do
    tot=$((tot+1))
    h="$("$AGE" -d -i "$AGE_KEY" "$RESPALDOS/$archivo" 2>/dev/null | md5 -q)"
    if [[ "$etag" =~ ^[0-9a-f]{32}$ ]]; then [ "$h" = "$etag" ] && okf=$((okf+1)); else [ -n "$h" ] && okf=$((okf+1)); fi
  done < "$D/ultimos.tsv"
  if [ "$okf" -eq "$tot" ]; then echo "  ok  archivos que se descifran con su huella original: $okf de $tot"; else echo "  MAL archivos recuperables: $okf de $tot"; mal=$((mal+1)); fi
  # Cruce: archivos públicos registrados en la base restaurada que no están respaldados.
  P -F$'\t' -c "select o.bucket_id||'/'||o.name from storage.objects o join storage.buckets b on b.id=o.bucket_id where b.public and o.name not like '%.emptyFolderPlaceholder'" | sort > "$D/en_base.txt"
  cut -f1 "$D/ultimos.tsv" | sort > "$D/respaldados.txt"
  falt="$(comm -23 "$D/en_base.txt" "$D/respaldados.txt" | wc -l | tr -d ' ')"
  if [ "$falt" -eq 0 ]; then echo "  ok  archivos públicos de la base con copia cifrada: todos ($(wc -l < "$D/en_base.txt" | tr -d ' '))"; else echo "  MAL archivos públicos de la base sin copia: $falt"; mal=$((mal+1)); fi
  priv="$(P -c "select count(*) from storage.objects o join storage.buckets b on b.id=o.bucket_id where not b.public and o.name not like '%.emptyFolderPlaceholder'")"
  privr="$(P -F$'\t' -c "select o.bucket_id||'/'||o.name from storage.objects o join storage.buckets b on b.id=o.bucket_id where not b.public and o.name not like '%.emptyFolderPlaceholder'" | sort | comm -12 - "$D/respaldados.txt" | wc -l | tr -d ' ')"
  echo "  --  archivos privados con copia cifrada: $privr de $priv"
else
  echo "  MAL no hay manifiesto de Storage"; mal=$((mal+1))
fi
echo "Avisos de restauración (piezas propias de Supabase que la base temporal no tiene): $(grep -c 'error:' "$D/r.log")"
[ $mal -eq 0 ] && echo "RESULTADO: recuperación completa verificada" || echo "RESULTADO: $mal controles fallaron"
[ $mal -eq 0 ]

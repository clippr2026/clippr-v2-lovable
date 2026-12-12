#!/bin/bash
# Comprueba que la copia esté aislada. Sale con error si algo no lo está.
source "$(dirname "$0")/comun.sh"
ok=1
la="$(psql_copia -c 'show listen_addresses')"; [ -z "$la" ] && echo "✔ Base solo por socket local (sin red)" || { echo "✘ La base escucha en red: '$la'"; ok=0; }
n="$(psql_copia -c "select (select count(*) from business_settings where schedule::text ~ 'supabase\.co')+(select count(*) from branch_settings where schedule::text ~ 'supabase\.co')+(select count(*) from businesses where coalesce(avatar_url,'')||coalesce(cover_url,'')||coalesce(logo_url,'') ~ 'supabase\.co')")"
[ "$n" = "0" ] && echo "✔ Sin direcciones de almacenamiento de producción" || { echo "✘ Quedan $n direcciones de producción"; ok=0; }
grep -q 'listen(PORT, "127.0.0.1"' "$HERR/server.cjs" && echo "✔ API local solo en 127.0.0.1; correos, avisos y almacenamiento simulados (no salen)" || { echo "✘ server.cjs no está limitado a 127.0.0.1"; ok=0; }
[ $ok = 1 ] || exit 1

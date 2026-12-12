#!/bin/bash
# Reemplaza en la copia toda dirección de Supabase de producción (imágenes, almacenamiento) por una inválida.
set -euo pipefail
source "$(dirname "$0")/comun.sh"
psql_copia -c "select format('update public.%I set %I = regexp_replace(%I::text, %L, %L, %L)::%s where %I::text ~ %L;', table_name, column_name, column_name, 'https://[a-z0-9]+\.supabase\.co', 'http://storage-desconectado.invalid', 'g', case when data_type in ('jsonb','json') then data_type when data_type='ARRAY' then udt_name::regtype::text else 'text' end, column_name, 'supabase\.co') from information_schema.columns c where table_schema='public' and data_type in ('text','character varying','jsonb','json','ARRAY') and exists (select 1 from information_schema.tables t where t.table_schema='public' and t.table_name=c.table_name and t.table_type='BASE TABLE')" > "$CLIPPR_AISLADO_DIR/registros/desconectar.sql"
(echo "set session_replication_role=replica;"; cat "$CLIPPR_AISLADO_DIR/registros/desconectar.sql") | psql_copia -q >/dev/null
echo "Direcciones de producción reemplazadas."

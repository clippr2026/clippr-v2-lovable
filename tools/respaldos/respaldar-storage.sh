#!/bin/bash
# Respaldo INCREMENTAL y cifrado de los archivos de Supabase Storage (fotos de profesionales, servicios,
# productos, logos, portadas, comprobantes, selfies de fichaje…), para todos los buckets, actuales y futuros.
#
# - El proyecto y la lista de archivos salen de storage.objects (consulta de solo lectura a la base, conexión del Llavero).
# - Solo se descargan los archivos nuevos o modificados (se compara la huella eTag y el tamaño con el manifiesto).
# - Cada archivo se cifra con la clave pública de respaldos (age) y se verifica descifrándolo antes de anotarlo.
# - Una versión modificada se guarda como archivo NUEVO: nunca se pisa ni se borra una copia cifrada, tampoco si el
#   archivo se borra de Storage.
# - Buckets públicos: se descargan por su dirección pública. Buckets privados: necesitan la clave de servicio de
#   Supabase guardada por el dueño en el Llavero como «clippr-prod-storage-key»; sin ella se saltean y se avisa.
# - Las claves nunca se imprimen, no se pasan por la línea de comandos ni se escriben a disco.
# La subida a Google Drive la hace subir-a-drive.sh (carpeta Clippr-Backups/storage).
#
# Salida: 0 todo bien · 1 hubo fallas · 3 faltan buckets privados por falta de clave.
set -uo pipefail
source "$(dirname "$0")/../entorno-aislado/comun.sh"
DEST="$RESPALDOS/storage"
MANIF="$DEST/manifiesto.tsv"
mkdir -p "$DEST"; chmod 700 "$DEST"; touch "$MANIF"; chmod 600 "$MANIF"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

U="$(security find-generic-password -s clippr-prod-db-url -w 2>/dev/null)"
[ -n "$U" ] || { echo "FALLA: no se pudo leer la conexión a la base del Llavero"; exit 1; }
# El proyecto se deduce de la misma conexión (usuario postgres.<proyecto> o host db.<proyecto>.supabase.co).
REF="$(printf '%s' "$U" | sed -nE 's#^postgres(ql)?://postgres\.([a-z0-9]+):.*#\2#p')"
[ -n "$REF" ] || REF="$(printf '%s' "$U" | sed -nE 's#.*@db\.([a-z0-9]+)\.supabase\.co.*#\1#p')"
[ -n "$REF" ] || { unset U; echo "FALLA: no se pudo deducir el proyecto de Supabase"; exit 1; }
BASEURL="https://$REF.supabase.co"
"$PGBIN/psql" "$U" -X -At -F$'\t' -v ON_ERROR_STOP=1 > "$TMP/objetos.tsv" 2>"$TMP/psql.err" <<'SQL'
begin read only;
select b.id, b.public, o.name, coalesce(o.metadata->>'eTag', o.updated_at::text), coalesce(o.metadata->>'size','-')
from storage.objects o join storage.buckets b on b.id = o.bucket_id
where o.name not like '%.emptyFolderPlaceholder'
order by 1, 3;
rollback;
SQL
st=$?; unset U
[ $st -eq 0 ] || { echo "FALLA: no se pudo leer la lista de archivos de Storage"; exit 1; }

CLAVE_OK=0; security find-generic-password -s clippr-prod-storage-key -w >/dev/null 2>&1 && CLAVE_OK=1
nuevos=0; mal=0; sin_clave=0
# Una sola comparación contra el manifiesto: quedan solo los archivos nuevos o modificados.
awk -F'\t' 'NR==FNR {m[$1 "\t" $2]=1; next} {e=$4; gsub(/"/,"",e); if (!(($1 "/" $3 "\t" e) in m)) print}' \
  "$MANIF" "$TMP/objetos.tsv" > "$TMP/pendientes.tsv"
iguales=$(( $(wc -l < "$TMP/objetos.tsv") - $(wc -l < "$TMP/pendientes.tsv") ))
while IFS=$'\t' read -r bucket publico nombre etag tam; do
  [ -n "$nombre" ] || continue
  clave="$bucket/$nombre"
  e="$(printf '%s' "$etag" | tr -d '"')"
  [ "$publico" = "t" ] || [ $CLAVE_OK -eq 1 ] || { sin_clave=$((sin_clave+1)); continue; }
  ruta="$(python3 -I -c 'import sys,urllib.parse; print(urllib.parse.quote(sys.argv[1], safe="/"))' "$nombre")"
  rm -f "$TMP/a"
  if [ "$publico" = "t" ]; then
    curl -fsS --max-time 120 --retry 3 -o "$TMP/a" "$BASEURL/storage/v1/object/public/$bucket/$ruta" 2>>"$TMP/curl.err" || { mal=$((mal+1)); echo "FALLA al descargar: $clave"; continue; }
  else
    # La clave va por un archivo de configuración leído de la entrada estándar: no aparece en la lista de procesos.
    { k="$(security find-generic-password -s clippr-prod-storage-key -w)"; printf 'header = "Authorization: Bearer %s"\nheader = "apikey: %s"\n' "$k" "$k"; unset k; } | \
      curl -fsS --max-time 120 --retry 3 -K - -o "$TMP/a" "$BASEURL/storage/v1/object/authenticated/$bucket/$ruta" 2>>"$TMP/curl.err" || { mal=$((mal+1)); echo "FALLA al descargar: $clave"; continue; }
  fi
  # Integridad de la descarga: tamaño y, cuando el eTag es un MD5 simple, también la huella.
  if [ "$tam" != "-" ] && [ "$(stat -f %z "$TMP/a")" != "$tam" ]; then mal=$((mal+1)); echo "FALLA: tamaño distinto: $clave"; continue; fi
  if [[ "$e" =~ ^[0-9a-f]{32}$ ]] && [ "$(md5 -q "$TMP/a")" != "$e" ]; then mal=$((mal+1)); echo "FALLA: huella distinta: $clave"; continue; fi
  # Cada versión tiene su propio archivo cifrado (la huella va en el nombre): nunca se pisa una anterior.
  dest="$DEST/$bucket/$nombre.${e:0:12}.age"
  mkdir -p "$(dirname "$dest")"
  if [ ! -f "$dest" ]; then "$AGE" -r "$AGE_PUB" -o "$dest" "$TMP/a" && chmod 600 "$dest"; fi
  if ! "$AGE" -d -i "$AGE_KEY" "$dest" 2>/dev/null | cmp -s - "$TMP/a"; then mal=$((mal+1)); echo "FALLA: la copia cifrada no coincide: $clave"; continue; fi
  printf '%s\t%s\t%s\t%s\t%s\n' "$clave" "$e" "$tam" "${dest#"$RESPALDOS"/}" "$(date '+%Y-%m-%d %H:%M')" >> "$MANIF"
  nuevos=$((nuevos+1))
done < "$TMP/pendientes.tsv"

echo "Storage: $nuevos nuevos o modificados respaldados · $iguales sin cambios · $mal fallas · $sin_clave privados sin clave"
[ $mal -gt 0 ] && exit 1
[ $sin_clave -gt 0 ] && exit 3
exit 0

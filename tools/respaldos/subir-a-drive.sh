#!/bin/bash
# Sube a Google Drive las copias cifradas (.age) de los respaldos MANUALES de la carpeta de respaldos (los
# automáticos diarios/semanales/mensuales ya los sube backup_clippr.sh) y confirma cada una en tres pasos:
#   1. copiada: el archivo en la carpeta de Drive tiene la misma huella (sha256) que el local;
#   2. en la nube: Google Drive marca el archivo como subido (kMDItemIsUploaded = 1), no solo en la carpeta local;
#   3. recuperable: la copia de Drive se descifra con la clave de respaldos (y, si es un volcado de la base,
#      pg_restore puede leerla).
# Nunca borra nada, ni en la Mac ni en Drive. Lo ya confirmado queda anotado en estado-drive.tsv y no se repite.
#
# Uso: subir-a-drive.sh [--esperar MINUTOS]   (espera hasta que Drive confirme la subida de todo, o hasta MINUTOS)
set -euo pipefail
source "$(dirname "$0")/../entorno-aislado/comun.sh"
DIR="$RESPALDOS"
DRIVE="${CLIPPR_DRIVE_RESPALDOS:-$HOME/Library/CloudStorage/GoogleDrive-aurostyloadmi@gmail.com/Mi unidad/Clippr-Backups}/manuales"
ESTADO="$DIR/estado-drive.tsv"
ESPERAR=0; [ "${1:-}" = "--esperar" ] && ESPERAR="${2:-60}"
[ -d "$(dirname "$DRIVE")" ] || { echo "FALTA la carpeta de Google Drive ($(dirname "$DRIVE")). No se sube nada."; exit 1; }
[ -r "$AGE_KEY" ] || { echo "FALTA la clave de respaldos para verificar. No se sube nada."; exit 1; }
mkdir -p "$DRIVE"; touch "$ESTADO"; chmod 600 "$ESTADO"
CANDADO="$DIR/.subir-a-drive.lock"
# Un candado de más de 6 horas es de una corrida que se cortó: se descarta.
[ -d "$CANDADO" ] && [ $(( $(date +%s) - $(stat -f %m "$CANDADO") )) -gt 21600 ] && rmdir "$CANDADO" 2>/dev/null
mkdir "$CANDADO" 2>/dev/null || { echo "Ya hay una subida en curso; esta no hace nada."; exit 1; }
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP" "$CANDADO"' EXIT

confirmado() { grep -qxF "$1"$'\t'"confirmado" "$ESTADO"; }

pasada() {
  pend=0; conf=0; mal=0
  # Todas las copias .age manuales, también en subcarpetas (se conserva la ruta). Los automáticos
  # (diarios/semanales/mensuales) los sube backup_clippr.sh; .tmp es su carpeta de trabajo.
  while IFS= read -r f; do
    b="${f#"$DIR"/}"
    confirmado "$b" && { conf=$((conf+1)); continue; }
    d="$DRIVE/$b"; mkdir -p "$(dirname "$d")"
    h="$(shasum -a 256 "$f" | cut -d' ' -f1)"
    if [ ! -f "$d" ] || [ "$(shasum -a 256 "$d" | cut -d' ' -f1)" != "$h" ]; then
      cp "$f" "$d"
      [ "$(shasum -a 256 "$d" | cut -d' ' -f1)" = "$h" ] || { echo "FALLA: la copia en Drive no coincide: $b"; mal=$((mal+1)); continue; }
    fi
    if [ "$(mdls -raw -name kMDItemIsUploaded "$d" 2>/dev/null)" != "1" ]; then
      pend=$((pend+1))
      # Más de 2 días sin que Drive confirme: lo informa para que el mantenimiento avise.
      [ $(( $(date +%s) - $(stat -f %m "$f") )) -gt 172800 ] && echo "ATRASADO: $b"
      continue
    fi
    # Recuperable desde Drive: se descifra la copia de Drive (no la local).
    if ! "$AGE" -d -i "$AGE_KEY" -o "$TMP/x" "$d" 2>/dev/null; then echo "FALLA: no se descifra desde Drive: $b"; mal=$((mal+1)); continue; fi
    if [[ "$b" == *.dump.age ]] && ! "$PGBIN/pg_restore" --list "$TMP/x" >/dev/null 2>&1; then echo "FALLA: pg_restore no lee la copia de Drive: $b"; mal=$((mal+1)); rm -f "$TMP/x"; continue; fi
    rm -f "$TMP/x"
    printf '%s\tconfirmado\n' "$b" >> "$ESTADO"; conf=$((conf+1))
  done < <(find "$DIR" -type f -name '*.age' -not -path "$DIR/.tmp/*" -not -path "$DIR/diarios/*" \
             -not -path "$DIR/semanales/*" -not -path "$DIR/mensuales/*" | sort)
}

inicio=$(date +%s)
while true; do
  pasada
  echo "$(date '+%H:%M') · confirmados en la nube y recuperables: $conf · esperando a Drive: $pend · fallas: $mal"
  [ "$pend" -eq 0 ] && break
  [ $(( ($(date +%s) - inicio) / 60 )) -ge "$ESPERAR" ] && break
  sleep 60
done
[ "$mal" -eq 0 ] && [ "$pend" -eq 0 ]

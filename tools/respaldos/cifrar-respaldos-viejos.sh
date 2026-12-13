#!/bin/bash
# Cifra los respaldos viejos que quedaron SIN cifrar en la carpeta de respaldos, verifica cada copia y detecta
# duplicados. NUNCA borra nada: el borrado de originales es un paso aparte (borrar-originales-verificados.sh) que
# exige que la copia cifrada vuelva a verificarse en ese momento.
#
# Para cada archivo de datos sin cifrar (.dump .sql .csv .patch .tgz .txt; no scripts, logs ni configuración):
#   1. calcula su huella (sha256); si otro archivo tiene exactamente el mismo contenido, se marca como duplicado
#      y no se cifra dos veces;
#   2. cifra con la clave pública de respaldos (age) a <archivo>.age, sin tocar el original;
#   3. verifica: descifra la copia y la compara byte a byte con el original; en volcados de PostgreSQL (.dump)
#      además comprueba que pg_restore pueda leer su contenido;
#   4. anota todo en un inventario (inventario-cifrado-AAAAMMDD-HHMM.tsv) dentro de la misma carpeta.
#
# En el inventario, «-» marca un campo vacío.
# Uso: cifrar-respaldos-viejos.sh [--probar]     (--probar: solo muestra qué haría, no escribe nada)
set -euo pipefail
source "$(dirname "$0")/../entorno-aislado/comun.sh"
DIR="$RESPALDOS"
PROBAR="${1:-}"
[ -r "$AGE_KEY" ] || { echo "FALTA la clave privada de respaldos para verificar ($AGE_KEY). No se hace nada."; exit 1; }
INV="$DIR/inventario-cifrado-$(date +%Y%m%d-%H%M).tsv"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

# Archivos de datos sin cifrar (fuera de la carpeta de trabajo .tmp del respaldo automático).
find "$DIR" -type f \( -name '*.dump' -o -name '*.sql' -o -name '*.csv' -o -name '*.patch' -o -name '*.tgz' -o -name '*.txt' \) \
  -not -path "$DIR/.tmp/*" -not -name 'inventario-cifrado-*' | sort > "$TMP/lista"

printf 'original\tsha256\tcifrado\testado\tduplicado_de\n' > "$TMP/inv"
ok=0; dup=0; mal=0
while IFS= read -r f; do
  h="$(shasum -a 256 "$f" | cut -d' ' -f1)"
  previo="$(awk -F'\t' -v h="$h" '$2==h && $5=="-" {print $1; exit}' "$TMP/inv")"
  if [ -n "$previo" ]; then
    printf '%s\t%s\t%s\t%s\t%s\n' "$f" "$h" "-" "duplicado" "$previo" >> "$TMP/inv"; dup=$((dup+1)); continue
  fi
  dest="$f.age"
  if [ -n "$PROBAR" ]; then
    printf '%s\t%s\t%s\t%s\t-\n' "$f" "$h" "$dest" "se cifraría" >> "$TMP/inv"; continue
  fi
  if [ -e "$dest" ]; then
    # Ya existe una copia cifrada con ese nombre: solo se verifica (nunca se pisa).
    :
  else
    "$AGE" -r "$AGE_PUB" -o "$dest" "$f"
    chmod 600 "$dest"
  fi
  estado="verificado"
  if ! "$AGE" -d -i "$AGE_KEY" "$dest" | cmp -s - "$f"; then estado="FALLA: no coincide al descifrar"; fi
  if [ "$estado" = "verificado" ] && [[ "$f" == *.dump ]]; then
    "$AGE" -d -i "$AGE_KEY" "$dest" > "$TMP/x.dump"
    "$PGBIN/pg_restore" --list "$TMP/x.dump" > /dev/null 2>&1 || estado="FALLA: pg_restore no lo lee"
    rm -f "$TMP/x.dump"
  fi
  [ "$estado" = "verificado" ] && ok=$((ok+1)) || mal=$((mal+1))
  printf '%s\t%s\t%s\t%s\t-\n' "$f" "$h" "$dest" "$estado" >> "$TMP/inv"
done < "$TMP/lista"

if [ -n "$PROBAR" ]; then
  column -t -s $'\t' "$TMP/inv" | sed "s#$DIR/##g"
  echo "Prueba: no se escribió nada."
  exit 0
fi
cp "$TMP/inv" "$INV"; chmod 600 "$INV"
echo "Cifrados y verificados: $ok · duplicados (no se cifran dos veces): $dup · fallas: $mal"
echo "Inventario: $INV"
echo "No se borró ningún archivo."
[ "$mal" -eq 0 ]

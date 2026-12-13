#!/bin/bash
# Paso aparte, solo con autorización del dueño: borra los originales SIN cifrar que figuran en un inventario de
# cifrar-respaldos-viejos.sh. Antes de borrar cada uno vuelve a comprobar, en ese momento, que su copia cifrada
# existe y descifra byte a byte igual al original (o, si era un duplicado, que el archivo del que es copia tiene
# su copia cifrada verificada). Si algo no coincide, ese archivo NO se borra.
#
# Uso: borrar-originales-verificados.sh <inventario.tsv> [--confirmo]   (sin --confirmo solo muestra qué borraría)
set -euo pipefail
source "$(dirname "$0")/../entorno-aislado/comun.sh"
INV="${1:?Falta el inventario .tsv}"
CONFIRMO="${2:-}"
borrados=0; salteados=0
verificar() { # original cifrado
  [ -f "$2" ] && [ -f "$1" ] && "$AGE" -d -i "$AGE_KEY" "$2" | cmp -s - "$1"
}
# Los campos vacíos vienen como «-» (un tab no es separador fijo para read).
while IFS=$'\t' read -r orig h cif estado dupde; do
  [ "$orig" = "original" ] && continue
  [ -f "$orig" ] || continue
  if [ "$estado" = "duplicado" ]; then
    # El duplicado se borra solo si su contenido sigue siendo idéntico y el archivo del que es copia está cifrado.
    [ "$(shasum -a 256 "$orig" | cut -d' ' -f1)" = "$h" ] && verificar "$dupde" "$dupde.age" || { echo "NO se borra (sin copia verificada): $orig"; salteados=$((salteados+1)); continue; }
  elif [ "$estado" = "verificado" ]; then
    verificar "$orig" "$cif" || { echo "NO se borra (la copia cifrada no coincide): $orig"; salteados=$((salteados+1)); continue; }
  else
    echo "NO se borra ($estado): $orig"; salteados=$((salteados+1)); continue
  fi
  if [ "$CONFIRMO" = "--confirmo" ]; then rm -- "$orig"; echo "borrado: $orig"; else echo "se borraría: $orig"; fi
  borrados=$((borrados+1))
done < "$INV"
echo "Originales $([ "$CONFIRMO" = "--confirmo" ] && echo borrados || echo 'que se borrarían'): $borrados · conservados: $salteados"

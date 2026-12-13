#!/bin/bash
# Paso aparte, solo con autorización del dueño: borra los originales SIN cifrar que figuran en un inventario de
# cifrar-respaldos-viejos.sh. Un original se borra solo si, en ese mismo momento:
#   1. su copia cifrada local descifra byte a byte igual al original;
#   2. esa copia está confirmada en la nube por subir-a-drive.sh (estado-drive.tsv) y Drive la marca como subida;
#   3. la copia de Google Drive también descifra byte a byte igual al original.
# Si era un duplicado exacto, se exige lo mismo para el archivo del que es copia (y que el contenido siga idéntico).
# Ante cualquier duda, el original se conserva. Cada borrado queda anotado en registro-borrado-AAAAMMDD-HHMM.tsv.
#
# Uso: borrar-originales-verificados.sh <inventario.tsv> [--confirmo]   (sin --confirmo solo muestra qué borraría)
set -euo pipefail
source "$(dirname "$0")/../entorno-aislado/comun.sh"
INV="${1:?Falta el inventario .tsv}"
CONFIRMO="${2:-}"
DRIVE="${CLIPPR_DRIVE_RESPALDOS:-$HOME/Library/CloudStorage/GoogleDrive-aurostyloadmi@gmail.com/Mi unidad/Clippr-Backups}/manuales"
ESTADO="$RESPALDOS/estado-drive.tsv"
REG="$RESPALDOS/registro-borrado-$(date +%Y%m%d-%H%M).tsv"
[ "$CONFIRMO" = "--confirmo" ] && { printf 'fecha\toriginal\tsha256\tcopia_cifrada\tverificado_en\n' > "$REG"; chmod 600 "$REG"; }
borrados=0; salteados=0
iguales() { [ -f "$1" ] && [ -f "$2" ] && "$AGE" -d -i "$AGE_KEY" "$2" | cmp -s - "$1"; }
respaldado() { # original cifrado_local -> local, nube confirmada y copia de Drive, todas iguales al original
  local b; b="${2#"$RESPALDOS"/}"   # ruta relativa, igual que en estado-drive.tsv y en Drive
  iguales "$1" "$2" && grep -qxF "$b"$'\t'"confirmado" "$ESTADO" && \
    [ "$(mdls -raw -name kMDItemIsUploaded "$DRIVE/$b" 2>/dev/null)" = "1" ] && iguales "$1" "$DRIVE/$b"
}
# En el inventario, «-» marca un campo vacío.
while IFS=$'\t' read -r orig h cif estado dupde; do
  [ "$orig" = "original" ] && continue
  [ -f "$orig" ] || continue
  [ "$(shasum -a 256 "$orig" | cut -d' ' -f1)" = "$h" ] || { echo "NO se borra (cambió desde el inventario): $orig"; salteados=$((salteados+1)); continue; }
  # Un duplicado se compara directamente con la copia cifrada del archivo idéntico (que puede ya no existir sin cifrar).
  if [ "$estado" = "duplicado" ]; then copia="$dupde.age"
  elif [ "$estado" = "verificado" ]; then copia="$cif"
  else echo "NO se borra ($estado): $orig"; salteados=$((salteados+1)); continue; fi
  if ! respaldado "$orig" "$copia"; then
    echo "NO se borra (copia local o en Drive sin verificar): $orig"; salteados=$((salteados+1)); continue
  fi
  if [ "$CONFIRMO" = "--confirmo" ]; then
    rm -- "$orig"
    printf '%s\t%s\t%s\t%s\t%s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$orig" "$h" "$copia" "Mac + Google Drive" >> "$REG"
    echo "borrado: $orig"
  else echo "se borraría: $orig"; fi
  borrados=$((borrados+1))
done < "$INV"
echo "Originales $([ "$CONFIRMO" = "--confirmo" ] && echo borrados || echo 'que se borrarían'): $borrados · conservados: $salteados"
[ "$CONFIRMO" = "--confirmo" ] && echo "Registro: $REG"
exit 0

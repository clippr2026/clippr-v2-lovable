#!/bin/bash
# Lo llama el respaldo automático (~/Clippr-Backups/backup_clippr.sh, launchd, cada hora de 13 a 20 h) después del
# respaldo diario de la base. No depende de Claude. Hace solo el trabajo pendiente y avisa (avisar.sh) únicamente
# cuando algo necesita intervención del dueño:
#   1. Storage: respalda, cifrado, solo los archivos nuevos o modificados (respaldar-storage.sh).
#   2. Manifiesto de Storage: guarda una copia cifrada cuando cambia (el nombre lleva su huella: no se duplica).
#   3. Google Drive: sube los respaldos manuales y de Storage pendientes y confirma la nube (subir-a-drive.sh).
#   4. Una vez por semana: prueba de recuperación completa en una base temporal (probar-restauracion.sh).
#   5. Controles: respaldo diario al día, espacio en disco, subidas atrasadas.
# Nunca borra respaldos cifrados.
set -uo pipefail
H="$(cd "$(dirname "$0")" && pwd)"
source "$H/../entorno-aislado/comun.sh"
HORA=$((10#$(date +%H))); ULTIMA=20     # los fallos pasajeros se reintentan solos; se avisa en la última pasada del día
avisar() { "$H/avisar.sh" "$@"; }
log() { echo "$(date '+%Y-%m-%d %H:%M:%S') | mantenimiento: $1"; }
problemas=0

# 1. Storage
"$H/respaldar-storage.sh" > /tmp/clippr-storage.$$ 2>&1; rc=$?
log "$(tail -1 /tmp/clippr-storage.$$)"
case $rc in
  0) ;;
  3) avisar "Los archivos privados de Storage (selfies de fichaje y comprobantes) no se respaldan: falta la clave de servicio en el Llavero (clippr-prod-storage-key)." 168 ;;
  *) problemas=1; [ $HORA -ge $ULTIMA ] && avisar "El respaldo de archivos de Storage falló todo el día. Detalle en ~/Clippr-Backups/backup.log" ;;
esac
grep "FALLA" /tmp/clippr-storage.$$ | head -20 | while read -r l; do log "$l"; done
rm -f /tmp/clippr-storage.$$

# 2. Manifiesto cifrado (solo si cambió)
M="$RESPALDOS/storage/manifiesto.tsv"
if [ -s "$M" ]; then
  mkdir -p "$RESPALDOS/storage/manifiestos"
  MC="$RESPALDOS/storage/manifiestos/manifiesto-$(shasum -a 256 "$M" | cut -c1-12).tsv.age"
  [ -f "$MC" ] || { "$AGE" -r "$AGE_PUB" -o "$MC" "$M" && chmod 600 "$MC"; }
fi

# 3. Google Drive (una pasada, sin esperar)
salida="$("$H/subir-a-drive.sh" 2>&1)"; rc=$?
log "$(echo "$salida" | tail -1)"
if echo "$salida" | grep -q "FALLA"; then
  problemas=1; [ $HORA -ge $ULTIMA ] && avisar "No se pudieron subir o verificar respaldos en Google Drive. Detalle en ~/Clippr-Backups/backup.log"
  echo "$salida" | grep "FALLA" | head -20 | while read -r l; do log "$l"; done
fi
atras="$(echo "$salida" | grep -c "^ATRASADO" || true)"
[ "${atras:-0}" -gt 0 ] && avisar "Google Drive no confirma la subida de $atras respaldos desde hace más de 2 días. ¿Drive está abierto y con espacio?"

# 4. Prueba semanal de recuperación (domingos, o si la última correcta tiene más de 8 días)
MARCA="$RESPALDOS/.ultima-prueba-restauracion-ok"
vieja=1; [ -f "$MARCA" ] && [ $(( $(date +%s) - $(stat -f %m "$MARCA") )) -lt $(( 8 * 86400 )) ] && vieja=0
hoy_hecha=0; [ -f "$MARCA" ] && [ "$(date -r "$(stat -f %m "$MARCA")" +%F)" = "$(date +%F)" ] && hoy_hecha=1
if { [ "$(date +%u)" = "7" ] || [ $vieja -eq 1 ]; } && [ $hoy_hecha -eq 0 ]; then
  if "$H/probar-restauracion.sh" > /tmp/clippr-prueba.$$ 2>&1; then
    touch "$MARCA"; log "prueba semanal de recuperación OK"
  else
    log "prueba semanal de recuperación FALLÓ:"; grep "MAL\|FALLA" /tmp/clippr-prueba.$$ | while read -r l; do log "$l"; done
    [ $HORA -ge $ULTIMA ] && avisar "La prueba semanal de recuperación de respaldos falló. Detalle en ~/Clippr-Backups/backup.log"
    problemas=1
  fi
  rm -f /tmp/clippr-prueba.$$
fi

# 5. Controles generales
ult="$(ls -t "$RESPALDOS"/diarios/clippr_prod_*.dump.age 2>/dev/null | head -1)"
if [ -z "$ult" ] || [ $(( $(date +%s) - $(stat -f %m "$ult") )) -gt $(( 2 * 86400 )) ]; then
  avisar "No hay respaldo diario de la base en los últimos 2 días."
fi
libre_gb=$(( $(df -k "$RESPALDOS" | tail -1 | awk '{print $4}') / 1048576 ))
[ $libre_gb -lt 5 ] && avisar "Queda poco espacio en la Mac para respaldos: ${libre_gb} GB libres."

exit $problemas

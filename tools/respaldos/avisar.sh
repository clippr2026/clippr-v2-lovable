#!/bin/bash
# Aviso al dueño SOLO cuando un problema de respaldos necesita su intervención.
# - Notificación de macOS y una línea en ~/Clippr-Backups/PROBLEMAS.txt (lo último arriba de todo es lo vigente).
# - Opcional: iMessage al número o correo guardado en ~/.clippr-backup-keys/aviso-imessage (una línea), para que
#   llegue al iPhone. Sin ese archivo, solo se avisa en la Mac.
# - Un mismo problema se avisa como mucho una vez cada N horas (por defecto 24), para no repetir.
# No escribe claves ni datos: solo el texto del problema.
# Uso: avisar.sh "<texto>" [horas_entre_avisos]
set -uo pipefail
RESPALDOS="${RESPALDOS:-$HOME/Clippr-Backups}"
TXT="${1:?Falta el texto}"; HORAS="${2:-24}"
EST="$RESPALDOS/.avisos"; mkdir -p "$EST"
id="$(printf '%s' "$TXT" | shasum | cut -c1-16)"
if [ -f "$EST/$id" ] && [ $(( $(date +%s) - $(stat -f %m "$EST/$id") )) -lt $(( HORAS * 3600 )) ]; then exit 0; fi
touch "$EST/$id"
echo "$(date '+%Y-%m-%d %H:%M') | $TXT" >> "$RESPALDOS/PROBLEMAS.txt"
esc="${TXT//\"/\'}"
osascript -e "display notification \"$esc\" with title \"Clippr · Respaldos: necesita atención\"" >/dev/null 2>&1 || true
DEST_IM="$(head -1 "$HOME/.clippr-backup-keys/aviso-imessage" 2>/dev/null | tr -d '[:space:]')"
if [ -n "$DEST_IM" ]; then
  osascript - "$DEST_IM" "Clippr · Respaldos: $esc" >/dev/null 2>&1 <<'APPLESCRIPT' || true
on run argv
  tell application "Messages"
    set s to 1st account whose service type = iMessage
    send (item 2 of argv) to participant (item 1 of argv) of s
  end tell
end run
APPLESCRIPT
fi
exit 0

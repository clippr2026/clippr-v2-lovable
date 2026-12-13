# Respaldos de Clippr

Todo corre solo en la Mac (launchd `com.clippr.backup`, cada hora de 13 a 20 h, más al encender), sin Claude.
Script principal: `~/Clippr-Backups/backup_clippr.sh` (fuera del repo); llama a `mantenimiento-diario.sh` de esta carpeta.
Ninguna clave está en el repo ni en los registros: la conexión a la base y la clave de Storage se leen del Llavero
(`clippr-prod-db-url`, `clippr-prod-storage-key`) y los respaldos se cifran con age (clave privada en
`~/.clippr-backup-keys/`).

## Qué se respalda
| Qué | Cómo | Dónde |
|---|---|---|
| Base completa: datos, cuentas de acceso (`auth`, contraseñas cifradas), permisos, reglas RLS, funciones, tareas programadas y metadatos de Storage | `pg_dump` diario completo, cifrado, verificado con `pg_restore` | `diarios/` (semanal y mensual son el mismo archivo enlazado), Mac + Drive |
| Respaldos antes de cada cambio | `tools/entorno-aislado/respaldo-nuevo.sh <etiqueta>` | carpeta principal, Mac + Drive (`manuales/`) |
| Archivos de Storage (todos los buckets, actuales y futuros) | `respaldar-storage.sh`: solo nuevos o modificados, uno cifrado por versión, nunca se pisa | `storage/`, Mac + Drive (`manuales/storage/`) |

## Controles automáticos
- Subida a Drive confirmada en la nube y copia de Drive descifrada (`subir-a-drive.sh`, `estado-drive.tsv`).
- Prueba semanal de recuperación completa en una base temporal (`probar-restauracion.sh`).
- Avisos solo ante problemas (`avisar.sh`): notificación de la Mac, `~/Clippr-Backups/PROBLEMAS.txt` y,
  opcionalmente, iMessage si existe `~/.clippr-backup-keys/aviso-imessage` con un número o correo.
- La poda automática está en pausa: no se borra ningún respaldo cifrado salvo que exista
  `~/Clippr-Backups/retencion-autorizada` (por autorización del dueño).

## Recuperar ante una pérdida total
1. Proyecto Supabase (el mismo o uno nuevo). Restaurar el último diario:
   `age -d -i <clave> clippr_prod_AAAAMMDD.dump.age | pg_restore --no-owner -d <conexión>`.
   En un proyecto nuevo, primero restaurar las tablas de `public` y luego los datos de `auth.users`/`auth.identities`
   y `storage.buckets`/`storage.objects` (`pg_restore --data-only -n auth -n storage`).
2. Archivos: descifrar la última versión de cada archivo según `storage/manifiesto.tsv` (o el último
   `storage/manifiestos/*.age`) y subirlos a su bucket con la misma ruta; el nombre cifrado es `<ruta>.<huella>.age`.
3. Funciones del servidor: desplegar `supabase/functions` desde el repo y cargar sus secretos
   (RESEND_API_KEY, SITE_URL, SUPABASE_SECRET_KEYS, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL, VAPID_PRIVATE_KEY,
   VAPID_SUBJECT, INSTALAR_APP_EN_MAILS). Los valores no se respaldan: se vuelven a generar o cargar.
4. Vercel: actualizar las variables del proyecto si cambió la dirección de Supabase.
5. Probar antes en el entorno aislado: `tools/entorno-aislado/levantar.sh <respaldo>` y `probar-restauracion.sh <respaldo>`.

# Cierre operativo de la auditoría multisucursal (12/12/2026)

## 1. Despliegue de `send-booking-email` — YA ESTÁ DESPLEGADA

No hace falta ejecutar nada a mano. El repositorio tiene el flujo `.github/workflows/deploy-supabase-functions.yml`: cada vez que cambia algo en `supabase/functions/**` y se sube a `main`, GitHub despliega `send-booking-email`, `send-reminders`, `fidelizacion` e `invite-team-member` con las claves guardadas como secretos del repositorio (`SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_ID`). Con `--no-verify-jwt` en las tres públicas, igual que siempre.

Comprobado hoy (API pública de GitHub):
- Ejecución del 12/12 14:04 UTC, commit `da26d3a4`: éxito.
- Ejecución del 12/12 14:13 UTC, commit `40b052af` (la versión final de la función, con identidad, correo de respuesta y enlace de reserva de la sucursal): éxito, los 4 pasos de despliegue en verde.
- Desde ese commit no hubo ningún cambio en `supabase/functions`: el código local, el de GitHub y el desplegado son el mismo.
- Vercel (la app): despliegue del último commit `bd958b0e` completado con éxito.
- No hay nada sin subir: el árbol de trabajo está limpio (solo quedan sin versionar `CLAUDE.md` y `.claude/`, a propósito) y `main` local = `origin/main`.

**Qué no se pudo comprobar desde acá:** que el proyecto de Supabase al que apunta el secreto `SUPABASE_PROJECT_ID` sea el de producción (`pypduwtioxudgepwjvom`). Todo indica que sí (desde diciembre las funciones desplegadas por este flujo son las que envían los correos reales), pero para confirmarlo: GitHub → repositorio → Settings → Secrets and variables → Actions → `SUPABASE_PROJECT_ID` no muestra el valor, así que lo más simple es ver en el panel de Supabase del proyecto de producción → Edge Functions → `send-booking-email` → «Last deployed»: debe figurar el 12/12 a las 14:13 UTC (11:13 hora Argentina). Si figurara otra fecha, desplegarla a mano (paso 1b).

**1b. Despliegue manual (solo si la fecha anterior no coincide).** En una terminal propia, dentro de la carpeta del proyecto:
```
supabase login
supabase functions deploy send-booking-email --project-ref pypduwtioxudgepwjvom --no-verify-jwt
```
`--project-ref` explícito evita desplegar en un proyecto equivocado (el proyecto de desarrollo es otro; `.env.local` apunta a ese).

**Prueba de que funciona:** prueba 23 del listado (reservar un turno en Recoleta con un correo propio).

## 2. Rotar la clave de la base de datos de producción

**Qué es la clave expuesta:** la contraseña del usuario `postgres` de la base de producción, que forma parte de la cadena de conexión guardada en el Llavero de la Mac (elemento `clippr-prod-db-url`). Apareció impresa en el texto de la sesión dos veces por errores de comando. Tratarla como expuesta.

**Qué usa esa clave (inventario revisado):**
| Uso | Cambia con la rotación |
|---|---|
| Elemento `clippr-prod-db-url` del Llavero de la Mac (lo lee el respaldo diario de las 13:00 `~/Clippr-Backups/backup_clippr.sh` y las herramientas `psql`/`pg_dump` de esta sesión) | **Sí: actualizar** |
| La app (Vercel), el navegador, las funciones de Supabase, los programadores (`pg_cron`, 1 tarea: `send-reminders`) | No. Usan las claves de API (URL, clave pública, clave de servicio) y el interior de Supabase; **no** la contraseña de la base |
| GitHub Actions | No (usa `SUPABASE_ACCESS_TOKEN` y `SUPABASE_PROJECT_ID`) |
| Otras herramientas con la cadena guardada (TablePlus, DBeaver, otra computadora, Lovable, scripts propios) | **Revisar a mano**: no puedo verlas desde acá |
| `~/.zsh_history`: contiene 1 línea con el servidor de la base (puede incluir la clave) | Borrar esa línea después de rotar |

Resultado: la rotación **no afecta el funcionamiento de Clippr** (la app, los correos y los recordatorios siguen igual). Lo único que se interrumpe es el respaldo diario hasta actualizar el Llavero.

**Pasos (los hacés vos; yo no ingreso ni manejo contraseñas). Hacelos en este orden y sin saltear:**
1. **Antes de tocar nada**, anotá la última línea de `~/Clippr-Backups/backup.log` (`tail -3 ~/Clippr-Backups/backup.log`). Hoy el respaldo diario de las 13:00 todavía no corrió: si rotás antes de las 13:00, ese será el primer respaldo con la clave nueva.
2. **Cambiar la clave en Supabase.** Panel de Supabase → proyecto de producción → Project Settings → Database → «Reset database password». Generá una clave larga y aleatoria (el propio panel tiene el botón «Generate a password»). Copiala (no la pegues en el chat). Hasta que la cambies, la vieja sigue valiendo.
3. **Guardarla en el Llavero** sin que quede en pantalla ni en el historial. En la terminal (zsh), pegá la clave cuando la pida, sin que se vea:
```
read -rs "P?Nueva clave: "; echo; ENC=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.stdin.read().strip(),safe=""))' <<<"$P"); security add-generic-password -U -a "$USER" -s clippr-prod-db-url -w "postgresql://postgres.pypduwtioxudgepwjvom:${ENC}@aws-1-us-west-2.pooler.supabase.com:5432/postgres"; unset P ENC
```
4. **Probar la conexión** (no imprime la clave; debe mostrar `1`):
```
psql "$(security find-generic-password -a "$USER" -s clippr-prod-db-url -w)" -Atc "select 1"
```
5. **Probar que el respaldo automático puede leer la clave** (esto es lo que hace el programador a las 13:00; debe imprimir `OK`):
```
/usr/bin/security find-generic-password -a "$USER" -s clippr-prod-db-url -w >/dev/null && echo OK
```
Si en algún momento macOS pide permiso para acceder al Llavero, elegí «Permitir siempre»: sin eso el respaldo falla de noche sin que nadie lo vea.
6. **Correr el respaldo ahora** (si todavía no es la 13:00 de hoy, genera el de hoy; si ya existe el de hoy dirá «ya existe», y en ese caso la prueba real es la del paso 8):
```
launchctl kickstart -k gui/$(id -u)/com.clippr.backup
```
7. **Verificar el resultado** (esperá 1–2 minutos):
```
tail -8 ~/Clippr-Backups/backup.log
ls -la ~/Clippr-Backups/diarios | tail -3
```
Debe decir `Estado 1 (respaldo local creado) OK` y `Estado 2 (cifrado y verificado) OK` con la fecha de hoy, terminar en `Corrida finalizada`, y existir el archivo `clippr_prod_<hoy>.dump.age` con tamaño de varios MB. Si aparece `ERROR` o te llega la notificación «Clippr Backups - FALLO», la clave del Llavero está mal: repetí el paso 3.
8. **Verificación del día siguiente:** mañana a las 13:00 el programador corre solo. Mañana revisá `tail -8 ~/Clippr-Backups/backup.log` (o pedime que lo revise): debe figurar la corrida de mañana sin `ERROR`.
9. **Limpieza:** (a) revisá TablePlus/DBeaver/otras computadoras con la cadena guardada y actualizala; (b) borrá de `~/.zsh_history` la línea con `pooler.supabase.com`: `sed -i '' '/pooler.supabase.com/d' ~/.zsh_history`.
10. **Avisame.** Hago una lectura de prueba, confirmo que la clave vieja ya no entra (si la tuviera que probar, solo con tu OK) y dejo anotado el cierre.

**Aviso aparte sobre los respaldos (no es consecuencia de la rotación):** el registro muestra que la subida a la nube de Drive de varios respaldos sigue «pendiente de confirmar» (por ejemplo el del 5/11). El programador no borra esos archivos mientras no se confirme, así que no se pierde nada, pero conviene abrir Google Drive en la Mac y verificar que la carpeta `Clippr-Backups` se esté sincronizando.

## 3. Estado de las migraciones (verificado contra producción)
Las 16 migraciones de hoy (`20261211230000` a `20261212140000`) están aplicadas: se comparó el cuerpo de cada función del archivo con el de producción. Todo coincide, salvo 3 diferencias esperadas por reemplazo posterior (`020000` reemplazada por `060000`; la parte de correos de `110000` reemplazada por `140000`; los bloques anónimos de `070000`, comprobados aparte: 49 políticas `*_acceso_sucursal` y 19 índices por sucursal presentes). Respaldo cifrado y restauración probada antes de cada una (último: `pre-grupo-d-20261212-1112`). No hay migraciones pendientes.

## 4. Roles y sucursales verificados en la base (copia aislada con los datos reales, sesión simulada de cada usuario)
Resultado de lo que ve cada usuario (turnos Monserrat/Recoleta · pagos Monserrat/Recoleta):
| Usuario / rol | Sucursales que ve | Turnos | Pagos |
|---|---|---|---|
| Propietario (admin general) | Monserrat y Recoleta | 1796 / 20 | 1502 / 0 |
| Recepcionista (asignada: Monserrat) | solo Monserrat | 1796 / 0 | 1502 / 0 |
| Socio Maximiliano Carli (asignado: Recoleta) | solo Recoleta | 0 / 20 | 0 / 0 |
| Profesionales de Monserrat (Alejandro, Daniel, Franco, Melany, Pipo) | solo Monserrat; cada uno ve sus propios turnos y pagos | 221–378 / 0 | 225–302 / 0 |
| Profesionales de Recoleta (Agustín, Elian, Matías) | solo Recoleta; cada uno ve los suyos | 0 / 1–10 | 0 / 0 |
Ninguno ve datos de la otra sucursal; el propietario ve todo. Esto verifica la **base de datos**, no la pantalla.

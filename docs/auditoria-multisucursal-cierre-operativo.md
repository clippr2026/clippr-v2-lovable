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

**Pasos (los hacés vos; yo no ingreso ni manejo contraseñas):**
1. Panel de Supabase → proyecto de producción → Project Settings → Database → «Reset database password». Generá una clave larga y aleatoria (sin necesidad de recordarla). Copiala.
2. Actualizá el Llavero sin que quede en pantalla ni en el historial. En una terminal propia:
```
read -rs "P?Nueva clave: "; echo; ENC=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.stdin.read().strip(),safe=""))' <<<"$P"); security add-generic-password -U -a "$USER" -s clippr-prod-db-url -w "postgresql://postgres.pypduwtioxudgepwjvom:${ENC}@aws-1-us-west-2.pooler.supabase.com:5432/postgres"; unset P ENC
```
3. Probá la conexión (no imprime la clave):
```
psql "$(security find-generic-password -s clippr-prod-db-url -w)" -c "select 1"
```
4. Corré un respaldo a mano para confirmar que el programador sigue andando: `bash ~/Clippr-Backups/backup_clippr.sh` (o esperá al de las 13:00 y mirá `~/Clippr-Backups/backup.log`).
5. Revisá TablePlus/DBeaver/otras computadoras y actualizá la cadena donde exista.
6. Borrá de `~/.zsh_history` la línea con `pooler.supabase.com`.
7. Avisame cuando esté hecho: hago una lectura de prueba, confirmo que la clave vieja ya no entra y dejo anotado el cierre en el informe.

Ventana de riesgo mientras tanto: la clave vieja sigue valiendo hasta el paso 1. Conviene hacerlo hoy.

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

# Entorno aislado de pruebas de Clippr

Una copia de producción, tomada de un respaldo cifrado, para probar cambios sin tocar producción.

Esta carpeta guarda solo herramientas: no contiene datos, credenciales ni copias descifradas. Los datos de la
copia viven en `/private/tmp/clippr-aislado` (se puede cambiar con `CLIPPR_AISLADO_DIR`) y `detener.sh` los borra
por completo.

## Por qué está aislado

- **Base de datos:** el Postgres local arranca con `listen_addresses` vacío, así que no escucha en la red y solo
  se entra por un socket dentro de la carpeta de la copia.
- **Direcciones de producción:** `desconectar.sh` reemplaza cualquier dirección `https://….supabase.co` por
  `http://storage-desconectado.invalid`, para que no se carguen ni se escriban archivos de producción.
- **API local:** `server.cjs` es una API compatible con Supabase que escucha solo en 127.0.0.1:54399. Aplica las
  reglas reales de acceso (RLS) con el usuario de cada sesión. Correos, avisos push, funciones y almacenamiento
  están simulados y no salen a internet.
- **App:** se arranca con `VITE_SUPABASE_URL=http://127.0.0.1:54399`, así que nunca habla con producción.
- **Chequeos:** `verificar-aislamiento.sh` controla todo lo anterior. `server.cjs` se niega a arrancar si la base
  escucha en red o si quedan direcciones de producción.

## Uso

1. **Respaldo nuevo (opcional).** Saca un respaldo actualizado de producción, en solo lectura: hace `pg_dump`, lo
   cifra con age, lo verifica y borra el temporal. La conexión se toma del Llavero (`clippr-prod-db-url`) y nunca
   se muestra.

   ```bash
   tools/entorno-aislado/respaldo-nuevo.sh pruebas-aisladas
   ```

2. **Levantar la copia.** Usa el respaldo `.dump.age` más reciente de `~/Clippr-Backups`, o el que se indique.

   ```bash
   tools/entorno-aislado/levantar.sh
   ```

3. **Arrancar la API y la app.** Están configuradas en `.claude/launch.json` como `aislado-api` y `aislado-app`.
   A mano:

   ```bash
   NODE_PATH=node_modules node tools/entorno-aislado/server.cjs
   ```

   ```bash
   tools/entorno-aislado/app-qrcode.sh poner; VITE_SUPABASE_URL=http://127.0.0.1:54399 VITE_SUPABASE_PUBLISHABLE_KEY=eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.local npx vite dev --port 8090 --strictPort
   ```

   `app-qrcode.sh poner` coloca un paquete `qrcode` vacío solo si falta en `node_modules`. Lo correcto es correr
   `npm install`.

4. **Entrar como un usuario.** En la consola del navegador, en http://localhost:8090:

   ```js
   (0,eval)((await import('/@fs/Users/mac/clippr-v2-lovable/tools/entorno-aislado/ayudas-navegador.js?raw')).default);
   await __entrar('<id de usuario de auth>', '/cash-register');
   ```

   La sesión se guarda en el navegador y la comparten todas las pestañas. Si entrás como otro usuario en una
   pestaña, volvé a entrar como el anterior en las demás.

5. **Apagar y borrar todo.** Al terminar:

   ```bash
   tools/entorno-aislado/detener.sh
   ```

## Herramientas de verificación

| Script | Para qué |
|---|---|
| `psql.sh -c "select …"` | Consultar la copia |
| `huella.sh nombre` | Guardar la huella de la configuración: negocio, sucursales, servicios, equipo, medios de pago… |
| `python3 diferencias.py antes despues` | Comparar dos huellas (muestra Monserrat y Recoleta por nombre) |
| `escrituras.sh N` | Ver qué escribió la app desde la línea N del registro de la API |
| `falla.sh tabla n 500\|red\|401` | Hacer fallar las próximas n lecturas de una tabla (`n=0` lo quita) |
| `verificar-aislamiento.sh` | Comprobar el aislamiento |

Método recomendado: guardar una huella antes, hacer la prueba en pantalla, guardar otra huella después y comparar.
Revisar también `escrituras.sh` para ver exactamente qué se guardó.

## Límites conocidos

- La API local cubre lo que usa la app: tablas, filtros, embebidos por clave foránea, upsert y RPC. No es
  PostgREST completo. Si algo da `PGRST…`, revisar primero `registros/errores.log` antes de culpar a la app.
- Fotos y archivos no se ven (almacenamiento desconectado).
- La restauración muestra unos 30 avisos por roles y extensiones propios de Supabase. Son esperables.

## Registro de cuentas en la copia (formulario real)
La API local simula el alta como Supabase con confirmación por correo: `/auth/v1/signup` crea la cuenta sin confirmar,
`http://127.0.0.1:54399/local/confirmar?email=<correo>` equivale al clic en el mail y después se ingresa con la contraseña.
Contraseña de prueba usada en la copia: `PruebaCopia-2026` (solo existe en la copia aislada).

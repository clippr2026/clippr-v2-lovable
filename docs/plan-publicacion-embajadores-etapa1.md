# Plan de publicación — «Recomendá y ganá», etapa 1

Rama: `embajadores-etapa1` (solo local; no se subió a GitHub para no disparar ningún despliegue).
Estado: probado en el entorno aislado. **No ejecutar nada de este plan sin autorización expresa del dueño.**
Cada paso marcado con 🔒 necesita su propia autorización (una autorización no cubre el paso siguiente).

## Qué se publica

**Base de datos** — una sola migración: `supabase/migrations/20261214100000_embajadores_etapa1.sql`.
- **Solo agrega.** Crea 6 tablas nuevas, vacías salvo la configuración y las 2 categorías: Común 10% y Influencer 20%. No modifica ni borra datos existentes.
- **Agrega triggers** de tipo «después de» (AFTER):
  - En `businesses`: atribuye el negocio nuevo a su embajador y marca para revisión si el embajador pasa a ser dueño.
  - En `team_members`: marca para revisión si el embajador se suma al equipo del negocio que recomendó.
  - Los tres atrapan sus propios errores. Nunca bloquean el alta de un negocio, una invitación ni un cambio de dueño.
- **Reemplaza una función existente, `crear_mi_negocio_v1`.** Queda idéntica, con un único cambio: una cuenta de embajador puede crear su negocio cuando escribe el nombre a propósito. Las cuentas de profesional siguen sin poder.

**Pantallas.** Se publican con el commit de la rama, y solo cuando la base ya esté lista.
- Panel único «Recomendá y ganá», con cuatro accesos:
  - Configuración → Sistema;
  - Mi Panel (pestaña);
  - Bienvenida, para cuentas sin negocio;
  - menú de la cuenta (`/recomenda-y-gana`), para quien no tiene Configuración ni Mi Panel.
- Campo «¿Te recomendó alguien?» en el registro de negocios.
- Enlace `/r/CÓDIGO`.
- Sección «Embajadores» en el panel Clippr.

## Pasos

1. 🔒 **Respaldo previo verificado** (protocolo, sección 2).
   - Usar el respaldo automático completo del día, o uno nuevo con `pg_dump` cifrado fuera del repo.
   - Restauración de prueba en la copia aislada.
   - Si falla, no se sigue.
2. **Comprobaciones de solo lectura en producción** (sin cambios):
   - Que no exista ya ninguna tabla ni función `embajador*`.
   - Que `crear_mi_negocio_v1` sea la versión de la migración 20261213140000.
   - Que existan `es_dueno_clippr()` y `plataforma_admins` con tu cuenta.
3. 🔒 **Aplicar la migración** en producción, en una sola transacción (`psql -1 -v ON_ERROR_STOP=1`): si algo falla, no queda nada aplicado.
4. **Verificar en producción, sin tocar datos de negocios**:
   - Las dos categorías (10% y 20%) y la configuración.
   - Un código generado con tildes («Lucía» → `LUCIA-…`), dentro de una transacción que se deshace. Esto es importante porque producción guarda el texto en UTF8 y la copia no.
   - Que un usuario común no pueda leer las tablas nuevas.
   - Que las funciones del panel Clippr rechacen a quien no es administrador de Clippr.
5. 🔒 **Publicar las pantallas**: unir la rama a `main` y subir. Vercel despliega solo.
   - Verificar que el despliegue termine bien.
   - Verificar que abran `/settings?section=embajador`, `/recomenda-y-gana` y `/r/CODIGO`.
6. **Prueba real mínima**, con tu intervención solo para contraseñas y correos. Se puede combinar con la prueba de registro pendiente («Prueba Registro Clippr 1»):
   - Sumarte como embajador.
   - Registrar el negocio de prueba con tu enlace.
   - Ver la atribución en el panel Clippr.
7. **Informe final**: qué se aplicó, verificaciones, y que no cambió ningún registro existente (conteos antes y después en `businesses`, `team_members`, `payments`).

## Riesgos

- **Bajo para los datos existentes**: la migración solo agrega cosas. El único reemplazo es `crear_mi_negocio_v1`, con el cambio descrito arriba.
- **Triggers sobre tablas con mucho uso** (`businesses`, `team_members`): son livianos (una consulta por clave) y no pueden bloquear la operación porque atrapan sus errores. Aun así se verifica la invitación de un integrante después de publicar.
- **Diferencia de codificación** entre la copia (SQL_ASCII) y producción (UTF8): cubierta por el paso 4.
- **Las pantallas no deben publicarse antes que la base**. Si eso pasa, el panel mostraría «No se pudo cargar» hasta aplicar la migración. Por eso el orden es base primero (paso 3) y pantallas después (paso 5).

## Cómo revertir

- **Pantallas**: revertir el commit en `main` y subir. Vercel vuelve a la versión anterior.
- **Base**, en una transacción:
  - `drop trigger embajador_atribuir_negocio on businesses; drop trigger embajador_revisar_dueno on businesses; drop trigger embajador_revisar_integrante on team_members;`
  - borrar las funciones `embajador_*`, `admin_embajador*`, `admin_atribucion_*`, `admin_categoria_porcentaje_v1`, `admin_config_embajadores_v1` y `_embajador_*`;
  - volver a crear `crear_mi_negocio_v1` desde `20261213140000`;
  - borrar las 6 tablas nuevas, solo con tu autorización si ya tienen embajadores reales.
- **Ningún dato existente necesita restaurarse**, porque la migración no los modifica.

## Fuera de esta etapa (no se publica)

- Cobros de suscripciones, comisiones en dinero y liquidaciones (etapas 2 a 4). Los saldos se muestran en $0.
- Texto legal de las condiciones (etapa 5).
- Plazos de gracia, retención y liquidación, y mínimos: siguen sin confirmar.
- Para la etapa 4 queda definido que **las comisiones de un negocio «en revisión» se retienen**: no se pierden ni se pagan hasta que Clippr confirme o corrija la recomendación.

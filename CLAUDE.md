# Regla permanente de desarrollo — Clippr es un SaaS multinegocio y multisucursal

Pedido del dueño (12/12/2026), vigente para toda sesión y todo agente, no solo para una auditoría:

- **Toda corrección es general.** Se corrige el origen del problema con lógica compartida, y la solución tiene que valer automáticamente para todos los negocios existentes y los que se registren, todas las sucursales actuales y futuras, todos los usuarios actuales y futuros, y todos los roles y permisos.
- **Nada particular.** No se hacen soluciones para un negocio (Auro Stylo), una sucursal (Monserrat, Recoleta) ni un profesional. Ninguna funcionalidad depende de identificadores, datos ni configuraciones de un negocio puntual. Monserrat es la referencia visual y funcional, no un caso especial en el código.
- **Casos especiales que siempre se verifican:** cambiar la sucursal principal, crear una sucursal nueva, registrar un negocio nuevo e incorporar integrantes al equipo (con cada rol).
- **El objetivo:** que un error corregido no vuelva a aparecer cuando un negocio nuevo se registre o cree una sucursal.
- **Antes de publicar:** probar en el entorno aislado (`tools/entorno-aislado/`), sin afectar producción. No cambiar reglas de negocio existentes sin autorización del dueño. Para producción rige además el protocolo de abajo.

# Protocolo de Seguridad y Respaldos — Clippr

Este protocolo es obligatorio en toda sesión que pueda tocar la base de producción de Supabase. Se aplica a Claude Code y a cualquier agente que trabaje en este repo.

## 1. Clasificación de cambios

Antes de cualquier modificación, clasificar el alcance:

- **Solo frontend/UI** (sin tocar esquema ni datos): Git alcanza como mecanismo de reversión. No requiere respaldo adicional.
- **Migración SQL, modificación masiva, o cualquier operación que pueda alterar datos de producción**: exige respaldo previo verificado (sección 2) antes de ejecutar nada.

Ante la duda sobre a qué categoría pertenece un cambio, tratarlo como el caso más exigente.

## 2. Respaldo obligatorio (antes de modificar producción)

- Crear un respaldo consistente de PostgreSQL con herramientas oficiales (`pg_dump`, o el mecanismo de backup de Supabase). No usar dumps caseros armados a mano como sustituto cuando hay riesgo real de pérdida de datos.
- Incluir estructura (schema) y datos, y todo lo necesario para poder recuperarlo sin pasos manuales adicionales.
- Guardar el respaldo cifrado y fuera del repositorio Git (nunca versionarlo).
- Mantener una segunda copia fuera de la Mac cuando haya almacenamiento externo configurado.
- Verificar la integridad del respaldo (no solo que el archivo exista: que sea restaurable).
- Probar la restauración en un entorno aislado (no en producción) antes de confiar en el respaldo.
- Si el respaldo falla, no puede verificarse, o no puede restaurarse de prueba: **no continuar** con la modificación. Esto es un bloqueo duro, no una advertencia.
- Los archivos en Supabase Storage (si el cambio los involucra) se respaldan por separado del contenido de la base.

## 3. Protección de datos nuevos (antes de una eventual recuperación)

Si en algún momento hace falta restaurar un respaldo:

- Comparar el respaldo contra el estado actual de la base antes de restaurar nada.
- Detectar registros creados, modificados o eliminados desde que se tomó el respaldo.
- Prestar atención especial a turnos, cobros, propinas, comisiones, liquidaciones y movimientos de caja posteriores al respaldo — son los datos más sensibles a perder.
- Distinguir cambios legítimos (operación normal del negocio) de modificaciones incorrectas, apoyándose en auditoría y validaciones, no en suposiciones.
- Preferir una recuperación selectiva (de las tablas/registros afectados) sobre una restauración total.
- **Nunca restaurar automáticamente toda la base de producción ni sobrescribir datos nuevos sin autorización expresa del usuario.**

## 4. Autorización antes de modificar producción

Antes de ejecutar cualquier modificación sensible (migración, cambio masivo, restauración), informar siempre:

- Qué se va a modificar, exactamente.
- Si el respaldo fue creado y verificado (y cómo se verificó).
- Qué riesgos existen.
- Cómo se podría revertir el cambio si algo sale mal.

Y pedir autorización expresa antes de ejecutar. Una autorización dada para un paso no cubre pasos posteriores — cada acción sensible se autoriza por separado.

## 5. Verificación posterior al cambio

Después de aplicar un cambio en producción:

- Comprobar que la app funciona correctamente con el cambio aplicado.
- Verificar que no se hayan duplicado ni perdido registros.
- Revisar integridad de pagos, comisiones, propinas y cierres de caja cuando el cambio los toque.
- Informar los resultados de esta verificación al usuario.

## 6. Seguridad de credenciales

- Nunca guardar contraseñas, cadenas de conexión (`postgresql://...`), ni claves de servicio en GitHub, en este archivo, ni en ningún archivo del proyecto.
- Las credenciales de producción se pasan solo por variables de entorno en la sesión de terminal, nunca se imprimen ni se escriben a disco por el agente.
- Cualquier credencial que haya circulado por un canal no estándar (ad hoc, fuera de un secret manager) se trata como potencialmente expuesta y debe rotarse.

## 7. Herramientas

Los respaldos y restauraciones se hacen con herramientas oficiales de PostgreSQL/Supabase (`pg_dump`/`pg_restore`, Supabase CLI o el backup del Dashboard), no con scripts improvisados, salvo como prueba de conexión de solo lectura puntual y acotada.

Este protocolo se considera operativo recién cuando se haya hecho y verificado un respaldo real y una restauración de prueba — no antes.

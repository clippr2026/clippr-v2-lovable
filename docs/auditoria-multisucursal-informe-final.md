# Auditoría multisucursal — informe consolidado (12/12/2026)

Referencia: Monserrat. Criterio: Recoleta y toda sucursal futura funcionan igual, con sus propios datos y configuración. No se agregaron funciones, no se cambiaron diseños ni criterios de cálculo, no se tocaron datos históricos.

**Leyenda.** C = revisado en el código · B = probado en la base (copia aislada y/o lectura en producción) · P = verificado en pantalla por el dueño. **Ninguna sección figura como verificada en pantalla (P) todavía:** eso depende de las pruebas del documento `auditoria-multisucursal-pruebas.md`.

## 1. Secciones verificadas

| Sección | C | B | P | Estado |
|---|---|---|---|---|
| Acceso por sucursal (RLS, selector, asignación) | sí | sí | pendiente (pruebas 1–6) | Corregido |
| Caja y cobros | sí | sí | pendiente (7–9) | Corregido; error de efectivo de Recoleta sin reproducir (falta captura) |
| Comisiones, adelantos, liquidaciones | sí | sí | pendiente (10–11) | Corregido |
| Finanzas | sí | sí | pendiente (12–14) | Corregido |
| Clientes | sí | sí | pendiente | Sin lecturas cruzadas encontradas |
| Servicios, productos, precios, inventario | sí | sí | pendiente | Corregido (precio/duración por profesional y sucursal, comisión de productos) |
| Agenda y reservas | sí | sí | pendiente (20) | Corregido (horario de la sucursal secundaria) |
| Fidelización | sí | sí | pendiente | Ya era por sucursal (programa, tarjetas, correos); sin cambios, salvo el correo de contacto (grupo D) |
| Reseñas | sí | sí | pendiente (24) | Corregido (grupo B y D) |
| Bolsa de trabajo | sí | sí | pendiente | Corregido (grupo B) |
| Asesor IA | sí | parcial | pendiente | Lecturas por sucursal; sin prueba en pantalla |
| Estadísticas / PDF mensual | sí | sí | pendiente | Corregido (duración por sucursal; nombre en el PDF) |
| Equipo y perfiles del propietario | sí | sí | pendiente (18–19) | Corregido |
| Correos y página de gestión del turno | sí | sí | pendiente (22–24) | Base corregida; falta desplegar una función |
| Configuración (señas, medios de pago, identidad, horarios) | sí | sí | pendiente | Sin lecturas cruzadas pendientes |
| Modo claro/oscuro y paridad visual de pantallas | no | no | pendiente (16) | **No revisado**: requiere mirar la pantalla |
| Comunicación entre módulos (extremo a extremo) | parcial | parcial | pendiente | Se revisó por lectura de código y base; no hay prueba de recorrido real |
| Flujo de invitación y asignación de integrantes | sí | sí | pendiente (5) | Corregido; prueba real pendiente |

## 2. Inconsistencias corregidas (resumen)
1. Acceso: una sucursal sin asignación daba acceso a todo; ahora sin asignación = sin acceso (propietario ve todas). Frontend, backend y RLS.
2. Finanzas: ajustes (inicio, objetivo, reserva) eran del negocio; ahora por sucursal y una sucursal nueva nace lista.
3. Comisiones de productos y de medios de pago por sucursal; `register_sale` lee la de la sucursal de la venta.
4. Precio, duración y servicios habilitados por profesional leídos de la sucursal secundaria (antes de Monserrat).
5. Horarios de reserva, fichaje y Agenda de la sucursal secundaria (antes de Monserrat).
6. Penalización por tardanza y marca/identidad en correos de reserva y reseña.
7. Reseña pública por teléfono caía en la principal; bolsa de trabajo mostraba datos del negocio principal en avisos de otras sucursales; duración propia en estadísticas.
8. Perfiles del propietario: un perfil por sucursal sin pisarse (ya no reemplaza el primero), una sola tarjeta por sucursal en Equipo, Mi panel y agenda propia siguen la sucursal activa, el perfil adicional tampoco ficha.
9. Equipo: el profesional se crea siempre en la sucursal activa; solo el socio elige sucursales; encargado, recepcionista y profesional quedan en la activa.
10. Correos y página de gestión del turno: nombre, logo, dirección, correo de contacto, teléfono, colores y enlace de reserva de la sucursal del turno (grupo D). **Causa de que siguieran con datos de Monserrat:** ver sección 5.
11. PDF mensual y Finanzas con el nombre comercial de la sucursal activa.

## 3. Migraciones aplicadas hoy (todas con respaldo cifrado verificado por restauración, prueba en copia aislada y 0 diferencias en Monserrat)
20261211230000, 20261212010000, 020000, 030000, 040000, 050000, 060000, 070000, 080000, 090000, 100000, 110000, 120000 (grupo B, confirmado aplicado), 130000 (grupo C), 140000 (grupo D). Detalle en `auditoria-multisucursal-registro.md`.
Respaldos en `~/Clippr-Backups` (el último, `pre-grupo-d-…`: 1.502 pagos y 1.316 comisiones, iguales a producción).

## 4. Problemas pendientes
1. ~~Desplegar `send-booking-email`~~ **Resuelto**: el despliegue es automático al subir a `main` (flujo de GitHub); corrió con éxito a las 14:13 UTC con la versión final. Falta solo comprobar la fecha en el panel de Supabase y la prueba 8.1 (ver `auditoria-multisucursal-cierre-operativo.md`).
2. ~~Aviso manual a un cliente~~ **Resuelto** (commit posterior): el aviso enviado desde una sucursal secundaria lleva el nombre comercial de esa sucursal. Sin probar en pantalla.
3. **Correo de invitación al equipo:** sale con el nombre del negocio, no de la sucursal. No lo cambié (la invitación es del negocio).
4. Error de efectivo en Recoleta ("Faltan $2.500" con efectivo 24.000 sobre lista 26.500): sin reproducir, espera captura.
5. Datos a confirmar con el dueño (no se tocaron): 7 cobros sin comisión (oct–dic), 3 cobros con pagos por encima del total, adan de la vieja $19.000, Nicolas Damian Gonzalez $2.000, Nicolás Dangelo $30.000, Rodrigo Gaston Oliva $23.900, Jose Lautaro Alcaino $2.000, crédito de $18.000 de Daniel.
6. Decisión sobre la fila de configuración copiada de Monserrat en `branch_settings` (da 5.970 contra 6.060 en un indicador de Alan).
7. Un encargado que deba ver dos sucursales hoy no tiene dónde asignarlas (el campo solo aparece para el socio).
8. No se pudo reproducir que el propietario no pudiera apagar "Reservas"; si vuelve a pasar, enviar captura del mensaje.
9. **Seguridad (PRIORITARIO, pendiente del dueño):** rotar la clave. Procedimiento exacto, usos de la clave y qué actualizar en `auditoria-multisucursal-cierre-operativo.md`. La clave de conexión de la base de producción quedó impresa dos veces en el texto de esta sesión por errores de comando. Tratarla como expuesta y rotarla (ya figuraba pendiente).

## 4b. Incidente de fichaje por ubicación (12/12)
Monserrat tenía guardado un punto del local a 3,8 km del real (el fichaje decía «Estás a 3825 m»). Causa: al cambiar la dirección en Página pública, la app buscó sola el punto con el buscador de mapas, obtuvo otro lugar y lo guardó sin avisar (el 10/12 el punto era correcto; el 12/12 a la mañana ya no). Corregido: se restauró el punto correcto de Monserrat (verificado: los fichajes de los últimos 7 días quedan a 6–17 m) y, para todas las sucursales actuales y futuras, una búsqueda que cae a más de 1 km de un punto ya guardado no lo reemplaza sin confirmar. Las dos sucursales tienen punto y radio (150 m). Prueba en pantalla pendiente (fichar con «Usar mi ubicación» en cada sucursal).

## 4c. Notificaciones con dos perfiles del propietario
Revisado en código y base: las reseñas del segundo perfil se atribuyen al usuario (`review_professional_user` cae a `employees.user_id`) y se filtran por sucursal; los avisos de turnos usan el perfil de la sucursal activa. Falta confirmar en pantalla (prueba 19).

## 5. Por qué los correos seguían con datos de Monserrat tras las migraciones anteriores
El recorrido del correo de reserva es: pantalla/Agenda o programador de recordatorios → función `send-booking-email` → (1) lectura de contexto del turno en la base (`get_booking_email_context_v1`) y (2) lectura directa de la tabla `businesses` para nombre, logo, dirección, correo y enlace. La migración 110000 corrigió solo el paso (1) y solo la parte de colores/teléfono (`_branding`), porque era lo que dependía de la configuración por sucursal. Nombre, logo, dirección, correo de respuesta, mapa y enlace de reserva salían del paso (2), que **no pasa por la configuración de la sucursal** y que nunca se había revisado. Lo mismo pasaba con la página de gestión del turno (`get_public_booking_v2`), que leía la principal para todo, y con el "responder a" de reseñas y de la tarjeta de fidelización. La corrección de hoy cubre todos esos puntos; el único que depende de desplegar es el del paso (2) del correo de reserva.
Cómo se evitó que Monserrat cambiara: los datos de sucursal solo se usan cuando el turno es de una sucursal secundaria; la principal conserva exactamente lo que tenía (0 diferencias en 380 turnos).

## 6. Pruebas en pantalla
Lista ordenada, con dónde ir, qué hacer y qué resultado esperar, por bloques (perfiles, roles, fichaje, Caja, comisiones, Finanzas, Agenda, correos, resto de secciones, sucursal nueva y modo claro/oscuro): `docs/auditoria-multisucursal-checklist-pantalla.md`. La numeración de `auditoria-multisucursal-pruebas.md` queda reemplazada por esa lista.

## 7. Confirmación previa al cierre (evidencia)
1. **Mismos componentes, diseños, funciones y lógica en todas las sucursales.** En el código no hay ningún nombre ni identificador de Monserrat o Recoleta (solo un texto de ejemplo y comentarios). Las pantallas son las mismas; la única bifurcación es de dónde se lee la configuración (la principal en `business_settings`, las secundarias en `branch_settings`), que es el modelo de datos original. Diseño y paridad visual en claro/oscuro: **solo se confirma en pantalla** (bloque 13 de la lista).
2. **Sin dependencias incorrectas de la principal.** Las 24 funciones de la base que nombran a la principal se revisaron una por una: todas son el interruptor «principal = configuración del negocio / secundaria = la propia» o un valor por defecto cuando el llamador no indica sucursal (finanzas, caja, bolsa, `register_sale`, precios). Barrido de lecturas directas a la configuración del negocio en la base y en las pantallas: sin pendientes (los datos que quedan ahí son del negocio o de cada persona: roles, horarios y acuerdos por profesional).
3. **Datos propios por sucursal.** Verificado en la base con sesiones simuladas de cada rol: cada usuario ve solo lo de su sucursal (tabla en el cierre operativo). Reseñas, bolsa, fidelización, señas, Finanzas, medios de pago, comisiones, precios por profesional, horarios, identidad (nombre, logo, dirección, contacto) y puntos de fichaje son por sucursal.
4. **Creación de sucursales.** Probado en la copia aislada: al crear una sucursal nacen automáticamente su configuración (`_caja`, `_settings`, estado de mantenimiento) y sus ajustes de Finanzas; el propietario la ve sin asignarse nada; las funciones de señas, configuración y reservas responden; un profesional nuevo en ella no queda bloqueado por horarios (el servidor no restringe si no hay horarios cargados, igual que Monserrat con horarios abiertos). Hallazgo corregido hoy: la Agenda de una sucursal sin horarios cargados quedaba cerrada; ahora ve los del negocio hasta que cargue los suyos. Lo que cada sucursal nueva debe cargar a mano (como en Monserrat): servicios, equipo, horarios, identidad y medios de pago; está en el bloque 12 de la lista.
5. **Sin funciones ni reglas nuevas.** Desde el 11/12 se tocaron 40 archivos existentes y no se creó ningún archivo ni ruta nueva en la aplicación. Lo único agregado a la interfaz: el campo «Sucursales asignadas» del socio, el cartel «Ya tenés un perfil profesional…» y el aviso de «punto a más de 1 km» (todos pedidos o salvaguardas de errores, sin pantalla nueva). Las migraciones solo cambian de dónde se leen los datos y el acceso por sucursal; ninguna cambia fórmulas de comisiones, cobros, señas ni horarios (0 diferencias en Monserrat en cada una, y no se modificó ningún dato histórico).
**Límite:** todo lo anterior es código y base de datos. Ninguna sección está verificada en pantalla hasta completar la lista de `auditoria-multisucursal-checklist-pantalla.md`.


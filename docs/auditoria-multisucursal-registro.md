# Auditoría multisucursal — registro de modificaciones (12/12/2026)

Referencia: Monserrat. Criterio: corregir solo lo necesario para que otras sucursales usen SUS datos/configuración con la misma lógica.

## Migraciones aplicadas en producción (con respaldo verificado y prueba en copia aislada)
| Migración | Qué corrige | Monserrat |
|---|---|---|
| 20261211230000 cola_ajustes_sin_venta | ajustes de comisión sin venta | sin cambios |
| 20261212010000 my_reviews_detail_branch | reseñas por sucursal en avisos | sin cambios |
| 20261212020000 sucursal_nueva_copia_config | sucursal nueva nace con configuración | sin cambios |
| 20261212030000 horarios_por_sucursal_servidor | horarios de reserva y fichaje por sucursal | 0 diferencias en 3.249 comparaciones |
| 20261212040000 comisiones_medios_por_sucursal | porcentajes de medios de pago por sucursal | sin cambios |
| 20261212050000 finanzas_ajustes_por_sucursal | inicio/objetivo/reserva de Finanzas por sucursal | sin cambios |
| 20261212060000 sucursal_nueva_finanzas | Finanzas lista al crear sucursal | sin cambios |
| 20261212070000 acceso_por_sucursal | RLS por sucursal, sin asignación = sin acceso | sin cambios |
| 20261212080000 indices_sucursal | 12 índices | sin cambios |
| 20261212090000 register_sale_comision_por_sucursal | comisión de productos desde la sucursal de la venta | 0 diferencias |
| 20261212100000 precio_profesional_por_sucursal | precios/duración/servicios habilitados por profesional y sucursal | 0 diferencias (2 cambios solo en Recoleta) |

| 20261212110000 config_sucursal_funciones_servidor | penalización por tardanza y marca en correos de reserva y reseña por sucursal | 0 diferencias (1.316 comisiones, 600 reservas) |
| 20261212120000 grupo_b_sucursal_resenas_bolsa | reseña pública por teléfono a la sucursal correcta; bolsa de trabajo con datos de su sucursal; duración propia en estadísticas | 0 diferencias (bolsa 2 avisos, estadísticas 9 profesionales) |
| 20261212130000 grupo_c_perfil_por_sucursal | un propietario/socio con un perfil profesional por sucursal: no ficha y muestra su perfil público | 0 diferencias (9 empleados, 3 perfiles públicos) |

| 20261212140000 grupo_d_correos_identidad_sucursal | página de gestión del turno, correos de reserva, de reseña y de tarjeta de fidelización: nombre, logo, dirección, correo de contacto y enlace de reserva de la sucursal del turno | 0 diferencias en 380 turnos de Monserrat; Recoleta simulada devuelve su dirección, teléfono y correo |

## Pendiente de despliegue (no es una migración)
- Función `send-booking-email` (supabase/functions/send-booking-email/index.ts): ya está en GitHub, falta desplegarla en Supabase. Mientras no se despliegue, los correos de reserva siguen saliendo con los datos de la principal (la base ya entrega los datos de la sucursal y la función vieja los ignora, sin ningún error). Los correos de reseña y de fidelización y la página de gestión ya usan la sucursal.

## Hallazgos sobre Monserrat (NO modificados: se informan)
- La sucursal Monserrat tiene además una fila en `branch_settings` (copia) que difiere de `business_settings` (p. ej. precios propios de Alan). La función de estadísticas (`_est_metricas`) usa esa copia para los horarios de Monserrat y la configuración real está en `business_settings`. Hoy da 5.970 contra 6.060 en un indicador de Alan. Decidir cuál es la correcta.
- Comisión de Cristian Fernandez (11/12): consistente con la regla; el tope de comisión se escala con el precio guardado del turno ($27.000 antes del cambio de precio).
- 7 cobros de servicio sin comisión registrada (oct–dic) y 3 cobros con pagos por encima del total (vuelto): sin cambios, a confirmar.

## Código (en GitHub)
Agenda: la sucursal secundaria usa su propio horario. Equipo: un perfil profesional por sucursal para el propietario, una sola tarjeta por sucursal, el profesional se crea siempre en la sucursal activa y solo el socio elige sucursales. Lecturas por sucursal en Caja, correcciones de cobro, historial de liquidaciones, Asesor IA, detalle mensual, fichaje, cambio de precio y pantalla de Equipo (acuerdos del profesional en su sucursal, sucursales asignadas).

## Recorrido en pantalla — 12/12/2026 (propietario, solo lectura)
Cómo: sesión del propietario en el navegador integrado; sin crear ni modificar datos. Sucursales: Monserrat (M) y Recoleta (R).
| Sección | Escritorio claro | Escritorio oscuro | Móvil | Resultado |
|---|---|---|---|---|
| Agenda | M y R | — | — | Misma estructura, columnas por profesional, filtro y ocupación. Sin diferencias |
| Inicio | R | — | — | Muestra «Finanzas · Sucursal Recoleta» y fichaje de R. M sin revisar |
| Caja (resumen) | M y R | M y R | M y R (oscuro) | Mismo diseño y componentes. R: ingresos $52.500 = efectivo $26.000 + digital $26.500 (coincide) |
| Mi Panel | M y R | — | M (oscuro) | Sigue la sucursal activa (turnos de M / sin turnos en R) |
| Clientes | M y R | — | — | Mismo diseño; R con sus 16 clientes, M con 852 (M se veía cargando al abrir) |
| Configuración | M y R | — | — | Mismo menú; vista previa de la página pública cargando en ambas |
| Selector de sucursal | escritorio y móvil | | | Cambia al instante en ambos |
Dato de M: Caja muestra egresos −$1.100.000 hoy; es un gasto real cargado por Alan a las 12:00 («Gasto del negocio», fijo, efectivo), no un error.
Pendiente de recorrer: Asesor IA, subsecciones de Configuración, Caja (Precios, Inventario, Liquidaciones, Cierres), Equipo, Finanzas, Mi Panel (Historial, Movimientos, Reseñas, Estadísticas, Mi perfil), modales y páginas públicas, tanto en M como en R, en claro/oscuro/móvil. Hasta completarlo no se da la auditoría por cerrada. Sin inconsistencias nuevas detectadas hasta ahora.

## Respaldos: reintentos automáticos (12/12/2026, autorizado)
Script `~/Clippr-Backups/backup_clippr.sh`: hasta 3 intentos por corrida (2 min entre ellos); un intento solo cuenta si el archivo cifrado se descifra y pasa `pg_restore --list`; si falla se descarta. Programador `com.clippr.backup`: 13:00 a 20:00 cada hora (+ al iniciar). Si el respaldo de hoy ya existe no se genera otro. Notificación solo si fallan todos los intentos hasta las 20:00. Cifrado, copia a Drive, hash y retención sin cambios. Copias de seguridad de los originales: `*.bak-20261212`. Pruebas en carpeta aislada: fallo de credencial, fallo de conexión (sin aviso en hora temprana, con aviso en la última), corrida real y segunda corrida sin duplicar.

## Recorrido en pantalla — segunda pasada (12/12/2026, propietario, solo lectura)
Revisado en M y R (texto y capturas): Inicio, Finanzas, Caja (Resumen, Precios, Inventario, Liquidaciones, Cierres), Mi Panel (Agenda, Historial, Movimientos, Reseñas, Estadísticas), Configuración (Reservas|Señas, Reseñas, Fidelización, Servicios, Productos, Página pública, Medios de pago, Cálculo de comisiones, Equipo, Bolsa de trabajo, Tardanzas, Sucursales), páginas públicas de M y R, Agenda móvil en R. Asesor IA solo se vio la portada (el análisis se ejecuta con un botón y no se tocó).
**Inconsistencia corregida (origen):** Inventario → «Últimos movimientos» (y el historial completo y el de Caja) listaba los movimientos de stock de TODAS las sucursales: Recoleta mostraba los de Monserrat (p. ej. Cepita 94→92) aunque su stock es otro. La tabla `stock_movements` no guarda sucursal; ahora se filtra por los productos de la sucursal activa (los movimientos viejos sin producto son de la principal). Verificado en pantalla en R: queda 1 movimiento (Monster +11). Archivo `src/lib/stock-sucursal.ts`. Pendiente aparte (requiere migración y autorización): la política de acceso de esa tabla tampoco separa sucursales para socios/recepcionistas.
**Observaciones (no son errores o dependen del negocio):**
- Diferencias de configuración propias de cada sucursal (precios, orden de categorías, señas, beneficios, productos): esperadas.
- «Mis reseñas» de Alan muestra las mismas 7 reseñas en M y R: las reseñas siguen a la persona (cuenta del profesional), con filtro por sucursal; confirmar que es lo deseado.
- Monserrat tiene 3 cajas pendientes de cierre (9, 10 y 11/12) y hoy un gasto de $1.100.000.
- Una consulta de arranque (`businesses?user_id=…`) responde 400 en cada carga porque esa columna no existe; la aplicación lo ignora y usa el correo del dueño. No afecta funciones; pendiente de limpiar.
- Al salir de «Reservas | Señas» la pantalla muestra «Guardando…» (guardado automático de los mismos valores).
**No verificado (requiere tu intervención o entorno aislado):** claro/oscuro y móvil de Equipo, Servicios, Productos, Finanzas, Fidelización, Bolsa y páginas públicas (solo se compararon en claro); cobros, guardados, formularios, PDF, informes, correos, push, roles distintos del propietario; Asesor IA (análisis).

## Migración preparada (NO aplicada en producción): movimientos de stock por sucursal — 20261212150000
Respaldo previo: `pre-stock-mov-20261212-1242.dump.age` (cifrado; restaurado en copia aislada: 1.508 pagos y 1.322 comisiones, igual que producción).
Qué hace: columna `branch_id` en `stock_movements`; relleno solo de los 18 movimientos con producto en el catálogo (17 Monserrat, 1 Recoleta); trigger que asigna la sucursal del producto a cada movimiento nuevo (pantalla y funciones de servidor); política restrictiva por sucursal.
Los 5 movimientos viejos sin producto (Monster Mango 9/10; Monster Zero 24, 25 y 25/11; Monster Clásica 28/11; todos retiros de 1 unidad) quedan SIN sucursal: no se asignan a Monserrat sin confirmación. Son anteriores a la creación de Recoleta (9/12), lo que apunta a Monserrat, pero queda a decisión del dueño. Mientras tanto solo los ve el propietario/admin general.
Pruebas en la copia aislada: datos existentes idénticos antes y después (misma huella, 23 filas); visibilidad por rol: propietario 17/1/5 (Monserrat/Recoleta/sin sucursal), recepcionista y profesionales de Monserrat 17/0/0, socio y profesionales de Recoleta 0/1/0; altas: el trigger asigna la sucursal correcta; socio de Recoleta no puede registrar un movimiento de un producto de Monserrat, ni un profesional de Monserrat de uno de Recoleta; recepcionista de Monserrat sí en Monserrat.
Reversión: `drop policy stock_movements_acceso_sucursal`, `drop trigger trg_stock_mov_sucursal`, `drop function _stock_mov_sucursal`, `alter table stock_movements drop column branch_id`.
Pendiente: aplicar en producción (autorización) y volver a mirar Inventario de M y R en pantalla.

## Otras verificaciones (12/12/2026)
- Error 400 de arranque: era una consulta `businesses?user_id=…` (columna inexistente) cuyo resultado nunca se usaba; se quitó (commit en `main`). Comprobar en pantalla tras el despliegue.
- Autoguardado: al salir de Productos/Servicios (y otras secciones de catálogo) la pantalla guarda SIEMPRE la configuración de la sucursal (2 escrituras de `branch_settings`) aunque no se haya cambiado nada. No es necesario. Arreglo propuesto: no guardar si no hay cambios; requiere autorización por tocar el guardado del catálogo.
- Asesor IA: análisis ejecutado en R (facturación $52.500, comisiones $21.600, ganancia $30.900 = 52.500 − 21.600; margen 58,9%): coherente con Caja y Liquidaciones. M quedó "Calculando…" (tarda).
- Respaldo de hoy: Google Drive confirma la subida a la nube (`kMDItemIsUploaded=1`); el programador lo marca en la próxima corrida horaria.
- Incidente: un comando de diagnóstico (`pgrep -fl`) imprimió la cadena de conexión de producción con la contraseña. Ya está pendiente la rotación; esto la hace más urgente.

## Procedencia de los 5 movimientos de stock sin producto (comprobado, sin asignar)
| Fecha | Artículo | Registró | Retirado por (tipo) | Evidencia |
|---|---|---|---|---|
| 9/10 | Monster Mango | Recepcionista | «Otro» (pagado, transferencia) | «Monster Mango» solo existe en el catálogo de Monserrat (dado de baja); Recoleta no lo tiene |
| 24/11 | Monster Zero | Recepcionista | Pipo (adelanto) | Solo existe en Monserrat (dado de baja); Pipo es profesional de Monserrat |
| 25/11 | Monster Zero | Recepcionista | Alejandro (adelanto) | ídem; Alejandro es de Monserrat |
| 25/11 | Monster Zero | Recepcionista | Daniel (adelanto) | ídem; Daniel es de Monserrat |
| 28/11 | Monster Clásica | Alan | Daniel (adelanto) | Sin artículo en ningún catálogo; retirado por un profesional de Monserrat |
Contexto: la sucursal Recoleta se creó el 9/12 y su primer producto es del 10/12 (su catálogo tiene solo «Monster»); todos los movimientos son anteriores. Ninguno está vinculado a un cobro. Conclusión probable: son de Monserrat, pero NO se asignaron: siguen sin sucursal hasta que el dueño lo confirme. Si lo confirma, se haría con una sentencia aparte y explícita (`update stock_movements set branch_id = '<Monserrat>' where product_id is null and branch_id is null`), con respaldo y prueba previa.

## APLICADO EN PRODUCCIÓN (12/12/2026, autorizado): movimientos de stock por sucursal
Respaldo previo verificado: `pre-aplicar-stock-20261212-1300.dump.age` (restaurado en copia aislada: 1.510 pagos / 1.323 comisiones, igual que producción). Pruebas previas en esa copia con la versión final.
Orden aplicado (cada paso en su propia transacción):
1. `20261212150000_stock_movements_por_sucursal` — columna `branch_id`, relleno de los 18 con producto, trigger (sucursal = producto → cobro → profesional que registra → única sucursal asignada → principal; nunca queda vacío) y política restrictiva por sucursal.
2. `20261212151000_stock_movements_historicos_monserrat` — operación independiente: asocia a Monserrat los 5 históricos sin producto (autorizado por el dueño; evidencia arriba). Solo cambia `branch_id`.
3. `20261212152000_stock_movements_sucursal_obligatoria` — `branch_id` NOT NULL.
Resultado en producción: 23 movimientos antes y después, mismo contenido de todas las demás columnas (misma huella); 22 de Monserrat y 1 de Recoleta; columna obligatoria.
Verificado en pantalla: Inventario → Últimos movimientos: Monserrat 22 (incluye los 5 históricos), Recoleta 1 (Monster +11).
Verificado en la copia aislada (versión final): cada rol ve solo su sucursal (propietario 22/1; Monserrat 22/0; Recoleta 0/1); altas de otra sucursal rechazadas; modificar o borrar movimientos de otra sucursal afecta 0 filas; alta sin producto toma la sucursal de quien la registra (socio de Recoleta → Recoleta, recepcionista y profesionales de Monserrat → Monserrat) y, sin usuario, la principal.
Reversión: ver encabezado de cada archivo (quitar not null; poner branch_id en null en los 5 ids; quitar política, trigger, función y columna).
Autoguardado (corregido): al salir de Productos/Servicios ya no se reescribe la configuración si lo que se iba a guardar es idéntico a lo guardado. Verificado en pantalla (Recoleta): antes 8–12 escrituras al recorrer Productos/Servicios; ahora 0. Los cambios reales siguen guardándose como antes (no probado con un cambio real: requiere entorno aislado).
Error 400 de arranque: ya no aparece (0 respuestas con error al cargar Inicio).

## Pruebas A, B y C (12/12/2026, tarde)
### A — Operaciones en copia aislada (restore-test33, sin tocar producción)
- Venta completa (servicio + Monster + propina $500) en Monserrat y Recoleta: pago, comisión, propina, cobro, stock (−1) y movimiento de stock quedan en la sucursal correcta.
- Venta pendiente → cobro del pendiente → anulación con contraseña → adelanto → movimiento de efectivo: funcionan para recepcionista de Monserrat y socio de Recoleta en su propia sucursal.
- HALLAZGO (seguridad): las funciones del servidor de cobros/caja aceptaban cualquier sucursal del negocio. Un socio de Recoleta podía registrar ventas en Monserrat, y un profesional de Monserrat ventas en Recoleta, llamando directo al servidor (la pantalla no lo permite). Igual con anulaciones, correcciones, adelantos y movimientos de caja.
  Corrección preparada: `20261212170000_guardia_sucursal_operaciones.sql` (trigger común en 20 tablas de operaciones). Probada: las operaciones cruzadas se rechazan («No tenés acceso a esta sucursal.»); las propias, del dueño y del servidor siguen funcionando. NO aplicada en producción: espera autorización.
### B — Informes PDF
- Rendimiento mensual (Asesor IA): Monserrat y Recoleta coinciden con la pantalla (ganancia, facturación, gastos, comisiones, ventas, medios de pago, por profesional).
- Observación: el encabezado dice solo el nombre del negocio, no la sucursal (los dos informes se ven iguales salvo los números). No se cambió (sería un cambio de diseño): decisión del dueño.
- Informe de Finanzas: existe el código pero no hay botón (pendiente conocido). Comprobantes de liquidación: solo los ve el profesional en Mi Panel; Recoleta no tiene liquidaciones todavía.
### C — Modo claro/oscuro, celular y escritorio
- Revisión automática de contraste y desborde en Inicio, Agenda, Clientes, Caja (5 pestañas), Mi Panel (6), Asesor IA (2), Configuración (14 secciones) y páginas públicas: Monserrat y Recoleta, celular y escritorio, claro y oscuro.
- Única falla: en modo claro el botón elegido «Móvil/Web» de la vista previa de Página pública quedaba ilegible (texto oscuro sobre fondo oscuro). Corregido para todas las sucursales y verificado.
- Liquidaciones en celular parecía quedar cargando: era el navegador de pruebas oculto recargando la pantalla; con la pantalla estable carga bien.
### Error reportado por el dueño: alquiler pagado desde Fondos del negocio aparece en Caja
- Causa: Finanzas guarda el pago como gasto «no descontado de caja» (funds_source 'otros'); Caja lista esos gastos en Movimientos y los suma en Egresos y en el total de gastos del cierre. El efectivo disponible NO se veía afectado; Finanzas lo descuenta una sola vez (sin duplicado).
- Corrección (todas las sucursales): Caja, el detalle del cierre y los avisos excluyen los gastos fijos pagados desde Fondos del negocio; Finanzas e informes no cambian. Los pagos desde Caja del día siguen apareciendo en Caja y en Finanzas sin duplicarse. El pago de $1.100.000 no se tocó.
  Requiere la función `caja_gastos_de_fondos_v1` (`20261212180000_caja_gastos_de_fondos.sql`, solo lectura, devuelve ids sin detalle). Probada en copia aislada: devuelve solo el alquiler y solo a quien tiene acceso a Monserrat. Pantalla ya publicada; hasta aplicar la función, Caja se ve como antes. Respaldo previo: `pre-gastos-fondos-20261212-1346.dump.age` (restaurado = producción).

## APLICADO EN PRODUCCIÓN (12/12/2026 ~14:02, autorizado por el dueño)
Respaldo previo verificado: `pre-guardia-fondos-20261212-1359.dump.age` (restaurado: 1.514 pagos / 1.324 comisiones = producción). Pruebas previas en esa copia (restore-test35).
1. `20261212180000_caja_gastos_de_fondos` — gastos fijos pagados desde Fondos del negocio: solo en Finanzas.
2. `20261212170000_guardia_sucursal_operaciones` — protección del servidor en 36 tablas de operaciones por sucursal (dinero, caja, señas, agenda, catálogo, stock, equipo, asistencia, configuración, fidelización). Quedan fuera a propósito: clientes, reseñas y membresía del equipo.
Resultado: pagos + gastos + turnos + pagos de gastos fijos: 3.411 filas, misma huella antes y después (ningún dato cambió). 36 triggers activos. Alquiler intacto ($1.100.000, 12/12).
Pruebas en la copia (versión final):
- Ventas: dueño en M y R ✔; recepcionista M en M ✔, en R ✘; socio R en R ✔, en M ✘; profesional M en M ✔, en R ✘; profesional R en R ✔, en M ✘.
- Operaciones propias (venta pendiente, cobro, anulación con contraseña, adelanto, movimiento de efectivo): recepcionista M, socio R y dueño en ambas ✔. Cruzadas (anular, corregir, adelanto, movimiento de caja): ✘.
- Copiar una fila de otra sucursal en cada tabla protegida: socio R → M y recepcionista M → R rechazados en todas las que tenían datos; el dueño pasa la protección (los errores que ve son restricciones previas: duplicados, superposición de turnos).
- Gasto fijo desde Caja del día: aparece en Caja y llega a Finanzas por el cierre, una sola vez. Desde Fondos del negocio: oculto en Caja y una sola vez en Finanzas.
Verificado en producción, en pantalla:
- Caja Monserrat: Egresos $0, el alquiler ya no está en Movimientos, efectivo sin cambios. Caja Recoleta: sin cambios ni errores.
- Finanzas (consulta de solo lectura como dueño): el alquiler figura una vez («Alquiler», fijo, efectivo).
- Asesor IA Monserrat: Gastos $1.387.103 (incluye el alquiler, como antes).
- PDF de rendimiento: encabezado «Auro Stylo · Sucursal Monserrat» / «Auro Stylo · Sucursal Recoleta».
Reversión: `drop function public.caja_gastos_de_fondos_v1(uuid, uuid, date, date);` y, para la protección, `drop trigger zz_guardia_sucursal on <cada tabla>; drop function public._guardia_sucursal_operacion();`.
Correos: confirmaciones, recordatorios, cancelaciones y señas se envían en ambas sucursales (últimos 5 días, 100% enviados).

## INCIDENTE Y RESTAURACIÓN (12/12/2026, tarde, autorizado): configuración de servicios de Monserrat
**Qué pasó:** durante el recorrido en pantalla de la auditoría (cambios de sucursal dentro de Configuración, ~12:10–12:40) la pantalla de Servicios guardó en la configuración de Monserrat una configuración armada con datos de otra carga, y quitó de los 7 servicios de Monserrat: comisión por servicio (`_employeeCommissions["*"]`), foto, posición y encuadre (`_catalogImages`, `_catalogImagePositions`, `_catalogImageOffsets`) y visibilidad pública (`_publicVisibility.services`). Consecuencia: los cortes cobrados en Monserrat desde las 12:42 se registraron sin comisión.
**Corrección del código (publicada, commits 972930f5 y cdce1b10):** Servicios/Productos lee la configuración de la misma sucursal que los ítems y todo guardado (general, categorías, orden, destacado, promo) se hace solo si la pantalla se cargó de la sucursal elegida ahora, y siempre sobre esa. Revisadas las demás pantallas que guardan configuración (Equipo, Página pública, Cálculo de comisiones, Reseñas, Señas, ventanas de servicio, Sucursales, Caja, Inicio): guardan solo lo que se toca releyendo justo antes, sobre la sucursal propia, o ya tenían guardia (Señas); no borran datos que no cargaron.
**Respaldo previo:** pre-restaurar-servicios-20261212-1439 (cifrado, restaurado en copia aislada: 1515 pagos / 1324 comisiones = producción).
**Restauración:** valores exactos del respaldo pre-grupo-d-20261212-1112, agregando solo lo faltante (sin pisar cambios posteriores). Probado antes en copia aislada; resultado idéntico en copia y producción (huella ba34eda3…): 11 comisiones por servicio, 17 fotos, 17 posiciones, 17 encuadres, 5 servicios visibles.
**Comisiones recuperadas (5, $49.000):** calculadas con la función de la app (regla efectivo + descuentos, 50 %, $2.000 no comisionables): 12:42 Franco $9.500 (Promo UADE), 13:52 Alejandro $10.000, 13:54 Alejandro $9.500 (Promo UADE), 14:20 Daniel $10.000, 14:48 Daniel $10.000. Pendientes de liquidar, sin duplicar (repetir el script no inserta nada). Cepita 13:53 sin comisión (producto sin comisión configurada, correcto). Verificado: Liquidaciones M +$49.000; Asesor IA Comisiones del mes $2.109.485; cobro real 14:53 (Alejandro) generó su comisión ($10.000) sola.
**Revertir:** quitar las 5 filas de commission_records por sale_id; restaurar business_settings.schedule desde pre-restaurar-servicios-20261212-1439.
**Comparación completa contra respaldos previos (00:20, antes de la auditoría, y 11:12):** configuración del negocio, de Monserrat y de Recoleta, servicios/productos, profesionales, equipo y sucursales asignadas, medios de pago, comisiones de medios, fidelización, finanzas, gastos fijos, puntualidad, búsquedas de personal. Única pérdida involuntaria: la de los 7 servicios (restaurada). Diferencias legítimas: perfiles profesionales del propietario por sucursal (migración autorizada), fechas especiales del 12/12 y 25/12, caja de Recoleta copiada de la principal (migración autorizada), contadores de uso de Promo UADE (ventas reales), alquiler $1.100.000 (pago real), punto del mapa de Monserrat (corrección autorizada del fichaje). Perfil de Alan en Recoleta inactivo y no visible desde 13:01: no se tocó (pedido del dueño).

## 12/12 — Pruebas en entorno aislado y correcciones de integridad (tarde)

Entorno: copia de la base del respaldo `pre-pruebas-aisladas-20261212-1507`, sin conexión a producción (base local por socket, almacenamiento, correos y funciones simulados localmente). Método: huella de la configuración antes y después de cada prueba más registro de cada escritura; se simularon fallas de lectura (error del servidor, corte de red, sesión vencida).

**Reproducción del incidente:** con la versión que estaba publicada durante el incidente (12:10–12:40), una lectura fallida de la configuración al abrir Servicios hizo que la sección guardara al salir y borrara comisiones, fotos, encuadres, categorías y visibilidad de Monserrat — el mismo daño real. Con el código actual, la misma falla no escribe nada (probado en todas las secciones, en las dos sucursales).

**Correcciones (solo código de pantallas, sin cambios en la base):**
1. Guardado sobre lectura fallida: la lectura de configuración que falla queda marcada y ningún guardado la acepta (`config-sucursal.ts`). Los guardados directos que leían y reescribían la configuración sin revisar el error ahora se detienen: Reservas/horarios, Promociones (configuración y contador de usos al cobrar), Equipo (6 puntos), fechas especiales de profesionales (Agenda y Profesionales), jornada de recepción y visibilidad pública de sucursales. Reproducido antes del arreglo: un error del servidor al guardar Reservas en Recoleta reemplazó sus 26 apartados de configuración por uno solo; después del arreglo no escribe nada y avisa.
2. Sucursal por pestaña: al renovarse la sesión o volver a la app, una pestaña tomaba la sucursal elegida en otra pestaña (reproducido: la pestaña de Monserrat pasó sola a Recoleta y sus cambios se guardaron en Recoleta). Ahora cada pestaña conserva su sucursal, y una falla al recargar las sucursales no la deja vacía.
3. Equipo: salir sin cambios ya no reescribe los permisos por rol, y si no se pudieron leer no se guardan permisos de fábrica encima.

**Escenarios aprobados (Monserrat y Recoleta, todas las secciones de Configuración):** cambio rápido de sucursal; cambio mientras carga; cambio mientras guarda (cada cambio quedó solo en su sucursal; lo no guardado se descarta sin escribir); salir sin cambios (0 escrituras); edición en las dos sucursales; dos pestañas con sucursales distintas editando a la vez (3 cambios en cada una, cada uno en la suya).
4. Sucursales nuevas: al abrir Página pública en una sucursal recién creada (sin beneficios guardados), la pantalla marcaba «Tenés cambios sin guardar» sin que nadie tocara nada (la lista de beneficios de fábrica se armaba con identificadores al azar en cada carga). Ahora usa identificadores fijos. Recoleta y Monserrat no estaban afectadas (ya tienen los suyos). Probado creando «Sucursal Prueba» en la copia aislada: arranca con configuración propia (caja, reservas, página en mantenimiento, nombre y logo copiados), todas las secciones, Agenda y Caja cargan vacías y sin datos de otras sucursales; Monserrat y Recoleta sin cambios. Observación menor: la primera vez que se sale de Servicios/Productos en una sucursal nueva se guardan sus estructuras vacías (solo en esa sucursal, sin contenido).

## 12/12 — Permisos de Medios de pago y Equipo, venta simultánea y cierre (noche)

**Migración `20261212190000_permisos_tablas_por_sucursal` (autorizada, aplicada 12/12):** las tablas de costos por medio de pago y de sucursales asignadas tenían reglas de acceso pero no permiso de tabla. Se dio solo lo necesario: costos por medio de pago → leer, crear y actualizar (sin borrar); sucursales asignadas → solo leer. Respaldo previo `pre-permisos-medios-equipo-20261212-1733` (cifrado, verificado y restaurado en la copia aislada, con los mismos conteos de pagos y comisiones que producción). Probado en la copia: administración guarda solo en sus sucursales, el socio de Recoleta solo en Recoleta, un profesional no puede guardar, nadie puede borrar ni cambiar asignaciones. En pantalla, Medios de pago guardó cada sucursal por separado y Equipo lee las asignaciones sin error. En producción: permisos verificados y conteos sin cambios. Revertir: `revoke select, insert, update on public.payment_method_fees from authenticated; revoke select on public.team_member_branches from authenticated;`.

**Venta simultánea (solo copia aislada):** dos pestañas de Caja (Monserrat y Recoleta) cobraron en el mismo milisegundo. Cada venta quedó en su sucursal, con su lista de precios, su profesional y su comisión; los totales del día en pantalla coinciden con la base; configuración sin cambios.

**Entorno aislado reutilizable:** `tools/entorno-aislado/` (ver su README). Solo herramientas, sin datos ni credenciales; `detener.sh` borra la copia.

**Pendiente con decisión del dueño:** permisos de Clientes, limpieza de respaldos sin cifrar, rotación de la clave de la base.

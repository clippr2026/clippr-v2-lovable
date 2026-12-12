# Pruebas en pantalla — lista ordenada (reemplaza a la numeración anterior)

Cómo usarla: hacé las pruebas en orden. Marcá cada una como ✔ (anda igual que Monserrat), ✘ (falla: mandame captura, el mensaje y en qué sucursal estabas) o – (no aplica). Una captura de un ✘ con la hora alcanza para encontrar la causa. Hasta que no estén todas en ✔, ninguna sección está verificada en pantalla.

Convenciones: **M** = Monserrat (referencia), **R** = Recoleta. «Selector» = el selector de sucursal arriba. «Claro/oscuro» = Configuración → Apariencia.
Usá siempre datos mínimos: cobros de prueba con un servicio barato, y después anulalos desde Caja (no borres a mano).

## BLOQUE 0 — Antes de empezar (5 min)
| # | Dónde | Qué hacer | Resultado esperado |
|---|---|---|---|
| 0.1 | Panel de Supabase → Edge Functions → `send-booking-email` | Mirar «Last deployed» | 12/12, 11:13 hora Argentina (o posterior). Si no: ver `auditoria-multisucursal-cierre-operativo.md`, paso 1b |
| 0.2 | Terminal | Rotar la clave de la base (cierre operativo, sección 2) | Conexión de prueba y respaldo andan con la clave nueva |

## BLOQUE 1 — Propietario: perfiles y sucursales (lo más reciente y delicado)
| # | Dónde | Qué hacer | Resultado esperado |
|---|---|---|---|
| 1.1 | Selector | Cambiar entre M y R varias veces | Cambia en el momento; aparecen ambas sucursales; ninguna pantalla muestra datos de la otra |
| 1.2 | Configuración → Equipo (en R) | Mirar la lista | **Una sola tarjeta tuya** («Alan», Propietario, con interruptor «Reservas»), sin «Sin cuenta en Clippr» ni botón «Invitar» sobre tu perfil |
| 1.3 | Configuración → Equipo (en M) | Mirar la lista | Una sola tarjeta tuya, como siempre |
| 1.4 | Equipo (en M) → intentar crear otro perfil profesional tuyo | Seguir el alta con tu usuario | Cartel «Ya tenés un perfil profesional en Monserrat…» y no se crea nada |
| 1.5 | Equipo (en R) → tu tarjeta → editar | Abrir la ficha | Se abre tu perfil de Recoleta (Perfil y Horarios). **No** hay campo de sucursal |
| 1.6 | Equipo (en R) → botón de nuevo profesional | Mirar el formulario | **No** hay campo «Sucursal»; el profesional queda en la sucursal en la que estás |
| 1.7 | Mi panel, estando en M y en R | Abrir Mi panel / Mi agenda en cada una | Muestra el perfil de la sucursal activa (turnos, comisiones y reseñas de esa sucursal) |
| 1.8 | Notificaciones (campana) al cambiar M ↔ R | Mirarlas en cada sucursal | Solo avisos de la sucursal activa; no se mezclan reseñas ni turnos |
| 1.9 | Equipo → apagar «Reservas» en tu tarjeta de R y volver a encenderlo | Probar en M y en R | Cambia sin error en ambas. Si no te deja: captura del mensaje |
| 1.10 | Equipo → «Invitar» a un correo de prueba como **Socio** | Ver el campo «Sucursales asignadas» | Aparece (una, varias o todas). Para Encargado, Recepcionista y Profesional **no** aparece: queda en la sucursal activa |

## BLOQUE 2 — Roles (entrá con cada usuario y recorré)
Para cada uno: cerrá sesión, entrá, y mirá el selector y las pantallas.
| # | Usuario | Qué hacer | Resultado esperado |
|---|---|---|---|
| 2.1 | Recepcionista (asignada a M) | Entrar | Ve solo M, sin selector de otra sucursal; Caja, Agenda y Clientes de M funcionan |
| 2.2 | Socio de R (Maximiliano) | Entrar | Ve solo R; ni cajas, ni pagos, ni equipo de M |
| 2.3 | Un profesional de M (p. ej. Alejandro) | Entrar | Solo su agenda y sus cosas de M |
| 2.4 | Un profesional de R (p. ej. Elian) | Entrar | Solo su agenda y sus cosas de R |
| 2.5 | Equipo (propietario) → asignarle R a la recepcionista y volver a entrar con ella | Marcar M y R | Ve las dos y aparece el selector; después desmarcá R y que vuelva a ver solo M |
| 2.6 | Equipo → guardar un Socio sin ninguna sucursal | Desmarcar todas | Cartel «Asigná al menos una sucursal…» y no guarda |
| 2.7 | Invitación real a un correo tuyo como Recepcionista de R | Aceptar la invitación desde ese correo | Entra y ve solo R |

## BLOQUE 3 — Fichaje (corrección de hoy)
| # | Dónde | Qué hacer | Resultado esperado |
|---|---|---|---|
| 3.1 | Fichar jornada → «Usar mi ubicación» (profesional en el local de M) | Fichar | Pide selfie y ficha. **No** aparece «Estás a … m» |
| 3.2 | Igual en el local de R | Fichar | Igual |
| 3.3 | Fichar con QR en M y en R | Escanear / ingresar código | Ficha normal |
| 3.4 | Propietario | Buscar «Fichar jornada» | No debe pedirte fichar (el propietario no ficha); tampoco tu perfil de R |
| 3.5 | Configuración → Página pública (en M) → dirección | Cambiá una coma o escribí la misma dirección con otro formato; no guardes si aparece el aviso | Si la búsqueda cae a más de 1 km: aviso «…a más de 1 km del punto guardado, así que no lo cambié». El punto no cambia solo |

## BLOQUE 4 — Caja y cobros (prioridad 1)
| # | Dónde | Qué hacer | Resultado esperado |
|---|---|---|---|
| 4.1 | Caja (M): abrir caja, cobrar un servicio en efectivo | Cobrar | Total, vuelto y comisión como siempre |
| 4.2 | Caja (R): fichar, abrir caja, cobrar **en efectivo** un servicio de lista $26.500 con efectivo $24.000 | Mirar el cartel | Si aparece «Faltan $2.500»: **captura** (es el error pendiente de Recoleta; sin captura no puedo corregirlo). Si no aparece: ✔ |
| 4.3 | Caja (M y R): cobro con transferencia y con tarjeta | Cobrar del mismo servicio | Mismo comportamiento en las dos |
| 4.4 | Caja (R): Corregir un cobro | Abrir Corregir | Precio en efectivo y comisión de R |
| 4.5 | Caja (M y R): anular los cobros de prueba | Anular | Se anulan sin error; la comisión se revierte |

## BLOQUE 5 — Comisiones, adelantos y liquidaciones (prioridad 2)
| # | Dónde | Qué hacer | Resultado esperado |
|---|---|---|---|
| 5.1 | Cobrar en R un servicio con comisión propia | Mirar la tarjeta del profesional en Caja | Comisión según el acuerdo de **R** (Equipo en R) |
| 5.2 | Liquidaciones → Historial (en R) | Abrir | Comisiones iguales a las de Equipo en R |
| 5.3 | Vender un producto en R | Cobrar | Comisión de productos configurada en R |
| 5.4 | Mi panel de un profesional de R | Mirar comisiones | Coinciden con Caja y Liquidaciones |

## BLOQUE 6 — Finanzas
| # | Dónde | Qué hacer | Resultado esperado |
|---|---|---|---|
| 6.1 | Finanzas (R) | Abrir | Configurada (inicio 7/12), reserva en $0, sin los gastos fijos de M; título con el nombre comercial de R |
| 6.2 | Finanzas (R) → cargar un gasto fijo | Guardar | Aparece en R y **no** en M |
| 6.3 | Finanzas (R) → objetivo de reserva = 4 meses | Guardar | M sigue en 3 |

## BLOQUE 7 — Agenda y reservas
| # | Dónde | Qué hacer | Resultado esperado |
|---|---|---|---|
| 7.1 | Página pública (en R) → horarios: cambiar uno (p. ej. cerrar el domingo → abrirlo) y guardar | Mirar Agenda en R y en M | La Agenda de R muestra el horario nuevo; la de M conserva el suyo. Después devolvé el horario |
| 7.2 | Agenda (R): crear un turno, moverlo y cancelarlo | Probar | Funciona igual que en M |
| 7.3 | Reserva pública de R (enlace de R) | Reservar un turno de prueba | Muestra los servicios, profesionales, horarios y señas de R |

## BLOQUE 8 — Correos y página de gestión (requiere 0.1)
| # | Dónde | Qué hacer | Resultado esperado |
|---|---|---|---|
| 8.1 | Reserva pública de R con un correo tuyo | Reservar y abrir el correo de confirmación | Nombre, logo y dirección de **R**; botón «Cómo llegar» con la dirección de R; al responder, responde al correo de R; «Reservar de nuevo» abre R |
| 8.2 | Mismo correo → botón de gestionar | Abrir el enlace | Página de gestión con dirección, teléfono y colores de R; «Reservar un nuevo turno» abre R |
| 8.3 | Lo mismo con un turno de M | Reservar y abrir | Idéntico a antes (datos de M) |
| 8.4 | Cobrar un turno con reseñas activadas en R | Esperar el correo de reseña | Identidad de R |
| 8.5 | Agenda (R) → un cliente con la app instalada → «avisar al celular» | Enviar un aviso | La notificación del celular lleva el nombre comercial de R |

## BLOQUE 9 — Clientes, Servicios, Productos, Inventario
| # | Dónde | Qué hacer | Resultado esperado |
|---|---|---|---|
| 9.1 | Clientes (R) | Abrir | Solo clientes de R; grupos por frecuencia como en M |
| 9.2 | Servicios (R): cambiar un precio | Guardar | M no cambia |
| 9.3 | Equipo (R) → un profesional → precio/duración propios de un servicio | Guardar y mirar en Agenda/reserva de R | Se respeta en R; en M no cambia |
| 9.4 | Productos (R): foto y stock | Subir una foto | Se ve en Agenda, Caja y reserva pública de R |

## BLOQUE 10 — Fidelización, Reseñas, Bolsa de trabajo
| # | Dónde | Qué hacer | Resultado esperado |
|---|---|---|---|
| 10.1 | Configuración → Fidelización (R) | Abrir | Programa propio de R, independiente del de M |
| 10.2 | Cobro en R de un cliente con tarjeta | Cobrar | Suma el sello en la tarjeta de R |
| 10.3 | Configuración → Reseñas (R) | Abrir | Configuración propia de R |
| 10.4 | Bolsa de trabajo (R): ver y crear un aviso | Crear | Muestra los datos de R (dirección, contacto), no los de M |

## BLOQUE 11 — Asesor IA, Estadísticas y PDF
| # | Dónde | Qué hacer | Resultado esperado |
|---|---|---|---|
| 11.1 | Asesor (M y R) | Abrir y consultar | Cada uno con datos de su sucursal |
| 11.2 | Estadísticas de un profesional de R | Abrir | Calcula sin error; sin datos mezclados con M |
| 11.3 | Rendimiento mensual → PDF (R) | Descargar | Encabezado con el nombre comercial de R |

## BLOQUE 12 — Sucursal nueva (para que las futuras funcionen desde el día 1)
| # | Dónde | Qué hacer | Resultado esperado |
|---|---|---|---|
| 12.1 | Configuración → Sucursales → Agregar (nombre y dirección) | Crear «Prueba» | Aparece el mapa con la dirección. Nace en mantenimiento, con caja, medios de pago, Finanzas y horarios configurables, sin servicios ni clientes copiados |
| 12.2 | Sucursal «Prueba» → Equipo → crear tu perfil | Crear | Una sola tarjeta tuya; Mi panel sigue la sucursal activa |
| 12.3 | Comparar Caja, Agenda, Finanzas y Configuración de «Prueba» con M | Mirar | Mismos componentes, botones y ventanas |
| 12.4 | Archivar o eliminar «Prueba» | Hacerlo | Sin efectos sobre M ni R |

## BLOQUE 13 — Modo claro y oscuro (M y R)
Repetí **en las dos sucursales y en los dos modos** (Configuración → Apariencia), mirando estas pantallas: Inicio, Agenda, Caja, Equipo (lista y ficha), Clientes, Finanzas, Configuración (Página pública, Sucursales), Mi panel, el modal «Fichar jornada», la página pública de reservas y la página de gestión del turno.
Resultado esperado: mismos colores, tamaños, espaciados y componentes en M y R; nada cortado, ilegible ni con fondo equivocado. Cualquier diferencia entre M y R es un ✘ (captura de las dos).

## Cuando termines
Pasame la lista con los ✔/✘ (alcanza con los números de los ✘ y sus capturas). Con todo en ✔ cierro la auditoría; con ✘, corrijo y vuelvo a pedir solo esas pruebas.

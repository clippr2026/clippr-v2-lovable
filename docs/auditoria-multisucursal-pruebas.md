# Auditoría multisucursal — pruebas que debe hacer el dueño (12/12/2026)

Cada prueba usa datos reales mínimos. Donde dice "cobro de prueba", usá un servicio barato y después anulalo desde Caja (no borres nada a mano).

## A. Acceso por sucursal (cambio aplicado hoy)
1. **Asignar varias sucursales.** Configuración → Equipo → Editar a la recepcionista → en "Sucursales asignadas" marcá Monserrat y Recoleta → Guardar.
   Resultado esperado: guarda sin error. Ella cierra sesión, vuelve a entrar y el selector de sucursal muestra las dos.
2. **Quitar una sucursal.** Mismo lugar, desmarcá Recoleta → Guardar. Esperado: al volver a entrar solo ve Monserrat, sin selector con flecha.
3. **Sin ninguna.** Intentá guardar con todas desmarcadas. Esperado: cartel "Asigná al menos una sucursal…" y no guarda.
4. **Socio de Recoleta.** Entrá como él: no debe ver Monserrat (ni cajas, ni pagos, ni equipo).
5. **Invitación nueva.** Invitá a un mail de prueba como Recepcionista con Recoleta marcada. Aceptá la invitación desde ese mail. Esperado: entra y ve solo Recoleta.
6. **Propietario.** Entrá como dueño: ve todas las sucursales, incluida una que crees nueva (sin asignarte nada).

## B. Caja y cobros (prioridad 1)
7. Cobro en efectivo en Recoleta de un servicio de lista $26.500: ¿"Faltan" aparece al poner el monto de efectivo? Si pasa, mandame captura (ya está anotado como pendiente).
8. Cobro con transferencia en Monserrat y en Recoleta del mismo tipo de servicio: el total, el medio y la comisión deben tener el mismo comportamiento.
9. Corregir un cobro de Recoleta (Caja → cobro → Corregir): el precio en efectivo y la comisión que muestra deben ser los de Recoleta (hoy se corrigió la lectura de la configuración).

## C. Comisiones y liquidaciones (prioridad 2)
10. Cobrar en Recoleta un servicio con comisión propia: la comisión registrada debe ser la de la configuración de Recoleta.
11. Liquidaciones → Historial en Recoleta: las comisiones mostradas deben coincidir con las de Equipo de Recoleta.

## D. Finanzas (prioridad 3)
12. En Recoleta abrí Finanzas: debe estar configurada (inicio 7/12) y con reserva en $0, sin los gastos fijos de Monserrat.
13. Cargá un gasto fijo en Recoleta: no debe aparecer en Monserrat.
14. Cambiá el objetivo de reserva en Recoleta a 4 meses: Monserrat debe seguir en 3.

## E. Sucursal nueva (todas las secciones)
15. Creá una sucursal de prueba. Esperado: nace con caja, medios de pago, Finanzas y horarios configurables, en modo mantenimiento público, sin servicios ni clientes copiados.
16. Compará su pantalla de Caja, Agenda, Finanzas y Configuración con Monserrat, en modo claro y oscuro: mismos componentes, mismos botones y ventanas.

## F. Visual y almacenamiento
17. Subí una imagen de servicio en Recoleta: debe verse en Agenda, Caja y reservas públicas de Recoleta, igual que en Monserrat.

## G. Perfiles del propietario y Agenda
18. En Recoleta creá tu perfil profesional desde Equipo: debe verse UNA sola tarjeta tuya por sucursal (con su interruptor de Reservas), sin "Sin cuenta en Clippr". Cambiá de sucursal con el selector: Mi panel y la agenda propia muestran el perfil de la sucursal activa. En Monserrat, intentá crear otro perfil: debe salir "Ya tenés un perfil profesional…".
19. Mirá las notificaciones al cambiar de sucursal con dos perfiles tuyos: no deben mezclarse.
20. Cambiá el horario de Recoleta (Página pública): la Agenda de Recoleta debe mostrar ese horario y la de Monserrat el suyo.
21. (Tras aplicar el grupo D) Reservá un turno en Recoleta con un correo propio: el mail debe llevar el nombre, logo y dirección de Recoleta, y el botón de mapa su dirección.
22. Abrí desde el celular el enlace de gestión de un turno de Recoleta (el del correo o desde Agenda → compartir): la página debe mostrar la dirección, el teléfono y los colores de Recoleta, y "Reservar un nuevo turno" debe abrir la reserva de Recoleta. Hacelo igual con un turno de Monserrat: debe verse como siempre. (Ya funciona sin desplegar nada.)
23. (Tras desplegar `send-booking-email`) Reservá un turno en Recoleta con un correo tuyo. El correo debe llevar el nombre y logo de Recoleta, su dirección, el botón "Cómo llegar" con esa dirección y, al responderlo, debe responder al correo de Recoleta. El botón de reservar de nuevo debe abrir Recoleta.
24. Cobrá un turno de Recoleta con reseñas activadas: el correo de reseña debe llevar la identidad de Recoleta.


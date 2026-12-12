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

## Pendientes de autorización (probadas en copia aislada)
- 20261212110000 config_sucursal_funciones_servidor: penalización por tardanza y marca en correos de reserva y reseña. Monserrat: 0 diferencias (1.316 comisiones, 600 reservas).
- 20261212120000 grupo_b_sucursal_resenas_bolsa: (1) un registro nuevo con solo professional_id (reseña pública por teléfono) quedaba en la sucursal principal; (2) la bolsa de trabajo mostraba logo/portada/teléfono/Instagram/calificación del negocio para avisos de otras sucursales; (3) estadísticas: duración propia por profesional por sucursal. Monserrat: 0 diferencias (bolsa 2 avisos, estadísticas 9 profesionales).

## Hallazgos sobre Monserrat (NO modificados: se informan)
- La sucursal Monserrat tiene además una fila en `branch_settings` (copia) que difiere de `business_settings` (p. ej. precios propios de Alan). La función de estadísticas (`_est_metricas`) usa esa copia para los horarios de Monserrat y la configuración real está en `business_settings`. Hoy da 5.970 contra 6.060 en un indicador de Alan. Decidir cuál es la correcta.
- Comisión de Cristian Fernandez (11/12): consistente con la regla; el tope de comisión se escala con el precio guardado del turno ($27.000 antes del cambio de precio).
- 7 cobros de servicio sin comisión registrada (oct–dic) y 3 cobros con pagos por encima del total (vuelto): sin cambios, a confirmar.

## Código (en GitHub)
Lecturas por sucursal en Caja, correcciones de cobro, historial de liquidaciones, Asesor IA, detalle mensual, fichaje, cambio de precio y pantalla de Equipo (acuerdos del profesional en su sucursal, sucursales asignadas).

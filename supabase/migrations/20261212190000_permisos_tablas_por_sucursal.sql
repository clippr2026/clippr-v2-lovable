-- Permisos de tabla que faltaban (hallado en las pruebas aisladas del 12/12/2026). Las reglas de acceso (RLS)
-- ya existían, pero sin permiso de tabla la app no podía ni leer estas tablas.
--  * payment_method_fees: Configuración → Medios de pago lee los costos por cobro y los guarda con upsert
--    (insert + update). Nunca borra, así que no se da DELETE. Quién puede escribir lo siguen decidiendo las
--    reglas existentes: administración del negocio y, además, con acceso a esa sucursal.
--  * team_member_branches: Equipo solo lee las sucursales asignadas; no se da escritura.
grant select, insert, update on table public.payment_method_fees to authenticated;
grant select on table public.team_member_branches to authenticated;

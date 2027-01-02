-- Reglas de tardanza (todos los negocios y sucursales). No cambia cálculos, tardanzas confirmadas ni liquidaciones.
--  1) Una regla usada se puede eliminar: los registros conservan minutos e importe y quedan sin referencia a ella.
--     Antes la base lo impedía y el botón «Eliminar» daba error.
--  2) No puede haber dos reglas con el mismo inicio en una sucursal (0 y 1 minuto son el mismo inicio).
--  3) Valores válidos: minutos desde 0, descuento mayor a cero y como máximo 100 puntos.
alter table public.attendance_confirmations drop constraint attendance_confirmations_rule_id_fkey,
  add constraint attendance_confirmations_rule_id_fkey foreign key (rule_id) references public.lateness_rules(id) on delete set null;
alter table public.attendance_adjustments drop constraint attendance_adjustments_rule_id_fkey,
  add constraint attendance_adjustments_rule_id_fkey foreign key (rule_id) references public.lateness_rules(id) on delete set null;
alter table public.lateness_discounts drop constraint lateness_discounts_rule_id_fkey,
  add constraint lateness_discounts_rule_id_fkey foreign key (rule_id) references public.lateness_rules(id) on delete set null;

create unique index if not exists lateness_rules_inicio_unico on public.lateness_rules (branch_id, (greatest(min_minutes, 1)));
alter table public.lateness_rules add constraint lateness_rules_valores_validos
  check (min_minutes >= 0 and discount_value > 0 and (discount_type <> 'percent' or discount_value <= 100));

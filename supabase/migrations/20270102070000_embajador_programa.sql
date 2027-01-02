-- Recomendá y ganá: datos vigentes del programa para mostrarlos en la pantalla (plazos, mínimo, día de pago, precios de los
-- planes). Solo lectura: no cambia ninguna comisión ni liquidación.
create or replace function public.embajador_programa_v1()
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public'
as $$
  select jsonb_build_object(
           'dias_retencion', e.dias_retencion,
           'dia_pago', e.dia_liquidacion,
           'minimo', e.minimo_liquidacion,
           'iva_pct', e.iva_pct,
           'planes', jsonb_build_object('individual', c.precio_individual, 'equipo', c.precio_equipo, 'negocio', c.precio_negocio))
    from public.clippr_config_embajadores e, public._config_comercial_vigente() c
   limit 1
$$;
revoke all on function public.embajador_programa_v1() from public, anon;
grant execute on function public.embajador_programa_v1() to authenticated;

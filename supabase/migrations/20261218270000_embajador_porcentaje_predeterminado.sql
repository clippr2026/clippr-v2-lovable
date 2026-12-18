-- Porcentaje de la categoría predeterminada del programa «Recomendá y ganá», para mostrarlo en la
-- pantalla de inscripción. Solo lectura de un número público; si el admin lo cambia, se ve al instante.
create or replace function public.embajador_porcentaje_predeterminado_v1()
returns numeric
language sql
stable
security definer
set search_path to 'public'
as $$
  select porcentaje from public.embajador_categorias where es_predeterminada order by orden limit 1;
$$;

revoke all on function public.embajador_porcentaje_predeterminado_v1() from public;
grant execute on function public.embajador_porcentaje_predeterminado_v1() to anon, authenticated;

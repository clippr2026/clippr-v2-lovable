-- Bolsa de trabajo pública (todos los negocios y sucursales). No cambia datos: solo lo que devuelven dos lecturas.
--  1) public_job_postings agrega el nombre de la sucursal del aviso cuando el negocio tiene más de una activa.
--  2) public_bolsa_profiles deja de entregar WhatsApp e Instagram: se comparten solo con una solicitud aceptada.
-- Se parte de las versiones que están funcionando; si no son las esperadas, no se cambia nada.
do $$
declare
  v_def text := pg_get_functiondef('public.public_job_postings()'::regprocedure);
  v_a text := 'business_start_date date)';
  v_b text := 'rv.avg_rating, coalesce(rv.cnt, 0)::integer, b.business_start_date';
begin
  if (length(v_def) - length(replace(v_def, v_a, ''))) <> length(v_a) or (length(v_def) - length(replace(v_def, v_b, ''))) <> length(v_b) then
    raise exception 'public_job_postings no es la versión esperada';
  end if;
  v_def := replace(v_def, v_a, 'business_start_date date, sucursal text)');
  v_def := replace(v_def, v_b, v_b || ',
         case when (select count(*) from public.branches x where x.business_id = jp.business_id and x.is_active) > 1
           then (select x.name from public.branches x where x.business_id = jp.business_id and x.id = coalesce(jp.branch_id, public._sucursal_principal(jp.business_id))) end');
  -- Cambia lo que devuelve: hay que crearla de nuevo, en la misma operación y con los mismos permisos.
  drop function public.public_job_postings();
  execute v_def;
  revoke all on function public.public_job_postings() from public;
  grant execute on function public.public_job_postings() to anon, authenticated;
end $$;

do $$
declare
  v_def text := pg_get_functiondef('public.public_bolsa_profiles()'::regprocedure);
  v_a text := 'pp.instagram, pp.nationality';
  v_b text := 'rv.avg_rating, pr.whatsapp,';
begin
  if (length(v_def) - length(replace(v_def, v_a, ''))) <> length(v_a) or (length(v_def) - length(replace(v_def, v_b, ''))) <> length(v_b) then
    raise exception 'public_bolsa_profiles no es la versión esperada';
  end if;
  v_def := replace(v_def, v_a, 'null::text, pp.nationality');
  v_def := replace(v_def, v_b, 'rv.avg_rating, null::text,');
  execute v_def;
end $$;

notify pgrst, 'reload schema';

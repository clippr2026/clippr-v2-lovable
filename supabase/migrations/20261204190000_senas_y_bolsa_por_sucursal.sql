-- Señas y Bolsa de trabajo por sucursal.
-- · Cada sucursal secundaria tiene su propia configuración de señas (branch_settings.senas_config, vacía = apagada).
--   La principal sigue usando business_settings.senas_config, como siempre.
-- · Los avisos (job_postings) y las postulaciones de empleo (join_requests) quedan anotados en una sucursal.
--   Lo existente pasa a la sucursal principal. Las funciones viejas se conservan (siguen funcionando igual);
--   se agregan versiones con sucursal y las de turnos públicos pasan a usar la sucursal del turno.

alter table public.branch_settings add column if not exists senas_config jsonb not null default '{}'::jsonb;

alter table public.job_postings add column if not exists branch_id uuid references public.branches(id) on delete set null;
alter table public.join_requests add column if not exists branch_id uuid references public.branches(id) on delete set null;

update public.job_postings jp
   set branch_id = (select b.id from public.branches b where b.business_id = jp.business_id and b.is_principal limit 1)
 where jp.branch_id is null;
update public.join_requests jr
   set branch_id = (select b.id from public.branches b where b.business_id = jr.business_id and b.is_principal limit 1)
 where jr.branch_id is null;

create index if not exists job_postings_branch_idx on public.job_postings (branch_id);
create index if not exists join_requests_branch_idx on public.join_requests (branch_id);

CREATE OR REPLACE FUNCTION public._sucursal_principal(p_business uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select b.id from public.branches b where b.business_id = p_business and b.is_principal limit 1;
$function$;

-- La sucursal pedida si es de ese negocio; si no, la principal.
CREATE OR REPLACE FUNCTION public._sucursal_del_negocio(p_business uuid, p_branch uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(
    (select b.id from public.branches b where b.id = p_branch and b.business_id = p_business),
    public._sucursal_principal(p_business));
$function$;

CREATE OR REPLACE FUNCTION public._senas_config(p_business_id uuid, p_branch_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- Sucursal secundaria: su propia configuración (vacía = señas apagadas). Principal o sin sucursal: la del negocio.
  select case
    when p_branch_id is not null and exists (
      select 1 from public.branches b where b.id = p_branch_id and b.business_id = p_business_id and not b.is_principal)
    then coalesce((select bs.senas_config from public.branch_settings bs
                   where bs.business_id = p_business_id and bs.branch_id = p_branch_id), '{}'::jsonb)
    else coalesce((select senas_config::jsonb from public.business_settings where business_id = p_business_id), '{}'::jsonb)
  end;
$function$;

CREATE OR REPLACE FUNCTION public._deposit_requirement(p_business_id uuid, p_service_ids uuid[], p_total numeric, p_client_phone text, p_client_email text, p_branch_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c jsonb := public._senas_config(p_business_id, p_branch_id);
  v_rules jsonb := c -> 'rules';
  v_scope text := coalesce(c ->> 'scope', 'selected');
  v_in_scope boolean := false;
  v_trigger text := coalesce(c ->> 'trigger', 'always');
  -- Datos de relleno (correo sin "@", teléfono de menos de 8 números) no identifican a nadie: no se usan para juntar
  -- clientes distintos y contarles las faltas de otros.
  v_phone text := case when length(regexp_replace(coalesce(p_client_phone, ''), '\D', '', 'g')) >= 8 then regexp_replace(p_client_phone, '\D', '', 'g') else '' end;
  v_email text := case when position('@' in coalesce(p_client_email, '')) > 1 then nullif(lower(trim(p_client_email)), '') end;
  
  v_client_ids uuid[];
  v_served int := 0;
  v_noshows int := 0;
  v_reasons text[] := '{}';
  v_required boolean := false;
  v_amount numeric := 0;
  v_type text := coalesce(c ->> 'amount_type', 'percent');
  v_value numeric := coalesce(nullif(c ->> 'amount_value', '')::numeric, 0);
  v_min_ns int := coalesce(nullif(c ->> 'no_show_min', '')::int, 0);
  v_always boolean := false;
  v_rule_first boolean := false;
  v_rule_noshow boolean := false;
begin
  if not coalesce((c ->> 'enabled')::boolean, false) then
    return jsonb_build_object('required', false, 'reasons', '[]'::jsonb);
  end if;

  if v_rules is not null and jsonb_typeof(v_rules) = 'object' then
    -- ── Reglas por tipo de cliente ──
    v_rule_first := public._senas_rule_applies(v_rules -> 'first', p_service_ids);
    v_rule_noshow := public._senas_rule_applies(v_rules -> 'noshow', p_service_ids);

    if public._senas_rule_applies(v_rules -> 'all', p_service_ids) then
      v_required := true;
      v_reasons := array['siempre'];
    end if;

    if v_rule_first or v_rule_noshow then
      select coalesce(array_agg(cl.id), '{}') into v_client_ids
      from public.clients cl
      where cl.business_id = p_business_id
        and ( (v_email is not null and lower(coalesce(cl.email, '')) = v_email)
           or (v_phone <> '' and regexp_replace(coalesce(cl.phone, ''), '\D', '', 'g') = v_phone) );

      select count(*) filter (where a.status in ('done','completed','charged')),
             count(*) filter (where a.status = 'no_show'
                              and a.starts_at > coalesce(cl2.faltas_perdonadas_hasta, '-infinity'::timestamptz))
        into v_served, v_noshows
      from public.appointments a
      join public.clients cl2 on cl2.id = a.client_id
      where a.client_id = any(v_client_ids);

      if v_rule_first and v_served = 0 then
        v_required := true;
        v_reasons := array_append(v_reasons, 'primera_vez');
      end if;
      if v_rule_noshow
         and v_noshows >= greatest(1, coalesce(nullif(v_rules -> 'noshow' ->> 'min', '')::int, 1)) then
        v_required := true;
        v_reasons := array_append(v_reasons, 'faltas');
      end if;
    end if;
  else
    -- ── Configuración anterior (sin `rules`): igual que antes ──
    v_always := exists (
      select 1 from jsonb_array_elements_text(coalesce(c -> 'always_services', '[]'::jsonb)) s
      where s.value::uuid = any(coalesce(p_service_ids, '{}'))
    );

    if v_always then
      v_required := true;
      v_reasons := array['siempre'];
    else
      if v_scope = 'all' then
        v_in_scope := true;
      else
        v_in_scope := exists (
          select 1 from jsonb_array_elements_text(coalesce(c -> 'services', '[]'::jsonb)) s
          where s.value::uuid = any(coalesce(p_service_ids, '{}'))
        );
      end if;

      if not v_in_scope then
        return jsonb_build_object('required', false, 'reasons', '[]'::jsonb);
      end if;

      if v_trigger = 'always' then
        v_required := true;
        v_reasons := array['siempre'];
      else
        select coalesce(array_agg(cl.id), '{}') into v_client_ids
        from public.clients cl
        where cl.business_id = p_business_id
          and ( (v_email is not null and lower(coalesce(cl.email, '')) = v_email)
             or (v_phone <> '' and regexp_replace(coalesce(cl.phone, ''), '\D', '', 'g') = v_phone) );

        select count(*) filter (where a.status in ('done','completed','charged')),
               count(*) filter (where a.status = 'no_show'
                                and a.starts_at > coalesce(cl2.faltas_perdonadas_hasta, '-infinity'::timestamptz))
          into v_served, v_noshows
        from public.appointments a
        join public.clients cl2 on cl2.id = a.client_id
        where a.client_id = any(v_client_ids);

        if coalesce((c ->> 'first_time')::boolean, false) and v_served = 0 then
          v_required := true;
          v_reasons := array_append(v_reasons, 'primera_vez');
        end if;
        if v_min_ns > 0 and v_noshows >= v_min_ns then
          v_required := true;
          v_reasons := array_append(v_reasons, 'faltas');
        end if;
      end if;
    end if;
  end if;

  if not v_required then
    return jsonb_build_object('required', false, 'reasons', '[]'::jsonb);
  end if;

  v_amount := case v_type
    when 'full' then coalesce(p_total, 0)
    when 'fixed' then least(v_value, coalesce(p_total, 0))
    else round(coalesce(p_total, 0) * least(v_value, 100) / 100)
  end;

  return jsonb_build_object('required', v_amount > 0, 'amount', v_amount, 'reasons', to_jsonb(v_reasons));
end;
$function$;

CREATE OR REPLACE FUNCTION public._deposit_instructions(p_business_id uuid, p_branch_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'proof_mode', coalesce(c ->> 'proof_mode', 'review'),
    'hold_minutes', coalesce(nullif(c ->> 'hold_minutes', '')::int, 30),
    'message', c ->> 'message',
    'payment', coalesce(c -> 'payment', '{}'::jsonb)
  )
  from (select public._senas_config(p_business_id, p_branch_id) as c) q;
$function$;

CREATE OR REPLACE FUNCTION public.ensure_public_deposit_v1(p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a record;
  d record;
  cl record;
  v_ids uuid[];
  v_req jsonb;
  v_hold int;
begin
  select ap.id, ap.business_id, ap.branch_id, ap.client_id, ap.service_name, ap.service_price,
         ap.status::text as status, ap.created_at
    into a
  from public.appointments ap
  where ap.manage_token = p_token;

  if a.id is null then
    return jsonb_build_object('ok', false, 'error', 'Turno no encontrado');
  end if;

  select * into d from public.appointment_deposits where appointment_id = a.id;
  if d.id is not null then
    return jsonb_build_object('ok', true, 'required', true,
      'deposit', jsonb_build_object('id', d.id, 'status', d.status, 'amount', d.amount, 'paid_amount', d.paid_amount, 'expires_at', d.expires_at),
      'instructions', public._deposit_instructions(a.business_id, a.branch_id));
  end if;

  if a.status not in ('pending', 'confirmed') or a.created_at < now() - interval '30 minutes' then
    return jsonb_build_object('ok', true, 'required', false);
  end if;

  select phone, email into cl from public.clients where id = a.client_id;

  select coalesce(array_agg(p.id), '{}') into v_ids
  from public.price_catalog p
  where p.business_id = a.business_id
    -- Los nombres de servicio pueden llevar " + " (ej. "Mechas + Corte"): se busca cada nombre del
    -- catálogo como un tramo completo dentro de la lista de servicios del turno.
    and position(' + ' || p.name || ' + ' in ' + ' || a.service_name || ' + ') > 0;

  v_req := public._deposit_requirement(a.business_id, v_ids, a.service_price, cl.phone, cl.email, a.branch_id);
  if not coalesce((v_req ->> 'required')::boolean, false) then
    return jsonb_build_object('ok', true, 'required', false);
  end if;

  v_hold := coalesce(nullif(public._senas_config(a.business_id, a.branch_id) ->> 'hold_minutes', '')::int, 30);

  insert into public.appointment_deposits (business_id, branch_id, appointment_id, amount, expires_at, events)
  values (a.business_id, a.branch_id, a.id, (v_req ->> 'amount')::numeric, now() + make_interval(mins => v_hold),
          jsonb_build_array(jsonb_build_object('at', now(), 'action', 'requested', 'by', 'cliente', 'note', v_req -> 'reasons')))
  on conflict (appointment_id) do nothing
  returning * into d;

  if d.id is null then
    select * into d from public.appointment_deposits where appointment_id = a.id;
  end if;

  return jsonb_build_object('ok', true, 'required', true,
    'deposit', jsonb_build_object('id', d.id, 'status', d.status, 'amount', d.amount, 'paid_amount', d.paid_amount, 'expires_at', d.expires_at),
    'instructions', public._deposit_instructions(a.business_id, a.branch_id));
end;
$function$;

CREATE OR REPLACE FUNCTION public.decide_deposit_v1(p_deposit_id uuid, p_action text, p_prof_pct numeric DEFAULT NULL::numeric, p_local_pct numeric DEFAULT NULL::numeric, p_note text DEFAULT NULL::text, p_funds_source text DEFAULT 'caja'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  d record;
  c jsonb;
  v_dist text;
  v_prof numeric;
  v_local numeric;
  v_label text;
  v_user text;
  v_src text := coalesce(nullif(trim(p_funds_source), ''), 'caja');
begin
  select * into d from public.appointment_deposits where id = p_deposit_id for update;
  if d.id is null then
    return jsonb_build_object('ok', false, 'error', 'Seña no encontrada');
  end if;
  if auth.uid() is null or not public.user_is_business_member(d.business_id) then
    return jsonb_build_object('ok', false, 'code', 'forbidden', 'error', 'Sin permiso');
  end if;
  if d.status <> 'to_decide' then
    return jsonb_build_object('ok', false, 'code', 'bad_state', 'error', 'Esta seña no está pendiente de decisión');
  end if;
  if p_action not in ('retain', 'refund') then
    return jsonb_build_object('ok', false, 'error', 'Acción inválida');
  end if;
  if v_src not in ('caja', 'otros') then
    return jsonb_build_object('ok', false, 'error', 'Origen del dinero inválido');
  end if;

  if p_action = 'refund' then
    -- La devolución tiene una sola puerta: refund_deposit_v1 (motivo, rol, origen, medio y caja cerrada).
    -- Una app sin actualizar (no manda el medio) usa el de la seña, como hasta ahora.
    return public.refund_deposit_v1(d.id, p_note, v_src,
                                    case when v_src = 'caja' then case when d.method = 'cash' then 'efectivo' else 'cuenta' end end);
  end if;

  -- Retener: reparto indicado, o el configurado (local / profesional / mitad y mitad / custom).
  if p_prof_pct is null and p_local_pct is null then
    c := public._senas_config(d.business_id, d.branch_id);
    v_dist := coalesce(c ->> 'lost_dist', 'local');
    v_prof := case v_dist
      when 'professional' then 100
      when 'split' then 50
      when 'custom' then coalesce(nullif(c ->> 'lost_prof', '')::numeric, 0)
      else 0 end;
    v_local := 100 - v_prof;
  else
    v_prof := coalesce(p_prof_pct, 100 - coalesce(p_local_pct, 0));
    v_local := coalesce(p_local_pct, 100 - v_prof);
  end if;

  if v_prof < 0 or v_local < 0 or abs(v_prof + v_local - 100) > 0.001 then
    return jsonb_build_object('ok', false, 'error', 'El reparto debe sumar 100%');
  end if;

  update public.appointment_deposits
  set status = 'retained',
      retained_prof_amount = round(paid_amount * v_prof / 100, 2),
      retained_local_amount = paid_amount - round(paid_amount * v_prof / 100, 2),
      decided_by = auth.uid(), decided_at = now(), decision_note = p_note,
      events = events || jsonb_build_object('at', now(), 'action', 'retained', 'by', auth.uid(),
                                            'note', p_note, 'prof_pct', v_prof, 'local_pct', v_local)
  where id = d.id;

  return jsonb_build_object('ok', true, 'status', 'retained', 'prof_pct', v_prof, 'local_pct', v_local,
    'prof_amount', round(d.paid_amount * v_prof / 100, 2),
    'local_amount', d.paid_amount - round(d.paid_amount * v_prof / 100, 2));
end;
$function$;

CREATE OR REPLACE FUNCTION public.submit_deposit_proof_public_v1(p_token uuid, p_proof_path text, p_method text DEFAULT 'transfer'::text, p_reference text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  d record;
  v_mode text;
  v_method text := case when p_method in ('transfer','mercadopago') then p_method else 'transfer' end;
begin
  select dp.* into d
  from public.appointment_deposits dp
  join public.appointments ap on ap.id = dp.appointment_id
  where ap.manage_token = p_token
  for update of dp;

  if d.id is null then
    return jsonb_build_object('ok', false, 'error', 'Este turno no tiene seña');
  end if;
  if d.status not in ('pending', 'review') then
    return jsonb_build_object('ok', false, 'code', 'not_pending', 'error', 'La seña ya fue procesada');
  end if;
  if nullif(trim(coalesce(p_proof_path, '')), '') is null then
    return jsonb_build_object('ok', false, 'error', 'Falta el comprobante');
  end if;

  v_mode := coalesce(public._senas_config(d.business_id, d.branch_id) ->> 'proof_mode', 'review');

  if v_mode = 'auto' then
    update public.appointment_deposits
    set status = 'paid', paid_amount = amount, method = v_method,
        proof_path = p_proof_path, proof_reference = p_reference, proof_uploaded_at = now(),
        approved_at = now(),
        events = events || jsonb_build_object('at', now(), 'action', 'paid_auto', 'by', 'cliente')
    where id = d.id;
    return jsonb_build_object('ok', true, 'status', 'paid');
  end if;

  update public.appointment_deposits
  set status = 'review', method = v_method,
      proof_path = p_proof_path, proof_reference = p_reference, proof_uploaded_at = now(),
      events = events || jsonb_build_object('at', now(), 'action', 'proof_sent', 'by', 'cliente')
  where id = d.id;
  return jsonb_build_object('ok', true, 'status', 'review');
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_public_booking_v2(p_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a record;
  b record;
  d record;
  v_limits jsonb;
  v_brand jsonb;
  v_emp_name text;
  v_hours numeric;
  v_active boolean;
  v_deposit jsonb := null;
begin
  select ap.id, ap.business_id, ap.branch_id, ap.employee_id, ap.status::text as status,
         ap.starts_at, ap.ends_at, ap.duration_min, ap.service_name, ap.service_price,
         ap.client_name, ap.recurring_series_id
    into a
  from public.appointments ap
  where ap.manage_token = p_token
  limit 1;

  if a.id is null then
    return jsonb_build_object('ok', false, 'error', 'Turno no encontrado');
  end if;

  select bz.name, bz.slug, bz.address, bz.phone, bz.logo_url, bz.avatar_url,
         bz.accent_color, coalesce(bz.timezone, 'America/Argentina/Buenos_Aires') as timezone
    into b
  from public.businesses bz
  where bz.id = a.business_id;

  select st.schedule -> '_branding'
    into v_brand
  from public.business_settings st
  where st.business_id = a.business_id;

  select e.full_name into v_emp_name from public.employees e where e.id = a.employee_id;

  select * into d from public.appointment_deposits where appointment_id = a.id;
  if d.id is not null then
    v_deposit := jsonb_build_object(
      'id', d.id,
      'status', d.status,
      'amount', d.amount,
      'paid_amount', d.paid_amount,
      'expires_at', d.expires_at,
      'rejected_note', case when d.status = 'rejected' then d.decision_note else null end,
      'instructions', case when d.status in ('pending', 'rejected') then public._deposit_instructions(a.business_id, a.branch_id) else null end
    );
  end if;

  v_limits := public._booking_limits(a.business_id, a.branch_id);
  v_hours := extract(epoch from (a.starts_at - now())) / 3600.0;
  v_active := a.status in ('pending', 'confirmed') and a.starts_at > now();

  return jsonb_build_object(
    'ok', true,
    'appointment', jsonb_build_object(
      'id', a.id,
      'status', a.status,
      'starts_at', a.starts_at,
      'ends_at', a.ends_at,
      'duration_min', a.duration_min,
      'service_name', a.service_name,
      'service_price', a.service_price,
      'client_name', a.client_name,
      'employee_id', a.employee_id,
      'employee_name', v_emp_name,
      'branch_id', a.branch_id,
      'is_series', a.recurring_series_id is not null
    ),
    'business', jsonb_build_object(
      'id', a.business_id,
      'name', b.name,
      'slug', b.slug,
      'address', b.address,
      'phone', coalesce(nullif(v_brand ->> 'phone', ''), b.phone),
      'logo_url', coalesce(b.avatar_url, b.logo_url),
      'accent_color', b.accent_color,
      'timezone', b.timezone,
      'branding', v_brand
    ),
    'limits', v_limits,
    'deposit', v_deposit,
    -- Con seña sin pagar no se puede "confirmar asistencia": primero se paga.
    'can_confirm', a.status = 'pending' and a.starts_at > now()
                   and (d.id is null or d.status in ('paid', 'applied')),
    'can_cancel', v_active and v_hours >= (v_limits ->> 'minCancel')::numeric,
    'can_reschedule', v_active and v_hours >= (v_limits ->> 'minReschedule')::numeric
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.apply_to_posting(p_posting uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_biz uuid;
  v_branch uuid;
  v_req record;
begin
  if v_uid is null then raise exception 'no_autenticado'; end if;
  if not exists (select 1 from public.professional_profiles where user_id = v_uid) then
    raise exception 'perfil_incompleto';
  end if;
  select business_id, branch_id into v_biz, v_branch from public.job_postings where id = p_posting and is_active and kind = 'empleo';
  if v_biz is null then raise exception 'aviso_invalido'; end if;
  select * into v_req from public.join_requests where business_id = v_biz and user_id = v_uid;
  if found then
    if v_req.status = 'blocked' then raise exception 'aviso_invalido'; end if;
    if v_req.status in ('pending', 'accepted') then return; end if;
    if v_req.status = 'invited' then
      update public.join_requests set status = 'pending', decided_at = now(), branch_id = coalesce(v_branch, branch_id) where id = v_req.id;
      return;
    end if;
    update public.join_requests
      set status = 'pending', initiated_by = 'professional', decided_at = null, employee_id = null, created_at = now(),
          branch_id = coalesce(v_branch, branch_id)
      where id = v_req.id;
  else
    insert into public.join_requests (business_id, user_id, initiated_by, branch_id) values (v_biz, v_uid, 'professional', v_branch);
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.invite_professional(p_business uuid, p_user uuid, p_branch uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_req record;
begin
  if not public.bolsa_is_admin(p_business) then raise exception 'sin_permiso'; end if;
  if not exists (select 1 from public.professional_profiles where user_id = p_user and is_listed) then
    raise exception 'perfil_no_disponible';
  end if;
  if exists (select 1 from public.professional_blocks where business_id = p_business and user_id = p_user) then
    raise exception 'perfil_no_disponible';
  end if;
  select * into v_req from public.join_requests where business_id = p_business and user_id = p_user;
  if found then
    if v_req.status in ('invited', 'pending') then return; end if;
    if v_req.status in ('accepted', 'blocked') then raise exception 'perfil_no_disponible'; end if;
    update public.join_requests
      set status = 'invited', initiated_by = 'business', decided_at = null, employee_id = null, created_at = now(),
          branch_id = public._sucursal_del_negocio(p_business, p_branch)
      where id = v_req.id;
  else
    insert into public.join_requests (business_id, user_id, initiated_by, status, branch_id)
    values (p_business, p_user, 'business', 'invited', public._sucursal_del_negocio(p_business, p_branch));
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.business_join_requests(p_business uuid, p_branch uuid)
 RETURNS TABLE(id uuid, user_id uuid, initiated_by text, status text, created_at timestamp with time zone, full_name text, avatar_url text, zone text, experience_since date, specialties text[], bio text, instagram text, nationality text, photos text[], whatsapp text, birth_date date, reviews_count integer, reviews_avg numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.bolsa_is_admin(p_business) then raise exception 'sin_permiso'; end if;
  return query
    select r.id, r.user_id, r.initiated_by, r.status, r.created_at,
           pp.full_name, pp.avatar_url, pp.zone, pp.experience_since, pp.specialties,
           pp.bio, pp.instagram, pp.nationality, pp.photos,
           case when r.status = 'invited' then null else pr.whatsapp end,
           case when r.status = 'invited' then null else pr.birth_date end,
           coalesce(rv.cnt, 0)::integer, rv.avg_rating
    from public.join_requests r
    join public.professional_profiles pp on pp.user_id = r.user_id
    left join public.professional_private pr on pr.user_id = r.user_id
    left join lateral (
      select count(*) as cnt, round(avg(rw.rating), 1) as avg_rating
      from public.reviews rw
      join public.employees e on e.id = rw.professional_id
      where e.user_id = r.user_id and rw.status = 'published'
    ) rv on true
    where r.business_id = p_business and r.status in ('pending', 'blocked', 'invited', 'accepted')
      and (p_branch is null or coalesce(r.branch_id, public._sucursal_principal(p_business)) = p_branch)
    order by r.created_at desc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.business_rental_requests(p_business uuid, p_branch uuid)
 RETURNS TABLE(id uuid, posting_title text, status text, created_at timestamp with time zone, user_id uuid, full_name text, avatar_url text, zone text, experience_since date, instagram text, whatsapp text, reviews_count integer, reviews_avg numeric, nationality text, birth_date date, specialties text[], bio text, photos text[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.bolsa_is_admin(p_business) then raise exception 'sin_permiso'; end if;
  return query
    select r.id, jp.title, r.status, r.created_at, r.user_id, pp.full_name, pp.avatar_url,
           pp.zone, pp.experience_since, pp.instagram, pr.whatsapp,
           coalesce(rv.cnt, 0)::integer, rv.avg_rating,
           pp.nationality, pr.birth_date, pp.specialties, pp.bio, pp.photos
    from public.rental_requests r
    join public.job_postings jp on jp.id = r.posting_id
    join public.professional_profiles pp on pp.user_id = r.user_id
    left join public.professional_private pr on pr.user_id = r.user_id
    left join lateral (
      select count(*) as cnt, round(avg(rw.rating), 1) as avg_rating
      from public.reviews rw join public.employees e on e.id = rw.professional_id
      where e.user_id = r.user_id and rw.status = 'published'
    ) rv on true
    where r.business_id = p_business and r.status in ('pending', 'accepted')
      and (p_branch is null or coalesce(jp.branch_id, public._sucursal_principal(p_business)) = p_branch)
    order by r.created_at desc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.public_job_postings()
 RETURNS TABLE(id uuid, business_name text, title text, zone text, job_type text, description text, created_at timestamp with time zone, contact text, kind text, price text, request_status text, schedule text, instagram text, address text, logo_url text, cover_url text, reviews_avg numeric, reviews_count integer, business_start_date date)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jp.id, jp.business_name, jp.title, coalesce(nullif(trim(br.address), ''), nullif(trim(b.address), ''), jp.zone), jp.job_type,
         jp.description, jp.created_at, coalesce(nullif(trim(b.phone), ''), jp.contact), jp.kind, jp.price,
         case when jp.kind = 'alquiler'
           then (select r.status from public.rental_requests r where auth.uid() is not null and r.posting_id = jp.id and r.user_id = auth.uid())
           else (select r.status from public.join_requests r where auth.uid() is not null and r.business_id = jp.business_id and r.user_id = auth.uid())
         end,
         jp.schedule, nullif(trim(b.instagram), ''), coalesce(nullif(trim(br.address), ''), nullif(trim(b.address), '')),
         coalesce(nullif(trim(b.logo_url), ''), nullif(trim(b.avatar_url), '')), nullif(trim(b.cover_url), ''),
         rv.avg_rating, coalesce(rv.cnt, 0)::integer, b.business_start_date
  from public.job_postings jp
  join public.businesses b on b.id = jp.business_id
  left join public.branches br on br.id = jp.branch_id
  left join lateral (
    select round(avg(rw.rating), 1) as avg_rating, count(*) as cnt
    from public.reviews rw where rw.business_id = jp.business_id and rw.status = 'published'
  ) rv on true
  where jp.is_active
  order by jp.created_at desc
  limit 200
$function$;

-- Permisos: las auxiliares, solo para el dueño de las funciones; las nuevas públicas, igual que sus versiones viejas.
revoke all on function public._sucursal_principal(uuid) from public, anon, authenticated;
revoke all on function public._sucursal_del_negocio(uuid, uuid) from public, anon, authenticated;
revoke all on function public._senas_config(uuid, uuid) from public, anon, authenticated;
revoke all on function public._deposit_requirement(uuid, uuid[], numeric, text, text, uuid) from public, anon, authenticated;
revoke all on function public._deposit_instructions(uuid, uuid) from public, anon, authenticated;
revoke all on function public.invite_professional(uuid, uuid, uuid) from public, anon;
revoke all on function public.business_join_requests(uuid, uuid) from public, anon;
revoke all on function public.business_rental_requests(uuid, uuid) from public, anon;
grant execute on function public.invite_professional(uuid, uuid, uuid) to authenticated;
grant execute on function public.business_join_requests(uuid, uuid) to authenticated;
grant execute on function public.business_rental_requests(uuid, uuid) to authenticated;

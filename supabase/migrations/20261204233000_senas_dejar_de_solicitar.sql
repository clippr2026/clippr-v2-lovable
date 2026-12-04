-- Señas, regla «Clientes con inasistencias»: rules.noshow.reset_after = N.
-- Si desde su última inasistencia el cliente vino N veces seguidas, ya no se le pide seña por esa regla.
-- 0 o ausente = se le sigue pidiendo siempre (como hasta ahora).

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
  v_reset int;
  v_despues int := 0;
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
      v_amount := greatest(v_amount, public._senas_monto(v_rules -> 'all', c, p_total));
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
        v_amount := greatest(v_amount, public._senas_monto(v_rules -> 'first', c, p_total));
      end if;
      -- «Dejar de solicitar después de N visitas»: si desde su última falta vino N veces sin faltar, ya no se le pide.
      v_reset := coalesce(nullif(v_rules -> 'noshow' ->> 'reset_after', '')::int, 0);
      if v_rule_noshow and v_reset > 0 and v_noshows > 0 then
        select count(*) into v_despues
          from public.appointments a
         where a.client_id = any(v_client_ids) and a.status in ('done','completed','charged')
           and a.starts_at > (select max(b.starts_at) from public.appointments b join public.clients cl3 on cl3.id = b.client_id
                               where b.client_id = any(v_client_ids) and b.status = 'no_show'
                                 and b.starts_at > coalesce(cl3.faltas_perdonadas_hasta, '-infinity'::timestamptz));
        if v_despues >= v_reset then v_rule_noshow := false; end if;
      end if;
      if v_rule_noshow
         and v_noshows >= greatest(1, coalesce(nullif(v_rules -> 'noshow' ->> 'min', '')::int, 1)) then
        v_required := true;
        v_reasons := array_append(v_reasons, 'faltas');
        v_amount := greatest(v_amount, public._senas_monto(v_rules -> 'noshow', c, p_total));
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

  -- Con reglas: cada regla tiene su importe y, si coinciden varias, se pide el mayor (no se suman).
  -- Configuración anterior: el importe único de siempre.
  if not (v_rules is not null and jsonb_typeof(v_rules) = 'object') then
    v_amount := case v_type
      when 'full' then coalesce(p_total, 0)
      when 'fixed' then least(v_value, coalesce(p_total, 0))
      else round(coalesce(p_total, 0) * least(v_value, 100) / 100)
    end;
  end if;

  return jsonb_build_object('required', v_amount > 0, 'amount', v_amount, 'reasons', to_jsonb(v_reasons));
end;
$function$;

CREATE OR REPLACE FUNCTION public._deposit_requirement(p_business_id uuid, p_service_ids uuid[], p_total numeric, p_client_phone text, p_client_email text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c jsonb := public._senas_config(p_business_id);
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
  v_reset int;
  v_despues int := 0;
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
      v_amount := greatest(v_amount, public._senas_monto(v_rules -> 'all', c, p_total));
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
        v_amount := greatest(v_amount, public._senas_monto(v_rules -> 'first', c, p_total));
      end if;
      -- «Dejar de solicitar después de N visitas»: si desde su última falta vino N veces sin faltar, ya no se le pide.
      v_reset := coalesce(nullif(v_rules -> 'noshow' ->> 'reset_after', '')::int, 0);
      if v_rule_noshow and v_reset > 0 and v_noshows > 0 then
        select count(*) into v_despues
          from public.appointments a
         where a.client_id = any(v_client_ids) and a.status in ('done','completed','charged')
           and a.starts_at > (select max(b.starts_at) from public.appointments b join public.clients cl3 on cl3.id = b.client_id
                               where b.client_id = any(v_client_ids) and b.status = 'no_show'
                                 and b.starts_at > coalesce(cl3.faltas_perdonadas_hasta, '-infinity'::timestamptz));
        if v_despues >= v_reset then v_rule_noshow := false; end if;
      end if;
      if v_rule_noshow
         and v_noshows >= greatest(1, coalesce(nullif(v_rules -> 'noshow' ->> 'min', '')::int, 1)) then
        v_required := true;
        v_reasons := array_append(v_reasons, 'faltas');
        v_amount := greatest(v_amount, public._senas_monto(v_rules -> 'noshow', c, p_total));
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

  -- Con reglas: cada regla tiene su importe y, si coinciden varias, se pide el mayor (no se suman).
  -- Configuración anterior: el importe único de siempre.
  if not (v_rules is not null and jsonb_typeof(v_rules) = 'object') then
    v_amount := case v_type
      when 'full' then coalesce(p_total, 0)
      when 'fixed' then least(v_value, coalesce(p_total, 0))
      else round(coalesce(p_total, 0) * least(v_value, 100) / 100)
    end;
  end if;

  return jsonb_build_object('required', v_amount > 0, 'amount', v_amount, 'reasons', to_jsonb(v_reasons));
end;
$function$;

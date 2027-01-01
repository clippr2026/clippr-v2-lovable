-- Costo por medio de pago también para Transferencia (hay proveedores que lo cobran). Arranca en 0%: nada cambia
-- hasta que el negocio cargue un porcentaje. No toca cobros existentes.
alter table public.payment_method_fees drop constraint if exists payment_method_fees_method_check;
alter table public.payment_method_fees add constraint payment_method_fees_method_check
  check (method in ('transfer', 'debit', 'credit', 'qr'));

-- Corregir el importe de una transferencia que tuvo costo conserva ese costo en proporción (antes lo ponía en 0).
CREATE OR REPLACE FUNCTION public.correct_payment_authorized(p_payment_id uuid, p_business_id uuid, p_password text, p_reason text, p_new_total numeric DEFAULT NULL::numeric, p_new_discount numeric DEFAULT NULL::numeric, p_new_tip numeric DEFAULT NULL::numeric, p_new_method text DEFAULT NULL::text, p_new_commission_amount numeric DEFAULT NULL::numeric, p_authorized_by_name text DEFAULT NULL::text, p_performed_by_name text DEFAULT NULL::text)
 RETURNS TABLE(adjustment_payment_id uuid, was_closed boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_caller_business uuid;
  v_caller_name text;
  v_payment public.payments;
  v_employee_name text;
  v_commission public.commission_records;
  v_tip public.tip_records;
  v_sale_date date;
  v_is_closed boolean;
  v_final_total numeric;
  v_final_discount numeric;
  v_final_tip numeric;
  v_final_method text;
  v_adjustment_id uuid;
  v_delta_total numeric;
  v_delta_tip numeric;
  v_delta_commission numeric;
  v_impact_note text;
  v_last_collection uuid;
  v_increment numeric;
  v_old_total numeric;
  v_new_fee numeric;
  v_delta_fee numeric;
  v_adj_total numeric := 0;
  v_adj_tip numeric := 0;
  v_adj_fee numeric := 0;
  v_eff_total numeric;
  v_eff_tip numeric;
  v_eff_fee numeric;
  v_eff_commission numeric;
  v_prof uuid;
begin
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'El motivo es obligatorio';
  end if;
  if length(p_reason) > 50 then
    raise exception 'El motivo no puede superar los 50 caracteres';
  end if;
  if p_authorized_by_name is not null and length(trim(p_authorized_by_name)) > 20 then
    raise exception 'El nombre de quien autorizó no puede superar los 20 caracteres';
  end if;
  if p_performed_by_name is not null and length(trim(p_performed_by_name)) > 20 then
    raise exception 'El nombre de quien hizo el cambio no puede superar los 20 caracteres';
  end if;

  select p.business_id into v_caller_business
  from public.profiles p where p.id = auth.uid();

  if v_caller_business is distinct from p_business_id then
    raise exception 'No tenés permiso sobre este negocio';
  end if;

  select coalesce(
    nullif(trim(p_performed_by_name), ''),
    nullif(trim(e.full_name), ''),
    nullif(trim(p.full_name), ''),
    'Usuario'
  ) into v_caller_name
  from public.profiles p
  left join public.employees e on e.id = p.employee_id
  where p.id = auth.uid();

  perform public._verify_caja_authorization_password(p_business_id, 'correction', p_password);

  select * into v_payment
  from public.payments
  where id = p_payment_id and business_id = p_business_id
  for update;

  if not found then
    raise exception 'Cobro no encontrado';
  end if;

  if v_payment.status in ('anulado', 'reembolsado') then
    raise exception 'Esta venta está anulada — no se puede corregir';
  end if;

  if v_payment.adjustment_of_payment_id is not null then
    raise exception 'Esto ya es un ajuste de otra venta — corregí la venta original';
  end if;

  select e.full_name into v_employee_name
  from public.employees e where e.id = v_payment.employee_id;

  -- Valores vigentes: la venta más sus correcciones anteriores (en un día abierto no hay correcciones, son los
  -- del original). Cada corrección se calcula sobre ellos, así dos correcciones seguidas no duplican nada.
  select coalesce(sum(coalesce(p.total, p.amount, 0)), 0), coalesce(sum(coalesce(p.tip_amount, 0)), 0),
         coalesce(sum(coalesce(p.fee_amount, 0)), 0)
    into v_adj_total, v_adj_tip, v_adj_fee
    from public.payments p
   where p.business_id = p_business_id and p.adjustment_of_payment_id = p_payment_id
     and p.status not in ('anulado', 'reembolsado');
  v_eff_total := coalesce(v_payment.total, v_payment.amount, 0) + v_adj_total;
  v_eff_tip := coalesce(v_payment.tip_amount, 0) + v_adj_tip;
  v_eff_fee := coalesce(v_payment.fee_amount, 0) + v_adj_fee;

  v_final_total := coalesce(p_new_total, v_eff_total);
  v_final_discount := coalesce(p_new_discount, v_payment.discount, 0);
  v_final_tip := coalesce(p_new_tip, v_eff_tip);
  v_final_method := coalesce(p_new_method, v_payment.method, v_payment.payment_method);

  if v_final_total < 0 then
    raise exception 'El monto no puede ser negativo';
  end if;
  if v_final_tip < 0 then
    raise exception 'La propina no puede ser negativa';
  end if;

  -- Comisión del medio de pago (costo financiero): sigue a la corrección. Si pasa a efectivo
  -- o a transferencia es 0; si ya era transferencia con costo, o sigue en otro medio, se escala con el importe.
  v_old_total := v_eff_total;
  v_new_fee := case
    when v_eff_fee = 0 then 0
    when v_final_method = 'cash' then 0
    when v_final_method = 'transfer' and coalesce(v_payment.method, v_payment.payment_method) is distinct from 'transfer' then 0
    when v_old_total > 0 then round(v_eff_fee * v_final_total / v_old_total, 2)
    else 0
  end;
  v_new_fee := least(greatest(v_new_fee, 0), greatest(v_final_total, 0));
  v_delta_fee := v_new_fee - v_eff_fee;

  v_sale_date := (v_payment.created_at at time zone 'America/Argentina/Buenos_Aires')::date;

  select exists(
    select 1 from public.caja_cierres
    where business_id = p_business_id
      and branch_id is not distinct from v_payment.branch_id
      and fecha = v_sale_date
      and estado in ('cerrada', 'reabierta')
  ) into v_is_closed;

  select * into v_commission from public.commission_records where sale_id = p_payment_id;
  select * into v_tip from public.tip_records where sale_id = p_payment_id;

  if not v_is_closed then
    if v_commission.id is not null and v_commission.settlement_run_id is not null then
      raise exception 'Esta venta ya fue liquidada — no se puede corregir directamente. Anulá la venta y cargá una nueva si hace falta.';
    end if;
    if v_tip.id is not null and v_tip.settlement_run_id is not null then
      raise exception 'La propina de esta venta ya fue liquidada — no se puede corregir directamente.';
    end if;

    -- collected_amount acompaña al total: un cobro 'cobrado' se cobró completo,
    -- así que queda igual al nuevo total (antes se dejaba el viejo y, al BAJAR
    -- el monto, violaba payments_collected_amount_range). Un pago pendiente o
    -- parcial nunca puede tener cobrado más que el nuevo total.
    update public.payments
      set total = v_final_total,
          amount = v_final_total,
          discount = v_final_discount,
          tip_amount = v_final_tip,
          method = v_final_method,
          payment_method = v_final_method,
          fee_amount = v_new_fee,
          net_amount = case
            when v_payment.net_amount is null and v_new_fee = 0 then null
            else v_final_total - v_new_fee
          end,
          fee_pct = case when v_new_fee = 0 then null else v_payment.fee_pct end,
          collected_amount = case
            when status = 'cobrado' then v_final_total
            else least(coalesce(collected_amount, 0), v_final_total)
          end
      where id = p_payment_id;

    if p_new_commission_amount is not null then
      if p_new_commission_amount < 0 then
        raise exception 'La comisión no puede ser negativa';
      end if;
      if v_commission.id is not null then
        -- amount_services/amount_products acompañan al nuevo importe (se
        -- reparten en la misma proporción que tenían): el check
        -- commission_records_split_matches_amount exige que sumen el total.
        update public.commission_records
          set amount = p_new_commission_amount,
              paid_amount = least(paid_amount, p_new_commission_amount),
              amount_services = case
                when amount_services is null or amount_products is null then amount_services
                when amount > 0 then round(p_new_commission_amount * amount_services / amount, 2)
                else p_new_commission_amount
              end,
              amount_products = case
                when amount_services is null or amount_products is null then amount_products
                when amount > 0 then p_new_commission_amount - round(p_new_commission_amount * amount_services / amount, 2)
                else 0
              end
          where id = v_commission.id;
      elsif p_new_commission_amount > 0 and v_payment.employee_id is not null then
        insert into public.commission_records (
          business_id, professional_id, sale_id, amount, sale_date, created_at
        ) values (
          p_business_id, v_payment.employee_id, p_payment_id, p_new_commission_amount,
          v_sale_date, v_payment.created_at
        );
      end if;
    end if;

    if p_new_tip is not null then
      if v_tip.id is not null then
        update public.tip_records
          set amount = v_final_tip,
              paid_amount = least(paid_amount, v_final_tip)
          where id = v_tip.id;
      elsif v_final_tip > 0 and v_payment.employee_id is not null then
        insert into public.tip_records (
          business_id, professional_id, sale_id, amount, sale_date, created_at
        ) values (
          p_business_id, v_payment.employee_id, p_payment_id, v_final_tip,
          v_sale_date, v_payment.created_at
        );
      end if;
    end if;

    -- Venta pendiente/parcial cuyo cobrado ya alcanza el nuevo total: queda cobrada y se
    -- habilita el resto de la comisión y la propina (mismo criterio que collect_pending_payment).
    if v_payment.status in ('pendiente', 'parcial')
       and v_final_total > 0
       and least(coalesce(v_payment.collected_amount, 0), v_final_total) >= v_final_total - 0.004 then
      update public.payments
        set status = 'cobrado',
            collected_amount = v_final_total
        where id = p_payment_id;

      select id into v_last_collection
        from public.payment_collections
        where payment_id = p_payment_id
        order by collected_at desc
        limit 1;

      select * into v_commission from public.commission_records where sale_id = p_payment_id;
      if v_commission.id is not null then
        v_increment := v_commission.amount - v_commission.paid_amount;
        if v_increment > 0.004 then
          if v_last_collection is not null then
            insert into public.commission_collection_events (
              business_id, commission_record_id, payment_collection_id, amount, collected_at
            ) values (p_business_id, v_commission.id, v_last_collection, v_increment, now());
          end if;
          update public.commission_records
            set paid_amount = v_commission.amount,
                status = 'paid'
            where id = v_commission.id;
        end if;
      end if;

      select * into v_tip from public.tip_records where sale_id = p_payment_id;
      if v_tip.id is not null then
        v_increment := v_tip.amount - v_tip.paid_amount;
        if v_increment > 0.004 then
          if v_last_collection is not null then
            insert into public.tip_collection_events (
              business_id, tip_record_id, payment_collection_id, amount, collected_at
            ) values (p_business_id, v_tip.id, v_last_collection, v_increment, now());
          end if;
          update public.tip_records
            set paid_amount = v_tip.amount,
                status = 'paid'
            where id = v_tip.id;
        end if;
      end if;
    end if;

    v_impact_note := 'Venta todavía abierta — se actualizó directo (monto/comisión/propina ya reflejados en caja).';

    insert into public.payment_authorization_log (
      business_id, payment_id, action_type, reason, performed_by, performed_by_name,
      authorized_by_name, impact_note, before_snapshot, after_snapshot
    ) values (
      p_business_id, p_payment_id, 'correction', trim(p_reason), auth.uid(), v_caller_name,
      nullif(trim(coalesce(p_authorized_by_name, '')), ''), v_impact_note,
      jsonb_build_object(
        'total', coalesce(v_payment.total, v_payment.amount), 'discount', v_payment.discount,
        'tip_amount', v_payment.tip_amount, 'method', coalesce(v_payment.method, v_payment.payment_method),
        'commission_amount', v_commission.amount,
        'client_name', v_payment.client_name, 'service_name', v_payment.service_name,
        'employee_id', v_payment.employee_id, 'employee_name', v_employee_name
      ),
      jsonb_build_object(
        'total', v_final_total, 'discount', v_final_discount, 'tip_amount', v_final_tip,
        'method', v_final_method, 'commission_amount', p_new_commission_amount
      )
    );

    return query select null::uuid, false;
  else
    v_delta_total := v_final_total - v_eff_total;
    v_delta_tip := v_final_tip - v_eff_tip;

    -- Comisión vigente: la de la venta y sus correcciones, menos las bajas por corrección.
    select coalesce(sum(r.amount), 0) into v_eff_commission
      from public.commission_records r
     where r.business_id = p_business_id
       and (r.sale_id = p_payment_id or r.sale_id in (select a.id from public.payments a where a.adjustment_of_payment_id = p_payment_id));
    v_eff_commission := v_eff_commission - coalesce((
      select sum(case when q.kind = 'deduccion' then q.commission_amount else -q.commission_amount end)
        from public.commission_adjustment_queue q
       where q.business_id = p_business_id and q.sale_id = p_payment_id and q.concepto = 'comision' and q.origen = 'correccion'), 0);
    v_delta_commission := case
      when p_new_commission_amount is null then null
      else p_new_commission_amount - v_eff_commission
    end;
    if p_new_commission_amount is not null and p_new_commission_amount < 0 then
      raise exception 'La comisión no puede ser negativa';
    end if;

    -- Nada cambia respecto de lo vigente: no se registra un ajuste vacío (corregir dos veces igual no duplica).
    if abs(v_delta_total) <= 0.004 and abs(v_delta_tip) <= 0.004 and abs(v_delta_fee) <= 0.004
       and (v_delta_commission is null or abs(v_delta_commission) <= 0.004)
       and v_final_method is not distinct from coalesce(v_payment.method, v_payment.payment_method) then
      raise exception 'No hay diferencias para corregir: la venta ya tiene esos valores';
    end if;

    -- Registro de corrección con la diferencia (puede ser negativa); el original y el cierre no se tocan.
    insert into public.payments (
      business_id, branch_id, employee_id, client_id, client_name, service_name,
      amount, total, tip_amount, method, payment_method, charge_type, status,
      collected_amount, charged_at, created_at, charged_by, observations,
      adjustment_of_payment_id, fee_amount
    ) values (
      p_business_id, v_payment.branch_id, v_payment.employee_id, v_payment.client_id, v_payment.client_name,
      'Ajuste — ' || coalesce(v_payment.service_name, 'venta'),
      v_delta_total, v_delta_total, v_delta_tip, v_final_method, v_final_method,
      coalesce(v_payment.charge_type, 'caja'), 'cobrado',
      v_delta_total, now(), now(), auth.uid(),
      '[AJUSTE] Corrección de venta del ' || to_char(v_sale_date, 'DD/MM/YYYY') || ' — ' || trim(p_reason),
      p_payment_id, v_delta_fee
    ) returning id into v_adjustment_id;

    -- Comisión: sube → registro nuevo en la corrección; baja → descuento en la próxima liquidación.
    if v_delta_commission is not null and abs(v_delta_commission) > 0.004 and v_payment.employee_id is not null then
      if v_delta_commission > 0 then
        insert into public.commission_records (
          business_id, professional_id, sale_id, amount, sale_date, created_at
        ) values (
          p_business_id, v_payment.employee_id, v_adjustment_id, v_delta_commission, now()::date, now()
        );
      else
        insert into public.commission_adjustment_queue (
          business_id, professional_id, sale_id, commission_amount, reason, kind, concepto, origen
        ) values (
          p_business_id, v_payment.employee_id, p_payment_id, abs(v_delta_commission),
          'Corrección de venta de día cerrado (baja la comisión) — ' || trim(p_reason), 'deduccion', 'comision', 'correccion'
        );
      end if;
    end if;

    -- Propina: igual que la comisión (antes, una propina que subía no le llegaba al profesional).
    select coalesce((select t.professional_id from public.tip_records t where t.sale_id = p_payment_id limit 1), v_payment.employee_id)
      into v_prof;
    if abs(v_delta_tip) > 0.004 and v_prof is not null then
      if v_delta_tip > 0 then
        insert into public.tip_records (
          business_id, professional_id, sale_id, amount, sale_date, created_at
        ) values (
          p_business_id, v_prof, v_adjustment_id, v_delta_tip, now()::date, now()
        );
      else
        insert into public.commission_adjustment_queue (
          business_id, professional_id, sale_id, commission_amount, reason, kind, concepto, origen
        ) values (
          p_business_id, v_prof, p_payment_id, abs(v_delta_tip),
          'Corrección de venta de día cerrado (baja la propina) — ' || trim(p_reason), 'deduccion', 'propina', 'correccion'
        );
      end if;
    end if;

    v_impact_note := 'Día ya cerrado — no se tocó el cierre original. Se registró un ajuste de '
      || case when v_delta_total < 0 then '-$' else '$' end || to_char(abs(v_delta_total), 'FM999G999G999')
      || case when abs(v_delta_tip) > 0.004
           then ' (propina ' || case when v_delta_tip < 0 then '-$' else '+$' end || to_char(abs(v_delta_tip), 'FM999G999G999') || ')'
           else '' end
      || ' visible hoy en Movimientos de caja.'
      || case when v_delta_commission is not null and v_delta_commission < -0.004
           then ' La baja de comisión ($' || to_char(abs(v_delta_commission), 'FM999G999G999') || ') queda pendiente de aplicar en la próxima liquidación.'
           else '' end
      || case when v_delta_tip < -0.004
           then ' La baja de propina ($' || to_char(abs(v_delta_tip), 'FM999G999G999') || ') queda pendiente de aplicar en la próxima liquidación.'
           else '' end;

    insert into public.payment_authorization_log (
      business_id, payment_id, action_type, reason, performed_by, performed_by_name,
      authorized_by_name, impact_note, before_snapshot, after_snapshot, adjustment_payment_id
    ) values (
      p_business_id, p_payment_id, 'correction', trim(p_reason), auth.uid(), v_caller_name,
      nullif(trim(coalesce(p_authorized_by_name, '')), ''), v_impact_note,
      jsonb_build_object(
        'total', coalesce(v_payment.total, v_payment.amount), 'tip_amount', v_payment.tip_amount,
        'method', coalesce(v_payment.method, v_payment.payment_method), 'commission_amount', v_commission.amount,
        'client_name', v_payment.client_name, 'service_name', v_payment.service_name,
        'employee_id', v_payment.employee_id, 'employee_name', v_employee_name
      ),
      jsonb_build_object(
        'delta_total', v_delta_total, 'delta_tip', v_delta_tip, 'delta_commission', v_delta_commission,
        'new_method', v_final_method
      ),
      v_adjustment_id
    );

    return query select v_adjustment_id, true;
  end if;
end;
$function$;

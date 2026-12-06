-- Etapa 2 · Comisiones de medios de pago
-- 1) El ajuste de un día cerrado puede llevar una comisión NEGATIVA (devuelve costo): el check
--    solo exige >= 0 en ventas normales.
-- 2) correct_payment_authorized recalcula la comisión al corregir una venta (día abierto: en
--    la misma fila; día cerrado: el ajuste lleva la diferencia). Anular no necesita cambios:
--    la venta anulada ya queda fuera del costo.
-- 3) set_payment_credited_amount: corregir el importe realmente acreditado de un cobro.

alter table public.payments drop constraint if exists payments_fee_amount_check;
alter table public.payments add constraint payments_fee_amount_check
  check (fee_amount >= 0 or adjustment_of_payment_id is not null);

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

  v_final_total := coalesce(p_new_total, v_payment.total, v_payment.amount, 0);
  v_final_discount := coalesce(p_new_discount, v_payment.discount, 0);
  v_final_tip := coalesce(p_new_tip, v_payment.tip_amount, 0);
  v_final_method := coalesce(p_new_method, v_payment.method, v_payment.payment_method);

  if v_final_total < 0 then
    raise exception 'El monto no puede ser negativo';
  end if;
  if v_final_tip < 0 then
    raise exception 'La propina no puede ser negativa';
  end if;

  -- Comisión del medio de pago (costo financiero): sigue a la corrección. Si el medio ya no
  -- es débito/crédito/QR (ni pago múltiple) es 0; si no, se escala con el importe nuevo.
  v_old_total := coalesce(v_payment.total, v_payment.amount, 0);
  v_new_fee := case
    when coalesce(v_payment.fee_amount, 0) = 0 then 0
    when v_final_method in ('cash', 'transfer') then 0
    when v_old_total > 0 then round(v_payment.fee_amount * v_final_total / v_old_total, 2)
    else 0
  end;
  v_new_fee := least(greatest(v_new_fee, 0), greatest(v_final_total, 0));
  v_delta_fee := v_new_fee - coalesce(v_payment.fee_amount, 0);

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
    v_delta_total := v_final_total - coalesce(v_payment.total, v_payment.amount, 0);
    v_delta_tip := v_final_tip - coalesce(v_payment.tip_amount, 0);
    v_delta_commission := case
      when p_new_commission_amount is null then null
      else p_new_commission_amount - coalesce(v_commission.amount, 0)
    end;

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

    if v_delta_commission is not null and v_delta_commission <> 0 and v_payment.employee_id is not null then
      if v_delta_commission > 0 then
        insert into public.commission_records (
          business_id, professional_id, sale_id, amount, sale_date, created_at
        ) values (
          p_business_id, v_payment.employee_id, v_adjustment_id, v_delta_commission, now()::date, now()
        );
      else
        insert into public.commission_adjustment_queue (
          business_id, professional_id, sale_id, commission_amount, reason
        ) values (
          p_business_id, v_payment.employee_id, p_payment_id, abs(v_delta_commission),
          'Corrección de venta de día cerrado (baja la comisión) — ' || trim(p_reason)
        );
      end if;
    end if;

    v_impact_note := 'Día ya cerrado — no se tocó el cierre original. Se registró un ajuste de $'
      || to_char(v_delta_total, 'FM999G999G999') || ' visible hoy en Movimientos de caja.'
      || case when v_delta_commission is not null and v_delta_commission < 0
           then ' La baja de comisión ($' || to_char(abs(v_delta_commission), 'FM999G999G999') || ') queda pendiente de aplicar en la próxima liquidación.'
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
$function$
;


create or replace function public.set_payment_credited_amount(
  p_payment_id uuid,
  p_business_id uuid,
  p_credited numeric
) returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_caller_business uuid;
  v_payment public.payments;
  v_gross numeric;
  v_fee numeric;
begin
  select p.business_id into v_caller_business from public.profiles p where p.id = auth.uid();
  if v_caller_business is distinct from p_business_id then
    raise exception 'No tenés permiso sobre este negocio';
  end if;
  if p_credited is null or p_credited < 0 then
    raise exception 'El importe acreditado no puede ser negativo';
  end if;

  select * into v_payment from public.payments
    where id = p_payment_id and business_id = p_business_id for update;
  if not found then
    raise exception 'Cobro no encontrado';
  end if;
  if v_payment.status in ('anulado', 'reembolsado') then
    raise exception 'Esta venta está anulada';
  end if;
  if v_payment.adjustment_of_payment_id is not null then
    raise exception 'Esto es un ajuste: corregí la venta original';
  end if;
  if coalesce(v_payment.fee_amount, 0) <= 0 and v_payment.net_amount is null then
    raise exception 'Este cobro no tiene comisión de medio de pago';
  end if;

  v_gross := coalesce(v_payment.net_amount, 0) + coalesce(v_payment.fee_amount, 0);
  if v_gross <= 0 then
    v_gross := coalesce(v_payment.total, v_payment.amount, 0);
  end if;
  if p_credited > v_gross then
    raise exception 'El importe acreditado no puede superar lo cobrado';
  end if;

  v_fee := round(v_gross - p_credited, 2);
  update public.payments
    set fee_amount = v_fee,
        net_amount = p_credited,
        fee_pct = case when v_gross > 0 then round(v_fee / v_gross * 100, 3) else null end,
        settlement_status = 'acreditado'
    where id = p_payment_id;
end;
$$;

revoke all on function public.set_payment_credited_amount(uuid, uuid, numeric) from public, anon;
grant execute on function public.set_payment_credited_amount(uuid, uuid, numeric) to authenticated;

notify pgrst, 'reload schema';

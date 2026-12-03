-- Sucursales con datos propios: los registros sin sucursal se mostraban en TODAS las sucursales
-- (las pantallas filtran «esta sucursal o sin sucursal»). Se asignan a su sucursal real y, desde ahora,
-- todo turno, cobro o reseña nuevo sin sucursal la toma de su turno, su profesional o la sucursal principal.

create or replace function public._sucursal_por_defecto()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  v_fila jsonb := to_jsonb(new);
  v_branch uuid;
begin
  if new.branch_id is not null then return new; end if;
  if (v_fila ->> 'appointment_id') is not null then
    select a.branch_id into v_branch from public.appointments a where a.id = (v_fila ->> 'appointment_id')::uuid;
  end if;
  if v_branch is null and (v_fila ->> 'employee_id') is not null then
    select e.branch_id into v_branch from public.employees e where e.id = (v_fila ->> 'employee_id')::uuid;
  end if;
  if v_branch is null then
    select b.id into v_branch from public.branches b
     where b.business_id = new.business_id and coalesce(b.is_active, true)
     order by b.is_principal desc nulls last, b.created_at limit 1;
  end if;
  new.branch_id := v_branch;
  return new;
end $$;
revoke all on function public._sucursal_por_defecto() from public, anon, authenticated;

drop trigger if exists trg_sucursal_por_defecto on public.appointments;
create trigger trg_sucursal_por_defecto before insert on public.appointments
  for each row execute function public._sucursal_por_defecto();
drop trigger if exists trg_sucursal_por_defecto on public.payments;
create trigger trg_sucursal_por_defecto before insert on public.payments
  for each row execute function public._sucursal_por_defecto();
drop trigger if exists trg_sucursal_por_defecto on public.reviews;
create trigger trg_sucursal_por_defecto before insert on public.reviews
  for each row execute function public._sucursal_por_defecto();

-- Registros existentes sin sucursal. Sin disparar los demás disparadores (comisiones, avisos, fidelización):
-- solo se completa la sucursal, nada más cambia.
set local session_replication_role = replica;

create temp table _sucursal_asignada on commit drop as
select 'appointments'::text t, a.id,
       coalesce(e.branch_id, (select b.id from branches b where b.business_id = a.business_id and coalesce(b.is_active, true) order by b.is_principal desc nulls last, b.created_at limit 1)) branch_id
  from appointments a left join employees e on e.id = a.employee_id where a.branch_id is null
union all
select 'payments', p.id,
       coalesce(ap.branch_id, e.branch_id, (select b.id from branches b where b.business_id = p.business_id and coalesce(b.is_active, true) order by b.is_principal desc nulls last, b.created_at limit 1))
  from payments p left join appointments ap on ap.id = p.appointment_id left join employees e on e.id = p.employee_id where p.branch_id is null
union all
select 'reviews', r.id,
       coalesce(ap.branch_id, (select b.id from branches b where b.business_id = r.business_id and coalesce(b.is_active, true) order by b.is_principal desc nulls last, b.created_at limit 1))
  from reviews r left join appointments ap on ap.id = r.appointment_id where r.branch_id is null
union all
select 'clients', c.id,
       (select b.id from branches b where b.business_id = c.business_id and coalesce(b.is_active, true) order by b.is_principal desc nulls last, b.created_at limit 1)
  from clients c where c.branch_id is null and not coalesce(c.es_generico, false);

-- Las citas primero: los cobros toman la sucursal de su turno ya asignada.
update appointments a set branch_id = s.branch_id from _sucursal_asignada s where s.t = 'appointments' and s.id = a.id and s.branch_id is not null;
update payments p set branch_id = coalesce((select ap.branch_id from appointments ap where ap.id = p.appointment_id), s.branch_id)
  from _sucursal_asignada s where s.t = 'payments' and s.id = p.id;
update reviews r set branch_id = coalesce((select ap.branch_id from appointments ap where ap.id = r.appointment_id), s.branch_id)
  from _sucursal_asignada s where s.t = 'reviews' and s.id = r.id;
update clients c set branch_id = s.branch_id from _sucursal_asignada s where s.t = 'clients' and s.id = c.id and s.branch_id is not null;

-- Para poder revertir: qué filas se tocaron.
create table if not exists public._sucursal_backfill_20261203 as select * from _sucursal_asignada with no data;
insert into public._sucursal_backfill_20261203 select * from _sucursal_asignada;
revoke all on public._sucursal_backfill_20261203 from public, anon, authenticated;
alter table public._sucursal_backfill_20261203 enable row level security;

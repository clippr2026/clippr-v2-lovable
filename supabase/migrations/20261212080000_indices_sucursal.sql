-- Índices por sucursal para que las consultas filtradas por branch_id sigan rápidas cuando crezcan los negocios.
-- Solo agrega índices (no cambia datos).

create index if not exists idx_appointment_deposits_business_branch on public.appointment_deposits (business_id, branch_id);
create index if not exists idx_attendance_adjustments_business_branch on public.attendance_adjustments (business_id, branch_id);
create index if not exists idx_autorizaciones_log_business_branch on public.autorizaciones_log (business_id, branch_id);
create index if not exists idx_caja_ajustes_posteriores_business_branch on public.caja_ajustes_posteriores (business_id, branch_id);
create index if not exists idx_caja_cierre_extensiones_business_branch on public.caja_cierre_extensiones (business_id, branch_id);
create index if not exists idx_fidelizacion_codigos_business_branch on public.fidelizacion_codigos (business_id, branch_id);
create index if not exists idx_fixed_expense_payments_business_branch on public.fixed_expense_payments (business_id, branch_id);
create index if not exists idx_lateness_discounts_business_branch on public.lateness_discounts (business_id, branch_id);
create index if not exists idx_payable_expenses_business_branch on public.payable_expenses (business_id, branch_id);
create index if not exists idx_payment_collections_business_branch on public.payment_collections (business_id, branch_id);
create index if not exists idx_reviews_business_branch on public.reviews (business_id, branch_id);
create index if not exists idx_team_invitations_business_branch on public.team_invitations (business_id, branch_id);

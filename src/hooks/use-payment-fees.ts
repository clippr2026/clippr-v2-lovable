import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  MEDIOS_CON_COMISION,
  normalizarPorcentaje,
  type PorcentajesMedios,
} from "@/lib/comisiones-medios";

// Porcentaje que le descuentan al negocio por débito, crédito y QR (Configuración → Medios de pago).
// Efectivo y transferencia directa nunca llevan descuento. Si la tabla todavía no existe o falla la
// lectura, se devuelve vacío: el cobro sigue como siempre, sin comisión.
export async function fetchPaymentFees(businessId: string): Promise<PorcentajesMedios> {
  const { data, error } = await supabase
    .from("payment_method_fees" as never)
    .select("method,pct")
    .eq("business_id", businessId);
  if (error) return {};
  const out: PorcentajesMedios = {};
  for (const r of (data ?? []) as unknown as Array<{ method: string; pct: number | string }>) {
    if ((MEDIOS_CON_COMISION as string[]).includes(r.method)) {
      out[r.method as keyof PorcentajesMedios] = normalizarPorcentaje(r.pct);
    }
  }
  return out;
}

export function usePaymentFees(businessId: string | null | undefined) {
  return useQuery({
    queryKey: ["payment-method-fees", businessId],
    enabled: !!businessId,
    staleTime: 60_000,
    queryFn: () => fetchPaymentFees(businessId!),
  });
}

export function useSavePaymentFees(businessId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (porcentajes: PorcentajesMedios) => {
      if (!businessId) throw new Error("No se pudo identificar el negocio.");
      const { data: u } = await supabase.auth.getUser();
      const rows = MEDIOS_CON_COMISION.map((method) => ({
        business_id: businessId,
        method,
        pct: normalizarPorcentaje(porcentajes[method] ?? 0),
        updated_at: new Date().toISOString(),
        updated_by: u.user?.id ?? null,
      }));
      const { error } = await supabase
        .from("payment_method_fees" as never)
        .upsert(rows as never, { onConflict: "business_id,method" });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["payment-method-fees", businessId] });
    },
  });
}

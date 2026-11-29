import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, ChevronRight, Clock } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/supabase-paginate";
import { cn } from "@/lib/utils";
import { CollectForm } from "@/components/cash-register/cobrar-pendiente";

const money = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;

type Deuda = {
  id: string;
  client_name: string | null;
  service_name: string | null;
  total: number | null;
  collected_amount: number | null;
  created_at: string;
  employee_id: string | null;
  status: string;
  method: string | null;
  branch_id: string | null;
};

/** Todo lo que hoy falta cobrar, de cualquier mes. No suma en los resultados hasta que se cobra. */
export function PendientesDeCobro() {
  const { businessId, activeBranchId, profile, session } = useAuth();
  const [abierto, setAbierto] = React.useState(false);
  // Deuda que se está cobrando. El cobro se hace dentro de la tarjeta: en el celular, abrir una ventana encima de
  // esta pantalla la dejaba sin responder.
  const [cobrando, setCobrando] = React.useState<string | null>(null);
  const consultas = useQueryClient();
  const { data } = useQuery({
    queryKey: ["pendientes-de-cobro", businessId, activeBranchId],
    enabled: !!businessId,
    staleTime: 30_000,
    queryFn: async () => {
      const [ventas, empleados] = await Promise.all([
        fetchAllRows<Deuda>((from, to) => {
          let q = supabase
            .from("payments")
            .select("id,client_name,service_name,total,collected_amount,created_at,employee_id,status,method,branch_id")
            .eq("business_id", businessId!)
            .in("status", ["pendiente", "parcial"])
            .order("created_at", { ascending: true })
            .order("id", { ascending: true });
          if (activeBranchId) q = q.or(`branch_id.eq.${activeBranchId},branch_id.is.null`);
          return q.range(from, to) as any;
        }),
        supabase.from("employees").select("id,full_name").eq("business_id", businessId!),
      ]);
      const nombres = new Map(((empleados.data ?? []) as Array<{ id: string; full_name: string | null }>).map((e) => [e.id, e.full_name]));
      return ventas
        .map((v) => ({
          ...v,
          saldo: Math.max(0, Number(v.total ?? 0) - Number(v.collected_amount ?? 0)),
          profesional: v.employee_id ? (nombres.get(v.employee_id) ?? null) : null,
        }))
        .filter((v) => v.saldo > 0);
    },
  });
  const deudas = data ?? [];
  if (deudas.length === 0) return null;
  const total = deudas.reduce((s, d) => s + d.saldo, 0);
  const elegida = deudas.find((d) => d.id === cobrando) ?? null;
  const correo = String(session?.user?.email ?? "").trim();
  // Se despliega en el mismo lugar, sin abrir otra pantalla: no bloquea el resto de la app.
  return (
    <div className="cj-tarjeta overflow-hidden">
      <button type="button" aria-expanded={abierto} onClick={() => setAbierto((v) => !v)} className="block w-full touch-manipulation px-4 py-3 text-left">
        <span className="flex items-center gap-2.5">
          <Clock className="cj-amarillo size-5 shrink-0" />
          <span className="cj-texto flex-1 text-[15px] font-semibold">Pendiente de cobro</span>
          <span className="cj-amarillo whitespace-nowrap text-lg font-bold tabular-nums">{money(total)}</span>
        </span>
        <span className="cj-suave mt-2 flex items-center justify-between text-[13px] font-semibold">
          {abierto ? "Ocultar detalle" : "Ver detalle"}
          <ChevronDown className={cn("cj-violeta size-4 transition-transform", abierto && "rotate-180")} />
        </span>
      </button>
      {abierto && (
        <div className="cj-linea border-t px-4 pb-4">
          {elegida ? (
            <div className="pt-3">
              <button type="button" onClick={() => setCobrando(null)} className="cj-suave -ml-1 inline-flex min-h-11 items-center gap-2 px-1 text-sm font-semibold">
                <ArrowLeft className="size-4" /> Volver a las deudas
              </button>
              <CollectForm
                key={elegida.id}
                debt={{ ...elegida, total: Number(elegida.total ?? 0), collected_amount: Number(elegida.collected_amount ?? 0) }}
                employeeName={elegida.profesional ?? "—"}
                businessId={businessId!}
                branchId={activeBranchId}
                collectedBy={profile?.id ?? ""}
                collectedByName={profile?.full_name || (correo ? correo.split("@")[0] : "Recepción")}
                onBack={() => setCobrando(null)}
                onDone={() => {
                  setCobrando(null);
                  void consultas.invalidateQueries({ queryKey: ["pendientes-de-cobro"] });
                  void consultas.invalidateQueries({ queryKey: ["monthly-performance"] });
                }}
              />
            </div>
          ) : (
            <>
              {deudas.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setCobrando(d.id)}
                  className="cj-linea flex w-full touch-manipulation items-center justify-between gap-3 border-b py-3 text-left"
                >
                  <span className="min-w-0">
                    <span className="cj-texto block truncate text-sm font-semibold">{d.client_name || "Cliente"}</span>
                    <span className="cj-suave block text-[12.5px]">
                      {[
                        new Date(d.created_at).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" }),
                        d.profesional,
                        d.service_name,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {Number(d.collected_amount ?? 0) > 0 && (
                      <span className="cj-suave block text-[12.5px]">Abonó {money(Number(d.collected_amount))} de {money(Number(d.total ?? 0))}</span>
                    )}
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <span className="cj-amarillo text-sm font-bold tabular-nums">{money(d.saldo)}</span>
                    <ChevronRight className="cj-violeta size-4" />
                  </span>
                </button>
              ))}
              <p className="cj-suave mt-3 text-[12.5px]">Tocá una deuda para cobrarla. Suma en los resultados cuando se cobra.</p>
            </>
          )}
        </div>
      )}
    </div>
  );
}

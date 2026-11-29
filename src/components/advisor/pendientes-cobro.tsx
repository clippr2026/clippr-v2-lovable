import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Clock } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/supabase-paginate";
import { cn } from "@/lib/utils";
import { CobrarDeudas } from "@/components/clients/deuda-clientes-banner";

const money = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;

type Deuda = {
  id: string;
  client_name: string | null;
  service_name: string | null;
  total: number | null;
  collected_amount: number | null;
  created_at: string;
  employee_id: string | null;
};

/** Todo lo que hoy falta cobrar, de cualquier mes. No suma en los resultados hasta que se cobra. */
export function PendientesDeCobro() {
  const { businessId, activeBranchId } = useAuth();
  const [abierto, setAbierto] = React.useState(false);
  // Ventas que se están cobrando (null: la ventana está cerrada).
  const [cobrando, setCobrando] = React.useState<string[] | null>(null);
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
            .select("id,client_name,service_name,total,collected_amount,created_at,employee_id")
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
          {deudas.map((d) => (
            <div key={d.id} className="cj-linea flex items-start justify-between gap-3 border-b py-3">
              <div className="min-w-0">
                <div className="cj-texto truncate text-sm font-semibold">{d.client_name || "Cliente"}</div>
                <div className="cj-suave text-[12.5px]">
                  {[
                    new Date(d.created_at).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" }),
                    d.profesional,
                    d.service_name,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
                {Number(d.collected_amount ?? 0) > 0 && (
                  <div className="cj-suave text-[12.5px]">Abonó {money(Number(d.collected_amount))} de {money(Number(d.total ?? 0))}</div>
                )}
              </div>
              <div className="cj-amarillo shrink-0 text-sm font-bold tabular-nums">{money(d.saldo)}</div>
            </div>
          ))}
          <p className="cj-suave mt-3 text-[12.5px]">Suman en los resultados cuando se cobren.</p>
          <button
            type="button"
            onClick={() => setCobrando(deudas.map((d) => d.id))}
            className="fg-principal mt-3 flex h-12 w-full touch-manipulation items-center justify-center rounded-full text-sm font-bold"
          >
            Cobrar pendiente
          </button>
        </div>
      )}
      {cobrando && (
        <CobrarDeudas
          soloIds={cobrando}
          onClose={() => setCobrando(null)}
          onCollected={() => {
            void consultas.invalidateQueries({ queryKey: ["pendientes-de-cobro"] });
            void consultas.invalidateQueries({ queryKey: ["monthly-performance"] });
          }}
        />
      )}
    </div>
  );
}

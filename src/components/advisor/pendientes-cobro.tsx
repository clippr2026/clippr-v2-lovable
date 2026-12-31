import { AvatarCliente } from "@/components/clientes/avatar-cliente";
import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, ChevronRight, Clock, X } from "lucide-react";
import { TarjetaConInfo } from "@/components/advisor/como-se-calcula";
import { pasoPendiente } from "@/lib/analisis-explicacion";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/supabase-paginate";
import { enfocarPantalla, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { CollectForm, CollectManyForm } from "@/components/cash-register/cobrar-pendiente";
import { deudasPorCliente } from "@/lib/cobro-deudas";
import { olvidarMesesGuardados } from "@/lib/monthly-performance";
import { cn } from "@/lib/utils";

const money = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;

type Deuda = {
  id: string;
  client_id: string | null;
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
  const { businessId, activeBranchId, profile, session, permissions } = useAuth();
  // Cobrar o perdonar es tarea de Caja: quien ve el Asesor sin ese permiso solo consulta las deudas.
  const puedeCobrar = !profile?.role || profile.role === "owner" || profile.role === "admin_general" || (profile.role !== "profesional" && permissions.caja === true);
  const [abierto, setAbierto] = React.useState(false);
  // Deuda que se está cobrando. Se usa la misma ventana que los detalles del Asesor: las otras ventanas de la app
  // quedaban sin responder en el iPhone al abrirse desde esta pantalla.
  const [cobrando, setCobrando] = React.useState<string[] | null>(null);
  // Cliente desplegado en la lista.
  const [desplegado, setDesplegado] = React.useState<string | null>(null);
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
            .select("id,client_id,client_name,service_name,total,collected_amount,created_at,employee_id,status,method,branch_id")
            .eq("business_id", businessId!)
            .in("status", ["pendiente", "parcial"])
            .is("debt_cancelled_at" as any, null)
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
  const clientes = deudasPorCliente(deudas);
  const elegidas = cobrando ? deudas.filter((d) => cobrando.includes(d.id)) : [];
  const correo = String(session?.user?.email ?? "").trim();
  const nombres = Object.fromEntries(deudas.filter((d) => d.employee_id).map((d) => [d.employee_id as string, d.profesional ?? ""]));
  const comoDeuda = (d: (typeof deudas)[number]) => ({ ...d, total: Number(d.total ?? 0), collected_amount: Number(d.collected_amount ?? 0) });
  const quienCobra = {
    businessId: businessId!,
    branchId: activeBranchId,
    collectedBy: profile?.id ?? "",
    collectedByName: profile?.full_name || (correo ? correo.split("@")[0] : "Recepción"),
  };
  const despuesDeCobrar = () => {
    setCobrando(null);
    olvidarMesesGuardados();
    // Las demás pantallas (Clientes, Finanzas…) se vuelven a leer cuando se abran.
    void consultas.invalidateQueries({ refetchType: "none" });
    void consultas.invalidateQueries({ queryKey: ["pendientes-de-cobro"] });
    void consultas.invalidateQueries({ queryKey: ["monthly-performance"] });
    void consultas.invalidateQueries({ queryKey: ["monthly-detail"] });
  };
  const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
  const fecha = (iso: string) =>
    new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" });

  const cerrar = () => {
    setAbierto(false);
    setCobrando(null);
    setDesplegado(null);
  };
  return (
    <>
      <TarjetaConInfo paso={pasoPendiente(total)}>
      <button type="button" onClick={() => setAbierto(true)} className="cj-tarjeta block w-full touch-manipulation px-4 py-3 text-left transition active:scale-[0.99]">
        <span className="flex items-center gap-2.5 pr-7">
          <Clock className="cj-amarillo size-5 shrink-0" />
          <span className="cj-texto flex-1 text-[15px] font-semibold">Pendiente de cobro</span>
          <span className="cj-amarillo whitespace-nowrap text-lg font-bold tabular-nums">{money(total)}</span>
        </span>
        <span className="cj-suave mt-2 flex items-center justify-between text-[13px] font-semibold">
          Ver detalle
          <ChevronRight className="cj-violeta size-4" />
        </span>
      </button>
      </TarjetaConInfo>
      <Sheet open={abierto} onOpenChange={(v) => !v && cerrar()}>
        <SheetContent onOpenAutoFocus={enfocarPantalla} side="right" hideClose className="cj-hoja outline-none adv-detalle flex w-full flex-col gap-0 overflow-hidden border-white/10 p-0 sm:max-w-md">
          <div className="cj-hoja cj-linea flex shrink-0 items-start justify-between gap-3 border-b px-4 pb-3 pt-[max(0.9rem,env(safe-area-inset-top))]">
            <SheetHeader className="min-w-0 space-y-0 text-left">
              <SheetTitle className="cj-texto text-2xl font-bold">{elegidas.length > 0 ? "Registrar cobro" : "Pendiente de cobro"}</SheetTitle>
              <SheetDescription className="sr-only">Deudas de clientes y su cobro</SheetDescription>
            </SheetHeader>
            <button type="button" aria-label="Cerrar" onClick={cerrar} className="cj-tarjeta cj-texto grid h-11 w-11 shrink-0 touch-manipulation place-items-center rounded-full! active:scale-95">
              <X className="h-5 w-5" />
            </button>
          </div>
          <div key={cobrando?.join() ?? "lista"} className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-3">
            {elegidas.length > 0 ? (
              <>
                <button type="button" onClick={() => setCobrando(null)} className="cj-suave -ml-1 inline-flex min-h-11 items-center gap-2 px-1 text-sm font-semibold">
                  <ArrowLeft className="size-4" /> Volver a las deudas
                </button>
                {elegidas.length === 1 ? (
                  <CollectForm key={elegidas[0].id} debt={comoDeuda(elegidas[0])} employeeName={elegidas[0].profesional ?? "—"} {...quienCobra} onDone={despuesDeCobrar} />
                ) : (
                  <CollectManyForm debts={elegidas.map(comoDeuda)} employeeNameById={nombres} {...quienCobra} onDone={despuesDeCobrar} />
                )}
              </>
            ) : (
              <div className="cj-tarjeta overflow-hidden">
                <div className="px-4 py-3.5">
                  <div className="cj-suave text-[13px]">Total pendiente de cobro</div>
                  <div className="cj-amarillo text-3xl font-bold tabular-nums">{money(total)}</div>
                  <div className="cj-suave text-[13px]">
                    {cuantos(clientes.length, "cliente", "clientes")} · {cuantos(deudas.length, "pago pendiente", "pagos pendientes")}
                  </div>
                </div>
                {clientes.map((c) => {
                  // Con una sola deuda no hay nada que elegir: se va directo al cobro.
                  const unica = puedeCobrar && c.deudas.length === 1 ? c.deudas[0] : null;
                  const ver = !unica && desplegado === c.clave;
                  return (
                    <div key={c.clave} className="cj-linea border-t">
                      <button type="button" aria-expanded={unica ? undefined : ver} onClick={() => (unica ? setCobrando([unica.id]) : setDesplegado(ver ? null : c.clave))} className="flex min-h-16 w-full touch-manipulation items-center gap-3 px-4 py-3 text-left">
                        <AvatarCliente className="size-9" />
                        <span className="min-w-0 flex-1">
                          <span className="cj-texto block truncate text-[15px] font-semibold">{c.nombre}</span>
                          <span className="cj-suave block text-[12.5px]">{cuantos(c.deudas.length, "pago pendiente", "pagos pendientes")}</span>
                        </span>
                        <span className="cj-amarillo shrink-0 text-base font-bold tabular-nums">{money(c.saldo)}</span>
                        {unica ? (
                          <ChevronRight className="cj-suave size-5 shrink-0" />
                        ) : (
                          <ChevronDown className={cn("cj-suave size-5 shrink-0 transition-transform", ver && "rotate-180")} />
                        )}
                      </button>
                      {ver && (
                        <div className="cj-linea border-t px-4 pb-3.5">
                          {c.deudas.map((d) => (
                            <button key={d.id} type="button" disabled={!puedeCobrar} onClick={() => setCobrando([d.id])} className="cj-linea flex w-full touch-manipulation items-center justify-between gap-3 border-b py-3 text-left">
                              <span className="min-w-0">
                                <span className="cj-texto block text-sm font-semibold">{fecha(d.created_at)}</span>
                                <span className="cj-suave block text-[12.5px]">{[d.profesional, d.service_name?.replaceAll(" / ", " · ")].filter(Boolean).join(" · ")}</span>
                                {Number(d.collected_amount ?? 0) > 0 && (
                                  <span className="cj-suave block text-[12.5px]">Abonó {money(Number(d.collected_amount))} de {money(Number(d.total ?? 0))}</span>
                                )}
                              </span>
                              <span className="flex shrink-0 items-center gap-1">
                                <span className="cj-amarillo text-sm font-bold tabular-nums">{money(d.saldo)}</span>
                                {puedeCobrar && <ChevronRight className="cj-violeta size-4" />}
                              </span>
                            </button>
                          ))}
                          {puedeCobrar && c.deudas.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setCobrando(c.deudas.map((d) => d.id))}
                              className="cj-cobrar mt-3 flex h-12 w-full touch-manipulation items-center justify-center rounded-full text-sm font-bold"
                            >
                              Cobrar todas las deudas
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

import * as React from "react";
import { useAuth } from "@/hooks/use-auth";
import { useFinanzas, useFinanzasAcceso } from "@/hooks/use-finanzas";
import { FinanzasCard } from "./finanzas-card";
import { PantallaFinanzas } from "./pantalla-finanzas";

/**
 * Inicio: solo propietario y socio ven Finanzas (lo decide la base de datos). El resto sigue viendo "Caja de hoy".
 * `cajaHoy` es el resumen de la caja abierta (efectivo y dinero en cuenta que todavía no pasaron por un cierre).
 */
export function FinanzasInicio({
  businessId, branchId = null, caja, onCajaCambio, alternativa,
}: {
  businessId: string;
  branchId?: string | null;
  caja: { cashExpected: number; bankExpected: number };
  onCajaCambio: () => void;
  alternativa: React.ReactNode;
}) {
  const acceso = useFinanzasAcceso(businessId);
  if (acceso === null) return <div className="glass h-44 animate-pulse rounded-2xl ring-1 ring-white/5" />;
  if (!acceso) return <>{alternativa}</>;
  return <FinanzasConAcceso businessId={businessId} branchId={branchId} caja={caja} onCajaCambio={onCajaCambio} />;
}

function FinanzasConAcceso({ businessId, branchId, caja, onCajaCambio }: { businessId: string; branchId: string | null; caja: { cashExpected: number; bankExpected: number }; onCajaCambio: () => void }) {
  const [abierta, setAbierta] = React.useState<false | "todo" | "pagos">(false);
  const cajaAbierta = React.useMemo(() => ({ efectivo: caja.cashExpected, banco: caja.bankExpected }), [caja.cashExpected, caja.bankExpected]);
  const { branches } = useAuth();
  const sucursal = branches.filter((b) => b.is_active).length > 1 ? (branches.find((b) => b.id === branchId)?.name ?? null) : null;
  const datos = useFinanzas(businessId, cajaAbierta, branchId);
  return (
    <>
      <FinanzasCard datos={datos} onVerTodo={() => setAbierta("todo")} onVerPagos={() => setAbierta("pagos")} />
      <PantallaFinanzas sucursal={sucursal} abierta={abierta !== false} irAPagos={abierta === "pagos"} onClose={() => setAbierta(false)} businessId={businessId} datos={datos} caja={cajaAbierta} onCajaCambio={onCajaCambio} />
    </>
  );
}

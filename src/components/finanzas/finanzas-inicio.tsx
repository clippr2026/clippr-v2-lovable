import * as React from "react";
import { useFinanzas, useFinanzasAcceso } from "@/hooks/use-finanzas";
import { FinanzasCard } from "./finanzas-card";
import { PantallaFinanzas } from "./pantalla-finanzas";

/**
 * Inicio: solo propietario y socio ven Finanzas (lo decide la base de datos). El resto sigue viendo "Caja de hoy".
 * `cajaHoy` es el resumen de la caja abierta (efectivo y dinero en cuenta que todavía no pasaron por un cierre).
 */
export function FinanzasInicio({
  businessId, caja, onCajaCambio, alternativa,
}: {
  businessId: string;
  caja: { cashExpected: number; bankExpected: number };
  onCajaCambio: () => void;
  alternativa: React.ReactNode;
}) {
  const acceso = useFinanzasAcceso(businessId);
  if (acceso === null) return <div className="glass h-44 animate-pulse rounded-2xl ring-1 ring-white/5" />;
  if (!acceso) return <>{alternativa}</>;
  return <FinanzasConAcceso businessId={businessId} caja={caja} onCajaCambio={onCajaCambio} />;
}

function FinanzasConAcceso({ businessId, caja, onCajaCambio }: { businessId: string; caja: { cashExpected: number; bankExpected: number }; onCajaCambio: () => void }) {
  const [abierta, setAbierta] = React.useState(false);
  const cajaAbierta = React.useMemo(() => ({ efectivo: caja.cashExpected, banco: caja.bankExpected }), [caja.cashExpected, caja.bankExpected]);
  const datos = useFinanzas(businessId, cajaAbierta);
  return (
    <>
      <FinanzasCard datos={datos} onVerTodo={() => setAbierta(true)} />
      <PantallaFinanzas abierta={abierta} onClose={() => setAbierta(false)} businessId={businessId} datos={datos} caja={cajaAbierta} onCajaCambio={onCajaCambio} />
    </>
  );
}

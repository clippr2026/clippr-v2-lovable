import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { useAuth } from "@/hooks/use-auth";
import { useFinanzas, useFinanzasAcceso } from "@/hooks/use-finanzas";
import { ClipprLoader } from "@/components/ui/clippr-loader";
import { FinanzasCard } from "./finanzas-card";
import { PantallaFinanzas } from "./pantalla-finanzas";

type CajaAbierta = { cashExpected: number; bankExpected: number };

/** Finanzas de la sucursal en uso (con una sola activa, esa). `caja` es lo que todavía no pasó por un cierre. */
function useFinanzasSucursal(businessId: string, caja: CajaAbierta) {
  const { branches, activeBranchId } = useAuth();
  const activas = branches.filter((b) => b.is_active);
  const branchId = activas.length === 1 ? activas[0].id : activeBranchId;
  const cajaAbierta = React.useMemo(
    () => ({ efectivo: caja.cashExpected, banco: caja.bankExpected }),
    [caja.cashExpected, caja.bankExpected],
  );
  const sucursal =
    activas.length > 1 ? (activas.find((b) => b.id === branchId)?.name ?? null) : null;
  return { datos: useFinanzas(businessId, cajaAbierta, branchId), cajaAbierta, sucursal };
}

type Props = { businessId: string; caja: CajaAbierta; onCajaCambio: () => void };

/** Resumen en Inicio. Solo propietario y socio lo ven: lo decide la base de datos. */
export function FinanzasInicio(props: Props) {
  const acceso = useFinanzasAcceso(props.businessId);
  return acceso ? <ResumenInicio {...props} /> : null;
}

function ResumenInicio({ businessId, caja, onCajaCambio }: Props) {
  const { permissions } = useAuth();
  const navigate = useNavigate();
  const { datos, cajaAbierta, sucursal } = useFinanzasSucursal(businessId, caja);
  // Quien puede ver Finanzas pero no entra a Caja (un socio sin ese permiso) la abre acá mismo.
  const [abierta, setAbierta] = React.useState<false | "todo" | "pagos">(false);
  const abrir = (donde: "todo" | "pagos") => {
    if (!permissions.caja) return setAbierta(donde);
    void navigate({
      to: "/cash-register",
      search: { tab: donde === "pagos" ? "finanzas-pagos" : "finanzas" } as never,
    });
  };
  return (
    <>
      <FinanzasCard
        datos={datos}
        onVerTodo={() => abrir("todo")}
        onVerPagos={() => abrir("pagos")}
      />
      {permissions.caja ? null : (
        <PantallaFinanzas
          sucursal={sucursal}
          abierta={abierta !== false}
          irAPagos={abierta === "pagos"}
          onClose={() => setAbierta(false)}
          businessId={businessId}
          datos={datos}
          caja={cajaAbierta}
          onCajaCambio={onCajaCambio}
        />
      )}
    </>
  );
}

/** La gestión completa, como sección de Caja. */
export function FinanzasCaja({
  irAPagos,
  onSalir,
  ...props
}: Props & { irAPagos: boolean; onSalir: () => void }) {
  const acceso = useFinanzasAcceso(props.businessId);
  const salir = React.useRef(onSalir);
  salir.current = onSalir;
  // Sin acceso (por ejemplo, un enlace guardado) vuelve a Resumen.
  React.useEffect(() => {
    if (acceso === false) salir.current();
  }, [acceso]);
  if (!acceso) {
    return (
      <div className="grid place-items-center py-16">
        <ClipprLoader size="screen" delayMs={130} />
      </div>
    );
  }
  return <GestionCaja {...props} irAPagos={irAPagos} onSalir={onSalir} />;
}

function GestionCaja({
  businessId,
  caja,
  onCajaCambio,
  irAPagos,
  onSalir,
}: Props & { irAPagos: boolean; onSalir: () => void }) {
  const { datos, cajaAbierta, sucursal } = useFinanzasSucursal(businessId, caja);
  return (
    <PantallaFinanzas
      incrustada
      abierta
      irAPagos={irAPagos}
      sucursal={sucursal}
      onClose={onSalir}
      businessId={businessId}
      datos={datos}
      caja={cajaAbierta}
      onCajaCambio={onCajaCambio}
    />
  );
}

import * as React from "react";
import { useRouterState } from "@tanstack/react-router";
import { useAuth } from "@/hooks/use-auth";
import { codigoDeCuenta, invitacionRecordada } from "@/lib/invitaciones";

const ENTRADAS = ["/", "/login", "/bienvenida", "/dashboard", "/professionals"];

/** Quien tiene una invitación sin enviar y todavía no pertenece a un negocio vuelve a ella. */
export function VolverAInvitacion() {
  const { session, user, businessId, profile, loading } = useAuth();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  React.useEffect(() => {
    if (loading || !session || businessId || !ENTRADAS.includes(pathname)) return;
    const codigo = codigoDeCuenta(user?.user_metadata) ?? invitacionRecordada();
    if (codigo) window.location.replace(`/unirme?c=${codigo}`);
    // Profesional independiente (por ejemplo, tras desvincularse): su panel propio.
    else if (profile?.role === "profesional" && (pathname === "/dashboard" || pathname === "/professionals")) window.location.replace("/bienvenida");
  }, [loading, session, businessId, pathname, user, profile?.role]);
  return null;
}

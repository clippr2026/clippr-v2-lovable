import * as React from "react";
import { useRouterState } from "@tanstack/react-router";
import { useAuth } from "@/hooks/use-auth";
import { codigoDeCuenta, invitacionRecordada } from "@/lib/invitaciones";
import { estadoDeCuenta, PANTALLAS_DE_NEGOCIO, rutaSinNegocio } from "@/lib/cuenta-sin-negocio";

/**
 * Quien no pertenece a ningún negocio no usa las pantallas de un negocio: vuelve a la invitación que dejó sin enviar,
 * a su panel profesional independiente (si tiene perfil) o a «Sin acceso a un negocio».
 */
export function VolverAInvitacion() {
  const { session, user, businessId, loading } = useAuth();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  React.useEffect(() => {
    if (loading || !session || businessId || !PANTALLAS_DE_NEGOCIO.includes(pathname)) return;
    const codigo = codigoDeCuenta(user?.user_metadata) ?? invitacionRecordada();
    if (codigo) return void window.location.replace(`/unirme?c=${codigo}`);
    // «/login» lo resuelve la propia pantalla (después de iniciar sesión).
    if (pathname === "/login" || pathname === "/") return;
    let vigente = true;
    void estadoDeCuenta().then((estado) => vigente && !estado?.tiene_negocio && window.location.replace(rutaSinNegocio(estado)));
    return () => {
      vigente = false;
    };
  }, [loading, session, businessId, pathname, user]);
  return null;
}

// Aviso arriba de la app para el dueño (y admin general): prueba por terminar (últimos 5 días), suscripción vencida
// (gracia) o en solo lectura. El estado lo calcula el servidor; vale igual para todo negocio.
import * as React from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Gift, LogOut } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { fechaCorta, miSuscripcion } from "@/lib/suscripcion-admin";

export function AvisoSuscripcion() {
  const { businessId, profile } = useAuth();
  const navigate = useNavigate();
  // En Mi suscripción el botón de pago ya está en la pantalla: el aviso no lo repite.
  const enMiSuscripcion = useRouterState({
    select: (s) => s.location.pathname === "/settings" && ["plan", "cuenta"].includes(String((s.location.search as Record<string, unknown>)?.section ?? "")),
  });
  const propietario = profile?.role === "owner" || profile?.role === "admin_general";
  const bloqueadaEquipo = useCuentaBloqueada();
  const { data: sus } = useQuery({
    queryKey: ["mi-suscripcion", businessId],
    enabled: Boolean(businessId && propietario),
    staleTime: 10 * 60_000,
    queryFn: () => miSuscripcion(businessId!),
  });
  if (bloqueadaEquipo) return null;
  if (!propietario) {
    return bloqueadaEquipo ? (
      <div className="sticky top-2 z-40 mb-2 rounded-2xl bg-rose-600 px-4 py-4 text-white shadow-[0_0_24px_rgba(225,29,72,0.25)]">
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="min-w-0">
            <div className="text-lg font-bold leading-tight">La suscripción del negocio está vencida</div>
            <p className="mt-1 text-sm text-white/85">Contactá al propietario para volver a operar con normalidad.</p>
          </div>
        </div>
      </div>
    ) : null;
  }
  if (!sus) return null;
  // Abre Mi suscripción con la ventana de pago: si ya está abierta, la avisa por evento; si no, la deja pedida.
  const irASuscripcion = () => {
    try { sessionStorage.setItem("clippr:abrir-pago", "1"); } catch { /* sin almacenamiento */ }
    window.dispatchEvent(new Event("clippr:abrir-pago"));
    void navigate({ to: "/settings", search: { section: "plan" } as never });
  };
  if (sus.estado === "solo_lectura") {
    return (
      <div className="sticky top-2 z-40 mb-2 rounded-2xl bg-rose-600 px-4 py-4 text-white shadow-[0_0_24px_rgba(225,29,72,0.25)]">
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
          <div className="min-w-0">
            <div className="text-lg font-bold leading-tight">Tu suscripción está vencida</div>
            <p className="mt-1 text-sm text-white/85">Tus datos siguen guardados. Renová tu suscripción para volver a operar con normalidad.</p>
          </div>
        </div>
        {enMiSuscripcion ? null : (
          <button type="button" data-libre onClick={irASuscripcion} className="mt-3 h-11 w-full rounded-full bg-white text-base font-semibold text-rose-800">
            Renovar suscripción →
          </button>
        )}
      </div>
    );
  }
  const restantes = sus.dias_restantes + 1;
  let texto: string | null = null;
  const clase = "border-amber-300/30 bg-amber-400/10 text-amber-100";
  if (sus.estado === "prueba" && restantes <= 5) texto = `Tu prueba gratuita termina en ${restantes} ${restantes === 1 ? "día" : "días"} (${fechaCorta(sus.vence)}).`;
  else if (sus.estado === "gracia") texto = `Tu suscripción venció. Renovala antes del ${fechaCorta(sus.gracia_hasta)} para no pasar a solo lectura.`;
  if (!texto) return null;
  return (
    <button
      type="button"
      onClick={irASuscripcion}
      className={`mb-2 block w-full rounded-2xl border px-4 py-2.5 text-left text-sm font-medium ${clase}`}
    >
      {texto} <span className="font-semibold underline">Ver suscripción</span>
    </button>
  );
}

/** ¿El negocio está bloqueado (vencido o suspendido)? Lo pueden consultar todos los integrantes; no dice el motivo. */
export function useCuentaBloqueada() {
  const { businessId } = useAuth();
  const { data } = useQuery({
    queryKey: ["cuenta-bloqueada", businessId],
    enabled: Boolean(businessId),
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("reservas_publicas_disponibles_v1", { p_business: businessId });
      if (error) return false;
      return data === false;
    },
  });
  return Boolean(data);
}

/**
 * Cuenta bloqueada (vencida tras la gracia, o suspendida): una capa tapa toda la app (nada se puede tocar ni abrir)
 * y arriba queda fijo el aviso rojo. El propietario puede «Renovar suscripción»; todos pueden ir a «Recomendá y ganá»
 * (es de su cuenta personal) y cerrar sesión. El servidor igual rechaza cualquier cambio. Vale para todo negocio.
 */
export function BloqueoCuenta() {
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();
  const propietario = profile?.role === "owner" || profile?.role === "admin_general";
  const renovar = () => {
    try { sessionStorage.setItem("clippr:abrir-pago", "1"); } catch { /* sin almacenamiento */ }
    window.dispatchEvent(new Event("clippr:abrir-pago"));
    void navigate({ to: "/settings", search: { section: "plan" } as never });
  };
  const secundario = "inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-white/15 text-sm font-semibold text-white";
  return (
    <>
      <div className="fixed inset-0 z-[60] bg-black/25" aria-hidden />
      <div className="fixed inset-x-0 top-0 z-[70] px-3 pt-[calc(0.5rem+env(safe-area-inset-top,0px))]">
        <div className="mx-auto max-w-2xl rounded-2xl bg-rose-600 px-4 py-4 text-white shadow-[0_10px_40px_rgba(0,0,0,0.35)]">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" />
            <div className="min-w-0">
              <div className="text-lg font-bold leading-tight">{propietario ? "Tu suscripción está vencida" : "La suscripción del negocio está vencida"}</div>
              <p className="mt-1 text-sm text-white/85">
                {propietario
                  ? "Tus datos siguen guardados. Renová tu suscripción para volver a operar con normalidad."
                  : "Contactá al propietario para volver a operar con normalidad."}
              </p>
            </div>
          </div>
          {propietario ? (
            <button type="button" data-libre onClick={renovar} className="mt-3 h-11 w-full rounded-full bg-white text-base font-semibold text-rose-800">
              Renovar suscripción →
            </button>
          ) : null}
          <div className="mt-2 flex gap-2">
            <button type="button" data-libre onClick={() => void navigate({ to: "/recomenda-y-gana" as never })} className={secundario}>
              <Gift className="h-4 w-4" /> Recomendá y ganá
            </button>
            <button type="button" data-libre onClick={() => void signOut()} className={secundario}>
              <LogOut className="h-4 w-4" /> Cerrar sesión
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

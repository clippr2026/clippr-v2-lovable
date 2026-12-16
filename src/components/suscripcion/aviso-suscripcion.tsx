// Aviso arriba de la app para el dueño (y admin general): prueba por terminar (últimos 5 días), suscripción vencida
// (gracia) o en solo lectura. El estado lo calcula el servidor; vale igual para todo negocio.
import * as React from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { fechaCorta, miSuscripcion } from "@/lib/suscripcion-admin";

export function AvisoSuscripcion() {
  const { businessId, profile } = useAuth();
  const navigate = useNavigate();
  const propietario = profile?.role === "owner" || profile?.role === "admin_general";
  const { data: sus } = useQuery({
    queryKey: ["mi-suscripcion", businessId],
    enabled: Boolean(businessId && propietario),
    staleTime: 10 * 60_000,
    queryFn: () => miSuscripcion(businessId!),
  });
  if (!sus || !propietario) return null;
  const restantes = sus.dias_restantes + 1;
  let texto: string | null = null;
  let clase = "border-amber-300/30 bg-amber-400/10 text-amber-100";
  if (sus.estado === "prueba" && restantes <= 5) texto = `Tu prueba gratuita termina en ${restantes} ${restantes === 1 ? "día" : "días"} (${fechaCorta(sus.vence)}).`;
  else if (sus.estado === "gracia") texto = `Tu suscripción venció. Renovala antes del ${fechaCorta(sus.gracia_hasta)} para no pasar a solo lectura.`;
  else if (sus.estado === "solo_lectura") {
    texto = "Tu suscripción está vencida: la cuenta está en solo lectura. Renovala para volver a operar.";
    clase = "border-rose-300/30 bg-rose-400/10 text-rose-100";
  }
  if (!texto) return null;
  return (
    <button
      type="button"
      onClick={() => navigate({ to: "/settings", search: { section: "plan" } as never })}
      className={`mb-2 block w-full rounded-2xl border px-4 py-2.5 text-left text-sm font-medium ${clase}`}
    >
      {texto} <span className="font-semibold underline">Ver suscripción</span>
    </button>
  );
}

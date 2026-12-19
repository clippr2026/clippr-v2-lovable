import * as React from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

/**
 * ¿El usuario puede ver el WhatsApp/teléfono de los clientes?
 * Regla única para toda la app (Agenda, Mi Panel, Clientes, Caja), para todo negocio y sucursal:
 * - El dueño, siempre.
 * - Una cuenta vinculada a un profesional, solo si Equipo → «Ver WhatsApp de clientes» está encendido
 *   para ese profesional (vale para cualquier rol, también administradores).
 * - Una cuenta sin profesional vinculado (p. ej. recepción) lo ve, porque el permiso se configura por profesional.
 */
/** Teléfono a mostrar: completo si puede verlo; si no, solo los últimos 4 («••••0131»). */
export function telefonoAMostrar(phone: string | null | undefined, telefonoFin: string | null | undefined, puede: boolean): string | null {
  if (puede && phone) return phone;
  const fin = telefonoFin || (phone ? phone.replace(/\D/g, "").slice(-4) : "");
  return fin && fin.length === 4 ? `••••${fin}` : null;
}

const cache = new Map<string, Record<string, boolean>>();

export function usePuedeVerWhatsapp(): boolean {
  const { profile } = useAuth() as any;
  const businessId: string | null = profile?.business_id ?? null;
  const role: string | null = profile?.role ?? null;
  const employeeId: string | null = profile?.employee_id ?? null;
  const [mapa, setMapa] = React.useState<Record<string, boolean> | null>(businessId ? cache.get(businessId) ?? null : null);

  React.useEffect(() => {
    if (!businessId || !employeeId || role === "owner") return;
    let vivo = true;
    void supabase
      .from("business_settings")
      .select("schedule")
      .eq("business_id", businessId)
      .maybeSingle()
      .then(({ data }) => {
        const m = (((data?.schedule as Record<string, unknown> | null) ?? {})._employeeShowWhatsapp as Record<string, boolean>) ?? {};
        cache.set(businessId, m);
        if (vivo) setMapa(m);
      });
    return () => {
      vivo = false;
    };
  }, [businessId, employeeId, role]);

  if (!profile) return false;
  if (role === "owner") return true;
  if (!employeeId) return true;
  return mapa?.[employeeId] === true;
}

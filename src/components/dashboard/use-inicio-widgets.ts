import { leerConfigActual, guardarConfigActual } from "@/lib/config-sucursal";
import * as React from "react";
import { supabase } from "@/integrations/supabase/client";

// "Próximos turnos" y "Actividad reciente" de Inicio — igual que
// useCajaHoy, independientes del rango de fechas que el usuario elija
// para el resto de Inicio (useDashboardData): siempre "de ahora en
// adelante" / "lo último que pasó", nunca atados a un rango arbitrario.

export type ProximoTurno = {
  id: string;
  client_name: string | null;
  service_name: string | null;
  starts_at: string;
  employee_id: string | null;
  employee_name: string | null;
  /** Foto del profesional (null = usar la predeterminada). */
  employee_avatar: string | null;
  /** Imagen del servicio cargada en Configuración (null = usar la predeterminada). */
  service_image: string | null;
};

export type ActividadItem =
  | { kind: "cobro"; id: string; at: string; client_name: string | null; service_name: string | null; employee_name: string | null; total: number }
  | { kind: "turno"; id: string; at: string; client_name: string | null; service_name: string | null; employee_name: string | null; starts_at: string };

const VENTANA_DIAS_PROXIMOS = 7;
const LIMITE_PROXIMOS = 6;
const LIMITE_ACTIVIDAD = 8;

export function useInicioWidgets(businessId: string | null, branchId: string | null) {
  const [loading, setLoading] = React.useState(true);
  const [proximosTurnos, setProximosTurnos] = React.useState<ProximoTurno[]>([]);
  const [actividad, setActividad] = React.useState<ActividadItem[]>([]);

  const load = React.useCallback(async () => {
    if (!businessId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const now = new Date();
    const windowEnd = new Date(now.getTime() + VENTANA_DIAS_PROXIMOS * 24 * 60 * 60 * 1000);
    const recentSince = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000);

    // branch_id = null nunca se excluye (.or en vez de .eq) — mismo
    // criterio que use-dashboard-data.ts/use-caja-data.ts.
    const branchFilter = branchId ? `branch_id.eq.${branchId},branch_id.is.null` : null;

    let proximosQuery = supabase
      .from("appointments")
      .select("id,client_name,service_name,starts_at,employee_id,status")
      .eq("business_id", businessId)
      .gte("starts_at", now.toISOString())
      .lte("starts_at", windowEnd.toISOString())
      .not("status", "in", "(cancelled,blocked)");
    if (branchFilter) proximosQuery = proximosQuery.or(branchFilter);

    let paymentsQuery = supabase
      .from("payments")
      .select("id,total,amount,client_name,service_name,employee_id,created_at")
      .eq("business_id", businessId)
      .gte("created_at", recentSince.toISOString());
    if (branchFilter) paymentsQuery = paymentsQuery.or(branchFilter);

    let apptActivityQuery = supabase
      .from("appointments")
      .select("id,client_name,service_name,starts_at,employee_id,created_at,updated_at")
      .eq("business_id", businessId)
      .gte("created_at", recentSince.toISOString())
      // Los bloqueos de horario no son turnos: no van como "turno agendado".
      .neq("status", "blocked");
    if (branchFilter) apptActivityQuery = apptActivityQuery.or(branchFilter);

    const [proximosRes, paymentsRes, apptActivityRes, employeesRes, catalogoRes, ajustesRes] = await Promise.all([
      proximosQuery.order("starts_at", { ascending: true }).limit(LIMITE_PROXIMOS),
      paymentsQuery.order("created_at", { ascending: false }).limit(LIMITE_ACTIVIDAD),
      apptActivityQuery.order("created_at", { ascending: false }).limit(LIMITE_ACTIVIDAD),
      supabase.from("employees").select("id,full_name,avatar_url").eq("business_id", businessId),
      // Imágenes de servicios: viven en business_settings.schedule._catalogImages (por id de price_catalog).
      supabase.from("price_catalog").select("id,name").eq("business_id", businessId),
      leerConfigActual(businessId),
    ]);

    const nombres = new Map<string, string>(
      ((employeesRes.data ?? []) as any[]).map((e) => [e.id as string, String(e.full_name ?? "").trim()]),
    );
    const profesional = (id: string | null | undefined) => (id ? nombres.get(id) || null : null);
    const fotos = new Map<string, string>(
      ((employeesRes.data ?? []) as any[]).filter((e) => e.avatar_url).map((e) => [e.id as string, String(e.avatar_url)]),
    );
    const imagenes = ((((ajustesRes.data as any)?.schedule ?? {}) as Record<string, unknown>)._catalogImages ?? {}) as Record<string, string>;
    const clave = (n: string) => n.trim().toLowerCase();
    const imagenPorNombre = new Map<string, string>();
    for (const it of (catalogoRes.data ?? []) as any[]) {
      const url = imagenes[it.id];
      if (url && it.name && !imagenPorNombre.has(clave(it.name))) imagenPorNombre.set(clave(it.name), url);
    }
    // El turno guarda el nombre del servicio (si son varios, "A + B"): se busca el nombre completo y si no, el primero.
    const imagenServicio = (nombre: string | null | undefined) => {
      if (!nombre) return null;
      return imagenPorNombre.get(clave(nombre)) ?? imagenPorNombre.get(clave(nombre.split(" + ")[0])) ?? null;
    };

    setProximosTurnos(
      ((proximosRes.data ?? []) as any[]).map((a) => ({
        ...a,
        employee_name: profesional(a.employee_id),
        employee_avatar: a.employee_id ? fotos.get(a.employee_id) ?? null : null,
        service_image: imagenServicio(a.service_name),
      })) as ProximoTurno[],
    );

    const cobros: ActividadItem[] = ((paymentsRes.data ?? []) as any[]).map((p) => ({
      kind: "cobro",
      id: p.id,
      at: p.created_at,
      client_name: p.client_name ?? null,
      service_name: p.service_name ?? null,
      employee_name: profesional(p.employee_id),
      total: Number(p.total ?? p.amount ?? 0),
    }));
    const turnos: ActividadItem[] = ((apptActivityRes.data ?? []) as any[]).map((a) => ({
      kind: "turno",
      id: a.id,
      at: a.created_at,
      client_name: a.client_name ?? null,
      service_name: a.service_name ?? null,
      employee_name: profesional(a.employee_id),
      starts_at: a.starts_at,
    }));
    const merged = [...cobros, ...turnos]
      .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
      .slice(0, LIMITE_ACTIVIDAD);
    setActividad(merged);

    setLoading(false);
  }, [businessId, branchId]);

  React.useEffect(() => {
    load();
  }, [load]);

  return { loading, proximosTurnos, actividad, refresh: load };
}
